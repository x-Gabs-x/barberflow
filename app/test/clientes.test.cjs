const { test } = require('node:test');
const assert = require('node:assert/strict');
const carregar = require('./carregar-ts.cjs');
const { criarFluxoAnonimizacao } = carregar('src/api/clientes.ts', { './cliente': {}, './parte3': {} });
const cliente = { id: 'c1', nome_completo: 'Pessoa', cpf: '123', telefone: null };
test('cancelamento não envia pedido de anonimização', async () => {
  let chamadas = 0, ultimo;
  const f = criarFluxoAnonimizacao(async () => { chamadas++; return cliente; }, e => { ultimo=e; });
  f.selecionar(cliente); f.cancelar(); await f.confirmar(); assert.equal(chamadas,0); assert.equal(ultimo.cliente,null);
});
test('confirmação chama API uma vez e limpa a seleção', async () => {
  let chamadas = 0, ultimo;
  const f = criarFluxoAnonimizacao(async id => { chamadas++; assert.equal(id,'c1'); return cliente; }, e => { ultimo=e; });
  f.selecionar(cliente); await f.confirmar(); assert.equal(chamadas,1); assert.equal(ultimo.concluido,true); assert.equal(ultimo.cliente,null);
});
test('falha preserva seleção e exibe mensagem para nova tentativa', async () => {
  let ultimo;
  const f = criarFluxoAnonimizacao(async () => { throw new Error('Acesso negado'); }, e => { ultimo=e; });
  f.selecionar(cliente); await f.confirmar(); assert.equal(ultimo.cliente.id,'c1'); assert.equal(ultimo.erro,'Acesso negado');
});
