begin;

-- Permite que o dono valide diretamente um atendimento registrado, com as
-- mesmas garantias de revisão e comprovante exigidas da recepção.
create or replace function public.bf_recepcao_validar_revisao(p_id uuid, p_estabelecimento uuid, p_usuario uuid, p_revisao uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_status text; v_revisao uuid; v_perfil text;
begin
  select perfil into v_perfil
  from public.vinculo
  where usuario_id = p_usuario
    and estabelecimento_id = p_estabelecimento
    and perfil in ('recepcao', 'dono')
    and status = 'ativo'
  order by (perfil = 'dono') desc
  limit 1;
  if not found then
    raise exception 'BF_RECEPCAO_SEM_PERMISSAO' using errcode = 'P0001';
  end if;

  select status, revisao into v_status, v_revisao
  from public.atendimento
  where id = p_id and estabelecimento_id = p_estabelecimento
  for update;
  if not found then raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_status <> 'registrado' then raise exception 'BF_STATUS_INVALIDO' using errcode = 'P0001'; end if;
  if p_revisao is distinct from v_revisao then raise exception 'BF_REVISAO_DESATUALIZADA' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.comprovante where atendimento_id = p_id and ativo) then
    raise exception 'BF_COMPROVANTE_OBRIGATORIO' using errcode = 'P0001';
  end if;

  if v_perfil = 'dono' then
    update public.atendimento
    set status = 'validado_dono', validado_dono_por = p_usuario, validado_dono_em = now(), justificativa_rejeicao = null
    where id = p_id;
  else
    update public.atendimento
    set status = 'validado_recepcao', validado_recepcao_por = p_usuario, validado_recepcao_em = now(), justificativa_rejeicao = null
    where id = p_id;
  end if;
  return p_id;
end;
$$;

revoke all on function public.bf_recepcao_validar_revisao(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bf_recepcao_validar_revisao(uuid, uuid, uuid, uuid) to service_role;
commit;
