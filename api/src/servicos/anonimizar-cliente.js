const { falha, conferirBanco } = require('./parte3');

async function anonimizarCliente(banco, usuario, id) {
  if (usuario.perfil !== 'dono') throw falha(403, 'sem_permissao', 'Somente o dono pode anonimizar clientes.');
  const { data, error } = await banco.rpc('bf_cliente_anonimizar', {
    p_usuario: usuario.id, p_estabelecimento: usuario.estabelecimento_id, p_cliente: id,
  });
  if (error?.message?.includes('BF_CLIENTE_SEM_PERMISSAO')) throw falha(403, 'sem_permissao', 'Somente o dono pode anonimizar clientes.');
  if (error?.message?.includes('BF_CLIENTE_NAO_ENCONTRADO')) throw falha(404, 'cliente_nao_encontrado', 'Cliente não encontrado nesta barbearia.');
  conferirBanco(error);
  if (!data?.id || !data.anonimizado_em) throw falha(503, 'anonimizacao_nao_confirmada', 'Não foi possível confirmar a anonimização. Atualize a busca antes de tentar novamente.');
  return data;
}
module.exports = { anonimizarCliente };
