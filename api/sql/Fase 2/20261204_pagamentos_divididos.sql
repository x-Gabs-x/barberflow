-- Aplicar após BS 2.10, antes de atualizar API e app.
begin;
-- Pagamentos detalhados: valor aplicado à venda, recebido somente para dinheiro.
-- NULL na lista indica venda legada; NULL no valor de uma única linha significa total oficial.
alter table public.atendimento add column if not exists pagamentos jsonb;
alter table public.atendimento drop constraint if exists atendimento_recebido_ok;
alter table public.atendimento add constraint atendimento_recebido_ok check (
  (valor_recebido is null or (pagamentos is not null and valor_recebido >= 0) or valor_recebido >= valor_total)
  and (troco is null or troco >= 0)
);
alter table public.atendimento drop constraint if exists atendimento_pagamentos_formato_ok;
alter table public.atendimento add constraint atendimento_pagamentos_formato_ok check (
  (pagamentos is null or case when jsonb_typeof(pagamentos)='array' then jsonb_array_length(pagamentos) between 1 and 10 else false end)
  and (forma_pagamento is distinct from 'misto' or pagamentos is not null)
);
-- Amplia apenas checks de domínio que referenciam exclusivamente forma_pagamento.
-- Outros checks permanecem intactos. Não altera tipos/enum desconhecidos silenciosamente.
do $$
declare c record; v_col smallint; v_tipo text;
begin
  select attnum, format_type(atttypid, atttypmod) into v_col,v_tipo from pg_attribute
    where attrelid = 'public.atendimento'::regclass and attname = 'forma_pagamento' and not attisdropped;
  if v_tipo is null or (v_tipo not in ('text','character varying') and v_tipo not like 'character varying(%') then
    raise exception 'Tipo de forma_pagamento não previsto: %', v_tipo;
  end if;
  for c in select conname, pg_get_expr(conbin,conrelid) as expr from pg_constraint
    where conrelid = 'public.atendimento'::regclass and contype='c' and conkey = array[v_col]::smallint[]
      and pg_get_expr(conbin,conrelid) like '%dinheiro%' and pg_get_expr(conbin,conrelid) like '%pix%' and pg_get_expr(conbin,conrelid) like '%cartao%'
      and pg_get_expr(conbin,conrelid) not like '%misto%'
  loop
    execute format('alter table public.atendimento drop constraint %I', c.conname);
    execute format('alter table public.atendimento add constraint %I check ((%s) or forma_pagamento = %L)', c.conname,c.expr,'misto');
  end loop;
end;
$$;

create or replace function public.bf_conferir_pagamentos(p_itens jsonb, p_total numeric)
returns jsonb language plpgsql immutable set search_path = public as $$
declare e jsonb; v_itens jsonb := '[]'; v_n int; v_forma text; v_valor numeric; v_recebido numeric; v_parcelas int; v_nsu text;
  v_soma numeric := 0; v_dinheiro numeric := 0; v_especie numeric := 0; v_tem_dinheiro boolean := false; v_resumo text;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
  v_n := jsonb_array_length(p_itens);
  if v_n < 1 or v_n > 10 or p_total is null or p_total < 0 then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
  for e in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    v_forma := e->>'forma';
    if v_forma is null or v_forma not in ('dinheiro','pix','credito','debito','cartao') then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    if exists (select 1 from jsonb_object_keys(e) k where k not in ('forma','valor','valor_recebido','parcelas','nsu')) then raise exception 'BF_PAGAMENTOS_INVALIDOS'; end if;
    if e->>'valor' is null and v_n=1 then v_valor := p_total;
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
-- Autoteste puro: não cria atendimento nem modifica registros. Falha reverte a migration.
do $$
declare r jsonb;
begin
  r := public.bf_conferir_pagamentos('[{"forma":"dinheiro","valor":40,"valor_recebido":50},{"forma":"credito","valor":60,"parcelas":3}]'::jsonb,100);
  if r->>'forma' is distinct from 'misto' or (r->>'recebido')::numeric is distinct from 50 or (r->>'troco')::numeric is distinct from 10 then
    raise exception 'BF_AUTOTESTE_PAGAMENTOS';
  end if;
end;
$$;

create or replace function public.bf_atendimento_salvar_pagamentos(
  p_id uuid,
  p_estabelecimento uuid,
  p_barbeiro uuid,
  p_cliente uuid default null,
  p_definir_cliente boolean default false,
  p_servicos uuid[] default null,
  p_observacoes text default null,
  p_definir_observacoes boolean default false,
  p_forma_pagamento text default null,
  p_definir_forma_pagamento boolean default false,
  p_nsu text default null,
  p_definir_nsu boolean default false,
  p_inicio timestamptz default null,
  p_fim timestamptz default null,
  p_encerrar boolean default false,
  p_produtos jsonb default null,          -- [{"produto_id": "...", "quantidade": 2}]; null = nao altera
  p_valor_recebido numeric default null,
  p_pagamentos jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_atendimento public.atendimento%rowtype;
  v_registrado boolean;
  v_pagamento jsonb;
  v_recebido_anterior numeric(10,2);
  v_escote_anterior numeric(5,2);
  v_servicos numeric(10,2);
  v_produtos numeric(10,2);
  v_total numeric(10,2);
  v_escote numeric(5,2);
  v_perfil text;
  v_escote_produto numeric(5,2);
  v_repasse numeric(10,2);
  v_recebido numeric(10,2);
  v_troco numeric(10,2);
  v_quantidade int;
  v_n int;
  v_ids_ok int;
  v_qtd_ok int;
  v_distintos int;
begin
  select * into v_atendimento from public.atendimento
   where id = p_id and estabelecimento_id = p_estabelecimento and barbeiro_id = p_barbeiro
   for update;
  if not found then
    raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if p_pagamentos is not null and (p_definir_forma_pagamento or p_definir_nsu or p_valor_recebido is not null) then
    raise exception 'BF_PAGAMENTOS_INVALIDOS' using errcode = 'P0001';
  end if;
  if v_atendimento.pagamentos is not null and p_pagamentos is null then
    raise exception 'BF_PAGAMENTOS_INVALIDOS' using errcode = 'P0001';
  end if;
  if p_pagamentos is not null and not (p_encerrar or v_atendimento.status = 'registrado') then
    raise exception 'BF_PAGAMENTOS_INVALIDOS' using errcode = 'P0001';
  end if;
  v_registrado := v_atendimento.status = 'registrado';
  v_recebido_anterior := case when v_atendimento.forma_pagamento = 'dinheiro' then v_atendimento.valor_recebido else null end;
  v_escote_anterior := v_atendimento.escote_percentual;
  -- Apenas PATCH pode editar um registrado; nunca reabrir ou reencerrar.
  if v_atendimento.status not in ('em_andamento', 'registrado')
     or (v_registrado and (p_encerrar or p_inicio is not null or p_fim is not null)) then
    raise exception 'BF_ATENDIMENTO_FECHADO' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.vinculo where usuario_id = p_barbeiro
      and estabelecimento_id = p_estabelecimento and status = 'ativo'
      and perfil in ('dono', 'parceiro')
  ) then
    raise exception 'BF_VINCULO_INATIVO' using errcode = 'P0001';
  end if;
  if p_inicio is not null and not public.bf_dentro_do_horario(p_estabelecimento, p_inicio) then
    raise exception 'BF_FORA_DO_HORARIO' using errcode = 'P0001';
  end if;
  if p_definir_cliente and p_cliente is not null and not exists (
    select 1 from public.cliente where id = p_cliente and estabelecimento_id = p_estabelecimento
  ) then
    raise exception 'BF_CLIENTE_INVALIDO' using errcode = 'P0001';
  end if;
  if p_definir_forma_pagamento and p_forma_pagamento is not null
      and p_forma_pagamento not in ('dinheiro', 'pix', 'cartao') then
    raise exception 'BF_PAGAMENTO_INVALIDO' using errcode = 'P0001';
  end if;
  if p_servicos is not null then
    if cardinality(p_servicos) > 20 or cardinality(p_servicos) <> (
        select count(distinct s) from unnest(p_servicos) s
    ) then
      raise exception 'BF_SERVICOS_INVALIDOS' using errcode = 'P0001';
    end if;
    select count(*) into v_quantidade from public.servico
     where estabelecimento_id = p_estabelecimento and ativo = true and id = any(p_servicos);
    if v_quantidade <> cardinality(p_servicos) then
      raise exception 'BF_SERVICOS_INVALIDOS' using errcode = 'P0001';
    end if;
    if not public.bf_servicos_sem_sobreposicao(p_servicos, p_estabelecimento) then
      raise exception 'BF_SERVICOS_SOBREPOSTOS' using errcode = 'P0001';
    end if;
  end if;

  -- valida a lista de produtos: formato, quantidade 1..99, sem repeticao, ativos desta barbearia
  if p_produtos is not null then
    if jsonb_typeof(p_produtos) <> 'array' or jsonb_array_length(p_produtos) > 20 then
      raise exception 'BF_PRODUTOS_INVALIDOS' using errcode = 'P0001';
    end if;
    select count(*),
           count(distinct e->>'produto_id'),
           count(*) filter (where (e->>'produto_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
           count(*) filter (where (e->>'quantidade') ~ '^[0-9]{1,2}$'
                              and case when (e->>'quantidade') ~ '^[0-9]{1,2}$'
                                       then (e->>'quantidade')::int >= 1 else false end)
      into v_n, v_distintos, v_ids_ok, v_qtd_ok
      from jsonb_array_elements(p_produtos) e;
    if v_n <> v_distintos or v_n <> v_ids_ok or v_n <> v_qtd_ok then
      raise exception 'BF_PRODUTOS_INVALIDOS' using errcode = 'P0001';
    end if;
    select count(*) into v_quantidade from public.produto
     where estabelecimento_id = p_estabelecimento and ativo = true
       and id in (select (e->>'produto_id')::uuid from jsonb_array_elements(p_produtos) e);
    if v_quantidade <> v_n then
      raise exception 'BF_PRODUTOS_INVALIDOS' using errcode = 'P0001';
    end if;
  end if;

  update public.atendimento set
    inicio = coalesce(p_inicio, inicio),
    cliente_id = case when p_definir_cliente then p_cliente else cliente_id end,
    observacoes = case when p_definir_observacoes then p_observacoes else observacoes end,
    forma_pagamento = case when p_definir_forma_pagamento then p_forma_pagamento else forma_pagamento end,
    nsu = case when p_definir_nsu then p_nsu else nsu end
  where id = p_id;

  if p_servicos is not null then
    delete from public.servico_atendimento where atendimento_id = p_id;
    insert into public.servico_atendimento(atendimento_id, servico_id, nome, preco)
      select p_id, s.id, s.nome, s.preco
        from public.servico s
       where s.estabelecimento_id = p_estabelecimento and s.ativo = true and s.id = any(p_servicos);
  end if;

  -- copia nome e preco do produto no momento da venda
  if p_produtos is not null then
    delete from public.produto_atendimento where atendimento_id = p_id;
    insert into public.produto_atendimento(atendimento_id, produto_id, nome, quantidade, preco_unitario)
      select p_id, pr.id, pr.nome, (e->>'quantidade')::int, pr.preco
        from jsonb_array_elements(p_produtos) e
        join public.produto pr
          on pr.id = (e->>'produto_id')::uuid
         and pr.estabelecimento_id = p_estabelecimento and pr.ativo = true;
  end if;

  select coalesce(sum(preco), 0) into v_servicos
    from public.servico_atendimento where atendimento_id = p_id;
  select coalesce(sum(quantidade * preco_unitario), 0) into v_produtos
    from public.produto_atendimento where atendimento_id = p_id;
  v_total := v_servicos + v_produtos;

  update public.atendimento set
    valor_servicos = v_servicos,
    valor_produtos = v_produtos,
    valor_total = v_total,
    valor_recebido = null,
    troco = null
  where id = p_id;

  if p_encerrar or v_registrado then
    select * into v_atendimento from public.atendimento where id = p_id;
    if v_atendimento.cliente_id is null then
      raise exception 'BF_CLIENTE_OBRIGATORIO' using errcode = 'P0001';
    end if;
    if not exists(select 1 from public.servico_atendimento where atendimento_id = p_id) then
      raise exception 'BF_SERVICOS_OBRIGATORIOS' using errcode = 'P0001';
    end if;
    if v_atendimento.forma_pagamento is null and p_pagamentos is null then
      raise exception 'BF_PAGAMENTO_OBRIGATORIO' using errcode = 'P0001';
    end if;
    select escote_percentual, perfil into v_escote, v_perfil from public.vinculo
     where usuario_id = p_barbeiro and estabelecimento_id = p_estabelecimento
       and perfil in ('dono', 'parceiro') and status = 'ativo';
    -- Correções não adotam um novo percentual de serviços retroativamente.
    if v_registrado then v_escote := v_escote_anterior; end if;
    if v_escote is null then
      raise exception 'BF_ESCOTE_NAO_CONFIGURADO' using errcode = 'P0001';
    end if;
    if not v_registrado and coalesce(p_fim, now()) <= v_atendimento.inicio then
      raise exception 'BF_FIM_INVALIDO' using errcode = 'P0001';
    end if;

    -- troco: so para dinheiro. Sem valor informado, considera o valor exato.
    if p_pagamentos is not null then
      v_pagamento := public.bf_conferir_pagamentos(p_pagamentos, v_total);
      v_recebido := (v_pagamento->>'recebido')::numeric;
      v_troco := (v_pagamento->>'troco')::numeric;
    elsif v_atendimento.forma_pagamento = 'dinheiro' then
      v_recebido := coalesce(p_valor_recebido, case when v_registrado then v_recebido_anterior end, v_total);
      if v_recebido < v_total then
        raise exception 'BF_VALOR_RECEBIDO_INSUFICIENTE' using errcode = 'P0001';
      end if;
      v_troco := v_recebido - v_total;
    else
      v_recebido := null;
      v_troco := null;
    end if;

    -- escote: servicos pelo percentual do barbeiro; produtos 40% (parceiro) ou 50% (dono)
    v_escote_produto := case when v_perfil = 'dono' then 50 else 40 end;
    v_repasse := round(v_servicos * v_escote / 100, 2)
               + round(v_produtos * v_escote_produto / 100, 2);

    update public.atendimento set
      fim = case when v_registrado then fim else coalesce(p_fim, now()) end,
      escote_percentual = v_escote,
      valor_barbeiro = v_repasse,
      valor_barbearia = v_total - v_repasse,
      pagamentos = case when p_pagamentos is not null then v_pagamento->'itens' else pagamentos end,
      forma_pagamento = case when p_pagamentos is not null then v_pagamento->>'forma' else forma_pagamento end,
      nsu = case when p_pagamentos is not null then v_pagamento->>'nsu' else nsu end,
      valor_recebido = v_recebido,
      troco = v_troco,
      status = 'registrado'
    where id = p_id;
  end if;
  return p_id;
end;
$$;

revoke all on function public.bf_atendimento_salvar_pagamentos(
  uuid, uuid, uuid, uuid, boolean, uuid[], text, boolean, text, boolean,
  text, boolean, timestamptz, timestamptz, boolean, jsonb, numeric, jsonb
) from public, anon, authenticated;
grant execute on function public.bf_atendimento_salvar_pagamentos(
  uuid, uuid, uuid, uuid, boolean, uuid[], text, boolean, text, boolean,
  text, boolean, timestamptz, timestamptz, boolean, jsonb, numeric, jsonb
) to service_role;


create or replace function public.bf_atendimento_salvar(
  p_id uuid,
  p_estabelecimento uuid,
  p_barbeiro uuid,
  p_cliente uuid default null,
  p_definir_cliente boolean default false,
  p_servicos uuid[] default null,
  p_observacoes text default null,
  p_definir_observacoes boolean default false,
  p_forma_pagamento text default null,
  p_definir_forma_pagamento boolean default false,
  p_nsu text default null,
  p_definir_nsu boolean default false,
  p_inicio timestamptz default null,
  p_fim timestamptz default null,
  p_encerrar boolean default false,
  p_produtos jsonb default null,          -- [{"produto_id": "...", "quantidade": 2}]; null = nao altera
  p_valor_recebido numeric default null   -- so vale para dinheiro, usado ao encerrar
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.bf_atendimento_salvar_pagamentos(p_id,p_estabelecimento,p_barbeiro,p_cliente,p_definir_cliente,p_servicos,p_observacoes,p_definir_observacoes,p_forma_pagamento,p_definir_forma_pagamento,p_nsu,p_definir_nsu,p_inicio,p_fim,p_encerrar,p_produtos,p_valor_recebido,null);
end;
$$;
revoke all on function public.bf_atendimento_salvar(
  uuid, uuid, uuid, uuid, boolean, uuid[], text, boolean, text, boolean,
  text, boolean, timestamptz, timestamptz, boolean, jsonb, numeric
) from public, anon, authenticated;
grant execute on function public.bf_atendimento_salvar(
  uuid, uuid, uuid, uuid, boolean, uuid[], text, boolean, text, boolean,
  text, boolean, timestamptz, timestamptz, boolean, jsonb, numeric
) to service_role;


create or replace function public.bf_recepcao_corrigir_pagamentos(
  p_id uuid, p_estabelecimento uuid, p_usuario uuid,
  p_observacoes text, p_definir_observacoes boolean,
  p_forma_pagamento text, p_definir_forma_pagamento boolean,
  p_nsu text, p_definir_nsu boolean, p_pagamentos jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_total numeric(10,2);
  v_forma_atual text;
  v_itens jsonb;
  v_pagamento jsonb;
begin
  if not exists (
    select 1 from public.vinculo
     where usuario_id = p_usuario and estabelecimento_id = p_estabelecimento
       and perfil = 'recepcao' and status = 'ativo'
  ) then
    raise exception 'BF_RECEPCAO_SEM_PERMISSAO' using errcode = 'P0001';
  end if;

  select status, valor_total, forma_pagamento, pagamentos
    into v_status, v_total, v_forma_atual, v_itens
    from public.atendimento
   where id = p_id and estabelecimento_id = p_estabelecimento
   for update;

  if not found then
    raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_status <> 'registrado' then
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
         -- pix/cartao nao tem valor recebido nem troco; ao virar dinheiro, considera o valor exato
         valor_recebido = case
           when p_pagamentos is not null then (v_pagamento->>'recebido')::numeric
           when not p_definir_forma_pagamento then valor_recebido
           when p_forma_pagamento = 'dinheiro' then coalesce(valor_recebido, v_total)
           else null
         end,
         troco = case
           when p_pagamentos is not null then (v_pagamento->>'troco')::numeric
           when not p_definir_forma_pagamento then troco
           when p_forma_pagamento = 'dinheiro' then coalesce(troco, 0)
           else null
         end,
         corrigido_por = p_usuario,
         corrigido_em = now()
   where id = p_id and estabelecimento_id = p_estabelecimento;

  return p_id;
end;
$$;

revoke all on function public.bf_recepcao_corrigir_pagamentos(uuid, uuid, uuid, text, boolean, text, boolean, text, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.bf_recepcao_corrigir_pagamentos(uuid, uuid, uuid, text, boolean, text, boolean, text, boolean, jsonb)
  to service_role;


create or replace function public.bf_recepcao_corrigir(
  p_id uuid, p_estabelecimento uuid, p_usuario uuid,
  p_observacoes text, p_definir_observacoes boolean,
  p_forma_pagamento text, p_definir_forma_pagamento boolean,
  p_nsu text, p_definir_nsu boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.bf_recepcao_corrigir_pagamentos(p_id,p_estabelecimento,p_usuario,p_observacoes,p_definir_observacoes,p_forma_pagamento,p_definir_forma_pagamento,p_nsu,p_definir_nsu,null);
end;
$$;
revoke all on function public.bf_recepcao_corrigir(uuid, uuid, uuid, text, boolean, text, boolean, text, boolean)
  from public, anon, authenticated;
grant execute on function public.bf_recepcao_corrigir(uuid, uuid, uuid, text, boolean, text, boolean, text, boolean)
  to service_role;


create or replace function public.bf_atendimento_revisao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.revisao := gen_random_uuid();
  -- Alteração do total após anexar, ou mudança de cliente/pagamento de venda registrada,
  -- exige reconferir o comprovante. Histórico não é excluído.
  if new.valor_total is distinct from old.valor_total
     or (old.status = 'registrado' and new.status = 'registrado' and
         (new.pagamentos is distinct from old.pagamentos or new.forma_pagamento is distinct from old.forma_pagamento or new.cliente_id is distinct from old.cliente_id)) then
    update public.comprovante set ativo = false where atendimento_id = old.id and ativo;
  end if;
  return new;
end;
$$;
revoke all on function public.bf_atendimento_revisao() from public, anon, authenticated;
drop trigger if exists atendimento_revisao_bs210 on public.atendimento;
create trigger atendimento_revisao_bs210 before update on public.atendimento
for each row execute function public.bf_atendimento_revisao();


create or replace function public.bf_fechamento_resumo(p_estabelecimento uuid, p_data date, p_usuario uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_inicio timestamptz := p_data::timestamp at time zone 'America/Sao_Paulo';
  v_fim timestamptz := (p_data + 1)::timestamp at time zone 'America/Sao_Paulo';
  v_resumo jsonb;
begin
  if not exists (
    select 1 from public.vinculo
     where usuario_id = p_usuario and estabelecimento_id = p_estabelecimento
       and perfil = 'dono' and status = 'ativo'
  ) then
    raise exception 'BF_FECHAMENTO_SEM_PERMISSAO' using errcode = 'P0001';
  end if;

  select status into v_status
    from public.fechamento
   where estabelecimento_id = p_estabelecimento and data = p_data;
  v_status := coalesce(v_status, 'aberto');

  with dia as (
    select a.barbeiro_id, u.nome_completo, a.forma_pagamento,
           a.valor_total, a.valor_servicos, a.valor_produtos,
           a.valor_barbeiro, a.valor_barbearia, a.valor_recebido, a.troco, a.pagamentos
      from public.atendimento a
      join public.usuario u on u.id = a.barbeiro_id
     where a.estabelecimento_id = p_estabelecimento
       and a.inicio >= v_inicio and a.inicio < v_fim
       and a.status in ('validado_recepcao', 'validado_dono')
  ),
  parcelas_pagamento as (
    select e->>'forma' as forma, (e->>'valor')::numeric as valor,
      (e->>'valor_recebido')::numeric as recebido
    from dia cross join lateral jsonb_array_elements(coalesce(pagamentos,'[]'::jsonb)) e
    union all
    select forma_pagamento, valor_total, case when forma_pagamento='dinheiro' then coalesce(valor_recebido,valor_total) end
    from dia where pagamentos is null
  ),
  por_barbeiro as (
    select barbeiro_id, nome_completo,
           sum(valor_total) as total,
           sum(valor_servicos) as valor_servicos,
           sum(valor_produtos) as valor_produtos,
           sum(valor_barbeiro) as valor_barbeiro,
           sum(valor_barbearia) as valor_barbearia
      from dia
     group by barbeiro_id, nome_completo
  )
  select jsonb_build_object(
    'data', p_data,
    'status', v_status,
    'total', coalesce((select sum(valor_total) from dia), 0),
    'total_servicos', coalesce((select sum(valor_servicos) from dia), 0),
    'total_produtos', coalesce((select sum(valor_produtos) from dia), 0),
    'total_barbearia', coalesce((select sum(valor_barbearia) from dia), 0),
    'quantidade_atendimentos', (select count(*) from dia),
    'por_barbeiro', coalesce((
      select jsonb_agg(jsonb_build_object(
        'barbeiro_id', barbeiro_id,
        'nome_completo', nome_completo,
        'total', total,
        'valor_servicos', valor_servicos,
        'valor_produtos', valor_produtos,
        'valor_barbeiro', valor_barbeiro,
        'valor_barbearia', valor_barbearia
      ) order by nome_completo)
      from por_barbeiro
    ), '[]'::jsonb),
    'por_forma_pagamento', jsonb_build_object(
      'dinheiro', coalesce((select sum(valor) from parcelas_pagamento where forma='dinheiro'),0),
      'pix', coalesce((select sum(valor) from parcelas_pagamento where forma='pix'),0),
      'cartao', coalesce((select sum(valor) from parcelas_pagamento where forma in ('cartao','credito','debito')),0),
      'credito', coalesce((select sum(valor) from parcelas_pagamento where forma='credito'),0),
      'debito', coalesce((select sum(valor) from parcelas_pagamento where forma='debito'),0),
      'cartao_sem_tipo', coalesce((select sum(valor) from parcelas_pagamento where forma='cartao'),0)
    ),
    'caixa', jsonb_build_object(
      'dinheiro_recebido', coalesce((select sum(recebido) from parcelas_pagamento where forma='dinheiro'),0),
      'troco', coalesce((select sum(coalesce(troco,0)) from dia),0),
      'saldo_dinheiro', coalesce((select sum(valor) from parcelas_pagamento where forma='dinheiro'),0)
    )
  ) into v_resumo;

  return v_resumo;
end;
$$;

revoke all on function public.bf_fechamento_resumo(uuid,date,uuid) from public, anon, authenticated;
grant execute on function public.bf_fechamento_resumo(uuid,date,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
