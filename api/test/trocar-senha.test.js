const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { criarTrocarSenha } = require('../src/servicos/trocar-senha');
const { idSessao } = require('../src/servicos/seguranca-sessao');

const UID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const jwt = (id) => 'mock.' + Buffer.from(JSON.stringify({ session_id: id })).toString('base64url') + '.mock';
const novoToken = jwt(SID);
let usuario, chamadas, falhar, tentativas;
const banco = {
  from() {
    return { select() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: usuario, error: null }; },
      then(resolve) { resolve({ data: [{ estabelecimento_id: 'b1', perfil: 'parceiro', usuario }], error: null }); } };
  },
  async rpc(nome, parametros) {
    chamadas.push([nome, parametros]);
    if (falhar === nome) return { error: { message: 'FALHA_INTERNA' } };
    if (nome === 'bf_senha_tentativa') return { data: { permitido: ++tentativas <= 5, aguardar_segundos: 900 } };
    if (nome === 'bf_sessao_valida') return { data: parametros.p_sessao === SID };
    if (nome === 'bf_senha_concluir') { usuario.trocar_senha = false; usuario.senha_temporaria_expira_em = null; }
    return { data: null, error: null };
  },
  auth: {
    async getUser() { return falhar === 'rede' ? { error: { status: 503 } } : { data: { user: { id: UID } } }; },
    admin: {
      async updateUserById(id, atributos) {
        chamadas.push(['update', id]);
        assert.equal(id, UID);
        assert.equal(atributos.password, 'NovaSenha123');
        return falhar === 'update' ? { error: {} } : { data: { user: { id } } };
      },
      async signOut(token, scope) {
        chamadas.push(['signOut', scope]);
        if (scope === 'others') assert.equal(token, novoToken);
        return { error: falhar === scope ? {} : null };
      },
    },
  },
};
function auth() {
  return { auth: { async signInWithPassword({ password }) {
    chamadas.push(['signIn', password === 'NovaSenha123' ? 'nova' : 'atual']);
    if (password === 'incorreta') return { error: { status: 400 } };
    if (falhar === 'nova' && password === 'NovaSenha123') return { error: { status: 503 } };
    return { data: { user: { id: UID }, session: {
      access_token: password === 'NovaSenha123' ? novoToken : jwt('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
      refresh_token: password === 'NovaSenha123' ? 'refresh-novo' : 'refresh-atual',
    } } };
  } } };
}
const modulo = require.resolve('../src/supabase');
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, exports: banco };
const isolado = require.resolve('../src/supabase-auth');
require.cache[isolado] = { id: isolado, filename: isolado, loaded: true, exports: { criarClienteAuthIsolado: auth } };
// A rota deve capturar a fábrica falsa, nunca acessar Supabase real.
delete require.cache[require.resolve('../src/servicos/trocar-senha')];
const me = require('../src/rotas/me');
const { autenticar } = require('../src/middlewares/autenticar');

beforeEach(() => {
  usuario = { id: UID, nome_completo: 'Pessoa do teste', email: 'pessoa@example.invalid', cpf: null, telefone: null,
    foto_url: null, trocar_senha: true, senha_temporaria_expira_em: new Date(Date.now() + 3600000).toISOString() };
  chamadas = []; falhar = null; tentativas = 0;
});
const req = (corpo = {}) => ({ usuario: { id: UID, perfil: 'parceiro', estabelecimento_id: 'b1' },
  token: jwt('cccccccc-cccc-4ccc-8ccc-cccccccccccc'), body: { senha_atual: 'Atual123', nova_senha: 'NovaSenha123', ...corpo } });
const resposta = () => ({ statusCode: 200, status(n) { this.statusCode = n; return this; }, json(body) { this.body = body; return this; } });

test('troca confirma senha, revoga outras, conclui flags e devolve a nova sessão', async () => {
  const res = resposta(); await criarTrocarSenha(banco, auth)(req(), res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.token, novoToken);
  assert.equal(usuario.trocar_senha, false); assert.equal(usuario.senha_temporaria_expira_em, null);
  assert.deepEqual(chamadas.map(c => c[0]), ['signIn','signOut','bf_senha_bloquear','update','signIn','signOut','bf_senha_concluir']);
  assert.equal(chamadas[5][1], 'others');
  assert.equal(res.body.refresh_token, 'refresh-novo');
});
test('senha atual incorreta não altera Auth, flags ou sessões existentes', async () => {
  const res = resposta(); await criarTrocarSenha(banco, auth)(req({ senha_atual: 'incorreta' }), res);
  assert.equal(res.statusCode, 400); assert.equal(res.body.erro, 'senha_atual_incorreta');
  assert.deepEqual(chamadas.map(c => c[0]), ['signIn']);
});
test('temporária expirada usa mensagem literal e não altera senha', async () => {
  usuario.senha_temporaria_expira_em = '2000-01-01T00:00:00Z';
  const res = resposta(); await criarTrocarSenha(banco, auth)(req(), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.mensagem, 'Senha temporária expirada, peça uma nova ao dono');
  assert.equal(chamadas.length, 0);
});
for (const etapa of ['update', 'nova', 'others', 'bf_senha_concluir']) {
  test(`falha intermediária em ${etapa}: não entrega sessão, mantém bloqueio e libera mutex`, async () => {
    falhar = etapa;
    const res = resposta(); await criarTrocarSenha(banco, auth)(req(), res);
    assert.equal(res.statusCode, 503); assert.equal(res.body.erro, 'troca_incompleta');
    assert.equal(res.body.token, undefined); assert.equal(usuario.trocar_senha, true);
    assert.equal(chamadas.at(-1)[0], 'bf_senha_liberar');
    assert.ok(!JSON.stringify(res.body).includes('FALHA_INTERNA'));
  });
}
test('falha antes do mutex não atualiza senha', async () => {
  falhar = 'local';
  const res = resposta(); await criarTrocarSenha(banco, auth)(req(), res);
  assert.equal(res.statusCode, 503); assert.ok(!chamadas.some(c => c[0] === 'update'));
});
test('middleware rejeita JWT antigo mesmo se getUser ainda aceitar; nova sessão funciona', async () => {
  usuario.sessoes_validas_desde = new Date().toISOString(); usuario.trocar_senha = false;
  for (const [token, esperado] of [[jwt('cccccccc-cccc-4ccc-8ccc-cccccccccccc'), false], [novoToken, true]]) {
    const res = resposta(); let liberado = false;
    await autenticar({ headers: { authorization: `Bearer ${token}` }, method: 'GET', path: '/', baseUrl: '/agenda' }, res, () => { liberado = true; });
    assert.equal(liberado, esperado); if (!esperado) assert.equal(res.statusCode, 401);
  }
});
test('falha de rede do Auth é 503, não 401', async () => {
  falhar = 'rede'; const res = resposta();
  await autenticar({ headers: { authorization: 'Bearer mock' } }, res, () => assert.fail());
  assert.equal(res.statusCode, 503);
});
test('claims inválidas não são aceitas como ID de sessão', () => {
  assert.equal(idSessao('invalido'), null); assert.equal(idSessao(jwt('sem-uuid')), null); assert.equal(idSessao(novoToken), SID);
});

test('HTTP /me real, PATCH autenticado, Zod estrito, bloqueio operacional e 429', async t => {
  const app = express(); app.use(express.json()); app.use('/me', autenticar, me);
  app.use('/agenda', autenticar, (_, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const chamar = (path, body, token = true, method = body ? 'PATCH' : 'GET') => fetch(url + path, { method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer mock' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await chamar('/me/senha', req().body, false)).status, 401);
  const perfil = await (await chamar('/me')).json();
  assert.equal(perfil.nome_completo, usuario.nome_completo); assert.equal(perfil.trocar_senha, true);
  assert.equal((await chamar('/agenda')).status, 403);
  assert.equal((await chamar('/me', { telefone: '83900000000' })).status, 403);
  for (const body of [{ nova_senha: 'NovaSenha123' }, { senha_atual: 'a', nova_senha: '12345678' },
    { senha_atual: 'a', nova_senha: 'abcdefgh' }, { ...req().body, usuario_id: 'outra-pessoa' }, { senha_atual: 'a', nova_senha: 'a1' }]) {
    assert.equal((await chamar('/me/senha', body)).status, 400);
  }
  const limite = await chamar('/me/senha', req().body);
  assert.equal(limite.status, 429); assert.equal(limite.headers.get('retry-after'), '900');
  assert.ok(!chamadas.some(c => c[0] === 'update'));
});
