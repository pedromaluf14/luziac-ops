-- LUZIAC Ops — atualização 06: números de cada conta para os gráficos da Torre de controle
-- Cole tudo no SQL Editor do Supabase e clique em Run (uma vez só). Não apaga nada.
-- Quem escreve aqui é a rotina do GitHub (scripts/torre.py) com a secret key; a equipe logada só lê.

create table if not exists public.torre_contas (
  id            text primary key,          -- plataforma:id da conta
  cliente       text references public.clients(id) on delete set null,
  conta         text,
  plataforma    text not null,             -- meta | google
  gasto_7d      numeric not null default 0,
  leads_7d      numeric not null default 0,
  gasto_ant     numeric not null default 0, -- 7 dias anteriores
  leads_ant     numeric not null default 0,
  ritmo_dia     numeric,                   -- gasto médio por dia (últimos 7)
  saldo         numeric,                   -- quanto falta até o limite de gastos (Meta)
  dias_verba    numeric,                   -- saldo ÷ ritmo (null = sem limite definido)
  serie         jsonb not null default '[]'::jsonb,  -- 14 dias: [{"d":"2026-11-20","g":120.5,"l":4}, ...]
  saude         text not null default 'ok', -- ok | atencao | urgente | parada
  atualizado_em timestamptz not null default now()
);

alter table public.torre_contas enable row level security;
drop policy if exists "equipe le contas da torre" on public.torre_contas;
create policy "equipe le contas da torre" on public.torre_contas for select to authenticated using (true);

alter publication supabase_realtime add table public.torre_contas;

-- Clientes que saíram: ficam arquivados (somem das listas, mas as tarefas antigas continuam com o nome)
alter table public.clients add column if not exists arquivado boolean not null default false;
