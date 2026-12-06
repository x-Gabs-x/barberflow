begin;

-- Dono pode corrigir atendimentos revisados; cada correcao volta para a fila da recepcao.
create or replace function public.bf_recepcao_corrigir_pagamentos(
  p_id uuid, p_estabelecimento uuid, p_usuario uuid,
  p_observacoes text, p_definir_observacoes boolean,
  p_forma_pagamento text, p_definir_forma_pagamento boolean,
  p_nsu text, p_definir_nsu boolean, p_pagamentos jsonb
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_total numeric(10,2);
  v_forma_atual text;
  v_itens jsonb;
  v_pagamento jsonb;
  v_perfil text;
begin
  select perfil into v_perfil
    from public.vinculo
   where usuario_id = p_usuario and estabelecimento_id = p_estabelecimento
     and perfil in ('recepcao', 'dono') and status = 'ativo'
   order by (perfil = 'dono') desc limit 1;
  if v_perfil is null then
    raise exception 'BF_RECEPCAO_SEM_PERMISSAO' using errcode = 'P0001';
  end if;

  select status, valor_total, forma_pagamento, pagamentos
    into v_status, v_total, v_forma_atual, v_itens
    from public.atendimento
   where id = p_id and estabelecimento_id = p_estabelecimento
   for update;
  if not found then raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_perfil = 'recepcao' and v_status <> 'registrado' then
    raise exception 'BF_STATUS_INVALIDO' using errcode = 'P0001';
  end if;
  if v_perfil = 'dono' and v_status not in ('registrado', 'validado_recepcao', 'validado_dono') then
    raise exception 'BF_STATUS_INVALIDO' using errcode = 'P0001';
  end if;

  if p_definir_forma_pagamento
     and (p_forma_pagamento is null or p_forma_pagamento not in ('dinheiro', 'pix', 'cartao')) then
    raise exception 'BF_PAGAMENTO_INVALIDO' using errcode = 'P0001';
  end if;
  if p_pagamentos is not null then
    if p_definir_forma_pagamento or p_definir_nsu then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    v_pagamento := public.bf_conferir_pagamentos(p_pagamentos, v_total);
  elsif v_itens is not null and (p_definir_forma_pagamento or p_definir_nsu) then
    raise exception 'BF_PAGAMENTOS_INVALIDOS';
  end if;

  update public.atendimento
     set observacoes = case when p_definir_observacoes then p_observacoes else observacoes end,
         pagamentos = coalesce(v_pagamento->'itens', pagamentos),
         forma_pagamento = case when p_pagamentos is not null then v_pagamento->>'forma' when p_definir_forma_pagamento then p_forma_pagamento else forma_pagamento end,
         nsu = case when p_pagamentos is not null then v_pagamento->>'nsu' when p_definir_nsu then p_nsu else nsu end,
         valor_recebido = case
           when p_pagamentos is not null then (v_pagamento->>'recebido')::numeric
           when not p_definir_forma_pagamento then valor_recebido
           when p_forma_pagamento = 'dinheiro' then coalesce(valor_recebido, v_total)
           else null end,
         troco = case
           when p_pagamentos is not null then (v_pagamento->>'troco')::numeric
           when not p_definir_forma_pagamento then troco
           when p_forma_pagamento = 'dinheiro' then coalesce(troco, 0)
           else null end,
         status = case when v_perfil = 'dono' then 'registrado' else status end,
         validado_recepcao_por = case when v_perfil = 'dono' then null else validado_recepcao_por end,
         validado_recepcao_em = case when v_perfil = 'dono' then null else validado_recepcao_em end,
         validado_dono_por = case when v_perfil = 'dono' then null else validado_dono_por end,
         validado_dono_em = case when v_perfil = 'dono' then null else validado_dono_em end,
         corrigido_por = p_usuario,
         corrigido_em = now()
   where id = p_id and estabelecimento_id = p_estabelecimento;
  return p_id;
end;
$$;

create or replace function public.bf_atendimento_revisao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.revisao := gen_random_uuid();
  if new.valor_total is distinct from old.valor_total
     or new.pagamentos is distinct from old.pagamentos
     or new.forma_pagamento is distinct from old.forma_pagamento
     or new.cliente_id is distinct from old.cliente_id then
    update public.comprovante set ativo = false where atendimento_id = old.id and ativo;
  end if;
  return new;
end;
$$;
drop trigger if exists atendimento_revisao_bs210 on public.atendimento;
create trigger atendimento_revisao_bs210 before update on public.atendimento
for each row execute function public.bf_atendimento_revisao();

-- Devolucao pode ocorrer antes ou depois da confirmacao e recoloca os itens
-- na fila de pendencias da recepcao para nova conferencia.
create or replace function public.bf_fechamento_devolver(
  p_estabelecimento uuid, p_data date, p_usuario uuid, p_justificativa text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_inicio timestamptz := p_data::timestamp at time zone 'America/Sao_Paulo';
  v_fim timestamptz := (p_data + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not exists (
    select 1 from public.vinculo
     where usuario_id = p_usuario and estabelecimento_id = p_estabelecimento
       and perfil = 'dono' and status = 'ativo'
  ) then raise exception 'BF_FECHAMENTO_SEM_PERMISSAO' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_justificativa, ''))) = 0 or length(p_justificativa) > 300 then
    raise exception 'BF_JUSTIFICATIVA_INVALIDA' using errcode = 'P0001';
  end if;

  insert into public.fechamento (estabelecimento_id, data, status)
  values (p_estabelecimento, p_data, 'aberto')
  on conflict (estabelecimento_id, data) do nothing;
  select status into v_status from public.fechamento
   where estabelecimento_id = p_estabelecimento and data = p_data for update;
  if v_status not in ('aberto', 'confirmado') then
    raise exception 'BF_FECHAMENTO_STATUS_INVALIDO' using errcode = 'P0001';
  end if;

  update public.atendimento
     set status = 'registrado', validado_recepcao_por = null, validado_recepcao_em = null,
         validado_dono_por = null, validado_dono_em = null
   where estabelecimento_id = p_estabelecimento and inicio >= v_inicio and inicio < v_fim
     and status in ('validado_recepcao', 'validado_dono');
  update public.fechamento
     set status = 'aberto', justificativa_devolucao = trim(p_justificativa),
         devolvido_por = p_usuario, devolvido_em = now()
   where estabelecimento_id = p_estabelecimento and data = p_data;
  return jsonb_build_object('ok', true, 'data', p_data, 'status', 'aberto');
end;
$$;

revoke all on function public.bf_recepcao_corrigir_pagamentos(uuid,uuid,uuid,text,boolean,text,boolean,text,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.bf_recepcao_corrigir_pagamentos(uuid,uuid,uuid,text,boolean,text,boolean,text,boolean,jsonb) to service_role;
revoke all on function public.bf_fechamento_devolver(uuid,date,uuid,text) from public, anon, authenticated;
grant execute on function public.bf_fechamento_devolver(uuid,date,uuid,text) to service_role;
commit;
