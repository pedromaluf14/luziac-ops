# LUZIAC Ops — instruções para o Claude

Sistema interno da **LUZIAC** (agência de marketing imobiliário): tarefas da equipe com checklist por etapa,
visão por cliente e por pessoa, modelos de tarefa e a **Torre de controle** (alertas das campanhas).
Quem pede ajustes é a equipe da LUZIAC, em português, sem jargão técnico. Responda em português.

## Como funciona
- **Tela**: `index.html` + `style.css` + `app.js`, sem build, publicados pelo GitHub Pages (`main` / raiz).
  Endereço: https://ops.luziac.com.br (arquivo `CNAME`; o endereço antigo do github.io redireciona)
- **Dados e login**: Supabase (projeto "LUZIAC Ops", região São Paulo). URL e chave pública em `config.js`
  (a chave publishable é feita para o navegador; quem protege os dados é o login + RLS).
- **Banco**: os arquivos em `supabase/` são aplicados à mão, em ordem, no SQL Editor do Supabase.
  Mudança de estrutura = **novo arquivo numerado** (`04-...sql`), nunca editar um que já rodou.
  Avise a pessoa que ela precisa rodar o arquivo; o Claude não acessa o Supabase daqui.
- **Torre de controle**: `scripts/torre.py`, rodando de hora em hora em `.github/workflows/torre.yml`.
  Busca Meta Ads e Google Ads no Windsor.ai e grava na tabela `alertas` com a secret key.
  Também grava `torre_contas` (uma linha por conta: gasto/leads 7d e 7d anteriores, série de 14 dias, saldo,
  dias de verba e saúde = pior alerta ativo da conta, ou "parada" sem gasto), que alimenta os gráficos da Torre
  (KPIs, "Quanto tempo a verba aguenta", cards de saúde com minigráfico) e o bloco "Campanhas" na página do cliente.
  Toda conta que investiu nos últimos 14 dias aparece; sem limite de gastos (ou Google) aparece só com o ritmo R$/dia.
- **Lopes ABC e Lopes LIL = por produto** (abas próprias na Torre). Os produtos, verbas (`seedTotal`, já sem os 13%),
  datas `VERBA_VALID_UNTIL` e a Black November (`BN_PRODUCTS`) são lidos **dos painéis** (lopesabc/lopeslil.luziac.com.br:
  `index.html` + `metrics.json`, lista `DASHES` em `scripts/torre.py`), com as mesmas regras deles. Mudou verba no painel,
  a Torre acompanha sozinha. Linhas com `plataforma='produto'` em `torre_contas` (colunas `grupo`, `verba`, `valido_ate`, SQL 07).
  Verba de produto só alerta/fica laranja se acabar **antes** da data "Válida até" (acabar junto com a renovação é o plano).
- **Dias sempre inteiros, arredondados para baixo** (`Math.floor` / `math.floor`), em tela e nos alertas.
  Secrets do repositório: `WINDSOR_API_KEY`, `SUPABASE_SERVICE_KEY`. **Nunca** peça essas chaves no chat
  nem as coloque no código.

## Regras do produto (não quebrar)
- **Simples acima de tudo.** A equipe não é técnica; nada que assuste ou dê trabalho extra. Poucos campos, poucas etapas.
- Tarefa = card com cliente, responsável, entrega e **checklist de etapas, cada uma com dono e prazo**.
  A tarefa fica "com" quem tem a **próxima etapa pendente** (`holder()` em `app.js`); é isso que alimenta
  os avisos "Para você" e o perfil da pessoa.
- Etapas do Kanban (`COLS`): A fazer → Em andamento → Aguardando cliente → Concluído. Mudam sozinhas pelo checklist
  (`autoStatus`): se a próxima etapa é de aprovação do cliente (`cliente:true`), o card vai para Aguardando cliente
  e esses dias **não contam como atraso** (`waitingClient`).
- **Prazos por etapa** (proposta da Carol, nov/2026): cada etapa do modelo tem `resp` (dono), `alt` (segunda opção,
  troca com ⇄), `d` (prazo em **dias úteis** a partir da data base: −5 = 5 dias antes, 0 = no dia, 1 = depois) e flags:
  `cliente`/`aprov` (botões Aprovado / Pediu ajustes; ajustes criam "Ajustes · rodada N" + nova aprovação, dono em `ajusteResp`),
  `link` (só conclui com esse link em Links, ex.: Drive) e `gera` (ao concluir, pergunta quantas peças e cria tarefas desse modelo).
  A data base do modelo tem nome próprio (`templates.ancora`: Entrega, Dia da gravação, Início) e fica em `tasks.meta.base`;
  a entrega final (`tasks.prazo`) é a data da última etapa. Datas mudadas à mão na etapa ficam fixas (`fixo`).
- Gravação → Edição: decupagem concluída cria uma Edição por peça, herdando cliente, links e notas;
  as tarefas se ligam por `meta.origem` (na Edição) e `meta.filhas` (na Gravação).
- Avisos: sino no topo (Sua vez, Vence amanhã, Etapa sem dono para Carol e Pedro), calculado no navegador;
  o "lido" fica no navegador de cada um. Sem Google Chat por decisão do Pedro (tudo dentro do Ops).
- Chat (balão no canto inferior direito): grupo "Equipe" (`canal='geral'`) e conversas individuais (`canal='dm:<uuidA>:<uuidB>'`,
  uuids das contas de login em ordem). Privacidade garantida pelo **banco** (RLS em `mensagens`: só lê conversa individual
  quem tem o próprio uuid no canal). `perfis` liga conta ↔ nome da equipe (cada um grava o próprio no login / "Quem é você?").
  Pessoa que ainda não entrou no Ops aparece como "Ainda não entrou" (não dá para mandar mensagem antes).
  Não lidas: marcador por conversa no navegador de cada um. Sem anexos por enquanto.
- Comentários: conversa dentro de cada tarefa (`comentarios`), com @nome; quem é marcado recebe aviso no sino.
- Senhas: só interno, por decisão do Pedro. Cada um troca a própria em "Trocar minha senha" (menu do nome, `updateUser`).
  Quem esqueceu fala com o Pedro ou a Carol, que redefinem no SQL Editor:
  `update auth.users set encrypted_password = crypt('nova', gen_salt('bf')) where email = '...';`. Sem recuperação por e-mail.
- Equipe e funções: `TEAM` em `app.js`. Cada pessoa escolhe o próprio nome no primeiro acesso (`user_metadata.nome`).
- Clientes ficam na tabela `clients` (id = slug). "Remover cliente" (página do cliente) **arquiva** (`clients.arquivado`),
  não apaga: some das listas e do seletor, mas as tarefas antigas mantêm o nome; reativa em Clientes → Arquivados.
  Nunca apagar cliente de verdade pela tela. Contas de anúncio → cliente: `ACCOUNT_CLIENT` / `NAME_HINTS` em `scripts/torre.py`.
- Visual = padrão LUZIAC dos painéis: grafite + magenta `#FB2576`, fonte Epilogue, escuro por padrão com
  interruptor de modo claro. Logos em `assets/`. Funciona no celular (~390px) sem rolagem horizontal.

## Regras das campanhas (Torre de controle)
- Os números têm que bater com o Gerenciador de Anúncios. **Lead = "Leads (formulário)"**:
  campo Windsor `actions_onsite_conversion_lead_grouped` (nunca `actions_lead`).
- Semana = 7 dias completos até ontem, comparada com os 7 anteriores. CPL = gasto ÷ leads do período.
- Verba: dias de fôlego = (limite de gastos − valor gasto) ÷ gasto médio dos últimos 7 dias (valores do Meta em centavos ÷ 100).
- Só alertas que pedem ação; nada de alarme falso. Limites no topo de `scripts/torre.py`.
- Se uma plataforma falhar no Windsor, os alertas dela **não** são dados como resolvidos.

## Ao mudar o código
1. `git pull --rebase` antes de começar (mais de uma pessoa trabalha aqui).
2. Teste localmente (servidor estático + navegador headless, com um Supabase simulado), em escuro, claro e celular.
3. Atualize o `?v=` de `style.css`, `config.js` e `app.js` no `index.html` (evita o navegador misturar versão antiga e nova).
4. Commit e push em `main`. O Pages publica em ~1 min; peça Ctrl+F5.
5. Para rodar a Torre na hora: `gh api -X POST repos/pedromaluf14/luziac-ops/actions/workflows/torre.yml/dispatches -f ref=main`.
