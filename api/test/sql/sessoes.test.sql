begin;
insert into public.usuario(id) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into auth.sessions(id,user_id,created_at) values
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()-interval '1 hour'),
 ('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()-interval '1 hour');
do $$
declare u uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; op uuid := gen_random_uuid();
  nova uuid := gen_random_uuid(); outra_op uuid := gen_random_uuid(); r jsonb;
begin
  for i in 1..6 loop
    r := public.bf_senha_tentativa(u);
    if (r->>'permitido')::boolean <> (i<=5) then raise exception 'Limite incorreto'; end if;
  end loop;
  update public.senha_tentativa set inicio=now()-interval '16 minutes' where usuario_id=u;
  if not (public.bf_senha_tentativa(u)->>'permitido')::boolean then raise exception 'Janela não reiniciou'; end if;
  perform public.bf_senha_bloquear(u,op);
  begin
    perform public.bf_senha_bloquear(u,outra_op);
    raise exception 'Mutex não bloqueou';
  exception when raise_exception then
    if sqlerrm <> 'BF_SENHA_EM_ANDAMENTO' then raise; end if;
  end;
  if public.bf_sessao_valida(u,'11111111-1111-4111-8111-111111111111') then raise exception 'Sessão durante troca'; end if;
  insert into auth.sessions(id,user_id) values(nova,u);
  perform public.bf_senha_concluir(u,op,nova);
  if not public.bf_sessao_valida(u,nova) then raise exception 'Nova sessão revogada'; end if;
  -- Auth simulado conserva os JWTs/sessões antigos: o corte no banco ainda os recusa.
  if public.bf_sessao_valida(u,'11111111-1111-4111-8111-111111111111') or
    public.bf_sessao_valida(u,'22222222-2222-4222-8222-222222222222') then raise exception 'Sessão antiga autorizada'; end if;
  if exists(select 1 from public.usuario where id=u and (trocar_senha or senha_temporaria_expira_em is not null or senha_operacao_id is not null)) then raise exception 'Flags não limpas'; end if;
  nova := gen_random_uuid(); insert into auth.sessions(id,user_id) values(nova,u);
  if not public.bf_sessao_valida(u,nova) then raise exception 'Login posterior bloqueado'; end if;
  delete from auth.sessions where id=nova;
  if public.bf_sessao_valida(u,nova) then raise exception 'Sessão removida aceita'; end if;
  perform public.bf_senha_bloquear(u,outra_op);
  perform public.bf_senha_liberar(u,op);
  if not exists(select 1 from public.usuario where id=u and senha_operacao_id=outra_op) then raise exception 'Desbloqueio de outra operação'; end if;
  perform public.bf_senha_liberar(u,outra_op);
  if not exists(select 1 from public.usuario where id=u and trocar_senha and senha_operacao_id is null) then raise exception 'Falha liberou operação'; end if;
  if has_function_privilege('authenticated','public.bf_senha_concluir(uuid,uuid,uuid)','execute') then raise exception 'RPC pública'; end if;
end;
$$;
rollback;
