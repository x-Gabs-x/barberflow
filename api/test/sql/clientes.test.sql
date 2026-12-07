begin;
insert into public.estabelecimento values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.usuario(id) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.vinculo(usuario_id,estabelecimento_id,perfil,status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','dono','ativo'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','parceiro','ativo'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','recepcao','ativo');
insert into public.cliente(id,estabelecimento_id,nome_completo,cpf,telefone,email,data_nascimento,endereco) values
 ('11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Pessoa sintética','52998224725','83900000000','teste@example.invalid','1990-01-01','Endereço fictício'),
 ('22222222-2222-4222-8222-222222222222','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Outra pessoa','11144477735','83900000000',null,null,null);
insert into public.atendimento values('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111',
 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','validado_dono',100,80,20,120,20,40,40,60,'[{"forma":"dinheiro","valor":100}]');
insert into public.servico_atendimento values(gen_random_uuid(),'33333333-3333-4333-8333-333333333333','Corte',80);
insert into public.produto_atendimento values(gen_random_uuid(),'33333333-3333-4333-8333-333333333333','Pomada',20,1);
insert into public.fechamento values(gen_random_uuid(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','confirmado',100);
insert into public.notificacao_atendimento(estabelecimento_id,atendimento_id,titulo,mensagem) values
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','33333333-3333-4333-8333-333333333333','Atendimento encerrado','Atendimento de Pessoa sintética');
do $$
declare u uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  c uuid := '11111111-1111-4111-8111-111111111111'; resultado jsonb; repetido jsonb;
  antes jsonb; depois jsonb; pessoa uuid;
begin
  foreach pessoa in array array['dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid] loop
    begin
      perform public.bf_cliente_anonimizar(pessoa,b,c); raise exception 'Perfil indevido autorizado';
    exception when raise_exception then if sqlerrm<>'BF_CLIENTE_SEM_PERMISSAO' then raise; end if; end;
  end loop;
  begin
    perform public.bf_cliente_anonimizar(u,b,'22222222-2222-4222-8222-222222222222'); raise exception 'Outra loja autorizada';
  exception when raise_exception then if sqlerrm<>'BF_CLIENTE_NAO_ENCONTRADO' then raise; end if; end;
  select jsonb_build_object('atendimentos',(select jsonb_agg(to_jsonb(a)) from public.atendimento a),
    'servicos',(select jsonb_agg(to_jsonb(s)) from public.servico_atendimento s),
    'produtos',(select jsonb_agg(to_jsonb(p)) from public.produto_atendimento p),
    'fechamentos',(select jsonb_agg(to_jsonb(f)) from public.fechamento f)) into antes;
  resultado := public.bf_cliente_anonimizar(u,b,c);
  repetido := public.bf_cliente_anonimizar(u,b,c);
  if resultado<>repetido then raise exception 'Repetição mudou anonimização'; end if;
  if not exists(select 1 from public.cliente where id=c and nome_completo='Cliente removido' and cpf is null and telefone is null
    and email is null and data_nascimento is null and endereco is null and anonimizado_em is not null) then raise exception 'Dados pessoais restantes'; end if;
  select jsonb_build_object('atendimentos',(select jsonb_agg(to_jsonb(a)) from public.atendimento a),
    'servicos',(select jsonb_agg(to_jsonb(s)) from public.servico_atendimento s),
    'produtos',(select jsonb_agg(to_jsonb(p)) from public.produto_atendimento p),
    'fechamentos',(select jsonb_agg(to_jsonb(f)) from public.fechamento f)) into depois;
  if antes<>depois then raise exception 'Histórico financeiro modificado'; end if;
  if exists(select 1 from public.cliente where id=c and anonimizado_em is null) then raise exception 'Busca ainda encontra cliente'; end if;
  if not exists(select 1 from public.atendimento a join public.cliente cl on cl.id=a.cliente_id where cl.nome_completo='Cliente removido') then raise exception 'Histórico perdeu cliente'; end if;
  if exists(select 1 from public.notificacao_atendimento where mensagem like '%Pessoa sintética%') then raise exception 'Notificação vazou nome'; end if;
  insert into public.notificacao_atendimento(estabelecimento_id,atendimento_id,titulo,mensagem) values
    (b,'33333333-3333-4333-8333-333333333333','Pessoa sintética','Pessoa sintética');
  if exists(select 1 from public.notificacao_atendimento where mensagem like '%Pessoa sintética%' or titulo like '%Pessoa sintética%') then raise exception 'Notificação nova vazou nome'; end if;
  begin
    insert into public.atendimento(id,cliente_id,estabelecimento_id) values(gen_random_uuid(),c,b); raise exception 'Cliente reutilizado por ID';
  exception when raise_exception then if sqlerrm<>'BF_CLIENTE_INVALIDO' then raise; end if; end;
  begin
    update public.cliente set cpf='52998224725' where id=c; raise exception 'Cliente reidentificado';
  exception when raise_exception then if sqlerrm<>'BF_CLIENTE_ANONIMIZADO' then raise; end if; end;
  if has_function_privilege('authenticated','public.bf_cliente_anonimizar(uuid,uuid,uuid)','execute') then raise exception 'RPC pública'; end if;
end;
$$;
rollback;
