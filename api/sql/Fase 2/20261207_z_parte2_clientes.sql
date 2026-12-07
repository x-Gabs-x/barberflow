-- Após 22112026_fase2.sql e as migrations de notificações/atendimentos.
-- Não executar automaticamente em banco remoto.
begin;
alter table public.cliente alter column cpf drop not null;
alter table public.cliente alter column telefone drop not null;
alter table public.cliente add column if not exists anonimizado_em timestamptz;

-- Lista explícita: campos desconhecidos impedem a migration até serem classificados.
-- Evita anunciar anonimização completa ignorando uma coluna pessoal não versionada.
do $$
declare c record;
begin
  for c in select column_name from information_schema.columns where table_schema='public' and table_name='cliente' loop
    if c.column_name <> all(array['id','estabelecimento_id','nome_completo','anonimizado_em',
      'criado_em','atualizado_em','created_at','updated_at','ativo',
      'cpf','telefone','email','data_nascimento','endereco','numero','complemento','bairro','cidade','estado','cep','foto_url','observacoes','anotacoes']) then
      raise exception 'Coluna de cliente não classificada para anonimização: %', c.column_name;
    end if;
    if c.column_name = any(array['cpf','telefone','email','data_nascimento','endereco','numero','complemento','bairro','cidade','estado','cep','foto_url','observacoes','anotacoes']) then
      execute format('alter table public.cliente alter column %I drop not null',c.column_name);
    end if;
  end loop;
end;
$$;

create or replace function public.bf_cliente_anonimizar(p_usuario uuid,p_estabelecimento uuid,p_cliente uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v public.cliente; v_campos text;
begin
  perform 1 from public.vinculo where usuario_id=p_usuario and estabelecimento_id=p_estabelecimento
    and perfil='dono' and status='ativo' for share;
  if not found then raise exception 'BF_CLIENTE_SEM_PERMISSAO'; end if;
  select * into v from public.cliente where id=p_cliente and estabelecimento_id=p_estabelecimento for update;
  if not found then raise exception 'BF_CLIENTE_NAO_ENCONTRADO'; end if;
  select string_agg(format('%I = null',column_name),', ') into v_campos
    from information_schema.columns where table_schema='public' and table_name='cliente'
      and column_name = any(array['cpf','telefone','email','data_nascimento','endereco','numero','complemento','bairro','cidade','estado','cep','foto_url','observacoes','anotacoes']);
  execute format('update public.cliente set nome_completo=$1, anonimizado_em=coalesce(anonimizado_em,clock_timestamp()), %s where id=$2 returning *', v_campos)
    into v using 'Cliente removido',p_cliente;
  -- Apenas texto copiado. Não modifica atendimento nem qualquer valor financeiro.
  update public.notificacao_atendimento n set titulo='Atendimento encerrado',
    mensagem='Atendimento de Cliente removido. Consulte os detalhes na agenda.'
    where n.estabelecimento_id=p_estabelecimento and exists(
      select 1 from public.atendimento a where a.id=n.atendimento_id and a.cliente_id=p_cliente and a.estabelecimento_id=p_estabelecimento);
  return jsonb_build_object('id',v.id,'nome_completo',v.nome_completo,'cpf',null,'telefone',null,'anonimizado_em',v.anonimizado_em);
end;
$$;

-- Não permite reidentificar um registro anonimizado, nem mover sua identidade/loja.
create or replace function public.bf_cliente_proteger_anonimizado()
returns trigger language plpgsql set search_path=public as $$
declare k text;
begin
  if old.anonimizado_em is not null then
    if new.id<>old.id or new.estabelecimento_id<>old.estabelecimento_id or new.anonimizado_em is distinct from old.anonimizado_em
      or new.nome_completo is distinct from 'Cliente removido' then raise exception 'BF_CLIENTE_ANONIMIZADO'; end if;
    foreach k in array array['cpf','telefone','email','data_nascimento','endereco','numero','complemento','bairro','cidade','estado','cep','foto_url','observacoes','anotacoes'] loop
      if (to_jsonb(new)->>k) is not null then raise exception 'BF_CLIENTE_ANONIMIZADO'; end if;
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists cliente_anonimizado_imutavel on public.cliente;
create trigger cliente_anonimizado_imutavel before update on public.cliente
  for each row execute function public.bf_cliente_proteger_anonimizado();

-- Protege todas as RPCs atuais e futuras, sem reescrever os cálculos de atendimento.
-- FOR SHARE serializa seleção/anonimização. O vínculo histórico já existente é preservado.
create or replace function public.bf_atendimento_cliente_ativo()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_anonimizado timestamptz;
begin
  if new.cliente_id is null then return new; end if;
  if tg_op='UPDATE' then
    if new.cliente_id is not distinct from old.cliente_id and new.estabelecimento_id is not distinct from old.estabelecimento_id then return new; end if;
  end if;
  select anonimizado_em into v_anonimizado from public.cliente
    where id=new.cliente_id and estabelecimento_id=new.estabelecimento_id for share;
  if not found or v_anonimizado is not null then raise exception 'BF_CLIENTE_INVALIDO'; end if;
  return new;
end;
$$;
drop trigger if exists atendimento_cliente_ativo on public.atendimento;
create trigger atendimento_cliente_ativo before insert or update of cliente_id,estabelecimento_id on public.atendimento
  for each row execute function public.bf_atendimento_cliente_ativo();

-- Também cobre notificação concorrente com a anonimização e futuras regravações de texto.
create or replace function public.bf_notificacao_cliente_anonimizado()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_anonimizado timestamptz;
begin
  select c.anonimizado_em into v_anonimizado from public.cliente c join public.atendimento a on a.cliente_id=c.id
    where a.id=new.atendimento_id and a.estabelecimento_id=new.estabelecimento_id for share of c;
  if v_anonimizado is not null then
    new.titulo := 'Atendimento encerrado';
    new.mensagem := 'Atendimento de Cliente removido. Consulte os detalhes na agenda.';
  end if;
  return new;
end;
$$;
drop trigger if exists notificacao_cliente_anonimizado on public.notificacao_atendimento;
create trigger notificacao_cliente_anonimizado before insert or update of titulo,mensagem on public.notificacao_atendimento
  for each row execute function public.bf_notificacao_cliente_anonimizado();

revoke all on function public.bf_cliente_anonimizar(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_cliente_proteger_anonimizado() from public,anon,authenticated;
revoke all on function public.bf_atendimento_cliente_ativo() from public,anon,authenticated;
revoke all on function public.bf_notificacao_cliente_anonimizado() from public,anon,authenticated;
grant execute on function public.bf_cliente_anonimizar(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
