const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarRenovarSessao } = require('../src/servicos/renovar-sessao');

function resposta() {
  return {
    statusCode: 200,
    status(codigo) { this.statusCode = codigo; return this; },
    json(dados) { this.body = dados; return this; },
  };
}

test('renova a sessão e devolve tokens atualizados sem expor dados adicionais', async () => {
  let entrada;
  const handler = criarRenovarSessao(() => ({ auth: { refreshSession: async (credenciais) => {
    entrada = credenciais;
    return { data: { user: { id: 'usuario' }, session: { access_token: 'novo-acesso', refresh_token: 'novo-refresh' } }, error: null };
  } } }));
  const res = resposta();
  await handler({ body: { refresh_token: 'refresh-atual' } }, res);
  assert.deepEqual(entrada, { refresh_token: 'refresh-atual' });
  assert.deepEqual(res.body, { token: 'novo-acesso', refresh_token: 'novo-refresh' });
});

test('refresh inválido solicita novo login', async () => {
  const handler = criarRenovarSessao(() => ({ auth: { refreshSession: async () => ({
    data: { user: null, session: null }, error: { status: 400 },
  }) } }));
  const res = resposta();
  await handler({ body: { refresh_token: 'inválido' } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.erro, 'sessao_expirada');
});
