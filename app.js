/* LUZIAC Ops — tarefas da equipe com checklist por etapa (GitHub Pages + Supabase) */

/* ===== Configuração ===== */
const TEAM = [
  {n:"Carol",     role:"Coordenadora de Operações"},
  {n:"João",      role:"Filmmaker"},
  {n:"Jéssica",   role:"Designer"},
  {n:"Franklin",  role:"Desenvolvedor"},
  {n:"Pedro",     role:"CS e Gestor de Tráfego"},
  {n:"Guilherme", role:"Comercial"},
  {n:"Luiza",     role:"Redatora e Social Media"}];
const COLS = [
  ["fazer","A fazer","var(--muted)"],
  ["andamento","Em andamento","var(--pink)"],
  ["aguardando","Aguardando cliente","var(--warn)"],
  ["feito","Concluído","var(--good)"]];

/* ===== Estado e utilitários ===== */
const S = {sb:null, me:null, email:"", clients:[], tasks:[], templates:[], alerts:[], torre:null, showSeen:false, torreTab:(()=>{try{return localStorage.getItem("ops.torreTab")||"geral"}catch(_){return "geral"}})(), fClient:"", fWho:"", q:"", route:{tab:"quadro"},
  editTask:null, editItems:[], editTpl:null, tplItems:[]};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const slug = s => String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const initials = n => n ? String(n).normalize("NFD").replace(/[̀-ͯ]/g,"").slice(0,2).toUpperCase() : "–";
const todayISO = () => {const d=new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const uid = () => Math.random().toString(36).slice(2,10);
const clientName = id => S.clients.find(c=>c.id===id)?.name || "Interno LUZIAC";
const person = n => TEAM.find(p=>p.n===n);
const ddmm = iso => { if(!iso) return ""; const [,m,d]=iso.split("-"); return `${d}/${m}` };
/* dias úteis (segunda a sexta): addBiz("2026-11-30",-5) = 5 dias úteis antes */
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const addBiz = (iso,n) => { if(!iso) return ""; const d=new Date(iso+"T12:00:00"); let k=Math.abs(Math.round(Number(n)||0)); const s=n<0?-1:1;
  while(k>0){ d.setDate(d.getDate()+s); const w=d.getDay(); if(w!==0&&w!==6) k-- } return isoOf(d) };
const addDays = (iso,n) => { const d=new Date(iso+"T12:00:00"); d.setDate(d.getDate()+n); return isoOf(d) };
const dTag = d => d==null||d==="" ? "" : Number(d)===0 ? "D0" : Number(d)<0 ? `D${d}` : `D+${d}`;
const tplByName = n => S.templates.find(t=>t.nome===n);
const normTxt = s => String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
const hasLink = (links,label) => (links||[]).some(l=>l.url && (normTxt(l.rotulo).includes(normTxt(label)) || (normTxt(label)==="drive" && /drive\.google\.com/.test(l.url))));
const lastDate = list => list.map(i=>i.prazo).filter(Boolean).sort().pop() || "";
const av = (n,cls="") => `<span class="av ${cls} ${n?"":"none"}" title="${esc(n||"Sem responsável")}">${initials(n)}</span>`;

/* checklist: a tarefa fica com quem tem a próxima etapa pendente */
const items = t => Array.isArray(t.checklist) ? t.checklist : [];
const nextItem = t => items(t).find(i => !i.feito) || null;
const holder = t => t.status==="feito" ? null : (nextItem(t)?.resp || t.responsavel || null);
const progress = t => { const it=items(t); return {done:it.filter(i=>i.feito).length, total:it.length} };
const dueOf = t => nextItem(t)?.prazo || t.prazo || "";
/* aprovação com o cliente: os dias de espera não contam como atraso de ninguém */
const waitingClient = t => t.status==="aguardando" || !!nextItem(t)?.cliente;
const isLate = t => t.status!=="feito" && !waitingClient(t) && !!dueOf(t) && dueOf(t) < todayISO();
const isToday = t => t.status!=="feito" && !waitingClient(t) && dueOf(t) === todayISO();
/* tudo que envolve a pessoa e ainda está aberto: responsável da tarefa ou dono de alguma etapa pendente */
const involves = (t,n) => t.status!=="feito" && (t.responsavel===n || items(t).some(i=>!i.feito && i.resp===n));

const fromRow = r => ({id:r.id, titulo:r.titulo, responsavel:r.responsavel||"", cliente:r.cliente||"", status:r.status||"fazer",
  prazo:r.prazo||"", notas:r.notas||"", checklist:Array.isArray(r.checklist)?r.checklist:[], criadoEm:r.criado_em,
  concluidoEm:r.concluido_em||"", atualizadoEm:r.atualizado_em||r.criado_em,
  links:Array.isArray(r.links)?r.links:[], meta:r.meta&&typeof r.meta==="object"?r.meta:{}});

/* ===== Modo claro/escuro (igual aos painéis) ===== */
(function(){ const root=document.documentElement, btn=$("mode-switch");
  const apply=m=>{ if(m==="light") root.dataset.mode="light"; else delete root.dataset.mode; btn.setAttribute("aria-checked",m==="light"); btn.setAttribute("aria-label",m==="light"?"Modo escuro":"Modo claro") };
  let saved=null; try{ saved=localStorage.getItem("dash-mode") }catch(e){}
  apply(saved==="light"?"light":"dark");
  btn.addEventListener("click",()=>{ const m=root.dataset.mode==="light"?"dark":"light"; apply(m); try{ localStorage.setItem("dash-mode",m) }catch(e){} });
})();

/* ===== Rotas: #quadro, #clientes, #cliente-<id>, #equipe, #pessoa-<nome>, #modelos ===== */
function parseRoute(){
  const h=(location.hash||"#quadro").slice(1);
  if(h.startsWith("cliente-")) return {tab:"clientes", client:h.slice(8)};
  if(h.startsWith("pessoa-")) return {tab:"equipe", person:TEAM.find(p=>slug(p.n)===h.slice(7))?.n};
  if(["quadro","clientes","equipe","modelos","torre"].includes(h)) return {tab:h};
  return {tab:"quadro"};
}
window.addEventListener("hashchange",()=>{ S.route=parseRoute(); render(); window.scrollTo({top:0}) });
/* logo "Ops." volta para o início, mesmo quando já está no Quadro (limpa filtros e sobe a página) */
document.querySelector(".brand").addEventListener("click",()=>{ if((location.hash||"#quadro")==="#quadro"){ S.fClient=""; S.fWho=""; S.q=""; S.route=parseRoute(); render(); window.scrollTo({top:0,behavior:"smooth"}) } });

/* ===== Render ===== */
function render(){
  document.querySelectorAll("[data-tab]").forEach(a=>a.classList.toggle("active",a.dataset.tab===S.route.tab));
  document.querySelectorAll("[data-tab]").forEach(a=>{ if(!a.dataset.ic){ a.dataset.ic=1; a.insertAdjacentHTML("afterbegin",ic({quadro:"board",clientes:"building",equipe:"users",modelos:"copy",torre:"radar"}[a.dataset.tab])) } });
  const home=S.route.tab==="quadro";
  document.querySelector(".hero").hidden=!home;
  renderHello(); renderForYou(); renderTorreBadge(); renderBell();
  const r=S.route;
  $("view").innerHTML = r.tab==="clientes" ? (r.client?viewClient(r.client):viewClients())
    : r.tab==="equipe" ? (r.person?viewPerson(r.person):viewTeam())
    : r.tab==="modelos" ? viewTemplates() : r.tab==="torre" ? viewTorre() : viewBoard();
  bindView();
}

function renderHello(){
  const first=S.me||"";
  const mine=S.tasks.filter(t=>holder(t)===S.me && t.status!=="aguardando").length;
  $("hello").innerHTML = S.me
    ? `Olá, ${esc(first)}<span class="grad">.</span> <span class="soft">${mine?`${mine} ${mine===1?"tarefa espera":"tarefas esperam"} por você.`:"Nada esperando por você."}</span>`
    : `Olá<span class="grad">.</span>`;
  $("meAv").textContent=initials(S.me); $("meName").textContent=S.me||"";
}

/* avisos "Para você" */
function renderForYou(){
  if(!S.me){ $("foryou").innerHTML=""; return }
  let lastSeen=""; try{ lastSeen=localStorage.getItem("ops-seen-"+slug(S.me))||"" }catch(_){}
  const out=[], seen=new Set();
  const push=(t,kind,k,s)=>{ if(seen.has(t.id)) return; seen.add(t.id); out.push({t,kind,k,s}) };
  const mineOpen=S.tasks.filter(t=>involves(t,S.me));
  mineOpen.filter(t=>holder(t)===S.me && isLate(t)).forEach(t=>push(t,"late","Atrasada",`${nextItem(t)?.texto||"Tarefa"} · era ${ddmm(dueOf(t))}`));
  mineOpen.filter(t=>holder(t)===S.me && isToday(t)).forEach(t=>push(t,"today","Vence hoje",nextItem(t)?.texto||"Entrega hoje"));
  mineOpen.filter(t=>holder(t)===S.me && t.status!=="aguardando" && lastSeen && t.atualizadoEm>lastSeen)
    .forEach(t=>push(t,"new","Chegou para você",`${nextItem(t)?.texto||"Tarefa"}${prevStep(t)?` · depois de ${prevStep(t)}`:""}`));
  mineOpen.filter(t=>holder(t)===S.me && t.status!=="aguardando")
    .sort((a,b)=>(dueOf(a)||"9999").localeCompare(dueOf(b)||"9999"))
    .forEach(t=>push(t,"","Esperando você",`${nextItem(t)?.texto||"Tarefa"}${dueOf(t)?` · até ${ddmm(dueOf(t))}`:""}`));
  $("foryou").innerHTML = out.length
    ? out.slice(0,8).map(o=>`<button type="button" class="fy ${o.kind}" data-task="${esc(o.t.id)}"><span class="k">${o.k}</span><span class="t">${esc(o.t.titulo)}</span><span class="s">${esc(clientName(o.t.cliente))} · ${esc(o.s)}</span></button>`).join("")
    : `<div class="fy-empty">Tudo em dia por aqui.</div>`;
}
const prevStep = t => { const it=items(t), i=it.findIndex(x=>!x.feito); const p=i>0?it[i-1]:null; return p&&p.resp?`${p.resp}`:"" };
function markSeen(){ if(!S.me) return; try{ localStorage.setItem("ops-seen-"+slug(S.me), new Date().toISOString()) }catch(_){} }

/* cartão de tarefa */
function tcard(t, drag=true){
  const p=progress(t), h=holder(t), n=nextItem(t), due=dueOf(t);
  const dueCls=isLate(t)?"late":isToday(t)?"today":"";
  return `<div class="tcard" draggable="${drag}" data-task="${esc(t.id)}" tabindex="0" role="button" aria-label="Abrir ${esc(t.titulo)}">
    <span class="ct">${esc(clientName(t.cliente))}</span>
    <span class="tt">${esc(t.titulo)}</span>
    ${p.total?`<span class="prog"><span class="bar"><i style="width:${p.done/p.total*100}%"></i></span>${p.done}/${p.total}</span>`:""}
    ${t.status==="feito"?`<span class="tmeta"><span class="chip done">Concluída${t.concluidoEm?` · ${ddmm(t.concluidoEm.slice(0,10))}`:""}</span></span>`
      :`<span class="with">${av(h,"sm")}<span>${h?`Com <b>${esc(h)}</b>`:"Sem responsável"}${n?` · ${esc(n.texto)}`:""}</span></span>`}
    ${t.status!=="feito"?(()=>{ const chips=[
        t.status==="aguardando"?`<span class="chip wait">Aguardando cliente</span>`:"",
        n&&!n.resp?`<span class="chip wait">Etapa sem dono</span>`:"",
        n&&n.rodada>1?`<span class="chip">Rodada ${n.rodada}</span>`:"",
        due?`<span class="due ${dueCls}">${dueCls==="late"?"Atrasada · ":dueCls==="today"?"Hoje · ":"até "}${ddmm(due)}</span>`:""].join("");
      return chips?`<span class="tmeta">${chips}</span>`:"" })():""}
    ${(()=>{ const n=(S.comments||[]).filter(c=>c.task_id===t.id).length; return n?`<span class="relchip">${ic("chat")} ${n} ${n===1?"comentário":"comentários"}</span>`:"" })()}${t.meta?.origem?`<span class="relchip">${ic("link")} da gravação</span>`:""}${(t.meta?.filhas||[]).length?`<span class="relchip">${ic("link")} ${t.meta.filhas.length} ${t.meta.filhas.length===1?"edição":"edições"}</span>`:""}
  </div>`;
}

function filtered(){
  const q=S.q.trim().toLowerCase();
  return S.tasks.filter(t=>(!S.fClient||t.cliente===S.fClient)&&(!S.fWho||involves(t,S.fWho)||(t.status==="feito"&&t.responsavel===S.fWho))&&
    (!q||t.titulo.toLowerCase().includes(q)||clientName(t.cliente).toLowerCase().includes(q)||items(t).some(i=>(i.texto||"").toLowerCase().includes(q))));
}
const sortOpen=(a,b)=>Number(isLate(b))-Number(isLate(a))||(dueOf(a)||"9999").localeCompare(dueOf(b)||"9999");

function boardHTML(list, addPreset={}){
  return `<div class="board-scroll"><div class="board">${COLS.map(([k,l,c])=>{
    let col=list.filter(t=>t.status===k);
    const total=col.length;
    col = k==="feito" ? col.sort((a,b)=>(b.concluidoEm||"").localeCompare(a.concluidoEm||"")).slice(0,25) : col.sort(sortOpen);
    return `<div class="col" data-col="${k}"><div class="col-h"><span><i style="background:${c}"></i>${l}</span><b>${total}</b></div>
      ${col.map(t=>tcard(t)).join("")||'<div class="empty">Nada aqui.</div>'}
      ${k!=="feito"?`<button type="button" class="add" data-add='${esc(JSON.stringify({...addPreset,status:k}))}'>+ adicionar</button>`:""}</div>`;
  }).join("")}</div></div>`;
}

const activeClients = () => S.clients.filter(c=>!c.arquivado);
function clientOptions(sel, withAll){
  const o=S.clients.filter(c=>!c.arquivado||c.id===sel).sort((a,b)=>a.name.localeCompare(b.name,"pt")).map(c=>`<option value="${esc(c.id)}" ${c.id===sel?"selected":""}>${esc(c.name)}</option>`).join("");
  return (withAll?`<option value="">Todos os clientes</option>`:`<option value="">Interno LUZIAC</option>`)+o;
}
const teamOptions=(sel,empty="Sem responsável")=>`<option value="">${empty}</option>`+TEAM.map(p=>`<option ${p.n===sel?"selected":""}>${p.n}</option>`).join("");

function viewBoard(){
  return `<div class="filters">
      <input class="search" id="q" type="search" placeholder="Buscar tarefa ou etapa…" value="${esc(S.q)}" aria-label="Buscar">
      <select class="pill-select" id="fClient" aria-label="Cliente">${clientOptions(S.fClient,true)}</select>
      <select class="pill-select" id="fWho" aria-label="Pessoa">${teamOptions(S.fWho,"Toda a equipe")}</select>
      ${S.fClient||S.fWho||S.q?`<button class="chipx" id="clear" type="button">Limpar filtros ✕</button>`:""}
    </div>${boardHTML(filtered())}`;
}

/* ícones (traço fino, herdam a cor do texto) */
const ICON={
  list:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert:'<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  hourglass:'<path d="M6 2h12M6 22h12M7 2c0 5 10 6 10 10S7 17 7 22M17 2c0 5-10 6-10 10s10 5 10 10"/>',
  radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
  arrow:'<path d="M9 6l6 6-6 6"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  board:'<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  building:'<path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 9h5a1 1 0 0 1 1 1v11M3 21h18M8 8h2M8 12h2M8 16h2"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  chat:'<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.8A8 8 0 1 1 21 12z"/>',
  bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'};
const ic=(k,cls="")=>`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

function clientStats(id){
  const open=S.tasks.filter(t=>t.cliente===id&&t.status!=="feito");
  const al=S.alerts.filter(a=>a.ativo&&a.cliente===id&&!a.visto_por);
  return {open, late:open.filter(isLate).length, wait:open.filter(t=>t.status==="aguardando").length,
    doing:open.filter(t=>t.status==="andamento").length, alerts:al.length, urgent:al.some(a=>a.nivel==="urgente"),
    next:open.map(dueOf).filter(Boolean).sort()[0]||"", holders:[...new Set(open.map(holder).filter(Boolean))]};
}
const monoTxt=name=>{ const w=String(name).normalize("NFD").replace(/[\u0300-\u036f]/g,"").split(/\s+/).filter(Boolean);
  return (w.length>1?w[0][0]+w[1][0]:w[0].slice(0,2)).toUpperCase() };
const mono=name=>`<span class="mono">${esc(monoTxt(name))}</span>`;
function viewClients(){
  const q=(S.cq||"").trim().toLowerCase();
  const all=activeClients().sort((a,b)=>a.name.localeCompare(b.name,"pt")).filter(c=>!q||c.name.toLowerCase().includes(q));
  const arq=S.clients.filter(c=>c.arquivado).sort((a,b)=>a.name.localeCompare(b.name,"pt"));
  const rows=all.map(c=>({c,st:clientStats(c.id)}));
  const active=rows.filter(r=>r.st.open.length||r.st.alerts)
    .sort((a,b)=>(b.st.urgent-a.st.urgent)||(b.st.late-a.st.late)||(b.st.alerts-a.st.alerts)||(b.st.open.length-a.st.open.length));
  const quiet=rows.filter(r=>!r.st.open.length&&!r.st.alerts);
  const pill=(k,n,label,cls="")=>n?`<span class="kp ${cls}">${ic(k)}<b>${n}</b> ${label}</span>`:"";
  const cards=active.map(({c,st})=>`<a class="ccard ${st.urgent||st.late?"hot":""}" href="#cliente-${esc(c.id)}">
      <span class="cc-top">${mono(c.name)}<span class="cc-name">${esc(c.name)}</span>${ic("arrow","go")}</span>
      <span class="kps">${pill("list",st.open.length,st.open.length===1?"aberta":"abertas")}${pill("hourglass",st.wait,"com cliente","warn")}${pill("alert",st.late,st.late===1?"atrasada":"atrasadas","bad")}${pill("radar",st.alerts,st.alerts===1?"alerta":"alertas",st.urgent?"bad":"warn")}</span>
      <span class="cc-foot"><span class="avs">${st.holders.slice(0,5).map(n=>av(n,"sm")).join("")}</span>${st.next?`<span class="muted">${ic("clock")} próxima entrega ${ddmm(st.next)}</span>`:""}</span></a>`).join("");
  return `<div class="sec-h"><div><h2 class="sec-title">Clientes</h2><p class="muted" style="margin:4px 0 0">${active.length} com movimento · ${quiet.length} sem tarefas abertas</p></div>
      <div class="sec-actions"><label class="search-ic">${ic("search")}<input class="search" id="cq" type="search" placeholder="Buscar cliente" value="${esc(S.cq||"")}" aria-label="Buscar cliente"></label>
      <button class="btn" id="newClient" type="button">${ic("plus")} Cliente</button></div></div>
    ${cards?`<div class="cgrid">${cards}</div>`:""}
    ${quiet.length?`<div class="quiet"><span class="label">Sem tarefas abertas</span><div class="qlist">${quiet.map(({c})=>`<a class="qchip" href="#cliente-${esc(c.id)}">${mono(c.name)}${esc(c.name)}</a>`).join("")}</div></div>`:""}
    ${!all.length?`<p class="muted">Nenhum cliente encontrado.</p>`:""}
    ${arq.length?`<div class="quiet" style="margin-top:22px"><span class="label">Arquivados · saíram da LUZIAC</span><div class="qlist">${arq.map(c=>`<a class="qchip arq" href="#cliente-${esc(c.id)}">${mono(c.name)}${esc(c.name)}</a>`).join("")}</div></div>`:""}`;
}

function viewClient(id){
  const c=S.clients.find(x=>x.id===id);
  if(!c) return `<a class="link-btn back" href="#clientes">← Clientes</a><p class="muted">Cliente não encontrado.</p>`;
  const list=S.tasks.filter(t=>t.cliente===id);
  const al=S.alerts.filter(a=>a.ativo&&a.cliente===id&&!a.visto_por);
  const contas=(S.contas||[]).filter(x=>x.cliente===id && x.plataforma!=="produto");
  const temProd=(S.contas||[]).some(x=>x.cliente===id && x.plataforma==="produto");
  return `<a class="link-btn back" href="#clientes">← Clientes</a>
    ${c.arquivado?`<div class="banner arq-banner">${ic("copy")} <span><b>Cliente arquivado.</b> Não aparece nas listas nem ao criar tarefas. As tarefas antigas continuam aqui.</span><button class="btn" type="button" id="cliReativar">Reativar cliente</button></div>`:""}
    <div class="page-head"><div class="who">${mono(c.name).replace('class="mono"','class="mono lg"')}<div><span class="label">Cliente</span><h2 class="sec-title" style="font-size:32px">${esc(c.name)}</h2></div></div>
    <div class="sec-actions">${c.arquivado?"":`<button class="btn ghost danger-soft" type="button" id="cliRemover">Remover cliente</button>`}
    <button class="btn primary" type="button" data-add='${esc(JSON.stringify({cliente:id}))}'>+ tarefa para ${esc(c.name)}</button></div></div>
    <div class="confirm" id="cliConfirm" hidden><span><b>Remover ${esc(c.name)}?</b> Ele sai das listas e dos seletores. As tarefas antigas continuam com o nome dele, e dá para reativar depois.</span>
      <button class="btn danger" type="button" id="cliRemoverSim">Remover</button><button class="btn ghost" type="button" id="cliRemoverNao">Cancelar</button></div>
    ${contas.length?`<div class="group"><div class="group-h"><span class="gname">${ic("radar")} Campanhas</span>${temProd?`<a class="gcount" href="#torre" data-ttab="${esc(id)}">ver verba e saúde por produto →</a>`:""}</div><div class="hgrid">${contas.map(healthCard).join("")}</div></div>`:""}
    ${al.length?`<div class="group"><div class="group-h"><span class="gname u">${ic("radar")} Torre de controle</span><span class="gcount">${al.length}</span></div><div class="alerts">${al.map(alertCard).join("")}</div></div>`:""}
    ${boardHTML(list,{cliente:id})}`;
}

function viewTeam(){
  const wk=Date.now()-7*864e5;
  return `<div class="sec-h"><h2 class="sec-title">Equipe</h2></div><div class="grid">${TEAM.map(p=>{
    const mine=S.tasks.filter(t=>involves(t,p.n));
    const waiting=S.tasks.filter(t=>holder(t)===p.n&&t.status!=="aguardando").length;
    const late=S.tasks.filter(t=>holder(t)===p.n&&isLate(t)).length;
    const done=S.tasks.reduce((s,t)=>s+items(t).filter(i=>i.feito&&i.resp===p.n&&i.feitoEm&&Date.parse(i.feitoEm)>=wk).length,0);
    return `<a class="gcard" href="#pessoa-${slug(p.n)}"><span class="who" style="display:flex;gap:10px;align-items:center">${av(p.n,"lg")}<span><span class="gn">${p.n}</span><br><span class="gs">${p.role}</span></span></span>
      <span class="nums"><div><b>${waiting}</b><small>com ela/ele</small></div><div class="${late?"bad":""}"><b>${late}</b><small>atrasadas</small></div><div><b>${mine.length}</b><small>envolvida(o)</small></div><div><b>${done}</b><small>etapas na semana</small></div></span></a>`;
  }).join("")}</div>`;
}

/* controle de uma etapa: checkbox, ou Aprovado / Pediu ajustes na aprovação do cliente */
function stepControl(t,i,isNext,compact){
  if(compact && isNext && !i.aprov) return `<label class="step-check next" data-stop><input type="checkbox" data-check="${esc(t.id)}|${esc(i.id)}">Concluir etapa</label>`;
  if(isNext && i.aprov) return `${compact?"":`<span class="step-check next" data-stop>${esc(i.texto)}${i.prazo?` <span class="when">até ${ddmm(i.prazo)}</span>`:""}</span>`}
    <span class="apv" data-stop><button type="button" class="btn ok" data-approve="${esc(t.id)}|${esc(i.id)}|1">Aprovado</button><button type="button" class="btn" data-approve="${esc(t.id)}|${esc(i.id)}|0">Pediu ajustes</button></span>`;
  return `<label class="step-check ${isNext?"next":"later"}" data-stop><input type="checkbox" data-check="${esc(t.id)}|${esc(i.id)}" ${isNext?"":"disabled"}>${esc(i.texto)}${i.prazo?` <span class="when">até ${ddmm(i.prazo)}</span>`:""}${isNext?"":` <span class="when">· depois</span>`}</label>`;
}
function weekSteps(n){
  const lim=addDays(todayISO(),7), out=[];
  S.tasks.filter(t=>t.status!=="feito").forEach(t=>{ const nx=nextItem(t);
    items(t).forEach(i=>{ if(i.resp===n && !i.feito && i.prazo && i.prazo<=lim) out.push({t,i,isNext:nx&&nx.id===i.id}) }) });
  return out.sort((a,b)=>a.i.prazo.localeCompare(b.i.prazo));
}
function viewPerson(n){
  const p=person(n);
  if(!p) return `<a class="link-btn back" href="#equipe">← Equipe</a><p class="muted">Pessoa não encontrada.</p>`;
  const mine=S.tasks.filter(t=>involves(t,n)).sort(sortOpen);
  const byClient={};
  mine.forEach(t=>{ (byClient[t.cliente||""]??=[]).push(t) });
  const groups=Object.keys(byClient).sort((a,b)=>clientName(a).localeCompare(clientName(b),"pt"));
  const rows=groups.map(cid=>`<div class="group"><div class="group-h"><span class="gname">${esc(clientName(cid))}</span><span class="gcount">${byClient[cid].length}</span></div><div class="rows">${
    byClient[cid].map(t=>{
      const h=holder(t), nx=nextItem(t);
      const steps=items(t).filter(i=>i.resp===n&&!i.feito);
      const stepsHTML=steps.map(i=>stepControl(t,i,nx&&nx.id===i.id)).join("") || `<span class="sub">Responsável pela tarefa</span>`;
      const due=dueOf(t), dc=isLate(t)?"late":isToday(t)?"today":"";
      return `<div class="trow" data-task="${esc(t.id)}"><div><div class="tt">${esc(t.titulo)}</div><div class="sub">${COLS.find(c=>c[0]===t.status)?.[1]||""} · ${progress(t).done}/${progress(t).total} etapas${due?` · <span class="due ${dc}">${ddmm(due)}</span>`:""}</div></div>
        <div class="mysteps">${stepsHTML}</div>
        <div class="with">${av(h,"sm")}<span>${h===n?"<b>Com você agora</b>":h?`Com ${esc(h)}`:"—"}</span></div></div>`;
    }).join("")}</div></div>`).join("");
  return `<a class="link-btn back" href="#equipe">← Equipe</a>
    <div class="page-head"><div class="who">${av(n,"lg")}<div><span class="label">${esc(p.role)}</span><h2 class="sec-title" style="font-size:32px">${esc(n)}</h2></div></div>
    <button class="btn primary" type="button" data-add='${esc(JSON.stringify({responsavel:n}))}'>+ tarefa para ${esc(n)}</button></div>
    ${(()=>{ const wk=weekSteps(n); if(!wk.length) return "";
      const t0=todayISO();
      return `<div class="group week"><div class="group-h"><span class="gname">${n===S.me?"Minhas etapas da semana":"Etapas da semana"}</span><span class="gcount">${wk.length}</span></div><div class="rows">${
        wk.map(({t,i,isNext})=>{ const h=holder(t), late=isNext&&!i.cliente&&i.prazo<t0, today=isNext&&!i.cliente&&i.prazo===t0;
          return `<div class="trow wrow" data-task="${esc(t.id)}"><div><div class="tt">${esc(i.texto)}</div><div class="sub">${esc(clientName(t.cliente))} · ${esc(t.titulo)}</div></div>
          <div class="mysteps">${isNext?stepControl(t,i,true,true):(()=>{ const nx=nextItem(t); return `<span class="sub">Antes: ${esc(nx?.texto||"etapa anterior")}${nx?.resp?` · ${esc(nx.resp===n?"você":nx.resp)}`:""}</span>` })()}</div>
          <div class="with"><span class="due ${late?"late":today?"today":""}">${late?"Atrasada · ":today?"Hoje · ":"até "}${ddmm(i.prazo)}</span></div></div>` }).join("")}</div></div>` })()}
    ${rows||`<p class="muted">Nada aberto com ${esc(n)} agora.</p>`}`;
}

function viewTemplates(){
  return `<div class="sec-h"><div><h2 class="sec-title">Modelos de tarefa</h2><p class="muted" style="margin:4px 0 0">Ao criar uma tarefa a partir de um modelo, o checklist já vem pronto.</p></div><button class="btn" id="newTpl" type="button">+ modelo</button></div>
    <div class="grid">${S.templates.map(t=>`<button type="button" class="gcard" data-tpl="${esc(t.id)}"><span class="gn">${esc(t.nome)}</span>
      <span class="gs">Prazos a partir de: ${esc(t.ancora||"Entrega")}</span>
      <ol class="tpl-steps">${(t.itens||[]).map(i=>`<li>${esc(i.texto)} <span>· ${esc(i.resp||"quem?")}${i.alt?` ou ${esc(i.alt)}`:""}${i.d!=null&&i.d!==""?` · <b class="nw">${dTag(i.d)}</b>`:""}${i.cliente?" · cliente":""}${i.gera?` · cria ${esc(i.gera)}`:""}</span></li>`).join("")}</ol></button>`).join("")||'<p class="muted">Nenhum modelo ainda.</p>'}</div>`;
}

/* ===== Torre de controle ===== */
const TIPOS={verba:"Verba",cpl_meta:"CPL x meta",cpl_piorou:"CPL piorou",sem_lead:"Sem leads",conta_parada:"Conta parada",conv_zerada:"Conversões zeradas"};
const ago=iso=>{ if(!iso) return "—"; const m=Math.round((Date.now()-Date.parse(iso))/6e4); return m<1?"agora":m<60?`há ${m} min`:m<1440?`há ${Math.round(m/60)} h`:`há ${Math.round(m/1440)} d` };
function renderTorreBadge(){ const b=$("torreBadge"); if(!b) return; const k=S.alerts.filter(a=>a.ativo&&!a.visto_por&&a.nivel==="urgente").length; b.hidden=!k; b.textContent=k }
function alertCard(a){
  const cname=a.cliente?clientName(a.cliente):(a.conta||"Conta sem cliente");
  return `<div class="alert ${a.nivel} ${a.visto_por?"seen":""}">
    <div class="al-top"><span class="ct">${esc(cname)}</span><span class="al-tags"><span class="chip">${a.plataforma==="google"?"Google Ads":a.plataforma==="produto"?"Meta · produto":"Meta"}</span><span class="chip">${esc(TIPOS[a.tipo]||a.tipo)}</span></span></div>
    <div class="al-t">${esc(a.titulo)}</div>
    <div class="al-d">${esc(a.detalhe||"")}</div>
    <div class="al-foot"><span class="muted">${a.conta&&a.cliente?esc(a.conta)+" · ":""}desde ${ago(a.criado_em)}${a.visto_por?` · visto por ${esc(a.visto_por)}`:""}</span><span class="sp"></span>
      <button class="btn" type="button" data-altask="${esc(a.id)}">Criar tarefa</button>
      ${a.visto_por?`<button class="btn ghost" type="button" data-alseen="${esc(a.id)}" data-v="0">Desfazer</button>`:`<button class="btn ghost" type="button" data-alseen="${esc(a.id)}" data-v="1">Marcar como visto</button>`}</div></div>`;
}
const brl = v => "R$ "+Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const brl0 = v => "R$ "+Number(v||0).toLocaleString("pt-BR",{maximumFractionDigits:0});
const nfmt = v => Number(v||0).toLocaleString("pt-BR",{maximumFractionDigits:0});
const dec1 = v => Number(v).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1});
const SAUDE = {urgente:["Urgente","bad"], atencao:["Atenção","warn"], ok:["Saudável","good"], parada:["Parada","none"]};
const SAUDE_ORD = {urgente:0, atencao:1, ok:2, parada:3};
/* variação contra a semana anterior; "melhor" diz se subir é bom (leads) ou ruim (CPL) */
function delta(now, before, melhor){
  if(!before || !isFinite(now/before)) return `<span class="dl">sem comparação</span>`;
  const v=now/before-1, up=v>0, flat=Math.abs(v)<0.05, good=flat?null:(melhor==="sobe"?up:!up);
  return `<span class="dl ${good===null?"":good?"good":"bad"}">${flat?"→":up?"↑":"↓"} ${Math.abs(v*100).toFixed(0)}%<small> vs semana anterior</small></span>`;
}
const contaNome = c => c.plataforma==="produto" ? (c.conta||"Produto") : c.cliente ? clientName(c.cliente) : (c.conta || "Conta sem cliente");
/* dias sempre inteiros, arredondados para baixo */
const diasTxt = d => { const f=Math.floor(Math.max(d,0)); return f<1?"acaba hoje":f===1?"1 dia":`${f} dias` };
const PROD_TABS = [["lopes-abc","Lopes ABC","https://lopesabc.luziac.com.br","lopesabc.luziac.com.br"],["lopes-lil","Lopes LIL","https://lopeslil.luziac.com.br","lopeslil.luziac.com.br"]];
/* a verba acaba antes da data "Válida até" do painel? (acabar junto com a renovação é o plano) */
function verbaCurta(c){
  if(c.dias_verba==null) return false;
  const v=c.valido_ate, t0=todayISO();
  if(!v || v<t0) return true;
  return addDays(t0,Math.floor(Math.max(c.dias_verba,0)))<v;
}
function spark(c){
  const s=c.serie||[], max=Math.max(1,...s.map(x=>x.l||0)), W=s.length*10, H=40;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${c.plataforma==="google"?"Conversões":"Leads"} por dia nos últimos 14 dias">
    ${s.map((x,i)=>{ const h=x.l?Math.max(3,(x.l/max)*(H-4)):1.5;
      return `<rect x="${i*10+1}" y="${H-h}" width="8" height="${h}" rx="1.5" class="${i<7?"prev":"cur"}"><title>${ddmm(x.d)}: ${nfmt(x.l)} ${c.plataforma==="google"?"conversões":"leads"} · ${brl(x.g)}</title></rect>` }).join("")}
  </svg>`;
}
function healthCard(c){
  const [lbl,cls]=SAUDE[c.saude]||SAUDE.ok, cpl=c.leads_7d?c.gasto_7d/c.leads_7d:null, cplA=c.leads_ant?c.gasto_ant/c.leads_ant:null;
  const unid=c.plataforma==="google"?"conversões":"leads", cplLbl=c.plataforma==="google"?"Custo por conversão":"CPL";
  const href=c.cliente?`#cliente-${esc(c.cliente)}`:"#torre";
  return `<a class="hcard ${cls}" href="${href}">
    <span class="hc-top"><span class="hc-name">${esc(contaNome(c))}</span><span class="st ${cls}">${lbl}</span></span>
    <span class="hc-sub">${c.plataforma==="produto"?`${esc(clientName(c.cliente))}${c.grupo?` · ${esc(c.grupo)}`:" · produto"}`:`${c.plataforma==="google"?"Google Ads":"Meta"}${c.cliente&&c.conta?` · ${esc(c.conta)}`:""}`}</span>
    <span class="hc-main"><span><small>${cplLbl} · 7 dias</small><b>${cpl==null?"—":brl(cpl)}</b>${cpl!=null&&cplA!=null?delta(cpl,cplA,"desce"):""}</span></span>
    <span class="hc-row"><span><b>${nfmt(c.leads_7d)}</b> ${unid} ${delta(c.leads_7d,c.leads_ant,"sobe")}</span><span><b>${brl0(c.gasto_7d)}</b> investidos</span></span>
    ${spark(c)}
    <span class="hc-leg"><i class="prev"></i>semana anterior <i class="cur"></i>últimos 7 dias</span>
  </a>`;
}
const VMAX=15;
function vrow(c, opt={}){
  const d=c.dias_verba, prod=c.plataforma==="produto", curta=prod?verbaCurta(c):true;
  const cls=!curta?"good":d<2?"bad":d<5?"warn":"good", w=Math.max(1.5,Math.min(d,VMAX)/VMAX*100);
  const t0=todayISO(), fim=addDays(t0,Math.floor(Math.max(d,0)));
  const v=c.valido_ate, vd=v&&v>=t0?Math.round((Date.parse(v)-Date.parse(t0))/864e5):null;
  const ren=vd!=null&&vd<=VMAX?`<i class="vren" style="left:${vd/VMAX*100}%" title="${c.grupo?"fim da promoção":"renovação da verba"}: ${ddmm(v)}"></i>`:"";
  const nota=prod?(v&&v<t0?` · <b class="warn">“Válida até” ${ddmm(v)} já passou</b>`:v?` · ${c.grupo?"promoção até":"vale até"} ${ddmm(v)}${curta?"":" ✓"}`:""):"";
  const sub=opt.sub!=null?opt.sub:(prod?(c.grupo||""):(c.conta||""));
  return `<div class="vrow" title="${esc(contaNome(c))}: saldo de ${brl(c.saldo)}${prod?` de ${brl(c.verba)} (verba do painel)`:" no limite de gastos"}, gastando ${brl(c.ritmo_dia)} por dia">
    <span class="vname"><b>${esc(opt.nome||contaNome(c))}</b><small>${esc(sub)}</small></span>
    <span class="vtrack"><i class="vbar ${cls}" style="width:${w}%"></i><i class="vmark" style="left:${2/VMAX*100}%"></i><i class="vmark" style="left:${5/VMAX*100}%"></i>${ren}</span>
    <span class="vval"><b class="${cls}">${d>=VMAX+1?`${VMAX}+ dias`:diasTxt(d)}</b><small>${Math.floor(d)<1?"":`até ~${ddmm(fim)} · `}${brl0(Math.max(c.saldo,0))} ${prod?"restam":"restantes"}${nota}</small></span></div>`;
}
function vscale(ren){
  return `<div class="vscale"><span></span><span class="vticks"><i style="left:0">0</i><i style="left:${2/VMAX*100}%">2 dias</i><i style="left:${5/VMAX*100}%">5 dias</i><i style="left:100%">${VMAX}+</i></span><span></span></div>
    ${ren?`<p class="muted vnote"><i class="vren-leg"></i> data em que a verba renova (ou a promoção acaba). Acabar junto com a renovação é o planejado: só fica laranja ou vermelho o que acaba <b>antes</b>.</p>`:""}`;
}
/* Visão geral: todas as contas que investem */
function verbaChart(contas){
  const ativas=contas.filter(c=>c.saude!=="parada");
  const porProd=new Set(PROD_TABS.map(t=>t[0]).filter(id=>(S.contas||[]).some(x=>x.plataforma==="produto"&&x.cliente===id)));
  const comDias=ativas.filter(c=>c.dias_verba!=null && !porProd.has(c.cliente)).sort((a,b)=>a.dias_verba-b.dias_verba);
  const prodRows=[...porProd].map(id=>{
    const ps=(S.contas||[]).filter(x=>x.plataforma==="produto"&&x.cliente===id&&x.saude!=="parada");
    const curtos=ps.filter(verbaCurta).sort((a,b)=>a.dias_verba-b.dias_verba), pior=curtos[0];
    const cls=!pior?"good":pior.dias_verba<2?"bad":pior.dias_verba<5?"warn":"good";
    return `<button type="button" class="vrow vlink" data-ttab="${esc(id)}">
      <span class="vname"><b>${esc(clientName(id))}</b><small>verba por produto (painel)</small></span>
      <span class="vprod">${ps.length} produtos · <b class="${cls}">${curtos.length?`${curtos.length} ${curtos.length===1?"acaba":"acabam"} antes da renovação`:"todos cobrem até a renovação"}</b>${pior?` <span class="muted">(${esc(pior.conta)}: ${diasTxt(pior.dias_verba)})</span>`:""}</span>
      <span class="vval"><b class="accent">ver produtos →</b></span></button>`;
  }).join("");
  const sem=ativas.filter(c=>c.dias_verba==null && !porProd.has(c.cliente)).sort((a,b)=>b.ritmo_dia-a.ritmo_dia);
  const semRows=sem.map(c=>`<div class="vrow vnone">
      <span class="vname"><b>${esc(contaNome(c))}</b><small>${esc(c.plataforma==="google"?"Google Ads":c.conta||"")}</small></span>
      <span class="vprod muted">${c.plataforma==="google"?"Google Ads não informa saldo":"sem limite de gastos no Meta"}</span>
      <span class="vval"><b>${brl0(c.ritmo_dia)}/dia</b><small>${brl0(c.gasto_7d)} em 7 dias</small></span></div>`).join("");
  if(!comDias.length && !prodRows && !semRows) return `<p class="muted">Nenhuma conta investindo nos últimos 7 dias.</p>`;
  return `<div class="vchart">${comDias.map(c=>vrow(c)).join("")}${comDias.length?vscale(false):""}
    ${prodRows?`<div class="vsep">Verba controlada por produto</div>${prodRows}`:""}
    ${semRows?`<div class="vsep">Sem previsão de fim (só o ritmo de gasto)</div>${semRows}`:""}</div>`;
}
function kpiRow(list, unidLbl, metaCpl, saudeLbl){
  const ativas=list.filter(c=>c.saude!=="parada");
  const sum=(k,l=ativas)=>l.reduce((a,c)=>a+Number(c[k]||0),0);
  const meta=list.filter(c=>c.plataforma!=="google");
  const g7=sum("gasto_7d"), gA=sum("gasto_ant"), l7=sum("leads_7d",meta), lA=sum("leads_ant",meta), g7m=sum("gasto_7d",meta), gAm=sum("gasto_ant",meta);
  const cpl=l7?g7m/l7:null, cplA=lA?gAm/lA:null;
  const cnt=k=>list.filter(c=>c.saude===k).length, tot=list.length;
  const seg=["urgente","atencao","ok","parada"].map(k=>({k,n:cnt(k)})).filter(x=>x.n);
  return `<div class="kpis">
      <div class="kpi"><small>Investido · 7 dias</small><b>${brl0(g7)}</b>${delta(g7,gA,"neutro").replace(' good','').replace(' bad','')}</div>
      <div class="kpi"><small>${unidLbl} · 7 dias</small><b>${nfmt(l7)}</b>${delta(l7,lA,"sobe")}</div>
      <div class="kpi"><small>CPL médio · 7 dias${metaCpl?` · meta ${brl0(metaCpl)}`:""}</small><b class="${metaCpl&&cpl?cpl>metaCpl?"bad":"good":""}">${cpl==null?"—":brl(cpl)}</b>${cpl!=null?delta(cpl,cplA,"desce"):""}</div>
      <div class="kpi"><small>${saudeLbl}</small><b>${cnt("ok")} <span class="of">de ${tot} saudáveis</span></b>
        <span class="stack" role="img" aria-label="${seg.map(x=>`${x.n} ${SAUDE[x.k][0].toLowerCase()}`).join(", ")}">${seg.map(x=>`<i class="${SAUDE[x.k][1]}" style="flex:${x.n}" title="${x.n} ${SAUDE[x.k][0]}"></i>`).join("")}</span>
        <span class="stack-leg">${seg.map(x=>`<span><i class="${SAUDE[x.k][1]}"></i>${x.n} ${SAUDE[x.k][0].toLowerCase()}</span>`).join("")}</span></div>
    </div>`;
}
function torreTabs(){
  const tabs=[["geral","Visão geral"],...PROD_TABS.map(t=>[t[0],t[1]])];
  return `<div class="ttabs" role="tablist">${tabs.map(([id,l])=>{ const n=id==="geral"?0:(S.contas||[]).filter(x=>x.plataforma==="produto"&&x.cliente===id&&verbaCurta(x)&&x.saude!=="parada"&&x.dias_verba<5).length;
    return `<button type="button" role="tab" class="ttab ${S.torreTab===id?"on":""}" aria-selected="${S.torreTab===id}" data-ttab="${id}">${esc(l)}${n?`<span class="tb">${n}</span>`:""}</button>` }).join("")}</div>`;
}
function torreProdutos(id){
  const tab=PROD_TABS.find(t=>t[0]===id);
  const ps=(S.contas||[]).filter(x=>x.plataforma==="produto"&&x.cliente===id);
  if(!ps.length) return `<div class="banner">Os produtos de ${esc(tab[1])} aparecem depois da próxima verificação. Eles vêm do painel <a href="${tab[2]}" target="_blank" rel="noopener">${tab[3]}</a>.</div>`;
  const metaCpl=id==="lopes-abc"?20:null;
  const ativos=ps.filter(c=>c.saude!=="parada"&&c.dias_verba!=null);
  const reg=ativos.filter(c=>!c.grupo).sort((a,b)=>a.dias_verba-b.dias_verba);
  const grupos=[...new Set(ativos.filter(c=>c.grupo).map(c=>c.grupo))];
  const ren=ativos.some(c=>c.valido_ate&&c.valido_ate>=todayISO());
  const ord=[...ps].sort((a,b)=>SAUDE_ORD[a.saude]-SAUDE_ORD[b.saude]||(a.grupo||"").localeCompare(b.grupo||"")||a.conta.localeCompare(b.conta,"pt"));
  const semVerba=ps.some(c=>c.verba==null);
  return `<p class="muted tsrc">Produtos, verbas e datas “Válida até” vêm do painel <a href="${tab[2]}" target="_blank" rel="noopener">${tab[3]} ↗</a>, com as mesmas regras dele (verba já sem os 13% de imposto; Black November separada da verba do produto).</p>
    ${semVerba?`<div class="banner">Falta rodar o arquivo <b>07-produtos-na-torre.sql</b> no Supabase para mostrar a verba de cada produto.</div>`:""}
    ${kpiRow(ps,"Leads",metaCpl,"Saúde dos produtos")}
    <div class="tgrid"><div class="card"><div class="card-h"><h3>${ic("clock")} Quanto tempo a verba de cada produto aguenta</h3><small class="muted">no ritmo dos últimos 7 dias</small></div>
      <div class="vchart">${reg.map(c=>vrow(c)).join("")}
        ${grupos.map(g=>{ const l=ativos.filter(c=>c.grupo===g).sort((a,b)=>a.dias_verba-b.dias_verba); const v=l[0]?.valido_ate;
          return `<div class="vsep">${esc(g)}${v?` · até ${ddmm(v)}`:""}</div>${l.map(c=>vrow(c,{sub:""})).join("")}` }).join("")}
        ${vscale(ren)}</div></div></div>
    <div class="group"><div class="group-h"><span class="gname">Saúde dos produtos</span><span class="gcount">${ps.length} produtos${metaCpl?` · meta de CPL ${brl0(metaCpl)}`:""}</span></div>
      <div class="hgrid">${ord.map(healthCard).join("")}</div></div>`;
}
function torreVisual(){
  if(!S.contasOk) return `<div class="banner">Para ver os gráficos de verba e saúde das campanhas, falta rodar o arquivo <b>06-torre-visual.sql</b> no Supabase.</div>`;
  const all=S.contas||[];
  if(!all.length) return `<div class="banner">Os gráficos aparecem depois da próxima verificação (de hora em hora).</div>`;
  if(!S.torreTab) S.torreTab="geral";
  if(S.torreTab!=="geral") return torreTabs()+torreProdutos(S.torreTab)+`<div class="group-h" style="margin-top:6px"><span class="gname">Alertas de ${esc(clientName(S.torreTab))}</span></div>`;
  const contas=all.filter(c=>c.plataforma!=="produto");
  const ord=[...contas].sort((a,b)=>SAUDE_ORD[a.saude]-SAUDE_ORD[b.saude]||contaNome(a).localeCompare(contaNome(b),"pt"));
  return `${torreTabs()}${kpiRow(contas,"Leads do Meta",null,"Saúde das contas")}
    <div class="tgrid">
      <div class="card"><div class="card-h"><h3>${ic("clock")} Quanto tempo a verba aguenta</h3><small class="muted">no ritmo dos últimos 7 dias · ${contas.filter(c=>c.saude!=="parada").length} contas investindo</small></div>${verbaChart(contas)}</div>
    </div>
    <div class="group"><div class="group-h"><span class="gname">Saúde das campanhas</span><span class="gcount">${contas.length} contas · clique para ver o cliente</span></div>
      <div class="hgrid">${ord.map(healthCard).join("")}</div></div>
    <div class="group-h" style="margin-top:6px"><span class="gname">Alertas</span></div>`;
}
function viewTorre(){
  const tt=S.torreTab&&S.torreTab!=="geral"?S.torreTab:null;
  const act=S.alerts.filter(a=>a.ativo&&(!tt||a.cliente===tt)), vis=act.filter(a=>S.showSeen||!a.visto_por);
  const urg=vis.filter(a=>a.nivel==="urgente"), att=vis.filter(a=>a.nivel!=="urgente");
  const st=S.torre, seen=act.filter(a=>a.visto_por).length;
  const group=(title,list,cls)=>list.length?`<div class="group"><div class="group-h"><span class="gname ${cls}">${title}</span><span class="gcount">${list.length}</span></div><div class="alerts">${list.map(alertCard).join("")}</div></div>`:"";
  return `<div class="page-head"><div><span class="label">Campanhas · Meta e Google Ads</span><h2 class="sec-title" style="font-size:32px">Torre de controle<span class="grad">.</span></h2>
      <p class="muted" style="margin:4px 0 0">Verificado ${st?.ultima_execucao?ago(st.ultima_execucao):"ainda não"}${st?.contas?` · ${st.contas} contas`:""} · atualiza sozinha de hora em hora</p>
      ${st?.erro?`<details class="err" style="margin-top:6px"><summary style="cursor:pointer">A última verificação teve um problema técnico</summary><small style="word-break:break-word">${esc(st.erro)}</small></details>`:""}</div>
    <div class="nums torre-nums"><div class="${urg.length?"bad":""}"><b>${act.filter(a=>a.nivel==="urgente"&&!a.visto_por).length}</b><small>urgentes</small></div><div class="warn"><b>${act.filter(a=>a.nivel!=="urgente"&&!a.visto_por).length}</b><small>atenção</small></div><div><b>${seen}</b><small>vistos</small></div></div></div>
    ${torreVisual()}
    <label class="step-check" style="margin-bottom:14px"><input type="checkbox" id="showSeen" ${S.showSeen?"checked":""}>Mostrar alertas já vistos</label>
    ${group("Urgente",urg,"u")}${group("Atenção",att,"w")}
    ${vis.length?"":`<div class="card torre-ok"><b>Nenhum alerta${S.showSeen?"":" novo"}.</b><span class="muted">${st?.ultima_execucao?"As contas estão dentro do esperado.":"A primeira verificação ainda não rodou."}</span></div>`}`;
}

async function archiveClient(id,on){
  const r=await S.sb.from("clients").update({arquivado:on}).eq("id",id);
  if(r.error){ toast(/arquivado/.test(r.error.message||"")?"Falta rodar o arquivo 06 no Supabase para remover clientes.":"Não deu para salvar agora. Tente de novo."); return }
  const c=S.clients.find(x=>x.id===id); if(c) c.arquivado=on;
  toast(on?`${c?.name||"Cliente"} removido. Dá para reativar em Clientes → Arquivados.`:`${c?.name||"Cliente"} reativado.`);
  if(on) location.hash="#clientes"; else render();
}

/* ===== Eventos da área principal ===== */
function bindView(){
  const q=$("q"); if(q) q.oninput=e=>{ S.q=e.target.value; const pos=e.target.selectionStart; render(); const n=$("q"); n.focus(); try{n.setSelectionRange(pos,pos)}catch(_){} };
  const fc=$("fClient"); if(fc) fc.onchange=e=>{ S.fClient=e.target.value; render() };
  const fw=$("fWho"); if(fw) fw.onchange=e=>{ S.fWho=e.target.value; render() };
  const cl=$("clear"); if(cl) cl.onclick=()=>{ S.fClient=""; S.fWho=""; S.q=""; render() };
  const nc=$("newClient"); if(nc) nc.onclick=()=>{ $("cNome").value=""; $("dClient").showModal() };
  const nt=$("newTpl"); if(nt) nt.onclick=()=>openTpl(null);
  const cr=$("cliRemover"); if(cr) cr.onclick=()=>{ $("cliConfirm").hidden=false };
  const crn=$("cliRemoverNao"); if(crn) crn.onclick=()=>{ $("cliConfirm").hidden=true };
  const crs=$("cliRemoverSim"); if(crs) crs.onclick=()=>archiveClient(S.route.client,true);
  const cra=$("cliReativar"); if(cra) cra.onclick=()=>archiveClient(S.route.client,false);
  const cq=$("cq"); if(cq) cq.oninput=e=>{ S.cq=e.target.value; const pos=e.target.selectionStart; render(); const n=$("cq"); n.focus(); try{n.setSelectionRange(pos,pos)}catch(_){} };
  const ss=$("showSeen"); if(ss) ss.onchange=e=>{ S.showSeen=e.target.checked; render() };
}
document.addEventListener("click",e=>{
  if(e.target.closest("[data-close]")){ e.target.closest("dialog").close(); return }
  const ap=e.target.closest("[data-approve]"); if(ap && !e.target.closest("dialog")){ const [tid,iid,ok]=ap.dataset.approve.split("|"); ap.disabled=true; approveItem(tid,iid,ok==="1"); return }
  if(e.target.closest("[data-stop]")) return;
  const tt=e.target.closest("[data-ttab]"); if(tt){ S.torreTab=tt.dataset.ttab; try{localStorage.setItem("ops.torreTab",S.torreTab)}catch(_){} if(location.hash!=="#torre"){ e.preventDefault(); location.hash="#torre" } else render(); window.scrollTo({top:0}); return }
  const add=e.target.closest("[data-add]"); if(add){ openTask(null, JSON.parse(add.dataset.add)); return }
  const tp=e.target.closest("[data-tpl]"); if(tp){ openTpl(S.templates.find(x=>x.id===tp.dataset.tpl)); return }
  const at=e.target.closest("[data-altask]"); if(at){ const a=S.alerts.find(x=>x.id===at.dataset.altask);
    openTask(null,{cliente:a.cliente||"",titulo:a.titulo,notas:`Alerta da Torre de controle (${a.conta||""}):\n${a.detalhe||""}`,responsavel:"Pedro",modelo:"Ajuste de campanha",base:addBiz(todayISO(),1)}); return }
  const al=e.target.closest("[data-alseen]"); if(al){ markAlert(al.dataset.alseen, al.dataset.v==="1"); return }
  const tk=e.target.closest("[data-task]"); if(tk && !e.target.closest("dialog")){ openTask(S.tasks.find(t=>t.id===tk.dataset.task)); return }
});
document.addEventListener("keydown",e=>{ if(e.key==="Enter"){ const tk=e.target.closest?.(".tcard"); if(tk) openTask(S.tasks.find(t=>t.id===tk.dataset.task)) } });
document.addEventListener("change",async e=>{
  const c=e.target.closest?.("[data-check]"); if(!c) return;
  const [tid,iid]=c.dataset.check.split("|"); c.disabled=true;
  await toggleItem(tid,iid,c.checked);
});

/* arrastar entre etapas */
let dragId=null;
document.addEventListener("dragstart",e=>{ const c=e.target.closest?.(".tcard"); if(!c) return; dragId=c.dataset.task; c.classList.add("dragging"); e.dataTransfer.effectAllowed="move"; try{e.dataTransfer.setData("text/plain",dragId)}catch(_){} });
document.addEventListener("dragend",e=>{ e.target.closest?.(".tcard")?.classList.remove("dragging"); document.querySelectorAll(".col.over").forEach(x=>x.classList.remove("over")); dragId=null });
document.addEventListener("dragover",e=>{ const col=e.target.closest?.(".col"); if(!col||!dragId) return; e.preventDefault(); document.querySelectorAll(".col.over").forEach(x=>x!==col&&x.classList.remove("over")); col.classList.add("over") });
document.addEventListener("drop",e=>{ const col=e.target.closest?.(".col"); if(!col||!dragId) return; e.preventDefault(); col.classList.remove("over"); setStatus(dragId,col.dataset.col); dragId=null });

/* ===== Dados ===== */
async function loadAll(){
  const [c,t,m,al,tc,ts]=await Promise.all([
    S.sb.from("clients").select("*"),
    S.sb.from("tasks").select("*"),
    S.sb.from("templates").select("*"),
    S.sb.from("alertas").select("*").eq("ativo",true),
    S.sb.from("torre_contas").select("*"),
    S.sb.from("torre_status").select("*").eq("id",1)]);
  S.alerts=al&&!al.error?al.data:[]; S.contasOk=!!tc&&!tc.error; S.contas=S.contasOk?tc.data:[]; S.torre=ts&&!ts.error?ts.data?.[0]:null;
  if(c.error||t.error){ $("sync").textContent="sem conexão com os dados"; return }
  S.clients=c.data; S.tasks=t.data.map(fromRow);
  S.templates=m.error?[]:m.data.sort((a,b)=>(a.ordem??100)-(b.ordem??100)||a.nome.localeCompare(b.nome,"pt"));
  $("sync").textContent="sincronizado ao vivo"; render();
}
let reloadT=null;
const reloadSoon=()=>{ clearTimeout(reloadT); reloadT=setTimeout(loadAll,300) };
function subscribe(){
  S.sb.channel("ops")
    .on("postgres_changes",{event:"*",schema:"public",table:"tasks"},reloadSoon)
    .on("postgres_changes",{event:"*",schema:"public",table:"clients"},reloadSoon)
    .on("postgres_changes",{event:"*",schema:"public",table:"templates"},reloadSoon)
    .on("postgres_changes",{event:"*",schema:"public",table:"alertas"},reloadSoon)
    .on("postgres_changes",{event:"*",schema:"public",table:"torre_contas"},reloadSoon).subscribe();
}
async function markAlert(id,on){
  const a=S.alerts.find(x=>x.id===id); if(!a) return;
  a.visto_por=on?(S.me||S.email):null; a.visto_em=on?new Date().toISOString():null; render();
  await S.sb.from("alertas").update({visto_por:a.visto_por,visto_em:a.visto_em}).eq("id",id);
}
/* etapa do quadro automática pelo checklist: aprovação do cliente vai sozinha para "Aguardando cliente" */
function autoStatus(status, list){
  if(!list.length) return status;
  const nx=list.find(i=>!i.feito);
  if(!nx) return "feito";
  if(nx.cliente) return "aguardando";
  if(status==="feito"||status==="aguardando") return "andamento";
  if(list.some(i=>i.feito) && status==="fazer") return "andamento";
  return status;
}
/* grava a tarefa; devolve o id. Se o banco ainda não tiver as colunas novas (SQL 04), grava sem elas. */
async function saveRow(id,row){
  const run=r=> id ? S.sb.from("tasks").update(r).eq("id",id) : S.sb.from("tasks").insert(r).select("id").single();
  let res=await run(row);
  if(res.error && /links|meta/.test(res.error.message||"")){ const {links,meta,...rest}=row; res=await run(rest) }
  if(res.error) throw res.error;
  return id || res.data?.id;
}
/* aprovação do cliente: "Aprovado" segue o fluxo; "Pediu ajustes" cria Ajustes + nova aprovação (rodada 2, 3…) */
function applyApproval(list, iid, ok){
  const out=list.map(i=>({...i})), ix=out.findIndex(i=>i.id===iid); if(ix<0) return out;
  const it=out[ix], now=new Date().toISOString();
  out[ix]={...it, feito:true, feitoEm:now, resultado:ok?"aprovado":"ajustes"};
  if(!ok){
    const r=(it.rodada||1)+1, base=it.texto.replace(/ · rodada \d+$/,""), t0=todayISO();
    const who=it.ajusteResp || out.slice(0,ix).filter(i=>i.resp && !i.cliente)[0]?.resp || "";
    out.splice(ix+1,0,
      {id:uid(), texto:`Ajustes · rodada ${r}`, resp:who, prazo:addBiz(t0,1), fixo:true, feito:false, ajuste:true},
      {id:uid(), texto:`${base} · rodada ${r}`, resp:it.resp||"", alt:it.alt||"", prazo:addBiz(t0,2), fixo:true, feito:false,
       cliente:true, aprov:true, ajusteResp:it.ajusteResp||"", rodada:r});
  }
  return out;
}
async function approveItem(tid,iid,ok){
  const t=S.tasks.find(x=>x.id===tid); if(!t) return;
  const list=applyApproval(items(t),iid,ok), status=autoStatus(t.status,list);
  const concl=status==="feito"?(t.concluidoEm||new Date().toISOString()):"";
  const meta={...t.meta, rodadas:Math.max(t.meta?.rodadas||1, ...list.map(i=>i.rodada||1))};
  Object.assign(t,{checklist:list,status,concluidoEm:concl,meta}); render();
  try{ await saveRow(tid,{checklist:list,status,concluido_em:concl||null,prazo:lastDate(list)||t.prazo||null,meta}) }catch(_){ loadAll() }
}
async function setStatus(id,status){
  const t=S.tasks.find(x=>x.id===id); if(!t||t.status===status) return;
  t.status=status; t.concluidoEm=status==="feito"?new Date().toISOString():""; render();
  try{ await saveRow(id,{status,concluido_em:t.concluidoEm||null}) }catch(_){ loadAll() }
}
async function toggleItem(tid,iid,on){
  const t=S.tasks.find(x=>x.id===tid); if(!t) return;
  const it=items(t).find(i=>i.id===iid);
  /* "sem pasta, sem check": etapa que pede link só conclui com o link preenchido */
  if(on && it?.link && !hasLink(t.links,it.link)){ render(); openTask(t); taskErr(`Para concluir "${it.texto}", coloque o link do ${it.link} em Links e salve.`); return }
  const list=items(t).map(i=>i.id===iid?{...i,feito:on,feitoEm:on?new Date().toISOString():""}:i);
  const status=autoStatus(t.status,list);
  const concl=status==="feito"?(t.concluidoEm||new Date().toISOString()):"";
  Object.assign(t,{checklist:list,status,concluidoEm:concl}); render();
  try{ await saveRow(tid,{checklist:list,status,concluido_em:concl||null}) }catch(_){ loadAll(); return }
  if(on && it?.gera) openPecas(tid,it.gera);
}

/* ===== Modal de tarefa ===== */
function taskErr(msg){ $("tErr").hidden=!msg; $("tErr").textContent=msg||"" }
function setAnchor(label){ $("tPrazoLbl").textContent=label||"Entrega" }
const usesBase = () => S.editItems.some(i=>typeof i.d==="number");
/* recalcula os prazos das etapas a partir da data base (as que foram mudadas à mão ficam como estão) */
function recalcDates(){
  const base=S.editMeta.base; if(!base) return;
  S.editItems.forEach(i=>{ if(typeof i.d==="number" && !i.fixo) i.prazo=addBiz(base,i.d) });
}
function applyTemplate(m, base){
  const keep=S.editItems.filter(i=>(i.texto||"").trim());
  S.editMeta={...S.editMeta, modelo:m.nome, ancora:m.ancora||"Entrega"};
  if(base) S.editMeta.base=base;
  else if(!S.editMeta.base && $("tPrazo").value) S.editMeta.base=$("tPrazo").value;
  else if(!S.editMeta.base && (m.ancora||"")==="Início") S.editMeta.base=todayISO();
  S.editItems=keep.concat((m.itens||[]).map(i=>({id:uid(), texto:i.texto, resp:i.resp||"", alt:i.alt||"",
    d:(i.d===""||i.d==null)?null:Number(i.d), cliente:!!i.cliente, aprov:!!i.aprov, ajusteResp:i.ajusteResp||"",
    link:i.link||"", gera:i.gera||"", prazo:"", feito:false})));
  recalcDates(); setAnchor(S.editMeta.ancora); $("tPrazo").value=S.editMeta.base||"";
  if(!$("tTitulo").value.trim()) $("tTitulo").value=m.nome+" · ";
  drawItems();
}
function drawRel(t){
  const el=$("tRel"), parts=[], m=t?.meta||{};
  const link=id=>{ const x=S.tasks.find(k=>k.id===id); return x?`<button type="button" class="link-btn" data-open="${esc(id)}">${esc(x.titulo)}</button>`:"" };
  if(m.origem) parts.push(`${ic("link")} Parte da gravação: ${link(m.origem)||"(removida)"}`);
  if((m.filhas||[]).length) parts.push(`${ic("link")} Edições: ${m.filhas.map(link).filter(Boolean).join(" · ")}`);
  el.innerHTML=parts.join("<br>"); el.hidden=!parts.length;
}
function drawLinks(){
  $("tLinks").innerHTML=S.editLinks.map((l,ix)=>`<li data-lx="${ix}">
    <input type="text" data-lf="rotulo" value="${esc(l.rotulo)}" placeholder="Drive" list="rotulos" maxlength="40" aria-label="Nome do link">
    <input type="url" data-lf="url" value="${esc(l.url)}" placeholder="https://" aria-label="Endereço">
    <a class="lk-open" href="${/^https?:\/\//.test(l.url||"")?esc(l.url):"#"}" target="_blank" rel="noopener" aria-label="Abrir" ${/^https?:\/\//.test(l.url||"")?"":"hidden"}>↗</a>
    <span class="mini"><button type="button" data-lrm aria-label="Remover">×</button></span></li>`).join("")
    + `<datalist id="rotulos"><option value="Drive"><option value="Roteiro"><option value="Arte"><option value="Canva"><option value="Landing page"></datalist>`;
}
function openTask(t, preset={}){
  S.editTask=t?t.id:null;
  S.editItems=t?items(t).map(i=>({...i})):[];
  S.editLinks=t?(t.links||[]).map(l=>({...l})):[];
  S.editMeta=t?{...(t.meta||{})}:{};
  $("dTaskTitle").textContent=t?"Tarefa":"Nova tarefa";
  $("tTpl").innerHTML=`<option value="">${S.templates.length?"Usar um modelo…":"Nenhum modelo criado ainda"}</option>`+S.templates.map(m=>`<option value="${esc(m.id)}">${esc(m.nome)}</option>`).join("");
  $("tTitulo").value=t?.titulo||preset.titulo||"";
  $("tCliente").innerHTML=clientOptions(t?.cliente??preset.cliente??(S.fClient||""),false);
  $("tResp").innerHTML=teamOptions(t?.responsavel??preset.responsavel??"");
  $("tPrazo").value=S.editMeta.base||t?.prazo||"";
  setAnchor(S.editMeta.ancora);
  $("tStatus").innerHTML=COLS.map(([k,l])=>`<option value="${k}" ${k===(t?.status||preset.status||"fazer")?"selected":""}>${l}</option>`).join("");
  $("tNotas").value=t?.notas||preset.notas||"";
  $("tDel").hidden=!t; $("tConfirm").hidden=true; taskErr("");
  drawItems(); drawLinks(); drawRel(t); drawComments();
  if(!t && preset.modelo){ const m=tplByName(preset.modelo); if(m) applyTemplate(m, preset.base) }
  $("dTask").showModal();
  if(!t) setTimeout(()=>$("tTitulo").focus(),30);
}
function drawItems(){
  const nx=S.editItems.find(i=>!i.feito);
  $("tItems").innerHTML=S.editItems.map((i,ix)=>{ const cur=nx&&nx.id===i.id;
    return `<li class="${i.feito?"done":""} ${cur?"cur":""} ${i.cliente?"cli":""}" data-ix="${ix}">
    ${cur&&i.aprov?`<span class="num" title="Aprovação do cliente">${ic("users")}</span>`:`<input type="checkbox" data-f="feito" ${i.feito?"checked":""} aria-label="Concluída">`}
    <input type="text" class="txt" data-f="texto" value="${esc(i.texto)}" placeholder="Etapa" maxlength="120" aria-label="Etapa">
    <select data-f="resp" aria-label="Responsável pela etapa">${teamOptions(i.resp||"","Quem?")}</select>
    <input type="date" data-f="prazo" value="${esc(i.prazo||"")}" aria-label="Prazo da etapa">
    <span class="mini">${i.alt?`<button type="button" data-swap title="Trocar para ${esc(i.alt)}" aria-label="Trocar para ${esc(i.alt)}">⇄</button>`:""}<button type="button" data-mv="-1" aria-label="Subir">↑</button><button type="button" data-mv="1" aria-label="Descer">↓</button><button type="button" data-rm aria-label="Remover">×</button></span>
    ${cur&&i.aprov?`<span class="apv"><span class="muted">${i.rodada>1?`Rodada ${i.rodada} · `:""}O cliente respondeu?</span><button type="button" class="btn ok" data-apv="1">Aprovado</button><button type="button" class="btn" data-apv="0">Pediu ajustes</button></span>`:""}
    ${i.link&&!i.feito?`<span class="needlink ${hasLink(S.editLinks,i.link)?"ok":""}">${ic("link")} Precisa do link do ${esc(i.link)} para concluir</span>`:""}
    ${i.gera&&!i.feito?`<span class="needlink">${ic("copy")} Ao concluir, cria as tarefas de ${esc(i.gera)}</span>`:""}</li>` }).join("")
    || `<li style="display:block" class="muted">Nenhuma etapa ainda. Escolha um modelo acima ou adicione abaixo.</li>`;
}
function itemsEditor(listEl, getArr, redraw, canCheck){
  listEl.addEventListener("input",e=>{ const li=e.target.closest("li[data-ix]"); if(!li) return; const it=getArr()[+li.dataset.ix], f=e.target.dataset.f; if(!f) return;
    if(f==="feito"){ if(e.target.checked && canCheck && !canCheck(it)){ e.target.checked=false; return }
      it.feito=e.target.checked; it.feitoEm=it.feito?new Date().toISOString():""; redraw() }
    else if(e.target.type==="checkbox") it[f]=e.target.checked;
    else { it[f]=e.target.value; if(f==="prazo") it.fixo=true } });
  listEl.addEventListener("change",e=>{ if(e.target.type==="checkbox") return; const li=e.target.closest("li[data-ix]"); if(li){ const f=e.target.dataset.f; if(f){ getArr()[+li.dataset.ix][f]=e.target.value; if(f==="prazo") getArr()[+li.dataset.ix].fixo=true } } });
  listEl.addEventListener("click",e=>{ const li=e.target.closest("li[data-ix]"); if(!li) return; const ix=+li.dataset.ix, arr=getArr();
    if(e.target.closest("[data-rm]")){ arr.splice(ix,1); redraw() }
    const mv=e.target.closest("[data-mv]"); if(mv){ const j=ix+ +mv.dataset.mv; if(j>=0&&j<arr.length){ [arr[ix],arr[j]]=[arr[j],arr[ix]]; redraw() } } });
}
itemsEditor($("tItems"),()=>S.editItems,drawItems,it=>{
  if(it.link && !hasLink(S.editLinks,it.link)){ taskErr(`Para concluir "${it.texto}", coloque o link do ${it.link} em Links.`); return false }
  taskErr(""); return true });
$("tItems").addEventListener("click",e=>{ const li=e.target.closest("li[data-ix]"); if(!li) return; const ix=+li.dataset.ix;
  if(e.target.closest("[data-swap]")){ const it=S.editItems[ix]; [it.resp,it.alt]=[it.alt,it.resp]; drawItems() }
  const a=e.target.closest("[data-apv]"); if(a){ S.editItems=applyApproval(S.editItems,S.editItems[ix].id,a.dataset.apv==="1"); drawItems() } });
$("tPrazo").addEventListener("input",e=>{ if(usesBase()){ S.editMeta.base=e.target.value; recalcDates(); drawItems() } });
/* links */
$("tAddLink").onclick=()=>{ S.editLinks.push({rotulo:"",url:""}); drawLinks(); $("tLinks").querySelector("li:last-child input")?.focus() };
/* enquanto digita, só atualiza os dados (sem redesenhar a lista, para não perder o campo em uso) */
$("tLinks").addEventListener("input",e=>{ const li=e.target.closest("li[data-lx]"); if(!li||!e.target.dataset.lf) return; const l=S.editLinks[+li.dataset.lx]; l[e.target.dataset.lf]=e.target.value.trim();
  const a=li.querySelector(".lk-open"), ok=/^https?:\/\//.test(l.url||""); a.hidden=!ok; a.href=ok?l.url:"#"; drawItems() });
$("tLinks").addEventListener("click",e=>{ const li=e.target.closest("li[data-lx]"); if(li && e.target.closest("[data-lrm]")){ S.editLinks.splice(+li.dataset.lx,1); drawLinks(); drawItems() } });
$("tRel").addEventListener("click",e=>{ const b=e.target.closest("[data-open]"); if(b){ $("dTask").close(); openTask(S.tasks.find(t=>t.id===b.dataset.open)) } });
$("tAddItem").onclick=()=>{ S.editItems.push({id:uid(),texto:"",resp:"",prazo:"",feito:false}); drawItems(); $("tItems").querySelector("li:last-child .txt")?.focus() };
/* modelo: preenche o checklist com dono e prazo (se já houver etapas, as do modelo entram no fim) */
$("tTpl").onchange=e=>{ const m=S.templates.find(x=>x.id===e.target.value); if(!m) return; applyTemplate(m); e.target.value="" };
$("fTask").onsubmit=async e=>{
  e.preventDefault();
  const prev=S.editTask?S.tasks.find(t=>t.id===S.editTask):null;
  const list=S.editItems.filter(i=>i.texto.trim()).map(i=>({...i,texto:i.texto.trim()}));
  let status=$("tStatus").value;
  if(!prev || status===prev.status) status=autoStatus(status,list);
  const concl=status==="feito"?(prev?.status==="feito"&&prev.concluidoEm?prev.concluidoEm:new Date().toISOString()):"";
  /* com modelo: o campo de data é a data base e a entrega final é a última etapa */
  const field=$("tPrazo").value||"", meta={...S.editMeta};
  if(list.some(i=>typeof i.d==="number")) meta.base=field||meta.base||""; else { delete meta.base; delete meta.ancora }
  const prazo=(meta.base?lastDate(list):"")||field||lastDate(list)||null;
  meta.rodadas=Math.max(meta.rodadas||1,...list.map(i=>i.rodada||1));
  const links=S.editLinks.filter(l=>l.url).map(l=>({rotulo:l.rotulo||"Link",url:l.url}));
  const row={titulo:$("tTitulo").value.trim(),cliente:$("tCliente").value||null,responsavel:$("tResp").value||null,prazo,
    status,notas:$("tNotas").value.trim()||null,checklist:list,concluido_em:concl||null,links,meta};
  if(!row.titulo) return;
  const prevDone=new Set(items(prev||{}).filter(i=>i.feito).map(i=>i.id));
  const gera=list.find(i=>i.gera && i.feito && !prevDone.has(i.id));
  try{ const id=await saveRow(prev?.id,row); $("dTask").close(); await loadAll(); if(gera && id) openPecas(id,gera.gera) }
  catch(err){ taskErr("Não deu para salvar. Confira a conexão e tente de novo.") }
};
$("tDel").onclick=()=>{ $("tConfirm").hidden=false };
$("tDelNo").onclick=()=>{ $("tConfirm").hidden=true };
$("tDelYes").onclick=async()=>{ const r=await S.sb.from("tasks").delete().eq("id",S.editTask); if(r.error){ taskErr("Não deu para excluir agora."); return } $("dTask").close(); loadAll() };

/* ===== Gravação → Edição: ao concluir a decupagem, cria uma Edição por peça ===== */
function openPecas(gid, modelo){
  const g=S.tasks.find(t=>t.id===gid); if(!g) return;
  S.pecas={gid, modelo};
  $("pecasInfo").textContent=`"${g.titulo}" foi decupada. Cada peça vira uma tarefa de ${modelo}, já com cliente, links, responsáveis e prazos.`;
  $("pecasTxt").value="Reels"; $("pecasErr").hidden=true; $("dPecas").showModal();
}
$("fPecas").onsubmit=async e=>{
  e.preventDefault();
  const g=S.tasks.find(t=>t.id===S.pecas?.gid), m=tplByName(S.pecas?.modelo);
  const nomes=$("pecasTxt").value.split("\n").map(x=>x.trim()).filter(Boolean);
  const err=msg=>{ $("pecasErr").hidden=false; $("pecasErr").textContent=msg };
  if(!g) return err("Não encontrei a gravação.");
  if(!m) return err(`O modelo "${S.pecas.modelo}" não existe. Crie em Modelos e tente de novo.`);
  if(!nomes.length) return err("Escreva pelo menos uma peça.");
  const base=todayISO(), nome=g.titulo.replace(/^grava[cç][aã]o\s*[·\-–:]?\s*/i,"").trim()||g.titulo;
  const rows=nomes.map(peca=>{ const its=(m.itens||[]).map(i=>({id:uid(), texto:i.texto, resp:i.resp||"", alt:i.alt||"",
      d:(i.d===""||i.d==null)?null:Number(i.d), cliente:!!i.cliente, aprov:!!i.aprov, ajusteResp:i.ajusteResp||"", link:i.link||"", gera:i.gera||"",
      prazo:(i.d===""||i.d==null)?"":addBiz(base,i.d), feito:false}));
    return {titulo:`${m.nome} · ${peca} · ${nome}`, cliente:g.cliente||null, responsavel:g.responsavel||null, status:"fazer",
      prazo:lastDate(its)||null, notas:g.notas||null, checklist:its, links:g.links||[],
      meta:{modelo:m.nome, ancora:m.ancora||"Início", base, origem:g.id}} });
  const r=await S.sb.from("tasks").insert(rows).select("id");
  if(r.error) return err("Não deu para criar agora. Confira se o arquivo 04 do banco foi rodado.");
  const filhas=[...(g.meta?.filhas||[]), ...r.data.map(x=>x.id)];
  await S.sb.from("tasks").update({meta:{...(g.meta||{}), filhas}}).eq("id",g.id);
  $("dPecas").close(); loadAll();
};

/* ===== Comentários na tarefa ===== */
const linkify = html => html.replace(/(https?:\/\/[^\s<]+)/g,'<a href="$1" target="_blank" rel="noopener">$1</a>');
const markMentions = html => TEAM.reduce((h,p)=>h.replace(new RegExp("@"+p.n,"gi"),`<b class="mention">@${p.n}</b>`),html);
const mentionsIn = txt => TEAM.filter(p=>normTxt(txt).includes("@"+normTxt(p.n))).map(p=>p.n);
const hhmm = iso => { const d=new Date(iso); return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}` };
const quando = iso => { const d=isoOf(new Date(iso)), t0=todayISO(); return d===t0?`hoje ${hhmm(iso)}`:d===addDays(t0,-1)?`ontem ${hhmm(iso)}`:`${ddmm(d)} ${hhmm(iso)}` };
function drawComments(){
  const id=S.editTask, box=$("tComBox");
  box.hidden=!S.comOk;
  $("tComNew").hidden=!id; $("tComHint").hidden=!!id; $("tMention").hidden=true;
  const list=(S.comments||[]).filter(c=>c.task_id===id);
  $("tComList").innerHTML=list.map(c=>`<li class="com"><span class="av sm">${initials(c.autor)}</span><div class="com-main">
      <div class="com-top"><b>${esc(c.autor)}</b><span class="muted">${quando(c.criado_em)}</span>${c.autor_id===S.uid?`<button type="button" class="com-del" data-comdel="${c.id}" aria-label="Apagar comentário">×</button>`:""}</div>
      <div class="com-txt">${markMentions(linkify(esc(c.texto)))}</div></div></li>`).join("") || (id?`<li class="muted com-empty">Nenhum comentário ainda.</li>`:"");
  if(id) $("tComTxt").placeholder="Escreva um comentário… (@nome avisa a pessoa)";
}
async function postComment(){
  const txt=$("tComTxt").value.trim(); if(!txt||!S.editTask) return;
  if(!S.me){ taskErr("Escolha seu nome (menu no canto de cima) antes de comentar."); return }
  $("tComBtn").disabled=true;
  const r=await S.sb.from("comentarios").insert({task_id:S.editTask, autor:S.me, texto:txt, mencoes:mentionsIn(txt)}).select().single();
  $("tComBtn").disabled=false;
  if(r.error){ taskErr("Não deu para comentar agora. Tente de novo."); return }
  $("tComTxt").value=""; addComment(r.data);
}
function addComment(c){ if(!c||S.comments.some(x=>x.id===c.id)) return; S.comments.push(c); if($("dTask").open && S.editTask===c.task_id) drawComments(); render() }
$("tComBtn").onclick=postComment;
$("tComTxt").addEventListener("keydown",e=>{ if(e.key==="Enter" && (e.ctrlKey||e.metaKey)){ e.preventDefault(); postComment() } });
$("tComList").addEventListener("click",async e=>{ const b=e.target.closest("[data-comdel]"); if(!b) return; const id=+b.dataset.comdel;
  const r=await S.sb.from("comentarios").delete().eq("id",id); if(!r.error){ S.comments=S.comments.filter(c=>c.id!==id); drawComments(); render() } });
/* sugestão de nomes ao digitar @ */
function mentionPicker(input, box){
  input.addEventListener("input",()=>{ const before=input.value.slice(0,input.selectionStart), m=before.match(/@([^\s@]*)$/);
    if(!m){ box.hidden=true; return }
    const q=normTxt(m[1]), opts=TEAM.filter(p=>p.n!==S.me && normTxt(p.n).startsWith(q));
    box.innerHTML=opts.map(p=>`<button type="button" data-pick="${esc(p.n)}">${av(p.n,"sm")} ${esc(p.n)}</button>`).join(""); box.hidden=!opts.length });
  box.addEventListener("mousedown",e=>e.preventDefault());
  box.addEventListener("click",e=>{ const b=e.target.closest("[data-pick]"); if(!b) return;
    const pos=input.selectionStart, before=input.value.slice(0,pos).replace(/@([^\s@]*)$/,"@"+b.dataset.pick+" ");
    input.value=before+input.value.slice(pos); input.focus(); input.setSelectionRange(before.length,before.length); box.hidden=true });
}
mentionPicker($("tComTxt"),$("tMention"));

/* ===== Chat: grupo da Equipe + conversas individuais (privadas pela conta de login) ===== */
S.perfis=[]; S.msgs=[]; S.comments=[]; S.chat={open:false,canal:null};
const uidOf = name => S.perfis.find(p=>p.nome===name)?.id;
const dmCanal = uid => "dm:"+[S.uid,uid].sort().join(":");
const canalName = c => c==="geral" ? "Equipe" : (S.perfis.find(p=>p.id!==S.uid && c.includes(p.id))?.nome || "Conversa");
const chatKey = () => "ops-chat-read-"+(S.uid||"");
function chatRead(){ let r={}; try{ r=JSON.parse(localStorage.getItem(chatKey())||"{}") }catch(_){} if(!r.__inicio){ r.__inicio=new Date().toISOString(); try{ localStorage.setItem(chatKey(),JSON.stringify(r)) }catch(_){} } return r }
function setChatRead(c){ const r=chatRead(); r[c]=new Date().toISOString(); try{ localStorage.setItem(chatKey(),JSON.stringify(r)) }catch(_){} }
function unreadIn(c,r=chatRead()){ const since=r[c]||r.__inicio; return S.msgs.filter(m=>m.canal===c && m.autor_id!==S.uid && m.criado_em>since).length }
function chatUnreadTotal(){ if(!S.chatOk||!S.uid) return 0; const r=chatRead(); return [...new Set(S.msgs.map(m=>m.canal))].reduce((n,c)=>n+unreadIn(c,r),0) }
async function syncPerfil(){ if(!S.me||!S.uid) return; await S.sb.from("perfis").upsert({id:S.uid, nome:S.me, atualizado_em:new Date().toISOString()}) }
async function loadChat(){
  const [pf,ms,cm]=await Promise.all([
    S.sb.from("perfis").select("id,nome"),
    S.sb.from("mensagens").select("*").order("criado_em",{ascending:false}).limit(800),
    S.sb.from("comentarios").select("*").order("criado_em",{ascending:false}).limit(1500)]);
  S.chatOk=!pf.error&&!ms.error; S.comOk=!cm.error;
  if(!pf.error) S.perfis=pf.data; if(!ms.error) S.msgs=ms.data.slice().reverse(); if(!cm.error) S.comments=cm.data.slice().reverse();
  render(); renderChat(); if($("dTask").open) drawComments();
}
function subscribeChat(){
  S.sb.channel("chat")
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"mensagens"},p=>addMsg(p.new))
    .on("postgres_changes",{event:"DELETE",schema:"public",table:"mensagens"},p=>{ S.msgs=S.msgs.filter(m=>m.id!==p.old?.id); renderChat() })
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"comentarios"},p=>addComment(p.new))
    .on("postgres_changes",{event:"DELETE",schema:"public",table:"comentarios"},p=>{ S.comments=S.comments.filter(c=>c.id!==p.old?.id); if($("dTask").open) drawComments(); render() })
    .on("postgres_changes",{event:"*",schema:"public",table:"perfis"},async()=>{ const r=await S.sb.from("perfis").select("id,nome"); if(!r.error){ S.perfis=r.data; renderChat() } })
    .subscribe();
}
function addMsg(m){
  if(!m||S.msgs.some(x=>x.id===m.id)) return;
  S.msgs.push(m);
  const vendo=S.chat.open && S.chat.canal===m.canal && document.visibilityState==="visible";
  if(vendo) setChatRead(m.canal);
  else if(m.autor_id!==S.uid) toast(`${m.canal==="geral"?"Equipe · ":""}${m.autor}: ${m.texto.length>70?m.texto.slice(0,70)+"…":m.texto}`);
  renderChat(); renderBell();
}
function renderChat(){
  $("chatFab").hidden=!S.chatOk || S.chat.open;
  const n=chatUnreadTotal(); $("chatN").hidden=!n; $("chatN").textContent=n>9?"9+":n;
  renderBell();
  if(!S.chat.open) return;
  const c=S.chat.canal;
  $("chatBack").hidden=!c; $("chatForm").hidden=!c; $("chatTitle").textContent=c?canalName(c):"Conversas";
  if(!S.me){ $("chatBody").innerHTML=`<p class="muted chat-empty">Escolha seu nome no menu do canto de cima para conversar.</p>`; $("chatForm").hidden=true; return }
  if(!c){
    const r=chatRead(), last=k=>S.msgs.filter(m=>m.canal===k).pop();
    const row=(k,label,mono,sub)=>{ const l=last(k), u=unreadIn(k,r);
      return `<li><button type="button" class="chat-row ${u?"unread":""}" data-canal="${esc(k)}">${mono}
        <span class="cr-main"><b>${esc(label)}</b><small>${l?esc((l.autor_id===S.uid?"Você: ":k==="geral"?l.autor+": ":"")+l.texto):esc(sub)}</small></span>
        <span class="cr-side">${l?`<time>${quando(l.criado_em).replace("hoje ","")}</time>`:""}${u?`<span class="chat-badge">${u}</span>`:""}</span></button></li>` };
    const pessoas=TEAM.filter(p=>p.n!==S.me).map(p=>({p,uid:uidOf(p.n)}));
    const comConta=pessoas.filter(x=>x.uid).map(x=>({...x,k:dmCanal(x.uid)}))
      .sort((a,b)=>(last(b.k)?.criado_em||"").localeCompare(last(a.k)?.criado_em||"")||a.p.n.localeCompare(b.p.n,"pt"));
    const semConta=pessoas.filter(x=>!x.uid);
    $("chatBody").innerHTML=`<ul class="chat-list">${row("geral","Equipe",`<span class="mono">${ic("users")}</span>`,"Todo mundo da LUZIAC")}
      ${comConta.map(x=>row(x.k,x.p.n,av(x.p.n),x.p.role)).join("")}
      ${semConta.map(x=>`<li><div class="chat-row off">${av(x.p.n)}<span class="cr-main"><b>${esc(x.p.n)}</b><small>Ainda não entrou no Ops</small></span></div></li>`).join("")}</ul>`;
    return;
  }
  const msgs=S.msgs.filter(m=>m.canal===c); let lastDay="", lastAutor="";
  $("chatBody").innerHTML=msgs.length?`<div class="msgs">${msgs.map(m=>{
      const d=isoOf(new Date(m.criado_em)), mine=m.autor_id===S.uid;
      const sep=d!==lastDay?`<div class="day">${d===todayISO()?"Hoje":d===addDays(todayISO(),-1)?"Ontem":ddmm(d)}</div>`:"";
      const showName=!mine && c==="geral" && (m.autor!==lastAutor||sep);
      lastDay=d; lastAutor=m.autor;
      return `${sep}<div class="msg ${mine?"mine":""}">${showName?`<span class="who">${esc(m.autor)}</span>`:""}<div class="bub">${linkify(esc(m.texto))}<time>${hhmm(m.criado_em)}</time></div></div>`;
    }).join("")}</div>`:`<p class="muted chat-empty">${c==="geral"?"Nenhuma mensagem no grupo ainda. Diga oi para a equipe.":"Comece a conversa."}</p>`;
  const body=$("chatBody"); body.scrollTop=body.scrollHeight;
}
function openCanal(c){ S.chat.canal=c; if(c) setChatRead(c); renderChat(); if(c) setTimeout(()=>$("chatIn").focus(),30) }
$("chatFab").onclick=()=>{ S.chat.open=true; $("chatPanel").hidden=false; document.body.classList.add("chat-on"); openCanal(S.chat.canal) };
$("chatClose").onclick=()=>{ S.chat.open=false; $("chatPanel").hidden=true; document.body.classList.remove("chat-on"); renderChat() };
$("chatBack").onclick=()=>openCanal(null);
$("chatBody").addEventListener("click",e=>{ const b=e.target.closest("[data-canal]"); if(b) openCanal(b.dataset.canal) });
document.addEventListener("keydown",e=>{ if(e.key==="Escape" && S.chat.open && !document.querySelector("dialog[open]")) $("chatClose").click() });
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible" && S.chat.open && S.chat.canal){ setChatRead(S.chat.canal); renderChat() } });
const chatIn=$("chatIn");
chatIn.addEventListener("input",()=>{ chatIn.style.height="auto"; chatIn.style.height=Math.min(chatIn.scrollHeight,120)+"px" });
chatIn.addEventListener("keydown",e=>{ if(e.key==="Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); $("chatForm").requestSubmit() } });
$("chatForm").onsubmit=async e=>{
  e.preventDefault(); const txt=chatIn.value.trim(), c=S.chat.canal; if(!txt||!c||!S.me) return;
  chatIn.value=""; chatIn.style.height="auto";
  const r=await S.sb.from("mensagens").insert({canal:c, autor:S.me, texto:txt}).select().single();
  if(r.error){ chatIn.value=txt; toast("Não deu para enviar. Tente de novo."); return }
  addMsg(r.data); setChatRead(c);
};

/* ===== Sino de avisos: sua vez, vence amanhã, etapa sem dono ===== */
const BASE_TITLE=document.title;
function bellItems(){
  if(!S.me) return [];
  const out=[], amanha=addBiz(todayISO(),1), coord=S.me==="Carol"||S.me==="Pedro";
  S.tasks.filter(t=>t.status!=="feito").forEach(t=>{
    const list=items(t), n=nextItem(t); if(!n) return;
    const prev=list[list.indexOf(n)-1];
    if(n.resp===S.me){
      out.push({id:`vez:${t.id}:${n.id}`, k:"Sua vez", cls:"new", t, txt:`${n.texto}${n.prazo?` · até ${ddmm(n.prazo)}`:""}`, when:prev?.feitoEm||t.criadoEm||""});
      if(n.prazo===amanha && !n.cliente) out.push({id:`amanha:${t.id}:${n.id}:${n.prazo}`, k:"Vence amanhã", cls:"today", t, txt:n.texto, when:todayISO()});
    }
    if(!n.resp && coord) out.push({id:`semdono:${t.id}:${n.id}`, k:"Etapa sem dono", cls:"late", t, txt:n.texto, when:prev?.feitoEm||t.criadoEm||""});
  });
  (S.comments||[]).filter(c=>c.autor_id!==S.uid && (c.mencoes||[]).includes(S.me)).slice(-30).forEach(c=>{
    const t=S.tasks.find(x=>x.id===c.task_id);
    if(t) out.push({id:`men:${c.id}`, k:`${c.autor} te marcou`, cls:"", t, txt:c.texto.length>90?c.texto.slice(0,90)+"…":c.texto, when:c.criado_em});
  });
  return out.sort((a,b)=>(b.when||"").localeCompare(a.when||""));
}
const bellKey=()=>"ops-bell-"+slug(S.me||"");
function bellRead(){ try{ return new Set(JSON.parse(localStorage.getItem(bellKey())||"[]")) }catch(_){ return new Set() } }
function renderBell(){
  const list=bellItems(), read=bellRead(), n=list.filter(x=>!read.has(x.id)).length;
  $("bellN").hidden=!n; $("bellN").textContent=n>9?"9+":n;
  const total=n+chatUnreadTotal();
  document.title=total?`(${total}) ${BASE_TITLE}`:BASE_TITLE;
}
$("bellBtn").onclick=()=>{
  const list=bellItems(), read=bellRead();
  $("bellList").innerHTML=list.length?list.map(x=>`<li><button type="button" class="bell-it ${x.cls} ${read.has(x.id)?"":"unread"}" data-bell="${esc(x.t.id)}">
      <span class="k">${x.k}</span><span class="t">${esc(x.t.titulo)}</span><span class="s">${esc(clientName(x.t.cliente))} · ${esc(x.txt)}</span></button></li>`).join("")
    : `<li class="muted">Nenhum aviso por enquanto.</li>`;
  try{ localStorage.setItem(bellKey(), JSON.stringify(list.map(x=>x.id).concat([...read]).slice(0,600))) }catch(_){}
  $("dBell").showModal(); renderBell();
};
$("bellList").addEventListener("click",e=>{ const b=e.target.closest("[data-bell]"); if(b){ $("dBell").close(); openTask(S.tasks.find(t=>t.id===b.dataset.bell)) } });

/* ===== Modelos ===== */
function openTpl(m){
  S.editTpl=m?m.id:null; S.tplItems=m?(m.itens||[]).map(i=>({...i})):[{texto:"",resp:"",d:0}];
  $("dTplTitle").textContent=m?"Editar modelo":"Novo modelo"; $("mNome").value=m?.nome||""; $("mAncora").value=m?.ancora||"Entrega";
  $("mDel").hidden=!m; $("mConfirm").hidden=true; drawTpl(); $("dTpl").showModal();
}
function drawTpl(){
  $("mItems").classList.add("tpl");
  $("mItems").innerHTML=S.tplItems.map((i,ix)=>`<li data-ix="${ix}"><span class="num">${ix+1}</span>
    <input type="text" data-f="texto" value="${esc(i.texto)}" placeholder="Etapa" maxlength="120" aria-label="Etapa">
    <select data-f="resp" aria-label="Responsável padrão">${teamOptions(i.resp||"","Definir na tarefa")}</select>
    <input type="number" class="dnum" data-f="d" value="${i.d==null?"":esc(i.d)}" step="1" min="-60" max="60" placeholder="D" title="Prazo em dias úteis a partir da data base" aria-label="Prazo em dias úteis">
    <label class="clitog" title="Aprovação do cliente"><input type="checkbox" data-f="cliente" ${i.cliente?"checked":""}>cliente</label>
    <span class="mini"><button type="button" data-mv="-1" aria-label="Subir">↑</button><button type="button" data-mv="1" aria-label="Descer">↓</button><button type="button" data-rm aria-label="Remover">×</button></span></li>`).join("");
}
itemsEditor($("mItems"),()=>S.tplItems,drawTpl);
$("mAddItem").onclick=()=>{ S.tplItems.push({texto:"",resp:"",d:0}); drawTpl(); $("mItems").querySelector("li:last-child input")?.focus() };
$("fTpl").onsubmit=async e=>{
  e.preventDefault();
  const row={nome:$("mNome").value.trim(), ancora:$("mAncora").value.trim()||"Entrega",
    itens:S.tplItems.filter(i=>(i.texto||"").trim()).map(i=>({...i, texto:i.texto.trim(), resp:i.resp||"",
      d:(i.d===""||i.d==null||isNaN(Number(i.d)))?null:Number(i.d), cliente:!!i.cliente, aprov:!!i.cliente}))};
  if(!row.nome) return;
  let r=S.editTpl?await S.sb.from("templates").update(row).eq("id",S.editTpl):await S.sb.from("templates").insert(row);
  if(r.error && /ancora/.test(r.error.message||"")){ delete row.ancora; r=S.editTpl?await S.sb.from("templates").update(row).eq("id",S.editTpl):await S.sb.from("templates").insert(row) }
  if(!r.error){ $("dTpl").close(); loadAll() }
};
$("mDel").onclick=()=>{ $("mConfirm").hidden=false };
$("mDelNo").onclick=()=>{ $("mConfirm").hidden=true };
$("mDelYes").onclick=async()=>{ await S.sb.from("templates").delete().eq("id",S.editTpl); $("dTpl").close(); loadAll() };

/* ===== Clientes ===== */
$("fClient").onsubmit=async e=>{
  e.preventDefault(); const name=$("cNome").value.trim(); if(!name) return;
  let id=slug(name)||"cliente"; if(S.clients.some(c=>c.id===id)) id+="-"+uid().slice(0,4);
  const r=await S.sb.from("clients").insert({id,name}); if(!r.error){ $("dClient").close(); loadAll() }
};

/* ===== Login e identidade ===== */
function askWho(){
  $("whoGrid").innerHTML=TEAM.map(p=>`<button type="button" data-who="${esc(p.n)}">${av(p.n)}<span><b>${p.n}</b><small>${p.role}</small></span></button>`).join("");
  $("dWho").showModal();
}
$("whoGrid").onclick=async e=>{ const b=e.target.closest("[data-who]"); if(!b) return;
  S.me=b.dataset.who; await S.sb.auth.updateUser({data:{nome:S.me}}); await syncPerfil(); loadChat(); $("dWho").close(); render() };
$("dWho").addEventListener("cancel",e=>e.preventDefault());
$("meBtn").onclick=()=>{ $("dMeTitle").textContent=S.me||"Sua conta"; $("dMeEmail").textContent=S.email; $("dMe").showModal() };
$("changeWho").onclick=()=>{ $("dMe").close(); askWho() };
$("changePass").onclick=()=>{ $("dMe").close(); openPass() };

/* ===== Senha: trocar a própria e "esqueci minha senha" ===== */
function toast(msg){ const t=$("toast"); t.textContent=msg; t.hidden=false; clearTimeout(toast.t); toast.t=setTimeout(()=>{ t.hidden=true },4000) }
function openPass(){
  $("pNew").value=$("pNew2").value=""; $("pErr").hidden=true; $("pBtn").disabled=false;
  $("dPass").showModal(); setTimeout(()=>$("pNew").focus(),30);
}
$("fPass").onsubmit=async e=>{
  e.preventDefault();
  const a=$("pNew").value, b=$("pNew2").value, err=m=>{ $("pErr").hidden=false; $("pErr").textContent=m; $("pBtn").disabled=false };
  if(a.length<8) return err("A senha precisa ter pelo menos 8 caracteres.");
  if(a!==b) return err("As duas senhas não são iguais.");
  $("pBtn").disabled=true;
  const {error}=await S.sb.auth.updateUser({password:a});
  if(error){ const m=error.message||"";
    if(/different from the old|same/i.test(m)) return err("Essa é a senha que você já usa. Escolha outra.");
    if(/weak|short|characters/i.test(m)) return err("Senha fraca. Use mais caracteres, misturando letras e números.");
    if(/reauth|recent/i.test(m)) return err("Por segurança, saia, entre de novo e troque a senha logo em seguida.");
    return err("Não deu para trocar agora. Tente de novo em instantes.") }
  $("dPass").close(); toast("Senha trocada.");
};
$("logout").onclick=async()=>{ await S.sb.auth.signOut(); location.hash=""; location.reload() };
$("newTask").onclick=()=>openTask(null, S.route.client?{cliente:S.route.client}:S.route.person?{responsavel:S.route.person}:{});


/* ===== Fundo animado do login: pulsos pela grade, quadradinhos acendendo, brilho no mouse ===== */
const BG=(function(){
  const cv=$("bgfx"); if(!cv||!cv.getContext) return {start(){},stop(){}};
  const ctx=cv.getContext("2d"), G=44, reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* celular/toque: versão leve (resolução 1x, menos elementos, ~30 quadros por segundo) */
  const lite=matchMedia("(pointer: coarse)").matches||innerWidth<760;
  let w=0,h=0,dpr=1,raf=0,running=false,paused=false,pulses=[],cells=[],mx=-999,my=-999,tx=-999,ty=-999,last=0,acc=0;
  const light=()=>document.documentElement.dataset.mode==="light";
  function size(force){
    /* o teclado do celular muda só a altura: ignora para não refazer a tela a cada toque */
    if(!force && innerWidth===w) return;
    dpr=lite?1:Math.min(devicePixelRatio||1,2); w=innerWidth; h=Math.max(innerHeight,screen.height||0); cv.width=w*dpr; cv.height=h*dpr; ctx.setTransform(dpr,0,0,dpr,0,0) }
  function newPulse(){
    const horiz=Math.random()<.5, dir=Math.random()<.5?1:-1, speed=120+Math.random()*220;
    const line=horiz?Math.floor(Math.random()*(h/G+1))*G:Math.floor(Math.random()*(w/G+1))*G;
    const len=(horiz?w:h)+400, start=dir>0?-200:len-200;
    return {horiz,dir,speed,line,pos:start,len,tail:90+Math.random()*160,hue:Math.random()<.8?"251,37,118":"255,141,185"};
  }
  function newCell(){ return {x:Math.floor(Math.random()*(w/G))*G, y:Math.floor(Math.random()*(h/G))*G, t:0, life:1.6+Math.random()*2.4, big:Math.random()<.15} }
  function frame(now){
    if(!running) return;
    raf=requestAnimationFrame(frame);
    if(paused) { last=now; return }
    const step=(now-(last||now))/1000; last=now;
    if(lite){ acc+=step; if(acc<1/30) return; }
    const dt=Math.min(.05,lite?acc:step); acc=0;
    ctx.clearRect(0,0,w,h);
    const L=light(), base=L?"20,18,20":"255,255,255";
    // brilho que segue o mouse (suave)
    tx+=(mx-tx)*.08; ty+=(my-ty)*.08;
    if(tx>-500){ const g=ctx.createRadialGradient(tx,ty,0,tx,ty,320); g.addColorStop(0,`rgba(251,37,118,${L?.10:.16})`); g.addColorStop(1,"rgba(251,37,118,0)"); ctx.fillStyle=g; ctx.fillRect(tx-320,ty-320,640,640) }
    // quadradinhos acendendo
    while(cells.length<Math.round(w*h/(lite?60000:26000))) cells.push(newCell());
    cells=cells.filter(c=>{ c.t+=dt; const p=c.t/c.life; if(p>=1) return false;
      const a=Math.sin(p*Math.PI)*(c.big?.55:.35);
      ctx.fillStyle=c.big?`rgba(251,37,118,${a})`:`rgba(${base},${a*(L?.35:.22)})`;
      const s=c.big?G-2:7; ctx.fillRect(c.x+(G-s)/2,c.y+(G-s)/2,s,s); return true });
    // pulsos correndo pelas linhas da grade
    while(pulses.length<(lite?4:Math.max(6,Math.round((w+h)/260)))) pulses.push(newPulse());
    pulses=pulses.filter(p=>{ p.pos+=p.speed*p.dir*dt;
      const head=p.pos, tail=p.pos-p.tail*p.dir;
      const [x1,y1,x2,y2]=p.horiz?[tail,p.line,head,p.line]:[p.line,tail,p.line,head];
      const g=ctx.createLinearGradient(x1,y1,x2,y2); g.addColorStop(0,`rgba(${p.hue},0)`); g.addColorStop(1,`rgba(${p.hue},${L?.7:.9})`);
      ctx.strokeStyle=g; ctx.lineWidth=1.5; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
      ctx.fillStyle=`rgba(${p.hue},1)`; ctx.fillRect((p.horiz?head:p.line)-2,(p.horiz?p.line:head)-2,4,4);
      return p.dir>0?tail<p.len:tail>-200 });
  }
  const move=e=>{ mx=e.clientX; my=e.clientY; if(tx<-500){ tx=mx; ty=my } };
  return {
    pause(v){ paused=v },
    start(){ if(reduce||running) return; running=true; w=0; size(true); document.body.classList.add("on-login"); if(lite) document.body.classList.add("lite");
      addEventListener("resize",size); addEventListener("pointermove",move); last=0; raf=requestAnimationFrame(frame) },
    stop(){ running=false; cancelAnimationFrame(raf); document.body.classList.remove("on-login","lite");
      removeEventListener("resize",size); removeEventListener("pointermove",move); ctx.clearRect(0,0,w,h) }
  };
})();
document.addEventListener("visibilitychange",()=>{ if(!$("login").hidden){ document.hidden?BG.stop():BG.start() } });
/* enquanto digita no login, a animação pausa: o toque e o teclado ficam leves */
$("fLogin").addEventListener("focusin",()=>BG.pause(true));
$("fLogin").addEventListener("focusout",()=>setTimeout(()=>{ if(!$("fLogin").contains(document.activeElement)) BG.pause(false) },50));

function start(session){
  BG.stop(); $("login").hidden=true; $("app").hidden=false;
  S.email=session.user.email||""; S.uid=session.user.id||"";
  S.me=person(session.user.user_metadata?.nome)?.n||null;
  S.route=parseRoute(); render(); loadAll().then(()=>{ if(!S.me) askWho(); else syncPerfil(); loadChat() }); subscribe(); subscribeChat();
  window.addEventListener("beforeunload",markSeen);
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden") markSeen() });
}
$("fLogin").onsubmit=async e=>{
  e.preventDefault(); $("lErr").hidden=true; $("lBtn").disabled=true;
  const {error}=await S.sb.auth.signInWithPassword({email:$("lEmail").value.trim(),password:$("lPass").value});
  $("lBtn").disabled=false;
  if(error){ $("lErr").hidden=false; $("lErr").textContent="E-mail ou senha incorretos." }
};

(async()=>{
  const cfg=window.OPS_CONFIG||{};
  if(!cfg.supabaseUrl||!cfg.supabaseAnonKey||!window.supabase){ $("login").hidden=false; $("lErr").hidden=false; $("lErr").textContent="Sistema ainda não configurado."; return }
  /* sessão guardada no navegador (vale para todas as abas) e renovada sozinha */
  S.sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,
    {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:false, storage:window.localStorage}});
  let started=false, shown=false;
  const showLogin=()=>{ if(started||shown) return; shown=true; $("login").hidden=false; BG.start() };
  /* espera o Supabase ler/renovar a sessão salva (INITIAL_SESSION) antes de decidir mostrar o login */
  S.sb.auth.onAuthStateChange((ev,session)=>{
    setTimeout(()=>{
      if(session && !started){ started=true; start(session) }
      else if(!session && ev==="INITIAL_SESSION") showLogin();
      else if(ev==="SIGNED_OUT" && started) location.reload();
    },0);
  });
  setTimeout(async()=>{ if(started||shown) return; const {data}=await S.sb.auth.getSession(); if(data.session){ if(!started){ started=true; start(data.session) } } else showLogin() },4000);
})();
