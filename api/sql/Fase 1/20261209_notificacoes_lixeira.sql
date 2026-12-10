alter table public.notificacao_atendimento
  add column if not exists excluida_em timestamptz;

create index if not exists notificacao_atendimento_lixeira_idx
  on public.notificacao_atendimento (estabelecimento_id, usuario_id, excluida_em, criado_em desc);
