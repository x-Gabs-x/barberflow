const { test } = require('node:test');
const assert = require('node:assert/strict');

// Dublê do Supabase (banco + Auth admin), carregado antes dos módulos que o usam.
const consultas = [];
const respostas = [];
const chamadasAuth = [];
let respostaAuth = { data: { user: {} }, error: null };

const moduloSupabase = require.resolve('../src/supabase');
require.cache[moduloSupabase] = {
  id: moduloSupabase, filename: moduloSupabase, loaded: true,
  exports: {
    async rpc() { return { data: null, error: null }; },
    auth: {
      admin: {
        async updateUserById(id, atributos) { chamadasAuth.push({ id, atributos }); return respostaAuth; },
      },
      async getUser() { return { data: { user: { id: 'u-parceiro' } }, error: null }; },
    },
    from(tabela) {
      const consulta = { tabela, operacao: 'select', filtros: {}, dados: null, colunas: null };
      consultas.push(consulta);
      return {
        select(colunas) { consulta.colunas = colunas; return this; },
        insert(dados) { consulta.operacao = 'insert'; consulta.dados = dados; return this; },
        update(dados) { consulta.operacao = 'update'; consulta.dados = dados; return this; },
        eq(campo, valor) { consulta.filtros[campo] = valor; return this; },
        order() { return this; },
        maybeSingle() { return this; },
        single() { return this; },
        then(resolve) { resolve(respostas.shift() ?? { data: null, error: null }); },
      };
    },
  },
};

const {
  gerarSenhaTemporaria, redefinirSenhaMembro, limparSenhaTemporaria, VALIDADE_HORAS,
} = require('../src/servicos/redefinir-senha');
const { situacaoSenhaTemporaria } = require('../src/servicos/senha-temporaria');
const { senha: regraSenha } = require('../src/validar-dados');
const { autenticar } = require('../src/middlewares/autenticar');
const { criarAutenticarLogin } = require('../src/servicos/autenticar-login');

const dono = { id: 'u-dono', perfil: 'dono', estabelecimento_id: 'b-minha' };
const demo = { id: 'usuario-de-teste', perfil: 'dono', estabelecimento_id: 'barbearia-de-teste' };
const AGORA = new Date('2026-12-01T12:00:00Z');

function preparar(...lista) {
  consultas.length = 0;
  respostas.length = 0;
  chamadasAuth.length = 0;
  respostaAuth = { data: { user: {} }, error: null };
  respostas.push(...lista);
}

const vinculo = (perfil, usuarioId = 'u-parceiro') => ({
  data: { id: 'v9', perfil, status: 'ativo', escote_percentual: null, usuario: { id: usuarioId, nome_completo: 'Rafael Souza' } },
  error: null,
});

const silenciar = async (fn) => {
  const original = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
};

// ---------- Senha temporária ----------

test('senha temporária segue a regra de senha do cadastro e não repete', () => {
  const geradas = new Set();
  for (let i = 0; i < 200; i++) {
    const s = gerarSenhaTemporaria();
    assert.equal(s.length, 10);
    assert.ok(regraSenha.safeParse(s).success, s);
    assert.doesNotMatch(s, /[0O1lI]/);
    geradas.add(s);
  }
  assert.equal(geradas.size, 200);
});

test('situação da senha temporária: nenhuma, válida e expirada', () => {
  assert.equal(situacaoSenhaTemporaria({ trocar_senha: false }, AGORA), 'nenhuma');
  assert.equal(situacaoSenhaTemporaria({ trocar_senha: true, senha_temporaria_expira_em: '2026-12-02T00:00:00Z' }, AGORA), 'valida');
  assert.equal(situacaoSenhaTemporaria({ trocar_senha: true, senha_temporaria_expira_em: '2026-12-01T11:59:59Z' }, AGORA), 'expirada');
  assert.equal(situacaoSenhaTemporaria({ trocar_senha: true, senha_temporaria_expira_em: null }, AGORA), 'valida');
});

// ---------- Redefinição pelo dono ----------

test('dono redefine: troca no Auth, exige nova senha no próximo acesso e registra o histórico', async () => {
  preparar(vinculo('parceiro'), { data: { id: 'u-parceiro' }, error: null }, { data: null, error: null });
  const r = await redefinirSenhaMembro(dono, 'v9', { agora: AGORA });

  assert.equal(r.ok, true);
  assert.deepEqual(r.usuario, { id: 'u-parceiro', nome_completo: 'Rafael Souza' });
  assert.ok(regraSenha.safeParse(r.senha_temporaria).success);
  assert.equal(r.expira_em, new Date(AGORA.getTime() + VALIDADE_HORAS * 3600 * 1000).toISOString());

  assert.deepEqual(chamadasAuth, [{ id: 'u-parceiro', atributos: { password: r.senha_temporaria } }]);
  const [busca, marcacao, historico] = consultas;
  assert.deepEqual(busca.filtros, { id: 'v9', estabelecimento_id: 'b-minha', status: 'ativo' });
  assert.equal(marcacao.tabela, 'usuario');
  assert.deepEqual(marcacao.filtros, { id: 'u-parceiro' });
  assert.deepEqual(marcacao.dados, { trocar_senha: true, senha_temporaria_expira_em: r.expira_em });
  assert.equal(historico.tabela, 'historico_senha');
  assert.deepEqual(historico.dados, { usuario_id: 'u-parceiro', redefinido_por: 'u-dono' });
});

test('senha do dono não é redefinida por aqui', async () => {
  preparar(vinculo('dono', 'u-outro-dono'));
  await assert.rejects(redefinirSenhaMembro(dono, 'v9'), (e) => e.codigo === 'redefinicao_nao_permitida');
  assert.equal(chamadasAuth.length, 0);

  preparar(vinculo('parceiro', 'u-dono'));
  await assert.rejects(redefinirSenhaMembro(dono, 'v9'), (e) => e.codigo === 'redefinicao_nao_permitida');
});

test('pessoa de outra barbearia responde 404 e nada é alterado', async () => {
  preparar({ data: null, error: null });
  await assert.rejects(redefinirSenhaMembro(dono, 'v-outro'), (e) => e.status === 404);
  assert.equal(chamadasAuth.length, 0);
  assert.equal(consultas.length, 1);
});

test('falha no Auth não marca troca obrigatória nem vaza detalhes', async () => {
  preparar(vinculo('recepcao'));
  respostaAuth = { data: null, error: { status: 500, code: 'unexpected', message: 'SEGREDO_AUTH' } };
  await silenciar(() => assert.rejects(redefinirSenhaMembro(dono, 'v9'),
    (e) => e.status === 502 && !e.message.includes('SEGREDO')));
  assert.equal(consultas.length, 1);
});

test('falha ao marcar a troca obrigatória avisa o dono para redefinir de novo', async () => {
  preparar(vinculo('parceiro'), { data: null, error: { code: 'XX000' } });
  await silenciar(() => assert.rejects(redefinirSenhaMembro(dono, 'v9'),
    (e) => e.status === 500 && /Redefina a senha de novo/.test(e.message)));
});

test('demo: devolve senha temporária sem tocar no banco', async () => {
  preparar();
  const r = await redefinirSenhaMembro(demo, 'v2');
  assert.equal(r.demonstracao, true);
  assert.ok(regraSenha.safeParse(r.senha_temporaria).success);
  assert.equal(chamadasAuth.length, 0);
  assert.equal(consultas.length, 0);
});

test('limparSenhaTemporaria libera o acesso (para PATCH /me/senha)', async () => {
  preparar({ data: null, error: null });
  await limparSenhaTemporaria('u-parceiro');
  assert.deepEqual(consultas[0].dados, { trocar_senha: false, senha_temporaria_expira_em: null });
  assert.deepEqual(consultas[0].filtros, { id: 'u-parceiro' });
});

// ---------- Middleware: só /me enquanto a senha temporária não for trocada ----------

async function passarPeloMiddleware(baseUrl, trocarSenha) {
  preparar({
    data: [{ estabelecimento_id: 'b-minha', perfil: 'parceiro', escote_percentual: 40, usuario: { trocar_senha: trocarSenha } }],
    error: null,
  });
  const res = {
    status(codigo) { this.statusCode = codigo; return this; },
    json(corpo) { this.body = corpo; return this; },
  };
  const req = { headers: { authorization: 'Bearer token' }, baseUrl, method: 'GET', path: '/' };
  let liberado = false;
  await autenticar(req, res, () => { liberado = true; });
  return { liberado, res, req };
}

test('middleware bloqueia o app com 403 trocar_senha_obrigatoria, mas deixa /me passar', async () => {
  const bloqueado = await passarPeloMiddleware('/agenda', true);
  assert.equal(bloqueado.liberado, false);
  assert.equal(bloqueado.res.statusCode, 403);
  assert.equal(bloqueado.res.body.erro, 'trocar_senha_obrigatoria');

  const me = await passarPeloMiddleware('/me', true);
  assert.equal(me.liberado, true);
  assert.equal(me.req.usuario.trocar_senha, true);

  const normal = await passarPeloMiddleware('/agenda', false);
  assert.equal(normal.liberado, true);
  assert.equal(normal.req.usuario.trocar_senha, false);
});

// ---------- Login ----------

function loginCom(usuarioBanco) {
  const passos = [
    { data: usuarioBanco, error: null },
    { data: [{ estabelecimento_id: 'b1', perfil: 'parceiro', status: 'ativo' }], error: null },
    { data: [{ id: 'b1', nome: 'Barbearia Um' }], error: null },
  ];
  const admin = {
    from() {
      return {
        select() { return this; }, eq() { return this; }, in() { return this; }, maybeSingle() { return this; },
        then(resolve) { resolve(passos.shift()); },
      };
    },
  };
  const isolado = { auth: { signInWithPassword: async () => ({
    data: { user: { id: usuarioBanco.id }, session: { access_token: 'jwt', refresh_token: 'refresh' } }, error: null,
  }) } };
  const res = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return criarAutenticarLogin(admin, () => isolado)({ body: { cpf: '52998224725', senha: 'Temp2345ab' } }, res).then(() => res);
}

test('login com senha temporária válida devolve trocar_senha: true', async () => {
  const futuro = new Date(Date.now() + 3600 * 1000).toISOString();
  const res = await loginCom({ id: 'u-parceiro', nome_completo: 'Rafael', email: 'r@x.com', trocar_senha: true, senha_temporaria_expira_em: futuro });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.trocar_senha, true);
  assert.equal(res.body.token, 'jwt');
});

test('login com senha temporária expirada é recusado', async () => {
  const passado = new Date(Date.now() - 1000).toISOString();
  const res = await loginCom({ id: 'u-parceiro', nome_completo: 'Rafael', email: 'r@x.com', trocar_senha: true, senha_temporaria_expira_em: passado });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.erro, 'senha_temporaria_expirada');
  assert.equal(res.body.mensagem, 'Senha temporária expirada, peça uma nova ao dono');
  assert.equal(res.body.token, undefined);
});
