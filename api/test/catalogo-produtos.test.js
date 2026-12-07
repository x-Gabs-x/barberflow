const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const moduloSupabase = require.resolve('../src/supabase');
const catalogo = [
  { id: 'p1', nome: 'Pomada', preco: '30.25', ativo: true, estabelecimento_id: 'a' },
  { id: 'p2', nome: 'Óleo', preco: '15.00', ativo: true, estabelecimento_id: 'a' },
  { id: 'p3', nome: 'Inativo', preco: '10.00', ativo: false, estabelecimento_id: 'a' },
  { id: 'p4', nome: 'Outro', preco: '22.00', ativo: true, estabelecimento_id: 'b' },
];
const vinculos = {
  dono: [{ estabelecimento_id: 'a', perfil: 'dono' }, { estabelecimento_id: 'b', perfil: 'dono' }],
  parceiro: [{ estabelecimento_id: 'a', perfil: 'parceiro' }],
  recepcao: [{ estabelecimento_id: 'a', perfil: 'recepcao' }],
  vazio: [{ estabelecimento_id: 'c', perfil: 'parceiro' }],
};
const chamadas = [];
let erroPagina = null;
const banco = {
  auth: { async getUser(token) { return vinculos[token] ? { data: { user: { id: token } }, error: null } : { data: {}, error: { status: 401, message: 'token' } }; } },
  from(tabela) {
    const filtros = {}, ordem = [];
    let colunas;
    const q = {
      select(c) { colunas = c; return q; },
      eq(k, v) { filtros[k] = v; return q; },
      order(k, op) { ordem.push([k, op]); return q; },
      then(resolve, reject) {
        assert.equal(tabela, 'vinculo');
        assert.equal(filtros.status, 'ativo');
        return Promise.resolve({ data: vinculos[filtros.usuario_id] || [], error: null }).then(resolve, reject);
      },
      async range(de, ate) {
        assert.equal(tabela, 'produto');
        chamadas.push({ colunas, filtros: { ...filtros }, ordem, de, ate });
        if (erroPagina && de >= erroPagina.de) return { data: null, error: erroPagina.error };
        const linhas = catalogo.filter(p => Object.entries(filtros).every(([k, v]) => p[k] === v))
          .sort((a, b) => a.nome.localeCompare(b.nome) || a.id.localeCompare(b.id));
        // Simula limite de servidor menor que o tamanho solicitado.
        return { data: linhas.slice(de, Math.min(ate + 1, de + 1)), error: null };
      },
    };
    return q;
  },
};
require.cache[moduloSupabase] = { id: moduloSupabase, filename: moduloSupabase, loaded: true, exports: banco };
const { autenticar } = require('../src/middlewares/autenticar');
const { listarAtivos } = require('../src/servicos/produtos');
const { produtos } = require('../src/dados-teste');
let server, url;
const devAnterior = process.env.DEV_SEM_LOGIN;
before(async () => {
  process.env.DEV_SEM_LOGIN = 'false';
  const app = express(); app.use('/produtos', autenticar, require('../src/rotas/produtos'));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  url = `http://127.0.0.1:${server.address().port}/produtos`;
});
after(async () => {
  if (devAnterior === undefined) delete process.env.DEV_SEM_LOGIN; else process.env.DEV_SEM_LOGIN = devAnterior;
  if (server) await new Promise(resolve => server.close(resolve));
});
async function get(token, headers = {}, query = '', method = 'GET') {
  const r = await fetch(url + query, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
  return { status: r.status, body: await r.json().catch(() => null) };
}

test('rota é montada com autenticação no index', () => {
  assert.match(readFileSync(join(__dirname, '../src/index.js'), 'utf8'), /app\.use\('\/produtos', autenticar, require\('\.\/rotas\/produtos'\)\)/);
});
test('catálogo ativo com preço numérico, paginação completa e filtro por vínculo', async () => {
  chamadas.length = 0;
  const r = await get('parceiro');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, [{ id: 'p2', nome: 'Óleo', preco: 15, ativo: true }, { id: 'p1', nome: 'Pomada', preco: 30.25, ativo: true }]);
  assert.deepEqual(chamadas.map(c => c.de), [0, 1, 2]);
  for (const c of chamadas) {
    assert.deepEqual(c.filtros, { estabelecimento_id: 'a', ativo: true });
    assert.equal(c.colunas, 'id,nome,preco,ativo');
    assert.deepEqual(c.ordem.map(o => o[0]), ['nome', 'id']);
  }
});
test('dono pode selecionar apenas estabelecimentos vinculados; parceiro não pode trocar para outro', async () => {
  assert.equal((await get('dono')).body.length, 2);
  assert.deepEqual(await get('dono', { 'x-barbearia': 'b' }), { status: 200, body: [{ id: 'p4', nome: 'Outro', preco: 22, ativo: true }] });
  assert.equal((await get('parceiro', { 'x-barbearia': 'b' })).body.erro, 'barbearia_invalida');
  assert.equal((await get('parceiro', {}, '?estabelecimento_id=b')).status, 400);
});
test('sem login, token inválido, recepção e perfil demo não autorizado são recusados', async () => {
  chamadas.length = 0;
  assert.equal((await get()).status, 401);
  assert.equal((await get('invalido')).status, 401);
  assert.equal((await get('recepcao')).status, 403);
  assert.equal((await get(null, { 'x-dev-perfil': 'dono' })).status, 401);
  process.env.DEV_SEM_LOGIN = 'true';
  try { assert.equal((await get(null, { 'x-dev-perfil': 'recepcao' })).status, 403); }
  finally { process.env.DEV_SEM_LOGIN = 'false'; }
  assert.equal(chamadas.length, 0);
});
test('barbearia sem produtos devolve lista vazia, não usa dados fictícios', async () => {
  assert.deepEqual(await get('vazio'), { status: 200, body: [] });
  await assert.rejects(listarAtivos({ id: 'dono' }), e => e.status === 403);
});
test('demo: contrato idêntico, produtos inativos e de outro estabelecimento excluídos', async () => {
  const estado = produtos[0].ativo, estabelecimento = produtos[1].estabelecimento_id;
  chamadas.length = 0;
  process.env.DEV_SEM_LOGIN = 'true';
  try {
    const r = await get(null, { 'x-dev-perfil': 'parceiro' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, [...produtos].sort((a,b) => a.nome.localeCompare(b.nome,'pt-BR')).map(({ id,nome,preco,ativo }) => ({ id,nome,preco,ativo })));
    produtos[0].ativo = false; produtos[1].estabelecimento_id = 'outra';
    assert.deepEqual(await get(null, { 'x-dev-perfil': 'dono' }), { status: 200, body: [] });
    assert.equal(chamadas.length, 0);
  } finally { produtos[0].ativo = estado; produtos[1].estabelecimento_id = estabelecimento; process.env.DEV_SEM_LOGIN = 'false'; }
});
test('migration ausente é erro 503; erro em segunda página não retorna catálogo parcial', async () => {
  try {
    for (const code of ['PGRST205', '42P01']) {
      erroPagina = { de: 0, error: { code, message: 'tabela ausente' } };
      const r = await get('parceiro'); assert.equal(r.status, 503); assert.equal(r.body.erro, 'migracao_pendente');
    }
    erroPagina = { de: 1, error: { code: 'XX000', message: 'falha de consulta' } };
    const r = await get('parceiro'); assert.equal(r.status, 500); assert.equal(r.body.erro, 'erro_banco');
  } finally { erroPagina = null; }
});
