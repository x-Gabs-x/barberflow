-- BS 2.10. Executar depois de 20261203_edicao_atendimento_registrado.sql.
begin;

alter table public.atendimento add column if not exists revisao uuid not null default gen_random_uuid();
alter table public.comprovante add column if not exists ativo boolean not null default true;
alter table public.comprovante add column if not exists hash_conteudo text;
alter table public.comprovante add column if not exists revisao_atendimento uuid;

-- Preserva todos os arquivos e torna vigente apenas o mais recente por venda.
with ordenados as (
  select id, row_number() over (partition by atendimento_id order by criado_em desc nulls last, id desc) as ordem
  from public.comprovante where ativo
)
update public.comprovante c set ativo = false from ordenados o where c.id = o.id and o.ordem > 1;
create unique index if not exists comprovante_um_ativo_por_atendimento
  on public.comprovante (atendimento_id) where ativo;

create or replace function public.bf_atendimento_revisao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.revisao := gen_random_uuid();
  -- Alteração do total após anexar, ou mudança de cliente/pagamento de venda registrada,
  -- exige reconferir o comprovante. Histórico não é excluído.
  if new.valor_total is distinct from old.valor_total
     or (old.status = 'registrado' and new.status = 'registrado' and
         (new.forma_pagamento is distinct from old.forma_pagamento or new.cliente_id is distinct from old.cliente_id)) then
    update public.comprovante set ativo = false where atendimento_id = old.id and ativo;
  end if;
  return new;
end;
$$;
revoke all on function public.bf_atendimento_revisao() from public, anon, authenticated;
drop trigger if exists atendimento_revisao_bs210 on public.atendimento;
create trigger atendimento_revisao_bs210 before update on public.atendimento
for each row execute function public.bf_atendimento_revisao();

-- Substitui o gatilho BS 2.8, mantendo o bloqueio na mesma linha da venda.
create or replace function public.bf_comprovante_status_editavel()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text; v_revisao uuid;
begin
  select status, revisao into v_status, v_revisao from public.atendimento where id = new.atendimento_id for update;
  if not found then raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_status not in ('em_andamento', 'registrado') then
    raise exception 'BF_ATENDIMENTO_FECHADO' using errcode = 'P0001';
  end if;
  if new.revisao_atendimento is distinct from v_revisao then
    raise exception 'BF_REVISAO_DESATUALIZADA' using errcode = 'P0001';
  end if;
  -- Reenvio do mesmo conteúdo vigente não gera outra linha.
  if new.hash_conteudo is not null and exists (
    select 1 from public.comprovante where atendimento_id = new.atendimento_id and ativo and hash_conteudo = new.hash_conteudo
  ) then return null; end if;
  update public.comprovante set ativo = false where atendimento_id = new.atendimento_id and ativo;
  new.ativo := true;
  update public.atendimento set revisao = gen_random_uuid() where id = new.atendimento_id;
  return new;
end;
$$;
revoke all on function public.bf_comprovante_status_editavel() from public, anon, authenticated;

-- Validação exige a revisão realmente exibida à recepção, sob bloqueio de linha.
create or replace function public.bf_recepcao_validar_revisao(p_id uuid, p_estabelecimento uuid, p_usuario uuid, p_revisao uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_status text; v_revisao uuid;
begin
  if not exists (select 1 from public.vinculo where usuario_id = p_usuario and estabelecimento_id = p_estabelecimento and perfil = 'recepcao' and status = 'ativo') then
    raise exception 'BF_RECEPCAO_SEM_PERMISSAO' using errcode = 'P0001';
  end if;
  select status, revisao into v_status, v_revisao from public.atendimento where id = p_id and estabelecimento_id = p_estabelecimento for update;
  if not found then raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_status <> 'registrado' then raise exception 'BF_STATUS_INVALIDO' using errcode = 'P0001'; end if;
  if p_revisao is distinct from v_revisao then raise exception 'BF_REVISAO_DESATUALIZADA' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.comprovante where atendimento_id = p_id and ativo) then
    raise exception 'BF_COMPROVANTE_OBRIGATORIO' using errcode = 'P0001';
  end if;
  update public.atendimento set status = 'validado_recepcao', validado_recepcao_por = p_usuario, validado_recepcao_em = now(), justificativa_rejeicao = null where id = p_id;
  return p_id;
end;
$$;
revoke all on function public.bf_recepcao_validar_revisao(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bf_recepcao_validar_revisao(uuid, uuid, uuid, uuid) to service_role;
-- Impede que a assinatura antiga contorne a conferência por revisão.
revoke execute on function public.bf_recepcao_validar(uuid, uuid, uuid) from service_role, public, anon, authenticated;
commit;
