"""Torre de controle da LUZIAC: lê as contas de anúncio no Windsor.ai, aplica as regras de
alerta e grava o resultado na tabela `alertas` do Supabase.

Roda no GitHub Actions de hora em hora (.github/workflows/torre.yml).
Secrets: WINDSOR_API_KEY e SUPABASE_SERVICE_KEY (nunca no código).

Regras (mesmos critérios dos painéis: lead = "Leads (formulário)" do Meta, semana = 7 dias
completos até ontem, comparada com os 7 anteriores):
  verba        Meta: dias de fôlego = (limite − gasto) ÷ gasto médio dos últimos 7 dias.
               < 5 dias = atenção, < 2 = urgente. Conta sem limite de gastos não entra.
  cpl_meta     CPL dos últimos 7 dias acima da meta do cliente (CPL_META). Acima de 30% da meta = urgente.
  cpl_piorou   CPL subiu 30% ou mais contra a semana anterior, com 10+ leads nas duas semanas.
  sem_lead     Conjunto que costuma gerar lead gastou R$ 60+ nos últimos 2 dias sem nenhum lead.
  conta_parada Conta que gastava (R$ 15+/dia na semana) e não gastou nada ontem.
  conv_zerada  Google Ads: campanha gastou R$ 30+ nos últimos 2 dias com 0 conversões,
               depois de ter 3+ conversões nos 7 dias anteriores. Urgente.
"""
import html as htmlmod
import json
import math
import os
import re
import subprocess
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone

SUPABASE_URL = "https://cmklajrclmexucvshxpw.supabase.co"
LEAD_FIELD = "actions_onsite_conversion_lead_grouped"
TZ = timezone(timedelta(hours=-3))  # America/Sao_Paulo

# ---------- Ajustes ----------
VERBA_ATENCAO_DIAS = 5
VERBA_URGENTE_DIAS = 2
CPL_PIOROU = 0.30          # +30%
CPL_MIN_LEADS = 10         # nas duas semanas comparadas
CPL_META = {"lopes-abc": 20.0}   # meta de CPL por cliente (R$). Sem meta: só "CPL piorou".
SEM_LEAD_GASTO = 60.0      # R$ nos últimos 2 dias
SEM_LEAD_HISTORICO = 3     # leads no conjunto nos 13 dias anteriores (para saber que é conjunto de lead)
PARADA_MEDIA_DIA = 15.0    # R$/dia na semana anterior
GOOGLE_GASTO = 30.0
GOOGLE_CONV_ANTES = 3

# Conta de anúncio -> cliente (id do cliente no sistema). Contas fora desta lista são
# reconhecidas pelo nome (NAME_HINTS); se nada bater, o alerta aparece com o nome da conta.
ACCOUNT_CLIENT = {
    "648023391646107": "abpi",
    "5349039235117630": "rede-lopes",
    "129584587555584": "dialogo-engenharia",
    "832501825187291": "acqua-ibiuna",
    "854204220059560": "lopes-abc",
    "1995957644254642": "lopes-lil",
    "506-775-7909": "acqua-ibiuna",
    "5067757909": "acqua-ibiuna",
    "3368621446740076": "fd",            # F&D CA1 - LUZIAC
    "1828066261048088": "bartozzi",      # Conta Bartozzi 01
    "1194212551169143": "sancan",        # Grupo Sancan (Oficial)
    "325147578316576": "azevedo",
    "2196652100905596": "engefel",
    "1130066838541637": "lotus",         # Lotus Condominio
    "529-222-3794": "lotus",             # Google: Condomínio Lotus
    "249-533-2396": "nova-caucaia",      # Google: Nova Caucaia
    "684897206138063": "luziac-hub",     # LUZIAC.HUB {ANÚNCIOS IMOBILIÁRIAS}
    "1034487297269736": "luziac-hub",    # LUZIAC - CA1
    # contas que investem mas não estão na lista de clientes do Ops: aparecem com o nome abaixo
    "2746550985642139": None,            # LUZIAC - CA1 MIDRAH
    "223081706221107": None,             # Pedro Ornellas
    "1367862524584248": None,            # SEALS (Ousy)
}
# Nome mostrado para contas sem cliente no Ops
ACCOUNT_LABEL = {
    "2746550985642139": "Midrah",
    "223081706221107": "Pedro Ornellas",
    "1367862524584248": "SEALS (Ousy)",
}

# Painéis dos clientes que controlam verba POR PRODUTO. O Ops lê os produtos, as verbas, as datas
# "Válida até" e a Black November direto do painel (index.html + metrics.json), com as mesmas regras.
DASHES = [
    {"cliente": "lopes-abc", "site": "https://lopesabc.luziac.com.br"},
    {"cliente": "lopes-lil", "site": "https://lopeslil.luziac.com.br"},
]
NAME_HINTS = [
    ("acqua", "acqua-ibiuna"), ("nova caucaia", "nova-caucaia"), ("caucaia", "nova-caucaia"),
    ("sancan", "sancan"), ("lotus", "lotus"), ("abpi", "abpi"), ("altma", "altma"), ("hive", "altma"),
    ("azevedo", "azevedo"), ("bartozzi", "bartozzi"), ("engefel", "engefel"), ("f&d", "fd"),
    ("ico", "ico"), ("schmid", "schmid"), ("villasul", "villasul"), ("dialogo", "dialogo-engenharia"),
    ("lopes abc", "lopes-abc"), ("lopes - abc", "lopes-abc"), ("lil", "lopes-lil"),
    ("rede lopes", "rede-lopes"), ("luziac", "luziac-hub"),
]


def label_for(account_id, account_name):
    aid = str(account_id or "").strip()
    return ACCOUNT_LABEL.get(aid) or htmlmod.unescape(str(account_name or "")).strip()


def dias_txt(dias):
    """Dias sempre inteiros, arredondados para baixo."""
    f = math.floor(max(dias, 0))
    return "hoje" if f == 0 else ("em 1 dia" if f == 1 else f"em {f} dias")


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return " ".join(s.split())


def client_for(account_id, account_name):
    aid = str(account_id or "").strip()
    if aid in ACCOUNT_CLIENT:
        return ACCOUNT_CLIENT[aid]
    if aid.replace("-", "") in ACCOUNT_CLIENT:
        return ACCOUNT_CLIENT[aid.replace("-", "")]
    name = norm(htmlmod.unescape(str(account_name or "")))
    for hint, cid in NAME_HINTS:
        if hint in name:
            return cid
    return None


def n(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def brl(v):
    return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def pct(v):
    return f"{v * 100:+.0f}%".replace("+", "+")


# ---------- Windsor ----------
def windsor(api_key, connector, fields, date_from, date_to):
    params = urllib.parse.urlencode({"api_key": api_key, "date_from": date_from, "date_to": date_to,
                                     "fields": ",".join(fields)})
    url = f"https://connectors.windsor.ai/{connector}?{params}"
    try:
        with urllib.request.urlopen(url, timeout=300) as resp:
            payload = json.load(resp)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Windsor {connector} HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:500]}")
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    if not isinstance(rows, list):
        raise RuntimeError(f"Windsor {connector}: resposta inesperada {str(payload)[:300]}")
    return rows


# ---------- Supabase ----------
def sb(key, method, path, body=None, prefer=None):
    headers = {"apikey": key, "Content-Type": "application/json"}
    if key.startswith("eyJ"):  # chave antiga (JWT) também precisa do Authorization
        headers["Authorization"] = f"Bearer {key}"
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Supabase {method} {path} HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:500]}")


# ---------- Regras ----------
def meta_alerts(rows, accounts, d):
    """rows: diário por conjunto; accounts: dados de limite/gasto por conta."""
    out = []
    y1, y2 = d(1), d(2)
    last7 = {d(i) for i in range(1, 8)}
    prev7 = {d(i) for i in range(8, 15)}
    acc = defaultdict(lambda: {"name": "", "s7": 0, "l7": 0, "sp": 0, "lp": 0, "y1": 0, "days_prev": set()})
    adset = defaultdict(lambda: {"s2": 0, "l2": 0, "lhist": 0, "campaign": ""})
    for r in rows:
        aid = str(r.get("account_id") or r.get("account_name") or "")
        if not aid:
            continue
        day, s, l = r.get("date"), n(r.get("spend")), n(r.get(LEAD_FIELD))
        a = acc[aid]
        a["name"] = r.get("account_name") or a["name"]
        if day in last7:
            a["s7"] += s; a["l7"] += l
        if day in prev7:
            a["sp"] += s; a["lp"] += l
        if day == y1:
            a["y1"] += s
        if day in {d(i) for i in range(2, 9)} and s > 0:
            a["days_prev"].add(day)
        key = (aid, r.get("campaign") or "", r.get("adset_name") or "")
        ad = adset[key]
        ad["campaign"] = r.get("campaign") or ad["campaign"]
        if day in (y1, y2):
            ad["s2"] += s; ad["l2"] += l
        else:
            ad["lhist"] += l

    for aid, a in acc.items():
        cid = client_for(aid, a["name"])
        base = {"cliente": cid, "conta": label_for(aid, a["name"]), "plataforma": "meta"}
        # CPL
        cpl7 = a["s7"] / a["l7"] if a["l7"] else None
        cplp = a["sp"] / a["lp"] if a["lp"] else None
        meta = CPL_META.get(cid)
        if meta and cpl7 and cpl7 > meta:
            out.append({**base, "id": f"cpl_meta:{aid}", "tipo": "cpl_meta",
                        "nivel": "urgente" if cpl7 > meta * 1.3 else "atencao",
                        "titulo": f"CPL acima da meta: {brl(cpl7)}",
                        "detalhe": f"Meta de {brl(meta)}. Últimos 7 dias: {int(a['l7'])} leads com {brl(a['s7'])} investidos.",
                        "numeros": {"cpl": round(cpl7, 2), "meta": meta, "leads": a["l7"], "gasto": round(a["s7"], 2)}})
        if cpl7 and cplp and a["l7"] >= CPL_MIN_LEADS and a["lp"] >= CPL_MIN_LEADS and cpl7 >= cplp * (1 + CPL_PIOROU):
            var = cpl7 / cplp - 1
            out.append({**base, "id": f"cpl_piorou:{aid}", "tipo": "cpl_piorou",
                        "nivel": "urgente" if var >= 0.6 else "atencao",
                        "titulo": f"CPL subiu {pct(var)} na semana",
                        "detalhe": f"De {brl(cplp)} para {brl(cpl7)} (últimos 7 dias contra os 7 anteriores). Leads: {int(a['lp'])} → {int(a['l7'])}.",
                        "numeros": {"cpl": round(cpl7, 2), "cpl_antes": round(cplp, 2), "leads": a["l7"], "leads_antes": a["lp"]}})
        # Conta parada
        if a["y1"] == 0 and a["sp"] + a["s7"] > 0:
            prev_spend = sum(n(r.get("spend")) for r in rows if str(r.get("account_id") or r.get("account_name")) == aid and r.get("date") in {d(i) for i in range(2, 9)})
            if prev_spend / 7 >= PARADA_MEDIA_DIA and len(a["days_prev"]) >= 5:
                out.append({**base, "id": f"conta_parada:{aid}", "tipo": "conta_parada", "nivel": "urgente",
                            "titulo": "Conta não gastou nada ontem",
                            "detalhe": f"Vinha gastando cerca de {brl(prev_spend / 7)} por dia. Verifique pagamento, reprovação ou campanhas pausadas.",
                            "numeros": {"media_dia": round(prev_spend / 7, 2)}})
        # Verba
        info = accounts.get(aid)
        if info and info["cap"] > 0 and a["s7"] > 0:
            saldo = info["cap"] - info["spent"]
            ritmo = a["s7"] / 7
            dias = saldo / ritmo if ritmo else 999
            if dias < VERBA_ATENCAO_DIAS:
                fundos = saldo + info["balance"]
                out.append({**base, "id": f"verba:{aid}", "tipo": "verba",
                            "nivel": "urgente" if dias < VERBA_URGENTE_DIAS else "atencao",
                            "titulo": f"Verba acaba {dias_txt(dias)}",
                            "detalhe": f"Saldo de {brl(max(saldo, 0))} no limite de gastos, no ritmo de {brl(ritmo)}/dia. Fundos disponíveis no Gerenciador: {brl(fundos)}.",
                            "numeros": {"dias": math.floor(max(dias, 0)), "saldo": round(saldo, 2), "ritmo": round(ritmo, 2)}})

    for (aid, cname, name), ad in adset.items():
        if ad["s2"] >= SEM_LEAD_GASTO and ad["l2"] == 0 and ad["lhist"] >= SEM_LEAD_HISTORICO:
            a = acc[aid]
            out.append({"cliente": client_for(aid, a["name"]), "conta": label_for(aid, a["name"]), "plataforma": "meta",
                        "id": f"sem_lead:{aid}:{norm(cname)[:60]}:{norm(name)[:60]}", "tipo": "sem_lead", "nivel": "atencao",
                        "titulo": f"{name or cname or 'Conjunto'} sem leads há 2 dias",
                        "detalhe": f"Campanha {cname}. Gastou {brl(ad['s2'])} ontem e anteontem sem nenhum lead, mas vinha gerando ({int(ad['lhist'])} leads nos 13 dias antes).",
                        "numeros": {"gasto_2d": round(ad["s2"], 2), "leads_antes": ad["lhist"]}})
    return out


def google_alerts(rows, d):
    out = []
    y = {d(1), d(2)}
    before = {d(i) for i in range(3, 10)}
    camp = defaultdict(lambda: {"s2": 0, "c2": 0, "cb": 0, "name": ""})
    for r in rows:
        aid = str(r.get("account_id") or r.get("account_name") or "")
        key = (aid, r.get("campaign") or "")
        c = camp[key]
        c["name"] = r.get("account_name") or c["name"]
        if r.get("date") in y:
            c["s2"] += n(r.get("spend")); c["c2"] += n(r.get("conversions"))
        elif r.get("date") in before:
            c["cb"] += n(r.get("conversions"))
    for (aid, cname), c in camp.items():
        if c["s2"] >= GOOGLE_GASTO and c["c2"] == 0 and c["cb"] >= GOOGLE_CONV_ANTES:
            out.append({"cliente": client_for(aid, c["name"]), "conta": label_for(aid, c["name"]), "plataforma": "google",
                        "id": f"conv_zerada:{aid}:{norm(cname)[:80]}", "tipo": "conv_zerada", "nivel": "urgente",
                        "titulo": f"Google Ads sem conversões: {cname}",
                        "detalhe": f"Gastou {brl(c['s2'])} ontem e anteontem com 0 conversões, depois de {int(c['cb'])} conversões nos 7 dias anteriores. Pode ser tag/ação de conversão quebrada.",
                        "numeros": {"gasto_2d": round(c["s2"], 2), "conv_antes": c["cb"]}})
    return out


def account_rows(rows, d, plataforma, lead_key, accounts=None):
    """Números de cada conta para os gráficos: 7 dias, 7 anteriores, série de 14 dias e fôlego de verba."""
    last7 = {d(i) for i in range(1, 8)}
    prev7 = {d(i) for i in range(8, 15)}
    days = [d(i) for i in range(14, 0, -1)]
    acc = defaultdict(lambda: {"name": "", "s7": 0.0, "l7": 0.0, "sp": 0.0, "lp": 0.0, "by": defaultdict(lambda: [0.0, 0.0])})
    for r in rows:
        aid = str(r.get("account_id") or r.get("account_name") or "")
        if not aid:
            continue
        a = acc[aid]
        a["name"] = r.get("account_name") or a["name"]
        day, s, l = r.get("date"), n(r.get("spend")), n(r.get(lead_key))
        a["by"][day][0] += s; a["by"][day][1] += l
        if day in last7:
            a["s7"] += s; a["l7"] += l
        elif day in prev7:
            a["sp"] += s; a["lp"] += l
    out = []
    for aid, a in acc.items():
        if a["s7"] == 0 and a["sp"] == 0:
            continue  # conta sem nenhum gasto em 14 dias: fora dos gráficos
        ritmo = a["s7"] / 7
        saldo = dias = None
        info = (accounts or {}).get(aid)
        if info and info["cap"] > 0:
            saldo = max(info["cap"] - info["spent"], 0)
            dias = round(saldo / ritmo, 1) if ritmo > 0 else None
        out.append({"id": f"{plataforma}:{aid}", "aid": aid, "cliente": client_for(aid, a["name"]), "conta": label_for(aid, a["name"]), "plataforma": plataforma,
                    "gasto_7d": round(a["s7"], 2), "leads_7d": a["l7"], "gasto_ant": round(a["sp"], 2), "leads_ant": a["lp"],
                    "ritmo_dia": round(ritmo, 2), "saldo": None if saldo is None else round(saldo, 2), "dias_verba": dias,
                    "serie": [{"d": x, "g": round(a["by"][x][0], 2), "l": a["by"][x][1]} for x in days]})
    return out


# ---------- Produtos (painéis por produto: Lopes ABC e Lopes LIL) ----------
def fetch_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": "luziac-ops-torre", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read().decode("utf-8", "replace")


def js_const(src, name):
    """Lê `const NOME = [...]` ou `{...}` do JavaScript do painel e devolve como dado (via node)."""
    m = re.search(r"const\s+%s\s*=\s*([\[{])" % name, src)
    if not m:
        return None
    i, depth, quote = m.start(1), 0, None
    j = i
    while j < len(src):
        ch = src[j]
        if quote:
            if ch == "\\":
                j += 2; continue
            if ch == quote:
                quote = None
        elif ch in "'\"`":
            quote = ch
        elif src.startswith("//", j):
            j = src.find("\n", j); j = len(src) if j < 0 else j; continue
        elif src.startswith("/*", j):
            j = src.find("*/", j) + 2; continue
        elif ch in "[{":
            depth += 1
        elif ch in "]}":
            depth -= 1
            if depth == 0:
                break
        j += 1
    lit = src[i:j + 1]
    code = "const v=(" + lit + ");process.stdout.write(JSON.stringify(v))"
    p = subprocess.run(["node", "-e", code], capture_output=True, text=True, timeout=30)
    if p.returncode:
        raise RuntimeError(f"{name}: {p.stderr[:200]}")
    return json.loads(p.stdout)


def normkey(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def verba_curta(dias, valido, today):
    """A verba acaba antes da data "Válida até" do painel? (acabar junto com a renovação é o plano, não alerta)."""
    if dias is None:
        return False
    if not valido or valido < today.isoformat():
        return True  # sem data ou data vencida: vale só o fôlego
    fim = today + timedelta(days=math.floor(max(dias, 0)))
    return fim.isoformat() < valido


def product_health(cliente, s7, l7, sp, lp, dias, curta=True):
    if s7 == 0:
        return "parada"
    lvl = 0  # 0 ok, 1 atenção, 2 urgente
    if dias is not None and curta:
        lvl = 2 if dias < VERBA_URGENTE_DIAS else (1 if dias < VERBA_ATENCAO_DIAS else 0)
    cpl7 = s7 / l7 if l7 else None
    cplp = sp / lp if lp else None
    meta = CPL_META.get(cliente)
    if meta and cpl7 and cpl7 > meta:
        lvl = max(lvl, 2 if cpl7 > meta * 1.3 else 1)
    if cpl7 and cplp and l7 >= CPL_MIN_LEADS and lp >= CPL_MIN_LEADS and cpl7 >= cplp * (1 + CPL_PIOROU):
        lvl = max(lvl, 2 if cpl7 / cplp - 1 >= 0.6 else 1)
    return ["ok", "atencao", "urgente"][lvl]


def dash_products(dash, today, d):
    """Produtos de um painel, com as mesmas regras de verba dele (aba Verbas e Black November)."""
    cliente, site = dash["cliente"], dash["site"]
    stamp = int(datetime.now().timestamp())
    html = fetch_text(f"{site}/index.html?t={stamp}")
    metrics = json.loads(fetch_text(f"{site}/metrics.json?t={stamp}"))
    PRODUCTS = js_const(html, "PRODUCTS") or []
    VALID = js_const(html, "VERBA_VALID_UNTIL") or {}
    BNP = js_const(html, "BN_PRODUCTS") or []
    if not PRODUCTS:
        raise RuntimeError(f"{site}: lista de produtos não encontrada")
    camps = metrics.get("campaigns") or {}
    bn = metrics.get("blackNovember") or {}
    regular = {c for p in PRODUCTS for c in [p["campaign"]] + (p.get("alsoCampaigns") or [])}

    def bn_product(c):
        k = normkey(c)
        return next((p for p in BNP if any(x in k for x in p.get("keys", []))), None)

    def is_bn_campaign(c):
        if c in regular:
            return False
        if re.search("black", c, re.I) or re.search(r"(^|[-_\s])BN([-_\s]|$)", c):
            return True
        p = bn_product(c)
        return bool(p and p.get("exclusive"))

    bn_rows = []
    if BNP and bn:
        for c, doc in camps.items():
            if is_bn_campaign(c):
                bn_rows += [{"d": r["d"], "c": c, "spend": r.get("spend") or 0, "leads": r.get("leads") or 0}
                            for r in doc.get("daily") or [] if bn["from"] <= r["d"] <= bn["to"]]
        bn_rows += [r for r in bn.get("rows") or [] if not is_bn_campaign(r.get("c", "")) and re.search("black", r.get("a") or "", re.I)]

    days = [d(i) for i in range(14, 0, -1)]
    last7, prev7 = set(days[7:]), set(days[:7])

    def row(pid, label, grupo, verba, investido, by, valido):
        for x in days:
            by[x] = [max(round(by[x][0], 2), 0.0), max(by[x][1], 0)]
        s7 = round(sum(by[x][0] for x in last7), 2); l7 = sum(by[x][1] for x in last7)
        sp = round(sum(by[x][0] for x in prev7), 2); lp = sum(by[x][1] for x in prev7)
        if s7 == 0 and sp == 0:
            return None  # produto sem investimento nos últimos 14 dias
        saldo = verba - investido
        ritmo = s7 / 7
        dias = (0.0 if saldo <= 0 else round(saldo / ritmo, 2)) if ritmo > 0 else None
        return {"id": f"produto:{cliente}:{pid}", "cliente": cliente, "conta": label, "plataforma": "produto",
                "grupo": grupo, "verba": round(verba, 2), "valido_ate": valido,
                "gasto_7d": round(s7, 2), "leads_7d": l7, "gasto_ant": round(sp, 2), "leads_ant": lp,
                "ritmo_dia": round(ritmo, 2), "saldo": round(saldo, 2), "dias_verba": dias,
                "saude": product_health(cliente, s7, l7, sp, lp, dias, verba_curta(dias, valido, today)),
                "serie": [{"d": x, "g": round(by[x][0], 2), "l": by[x][1]} for x in days]}

    out = []
    for p in PRODUCTS:
        if p.get("semVerba"):
            continue
        cs = set([p["campaign"]] + (p.get("alsoCampaigns") or []))
        by = defaultdict(lambda: [0.0, 0.0]); total = 0.0
        for c in cs:
            for r in (camps.get(c) or {}).get("daily") or []:
                by[r["d"]][0] += r.get("spend") or 0; by[r["d"]][1] += r.get("leads") or 0
                total += r.get("spend") or 0
        for r in bn_rows:  # Black November não entra na verba regular do produto
            if r["c"] in cs:
                by[r["d"]][0] -= r["spend"]; by[r["d"]][1] -= r["leads"]; total -= r["spend"]
        x = row(p["slug"], p["label"], None, float(p.get("seedTotal") or 0), total, by, VALID.get(p["slug"]))
        if x:
            out.append(x)
    if bn and today.isoformat() <= bn.get("to", ""):
        for p in BNP:
            by = defaultdict(lambda: [0.0, 0.0]); total = 0.0
            for r in bn_rows:
                if bn_product(r["c"]) is p:
                    by[r["d"]][0] += r["spend"]; by[r["d"]][1] += r["leads"]; total += r["spend"]
            x = row("bn-" + normkey(p["label"]), p["label"], "Black November", float(p.get("budget") or 0), total, by, bn["to"])
            if x:
                out.append(x)
    return out


def product_alerts(rows, today):
    out = []
    for c in rows:
        dias = c["dias_verba"]
        if dias is None or c["gasto_7d"] == 0 or dias >= VERBA_ATENCAO_DIAS or not verba_curta(dias, c.get("valido_ate"), today):
            continue
        nome = c["conta"] + (" (Black November)" if c.get("grupo") else "")
        quando = "acabou" if c["saldo"] <= 0 else f"acaba {dias_txt(dias)}"
        v = c.get("valido_ate")
        fim_txt = "do fim da promoção" if c.get("grupo") else "da renovação"
        validade = (f" A verba vale até {v[8:10]}/{v[5:7]}, então acaba antes {fim_txt}." if v and v >= today.isoformat()
                    else f" A data \"Válida até\" do painel ({v[8:10]}/{v[5:7]}) já passou: atualize a verba no painel." if v else "")
        out.append({"cliente": c["cliente"], "conta": nome, "plataforma": "produto",
                    "id": f"verba_produto:{c['cliente']}:{c['id'].split(':')[2]}", "tipo": "verba",
                    "nivel": "urgente" if dias < VERBA_URGENTE_DIAS else "atencao",
                    "titulo": f"Verba do {nome} {quando}",
                    "detalhe": f"Saldo de {brl(max(c['saldo'], 0))} de {brl(c['verba'])} (verba do painel), no ritmo de {brl(c['ritmo_dia'])}/dia.{validade}",
                    "numeros": {"dias": math.floor(max(dias, 0)), "saldo": c["saldo"], "ritmo": c["ritmo_dia"]}})
    return out


def main():
    wkey, skey = os.environ.get("WINDSOR_API_KEY"), os.environ.get("SUPABASE_SERVICE_KEY")
    if not wkey or not skey:
        print("ERRO: faltam os secrets WINDSOR_API_KEY e/ou SUPABASE_SERVICE_KEY", file=sys.stderr)
        sys.exit(1)
    today = datetime.now(TZ).date()
    d = lambda i: (today - timedelta(days=i)).isoformat()

    alerts, ok_platforms, errors, n_accounts, contas = [], set(), [], 0, []
    try:
        rows = windsor(wkey, "facebook", ["date", "account_id", "account_name", "campaign", "adset_name", "spend", LEAD_FIELD], d(14), d(1))
        acc_rows = windsor(wkey, "facebook", ["account_id", "account_name", "spend_cap", "amount_spent", "account_balance"], d(0), d(0))
        accounts = {str(r.get("account_id") or r.get("account_name")): {"cap": n(r.get("spend_cap")) / 100, "spent": n(r.get("amount_spent")) / 100, "balance": n(r.get("account_balance")) / 100} for r in acc_rows}
        if rows:
            alerts += meta_alerts(rows, accounts, d)
            contas += account_rows(rows, d, "meta", LEAD_FIELD, accounts)
            ok_platforms.add("meta")
            n_accounts += len({str(r.get("account_id") or r.get("account_name")) for r in rows})
        print(f"Meta: {len(rows)} linhas, {len(accounts)} contas com limite")
    except Exception as e:
        errors.append(str(e)); print("ERRO Meta:", e, file=sys.stderr)
    try:
        g = windsor(wkey, "google_ads", ["date", "account_id", "account_name", "campaign", "spend", "conversions"], d(14), d(1))
        if g:
            alerts += google_alerts(g, d)
            contas += account_rows(g, d, "google", "conversions")
            ok_platforms.add("google")
            n_accounts += len({str(r.get("account_id") or r.get("account_name")) for r in g})
        print(f"Google: {len(g)} linhas")
    except Exception as e:
        errors.append(str(e)); print("ERRO Google:", e, file=sys.stderr)

    produtos, prod_ok = [], True
    for dash in DASHES:
        try:
            rows_p = dash_products(dash, today, d)
            produtos += rows_p
            print(f"Painel {dash['cliente']}: {len(rows_p)} produtos")
        except Exception as e:
            prod_ok = False
            errors.append(f"painel {dash['cliente']}: {e}"[:200]); print("ERRO painel", dash["cliente"], e, file=sys.stderr)
    alerts += product_alerts(produtos, today)
    if prod_ok:
        ok_platforms.add("produto")

    uniq = {}
    for a in alerts:
        if a["id"] not in uniq or (a["nivel"] == "urgente" and uniq[a["id"]]["nivel"] != "urgente"):
            uniq[a["id"]] = a
    alerts = list(uniq.values())
    now = datetime.now(timezone.utc).isoformat()
    existing = {a["id"]: a for a in (sb(skey, "GET", "alertas?select=id,ativo,plataforma") or [])}
    fresh, cont = [], []
    for a in alerts:
        row = {"id": a["id"], "cliente": a["cliente"], "conta": a["conta"], "plataforma": a["plataforma"], "tipo": a["tipo"],
               "nivel": a["nivel"], "titulo": a["titulo"], "detalhe": a["detalhe"], "numeros": a["numeros"],
               "ativo": True, "atualizado_em": now, "resolvido_em": None}
        if a["id"] in existing and existing[a["id"]]["ativo"]:
            cont.append(row)
        else:  # novo ou voltou: aparece de novo para todos
            fresh.append({**row, "criado_em": now, "visto_por": None, "visto_em": None})
    for batch in (fresh, cont):
        if batch:
            sb(skey, "POST", "alertas?on_conflict=id", batch, "resolution=merge-duplicates,return=minimal")
    # o que deixou de acontecer é resolvido (só nas plataformas que responderam, para não sumir por falha)
    current = {a["id"] for a in alerts}
    gone = [i for i, a in existing.items() if a["ativo"] and i not in current and a.get("plataforma") in ok_platforms]
    for i in range(0, len(gone), 50):
        ids = ",".join(f'"{x}"' for x in gone[i:i + 50])
        sb(skey, "PATCH", f"alertas?id=in.({urllib.parse.quote(ids)})", {"ativo": False, "resolvido_em": now}, "return=minimal")
    # números por conta (gráficos). Saúde = pior alerta ativo da conta; sem gasto nos últimos 7 dias = parada.
    try:
        nivel = {}
        for a in alerts:
            key = f"{a['plataforma']}:{a['id'].split(':')[1]}"
            if nivel.get(key) != "urgente":
                nivel[key] = "urgente" if a["nivel"] == "urgente" else "atencao"
        for c in contas:
            c["saude"] = "parada" if c["gasto_7d"] == 0 else nivel.get(c["id"], "ok")
            c["atualizado_em"] = now
            c.pop("aid", None)
        if contas:
            sb(skey, "POST", "torre_contas?on_conflict=id", contas, "resolution=merge-duplicates,return=minimal")
        for c in produtos:
            c["atualizado_em"] = now
        if produtos:
            try:
                sb(skey, "POST", "torre_contas?on_conflict=id", produtos, "resolution=merge-duplicates,return=minimal")
            except RuntimeError as e:
                if "PGRST204" not in str(e):
                    raise
                # SQL 07 ainda não rodou: grava sem verba/validade/grupo
                errors.append("rode o 07-produtos-na-torre.sql no Supabase")
                sb(skey, "POST", "torre_contas?on_conflict=id",
                   [{k: v for k, v in c.items() if k not in ("grupo", "verba", "valido_ate")} for c in produtos],
                   "resolution=merge-duplicates,return=minimal")
        for plat in ok_platforms:
            keep = ",".join(f'"{c["id"]}"' for c in contas + produtos if c["plataforma"] == plat) or '""'
            sb(skey, "DELETE", f"torre_contas?plataforma=eq.{plat}&id=not.in.({urllib.parse.quote(keep)})", None, "return=minimal")
        print(f"{len(contas)} contas e {len(produtos)} produtos nos gráficos")
    except Exception as e:  # tabela ainda não criada (SQL 06) não pode derrubar os alertas
        errors.append(f"gráficos: {e}"[:200]); print("ERRO gráficos:", e, file=sys.stderr)
    sb(skey, "PATCH", "torre_status?id=eq.1", {"ultima_execucao": now, "contas": n_accounts, "erro": "; ".join(errors)[:500] or None}, "return=minimal")
    print(f"{len(alerts)} alertas ativos ({len(fresh)} novos), {len(gone)} resolvidos")
    if not ok_platforms:
        sys.exit(1)


if __name__ == "__main__":
    main()
