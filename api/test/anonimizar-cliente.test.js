const { test } = require('node:test');
const assert = require('node:assert/strict');
const { anonimizarCliente } = require('../src/servicos/anonimizar-cliente');
const dono = { id: 'dono', perfil: 'dono', estabelecimento_id: 'loja-a' };

test('anonimização exige dono antes de chamar o banco', async () => {
  let chamadas = 0;
  for (const perfil of ['parceiro','recepcao']) {
    await assert.rejects(anonimizarCliente({ async rpc() { chamadas++; } }, { ...dono, perfil }, 'cliente'), e => e.status === 403);
  }
  assert.equal(chamadas, 0);
});
test('chama RPC transacional com usuário, loja e cliente autenticados', async () => {
  let chamada;
  const resposta = { id: 'cliente', nome_completo: 'Cliente removido', cpf: null, telefone: null, anonimizado_em: '2026-12-07T00:00:00Z' };
  const data = await anonimizarCliente({ async rpc(nome, parametros) { chamada = [nome,parametros]; return { data: resposta, error: null }; } }, dono, 'cliente');
  assert.deepEqual(chamada, ['bf_cliente_anonimizar', { p_usuario: 'dono', p_estabelecimento: 'loja-a', p_cliente: 'cliente' }]);
  assert.equal(data, resposta);
});
test('RPC oculta cliente de outra loja e erros não confirmados não viram sucesso', async () => {
  await assert.rejects(anonimizarCliente({ async rpc() { return { error: { message: 'BF_CLIENTE_NAO_ENCONTRADO' } }; } }, dono, 'outro'), e => e.status === 404);
  await assert.rejects(anonimizarCliente({ async rpc() { return { data: null, error: null }; } }, dono, 'cliente'), e => e.status === 503);
});
