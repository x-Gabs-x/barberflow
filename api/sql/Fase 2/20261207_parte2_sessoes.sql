-- Aplicar após 22112026_fase2.sql. Não executado automaticamente pela API.
begin;

alter table public.usuario
  add column if not exists sessoes_validas_desde timestamptz,
  add column if not exists sessao_preservada_id uuid,
  add column if not exists senha_operacao_id uuid,
  add column if not exists senha_operacao_iniciada_em timestamptz;

create table if not exists public.senha_tentativa (
  usuario_id uuid primary key references public.usuario(id) on delete cascade,
  inicio timestamptz not null,
  quantidade integer not null check (quantidade > 0)
);
alter table public.senha_tentativa enable row level security;
revoke all on public.senha_tentativa from public, anon, authenticated;

-- Janela fixa, 5 tentativas por usuário/15 minutos, compartilhada por todas as APIs.
create or replace function public.bf_senha_tentativa(p_usuario uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.senha_tentativa; v_agora timestamptz := clock_timestamp();
begin
  insert into public.senha_tentativa as t(usuario_id,inicio,quantidade)
    values(p_usuario,v_agora,1)
    on conflict(usuario_id) do update set
      inicio = case when t.inicio + interval '15 minutes' <= v_agora then v_agora else t.inicio end,
      quantidade = case when t.inicio + interval '15 minutes' <= v_agora then 1 else least(t.quantidade + 1, 6) end
    returning * into v;
  return jsonb_build_object('permitido', v.quantidade <= 5,
    'aguardar_segundos', greatest(1,ceil(extract(epoch from (v.inicio + interval '15 minutes' - v_agora)))));
end;
$$;

-- Mutex persistente: também utilizado pela redefinição do dono.
-- Não expira automaticamente: um processo atrasado não pode sobrescrever outra troca.
create or replace function public.bf_senha_bloquear(p_usuario uuid,p_operacao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.usuario;
begin
  select * into v from public.usuario where id=p_usuario for update;
  if not found then raise exception 'BF_USUARIO_INVALIDO'; end if;
  if v.senha_operacao_id is not null then raise exception 'BF_SENHA_EM_ANDAMENTO'; end if;
  update public.usuario set senha_operacao_id=p_operacao, senha_operacao_iniciada_em=clock_timestamp(),
    trocar_senha=true, sessoes_validas_desde=clock_timestamp(), sessao_preservada_id=null
    where id=p_usuario;
end;
$$;

-- Em falha mantém troca obrigatória e invalida qualquer sessão criada durante a operação.
create or replace function public.bf_senha_liberar(p_usuario uuid,p_operacao uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.usuario set senha_operacao_id=null, senha_operacao_iniciada_em=null,
    sessoes_validas_desde=clock_timestamp(), sessao_preservada_id=null
    where id=p_usuario and senha_operacao_id=p_operacao;
end;
$$;

create or replace function public.bf_senha_concluir(p_usuario uuid,p_operacao uuid,p_sessao uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.usuario where id=p_usuario and senha_operacao_id=p_operacao for update;
  if not found then raise exception 'BF_OPERACAO_INVALIDA'; end if;
  if not exists(select 1 from auth.sessions where id=p_sessao and user_id=p_usuario) then
    raise exception 'BF_SESSAO_INVALIDA';
  end if;
  update public.usuario set trocar_senha=false, senha_temporaria_expira_em=null,
    sessoes_validas_desde=clock_timestamp(), sessao_preservada_id=p_sessao,
    senha_operacao_id=null, senha_operacao_iniciada_em=null where id=p_usuario;
end;
$$;

-- Complementa getUser: não depende apenas da assinatura/expiração do JWT.
create or replace function public.bf_sessao_valida(p_usuario uuid,p_sessao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.usuario u join auth.sessions s on s.user_id=u.id
    where u.id=p_usuario and s.id=p_sessao and u.senha_operacao_id is null
      and (u.sessoes_validas_desde is null or s.created_at > u.sessoes_validas_desde or s.id=u.sessao_preservada_id));
$$;

revoke all on function public.bf_senha_tentativa(uuid) from public,anon,authenticated;
revoke all on function public.bf_senha_bloquear(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_senha_liberar(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_senha_concluir(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_sessao_valida(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_senha_tentativa(uuid) to service_role;
grant execute on function public.bf_senha_bloquear(uuid,uuid) to service_role;
grant execute on function public.bf_senha_liberar(uuid,uuid) to service_role;
grant execute on function public.bf_senha_concluir(uuid,uuid,uuid) to service_role;
grant execute on function public.bf_sessao_valida(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
