-- LUZIAC Ops — atualização 07: produtos da Lopes ABC e da Lopes LIL na Torre de controle
-- Cole tudo no SQL Editor do Supabase e clique em Run (uma vez só). Não apaga nada.
-- Os produtos, as verbas e as datas "Válida até" vêm dos painéis (lopesabc / lopeslil.luziac.com.br).

alter table public.torre_contas add column if not exists grupo      text;    -- ex.: Black November
alter table public.torre_contas add column if not exists verba      numeric; -- verba do produto no painel
alter table public.torre_contas add column if not exists valido_ate date;    -- "Válida até" do painel

notify pgrst, 'reload schema';
