-- BS 2.8: aplicar após as migrations da Fase 2.
begin;

create or replace function public.bf_servicos_sem_sobreposicao(p_servicos uuid[], p_estabelecimento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with selecionados as (
    select id, trim(translate(lower(nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) as nome
    from public.servico
    where estabelecimento_id = p_estabelecimento and id = any(p_servicos)
  ), partes as (
    select s.id, trim(p.nome) as parte,
      (select count(*) from regexp_split_to_table(s.nome, '[[:space:]]*\+[[:space:]]*') c) as quantidade
    from selecionados s
    cross join lateral regexp_split_to_table(s.nome, '[[:space:]]*\+[[:space:]]*') as p(nome)
  )
  select not exists (
    select 1 from partes a join partes b on a.id < b.id and a.parte = b.parte
    where a.quantidade > 1 or b.quantidade > 1
  )
$$;

revoke all on function public.bf_servicos_sem_sobreposicao(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.bf_servicos_sem_sobreposicao(uuid[], uuid) to service_role;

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
declare
  v_atendimento public.atendimento%rowtype;
  v_registrado boolean;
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
    if v_atendimento.forma_pagamento is null then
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
    if v_atendimento.forma_pagamento = 'dinheiro' then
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
      valor_recebido = v_recebido,
      troco = v_troco,
      status = 'registrado'
    where id = p_id;
  end if;
  return p_id;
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

-- Protege também a inserção de comprovantes contra validação concorrente.
create or replace function public.bf_comprovante_status_editavel()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  select status into v_status from public.atendimento where id = new.atendimento_id for update;
  if not found then raise exception 'BF_NAO_ENCONTRADO' using errcode = 'P0001'; end if;
  if v_status not in ('em_andamento', 'registrado') then
    raise exception 'BF_ATENDIMENTO_FECHADO' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.bf_comprovante_status_editavel() from public, anon, authenticated;
drop trigger if exists comprovante_status_editavel on public.comprovante;
create trigger comprovante_status_editavel before insert on public.comprovante
for each row execute function public.bf_comprovante_status_editavel();

commit;
