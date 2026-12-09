create table if not exists public.historico_escote (
  id uuid primary key default gen_random_uuid(),
  vinculo_id uuid not null references public.vinculo(id) on delete cascade,
  percentual_anterior numeric(5,2),
  percentual_novo numeric(5,2) not null check (percentual_novo between 0 and 100),
  alterado_por uuid not null references public.usuario(id),
  alterado_em timestamptz not null default now()
);

alter table public.historico_escote enable row level security;
revoke all on public.historico_escote from public, anon, authenticated;
grant select, insert on public.historico_escote to service_role;

create or replace function public.bf_escote_alterar(
  p_usuario uuid,
  p_estabelecimento uuid,
  p_vinculo uuid,
  p_percentual numeric
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_perfil text;
  v_status text;
  v_anterior numeric(5,2);
begin
  if p_percentual is null or p_percentual < 0 or p_percentual > 100 then
    raise exception 'BF_ESCOTE_INVALIDO';
  end if;

  perform 1
    from public.vinculo
   where usuario_id = p_usuario
     and estabelecimento_id = p_estabelecimento
     and perfil = 'dono'
     and status = 'ativo'
   for share;
  if not found then
    raise exception 'BF_ESCOTE_SEM_PERMISSAO';
  end if;

  select perfil, status, escote_percentual
    into v_perfil, v_status, v_anterior
    from public.vinculo
   where id = p_vinculo
     and estabelecimento_id = p_estabelecimento
   for update;
  if not found or v_status <> 'ativo' then
    raise exception 'BF_VINCULO_NAO_ENCONTRADO';
  end if;
  if v_perfil not in ('dono', 'parceiro') then
    raise exception 'BF_PERFIL_SEM_ESCOTE';
  end if;

  if v_anterior is not distinct from p_percentual then
    return jsonb_build_object(
      'ok', true,
      'alterado', false,
      'percentual_anterior', v_anterior,
      'percentual_novo', p_percentual
    );
  end if;

  update public.vinculo
     set escote_percentual = p_percentual
   where id = p_vinculo
     and estabelecimento_id = p_estabelecimento;

  insert into public.historico_escote (
    vinculo_id, percentual_anterior, percentual_novo, alterado_por
  ) values (
    p_vinculo, v_anterior, p_percentual, p_usuario
  );

  return jsonb_build_object(
    'ok', true,
    'alterado', true,
    'percentual_anterior', v_anterior,
    'percentual_novo', p_percentual
  );
end;
$$;

revoke all on function public.bf_escote_alterar(uuid,uuid,uuid,numeric) from public, anon, authenticated;
grant execute on function public.bf_escote_alterar(uuid,uuid,uuid,numeric) to service_role;
notify pgrst, 'reload schema';

commit;
