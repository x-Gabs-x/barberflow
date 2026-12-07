-- Esquema MÍNIMO e sintético, exclusivo do PostgreSQL descartável de testes.
-- Não representa o dump completo do Supabase do projeto.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table public.usuario (
  id uuid primary key, nome_completo text, email text,
  trocar_senha boolean not null default false, senha_temporaria_expira_em timestamptz
);
create table auth.sessions (id uuid primary key,user_id uuid not null,created_at timestamptz not null default clock_timestamp());
create table public.estabelecimento(id uuid primary key);
create table public.vinculo(id uuid primary key default gen_random_uuid(),usuario_id uuid references public.usuario(id),
  estabelecimento_id uuid references public.estabelecimento(id),perfil text,status text);
create table public.cliente(id uuid primary key,estabelecimento_id uuid not null references public.estabelecimento(id),
  nome_completo text not null,cpf text not null,telefone text not null,email text,data_nascimento date,endereco text,
  criado_em timestamptz default now(),unique(estabelecimento_id,cpf));
create table public.atendimento(id uuid primary key,cliente_id uuid references public.cliente(id),
  estabelecimento_id uuid not null references public.estabelecimento(id),status text,
  valor_total numeric(10,2),valor_servicos numeric(10,2),valor_produtos numeric(10,2),valor_recebido numeric(10,2),
  troco numeric(10,2),escote_percentual numeric(5,2),valor_barbeiro numeric(10,2),valor_barbearia numeric(10,2),pagamentos jsonb);
create table public.servico_atendimento(id uuid primary key,atendimento_id uuid references public.atendimento(id),nome text,preco numeric(10,2));
create table public.produto_atendimento(id uuid primary key,atendimento_id uuid references public.atendimento(id),nome text,preco_unitario numeric(10,2),quantidade int);
create table public.fechamento(id uuid primary key,estabelecimento_id uuid references public.estabelecimento(id),status text,total numeric(10,2));
create table public.notificacao_atendimento(id uuid primary key default gen_random_uuid(),estabelecimento_id uuid,
  atendimento_id uuid references public.atendimento(id),titulo text,mensagem text);
