-- LUZIAC Ops — atualização 04: prazo por etapa, links na tarefa, Gravação → Edição e modelos da Carol
-- Cole tudo no SQL Editor do Supabase e clique em Run (uma vez só).
-- O aviso de "operação destrutiva" é por causa da troca dos modelos antigos "Criativo estático" e "Gravação"
-- pelas versões novas (com dono e prazo). Nenhuma tarefa é apagada.

-- 1) Tarefas: links (Drive, roteiro, arte…) e informações extras (data base do modelo, ligação Gravação ↔ Edição)
alter table public.tasks add column if not exists links jsonb not null default '[]'::jsonb;
alter table public.tasks add column if not exists meta  jsonb not null default '{}'::jsonb;

-- 2) Modelos: a partir de qual data os prazos são contados e a ordem na lista
alter table public.templates add column if not exists ancora text not null default 'Entrega';
alter table public.templates add column if not exists ordem  int  not null default 100;

-- 3) Modelos da Carol. Em cada etapa: resp = quem faz, alt = segunda opção (troca com um clique),
--    d = prazo em dias úteis a partir da data base (-5 = 5 dias antes, 0 = no dia, 1 = 1 dia depois),
--    cliente/aprov = aprovação do cliente (card vai para "Aguardando cliente" e ganha os botões
--    Aprovado / Pediu ajustes), ajusteResp = quem faz os ajustes se o cliente pedir,
--    link = link obrigatório antes de concluir, gera = cria tarefas desse modelo ao concluir.
delete from public.templates where nome in ('Criativo estático','Gravação');

insert into public.templates (nome, ancora, ordem, itens)
select v.nome, v.ancora, v.ordem, v.itens from (values
  ('Calendário editorial mensal', 'Entrega', 1, '[
    {"texto":"Calendário editorial","resp":"Carol","d":-10},
    {"texto":"Artes e vídeos","resp":"Jéssica","d":-5},
    {"texto":"Aprovação","resp":"Pedro","d":-3},
    {"texto":"Programação dos conteúdos","resp":"Luiza","d":0}]'::jsonb),
  ('Criativo estático (tráfego)', 'Entrega', 2, '[
    {"texto":"Copy","resp":"Luiza","d":-5},
    {"texto":"Arte","resp":"Jéssica","d":-3},
    {"texto":"Aprovação interna","resp":"Carol","d":-2},
    {"texto":"Aprovação cliente","resp":"Pedro","d":-1,"cliente":true,"aprov":true,"ajusteResp":"Jéssica"},
    {"texto":"Subir nas campanhas","resp":"Pedro","d":0}]'::jsonb),
  ('Carrossel orgânico', 'Entrega', 3, '[
    {"texto":"Roteiro e copy","resp":"Luiza","d":-6},
    {"texto":"Design","resp":"Jéssica","d":-3},
    {"texto":"Revisão","resp":"Carol","d":-2},
    {"texto":"Aprovação cliente","resp":"","d":-1,"cliente":true,"aprov":true,"ajusteResp":"Jéssica"},
    {"texto":"Agendamento","resp":"Luiza","d":0}]'::jsonb),
  ('Gravação', 'Dia da gravação', 4, '[
    {"texto":"Agendamento da gravação","resp":"João","alt":"Carol","d":-7},
    {"texto":"Roteiros","resp":"Luiza","d":-5},
    {"texto":"Aprovação dos roteiros","resp":"Pedro","alt":"Carol","d":-3},
    {"texto":"Gravação","resp":"João","d":0},
    {"texto":"Decupagem e organização no Drive","resp":"João","d":1,"link":"Drive","gera":"Edição"}]'::jsonb),
  ('Edição', 'Início', 5, '[
    {"texto":"Edição","resp":"João","d":3},
    {"texto":"Aprovação interna","resp":"Pedro","d":4},
    {"texto":"Aprovação cliente","resp":"Carol","d":6,"cliente":true,"aprov":true,"ajusteResp":"João"}]'::jsonb),
  ('Landing page', 'Entrega', 6, '[
    {"texto":"Estrutura e copy","resp":"Luiza","d":-10},
    {"texto":"Layout","resp":"Jéssica","d":-7},
    {"texto":"Desenvolvimento","resp":"Franklin","d":-3},
    {"texto":"Revisão","resp":"Carol","d":-2},
    {"texto":"Aprovação cliente","resp":"","d":-1,"cliente":true,"aprov":true,"ajusteResp":"Franklin"},
    {"texto":"Publicar","resp":"Franklin","d":0},
    {"texto":"Instalar pixel","resp":"Pedro","d":0}]'::jsonb),
  ('Material offline', 'Entrega', 7, '[
    {"texto":"Copy","resp":"Luiza","d":-8},
    {"texto":"Arte","resp":"Jéssica","d":-5},
    {"texto":"Aprovação cliente","resp":"","d":-3,"cliente":true,"aprov":true,"ajusteResp":"Jéssica"},
    {"texto":"Fechamento de arquivo","resp":"Jéssica","d":-2},
    {"texto":"Envio pra gráfica","resp":"Carol","d":0}]'::jsonb),
  ('Ajuste de campanha', 'Entrega', 8, '[
    {"texto":"Diagnóstico","resp":"Pedro","d":-1},
    {"texto":"Novo criativo, se precisar","resp":"Jéssica","d":-1},
    {"texto":"Subir","resp":"Pedro","d":0}]'::jsonb)
) as v(nome, ancora, ordem, itens)
where not exists (select 1 from public.templates t where t.nome = v.nome);
