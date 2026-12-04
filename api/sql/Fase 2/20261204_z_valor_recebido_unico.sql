-- BS 2.13: aplicar após 20261204_pagamentos_divididos.sql.
-- Preserva a assinatura e as regras legadas. Não modifica atendimentos existentes.
begin;
create or replace function public.bf_conferir_pagamentos(p_itens jsonb, p_total numeric)
returns jsonb language plpgsql immutable set search_path = public as $$
declare e jsonb; v_itens jsonb := '[]'; v_n int; v_forma text; v_valor numeric; v_recebido numeric; v_parcelas int; v_nsu text;
  v_auto int := 0; v_saldo numeric; v_auto_recebido numeric := 0;
  v_soma numeric := 0; v_dinheiro numeric := 0; v_especie numeric := 0; v_tem_dinheiro boolean := false; v_resumo text;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
  v_n := jsonb_array_length(p_itens);
  if v_n < 1 or v_n > 10 or p_total is null or p_total < 0 then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
  -- Se houver dinheiro com parcela automática em pagamento dividido, calcule
  -- o saldo usando o total oficial e as parcelas explicitamente informadas.
  if v_n > 1 then
    v_saldo := p_total;
    for e in select value from jsonb_array_elements(p_itens) loop
      if jsonb_typeof(e) <> 'object' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      if e->>'valor' is null then
        if e->>'forma' is distinct from 'dinheiro' or jsonb_typeof(e->'valor_recebido') is distinct from 'number' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
        v_recebido := (e->>'valor_recebido')::numeric;
        if v_recebido <= 0 or v_recebido > 99999999.99 or v_recebido <> round(v_recebido,2) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
        v_auto := v_auto+1; v_auto_recebido := v_auto_recebido+v_recebido;
      elsif jsonb_typeof(e->'valor') = 'number' then
        v_valor := (e->>'valor')::numeric;
        if v_valor <= 0 or v_valor > 99999999.99 or v_valor <> round(v_valor,2) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
        v_saldo := v_saldo-v_valor;
      else raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    end loop;
    if v_auto > 0 then
      if v_saldo < v_auto * 0.01 then raise exception 'BF_PAGAMENTOS_TOTAL_DIVERGENTE'; end if;
      if v_auto_recebido < v_saldo then raise exception 'BF_VALOR_RECEBIDO_INSUFICIENTE'; end if;
    end if;
  end if;
  for e in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    v_forma := e->>'forma';
    if v_forma is null or v_forma not in ('dinheiro','pix','credito','debito','cartao') then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    if exists (select 1 from jsonb_object_keys(e) k where k not in ('forma','valor','valor_recebido','parcelas','nsu')) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    if e->>'valor' is null and v_n=1 then v_valor := p_total;
    elsif e->>'valor' is null and v_forma='dinheiro' and v_n>1 then
      v_valor := least((e->>'valor_recebido')::numeric, v_saldo-(v_auto-1)*0.01);
      v_saldo := v_saldo-v_valor; v_auto := v_auto-1;
    elsif jsonb_typeof(e->'valor') = 'number' then v_valor := (e->>'valor')::numeric;
    else raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    if v_valor < 0 or v_valor > 99999999.99 or v_valor <> round(v_valor,2) or (v_valor=0 and (v_n>1 or p_total<>0)) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    v_soma := v_soma + v_valor;
    v_recebido := null; v_parcelas := null; v_nsu := null;
    if v_forma = 'dinheiro' then
      if e->>'nsu' is not null then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      if e->>'valor_recebido' is null then v_recebido := v_valor;
      elsif jsonb_typeof(e->'valor_recebido')='number' then v_recebido := (e->>'valor_recebido')::numeric;
      else raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      if v_recebido < v_valor then raise exception 'BF_VALOR_RECEBIDO_INSUFICIENTE'; end if;
      if v_recebido > 99999999.99 or v_recebido <> round(v_recebido,2) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      v_tem_dinheiro := true; v_dinheiro := v_dinheiro+v_valor; v_especie := v_especie+v_recebido;
    else
      if e->>'valor_recebido' is not null then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      v_nsu := e->>'nsu';
      if v_nsu is not null and (jsonb_typeof(e->'nsu') <> 'string' or v_nsu !~ '^[A-Za-z0-9]{1,30}$') then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    end if;
    if v_forma='credito' then
      if jsonb_typeof(e->'parcelas') is distinct from 'number' or coalesce(e->>'parcelas','') !~ '^(1[0-2]|[1-9])$' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
      v_parcelas := (e->>'parcelas')::int;
    elsif e->>'parcelas' is not null then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    v_itens := v_itens || jsonb_build_array(jsonb_build_object('forma',v_forma,'valor',v_valor,'valor_recebido',v_recebido,'parcelas',v_parcelas,'nsu',v_nsu));
  end loop;
  if v_soma <> p_total then raise exception 'BF_PAGAMENTOS_TOTAL_DIVERGENTE'; end if;
  if v_especie > 99999999.99 then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
  v_resumo := case when v_n>1 then 'misto' when v_forma in ('credito','debito') then 'cartao' else v_forma end;
  return jsonb_build_object('itens',v_itens,'forma',v_resumo,'nsu',case when v_n=1 then v_nsu end,
    'recebido',case when v_tem_dinheiro then v_especie end,'troco',case when v_tem_dinheiro then v_especie-v_dinheiro end);
end;
$$;
revoke all on function public.bf_conferir_pagamentos(jsonb,numeric) from public, anon, authenticated;
-- Autoteste transacional, sem gravar vendas.
do $$
declare r jsonb;
begin
  r := public.bf_conferir_pagamentos('[{"forma":"dinheiro","valor":null,"valor_recebido":15},{"forma":"pix","valor":1},{"forma":"credito","valor":9,"parcelas":2}]'::jsonb,20);
  if (r->>'troco')::numeric is distinct from 5 or (r->'itens'->0->>'valor')::numeric is distinct from 10 then raise exception 'Falha no autoteste: pagamento dividido'; end if;
  r := public.bf_conferir_pagamentos('[{"forma":"dinheiro","valor":null,"valor_recebido":15},{"forma":"dinheiro","valor":null,"valor_recebido":5},{"forma":"pix","valor":10}]'::jsonb,20);
  if (r->>'troco')::numeric is distinct from 10 then raise exception 'Falha no autoteste: múltiplos pagamentos em dinheiro'; end if;
  begin
    perform public.bf_conferir_pagamentos('[{"forma":"dinheiro","valor":null,"valor_recebido":9},{"forma":"pix","valor":10}]'::jsonb,20);
    raise exception 'Falha no autoteste: dinheiro insuficiente não rejeitado';
  exception when raise_exception then
    if sqlerrm <> 'BF_VALOR_RECEBIDO_INSUFICIENTE' then raise; end if;
  end;
end;
$$;
commit;
