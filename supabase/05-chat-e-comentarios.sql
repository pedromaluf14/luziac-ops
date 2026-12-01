-- LUZIAC Ops — atualização 05: chat (Equipe + conversas individuais) e comentários nas tarefas
-- Cole tudo no SQL Editor do Supabase e clique em Run (uma vez só). Não apaga nada.
--
-- Privacidade: cada mensagem fica presa à CONTA de login de quem enviou (não ao nome escolhido).
-- Conversa individual = canal "dm:<id da conta A>:<id da conta B>", e só essas duas contas conseguem ler.
-- O grupo "geral" e os comentários das tarefas são visíveis para toda a equipe logada.

-- 1) Perfis: liga a conta de login ao nome da pessoa na equipe (cada um só altera o próprio)
create table if not exists public.perfis (
  id            uuid primary key references auth.users(id) on delete cascade,
  nome          text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.perfis enable row level security;
drop policy if exists "equipe le perfis"      on public.perfis;
drop policy if exists "cada um cria o seu"    on public.perfis;
drop policy if exists "cada um edita o seu"   on public.perfis;
create policy "equipe le perfis"    on public.perfis for select to authenticated using (true);
create policy "cada um cria o seu"  on public.perfis for insert to authenticated with check (id = auth.uid());
create policy "cada um edita o seu" on public.perfis for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- 2) Mensagens do chat
create table if not exists public.mensagens (
  id        bigint generated always as identity primary key,
  canal     text not null,                                   -- 'geral' ou 'dm:<uuid>:<uuid>'
  autor_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  autor     text not null,
  texto     text not null check (char_length(texto) between 1 and 4000),
  criado_em timestamptz not null default now()
);
create index if not exists mensagens_canal_data on public.mensagens (canal, criado_em desc);
alter table public.mensagens enable row level security;
drop policy if exists "le grupo e as proprias conversas" on public.mensagens;
drop policy if exists "envia como si mesmo"             on public.mensagens;
drop policy if exists "apaga a propria mensagem"        on public.mensagens;
create policy "le grupo e as proprias conversas" on public.mensagens for select to authenticated
  using (canal = 'geral' or (canal like 'dm:%' and position(auth.uid()::text in canal) > 0));
create policy "envia como si mesmo" on public.mensagens for insert to authenticated
  with check (autor_id = auth.uid() and (canal = 'geral' or (canal like 'dm:%' and position(auth.uid()::text in canal) > 0)));
create policy "apaga a propria mensagem" on public.mensagens for delete to authenticated using (autor_id = auth.uid());

-- 3) Comentários nas tarefas (com @menções)
create table if not exists public.comentarios (
  id        bigint generated always as identity primary key,
  task_id   uuid not null references public.tasks(id) on delete cascade,
  autor_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  autor     text not null,
  texto     text not null check (char_length(texto) between 1 and 4000),
  mencoes   text[] not null default '{}',
  criado_em timestamptz not null default now()
);
create index if not exists comentarios_task on public.comentarios (task_id, criado_em);
alter table public.comentarios enable row level security;
drop policy if exists "equipe le comentarios"      on public.comentarios;
drop policy if exists "comenta como si mesmo"      on public.comentarios;
drop policy if exists "apaga o proprio comentario" on public.comentarios;
create policy "equipe le comentarios"      on public.comentarios for select to authenticated using (true);
create policy "comenta como si mesmo"      on public.comentarios for insert to authenticated with check (autor_id = auth.uid());
create policy "apaga o proprio comentario" on public.comentarios for delete to authenticated using (autor_id = auth.uid());

-- 4) Ao vivo (as regras acima também valem para o ao vivo: ninguém recebe conversa individual dos outros)
alter publication supabase_realtime add table public.mensagens, public.comentarios, public.perfis;
