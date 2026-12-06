const { test } = require('node:test');
const assert = require('node:assert/strict');

// Dublê do Supabase: guarda cada consulta e devolve as respostas da fila na ordem.
const consultas = [];
const respostas = [];
const moduloSupabase = require.resolve('../src/supabase');
require.cache[moduloSupabase] = {
  id: moduloSupabase, filename: moduloSupabase, loaded: true,
  exports: {
    from(tabela) {
      const consulta = { tabela, operacao: 'select', filtros: {}, dados: null };
      consultas.push(consulta);
      const query = {
        select() { return this; },
        insert(dados) { consulta.operacao = 'insert'; consulta.dados = dados; return this; },
        update(dados) { consulta.operacao = 'update'; consulta.dados = dados; return this; },
        delete() { consulta.operacao = 'delete'; return this; },
        eq(campo, valor) { consulta.filtros[campo] = valor; return this; },
        order() { return this; },
        single() { return this; },
        maybeSingle() { return this; },
        then(resolve) { resolve(respostas.shift() ?? { data: null, error: null }); },
      };
      return query;
    },
  },
};

const parte5 = require('../src/servicos/parte5');
const { nomeCatalogo, precoProduto } = require('../src/validar-dados');

const demo = { id: 'usuario-de-teste', perfil: 'dono', estabelecimento_id: 'barbearia-de-teste' };
const dono = { id: 'u-dono', perfil: 'dono', estabelecimento_id: 'b-minha' };

function preparar(...lista) {
  consultas.length = 0;
  respostas.length = 0;
  respostas.push(...lista);
}

// ---------- Validação ----------

test('nome do catálogo tira espaços das pontas e junta espaços repetidos', () => {
  assert.equal(nomeCatalogo.parse('  Pomada   modeladora '), 'Pomada modeladora');
  assert.equal(nomeCatalogo.safeParse('   ').success, false);
});

test('produto não aceita preço zero, negativo ou com 3 casas', () => {
  assert.equal(precoProduto.safeParse(0).success, false);
  assert.equal(precoProduto.safeParse(-5).success, false);
  assert.equal(precoProduto.safeParse(10.555).success, false);
  assert.equal(precoProduto.safeParse(10.5).success, true);
});

test('chave do nome ignora maiúsculas e espaços', () => {
  assert.equal(parte5.chaveNome(' POMADA  Modeladora'), parte5.chaveNome('pomada modeladora'));
});

// ---------- Perfil de teste (memória) ----------

test('demo: CRUD de produto completo', async () => {
  const criado = await parte5.criarProduto(demo, { nome: 'Cera', preco: 20 });
  assert.ok((await parte5.listarProdutos(demo)).some((p) => p.id === criado.id));

  const editado = await parte5.editarProduto(demo, criado.id, { preco: 22.5, ativo: false });
  assert.equal(editado.preco, 22.5);
  assert.ok(!(await parte5.listarProdutos(demo, { apenasAtivos: true })).some((p) => p.id === criado.id));

  await parte5.excluirProduto(demo, criado.id);
  assert.ok(!(await parte5.listarProdutos(demo)).some((p) => p.id === criado.id));
  await assert.rejects(parte5.excluirProduto(demo, criado.id), (e) => e.status === 404);
});

test('demo: lista vem em ordem alfabética', async () => {
  const nomes = (await parte5.listarProdutos(demo)).map((p) => p.nome);
  assert.deepEqual(nomes, [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')));
});

test('demo: nome repetido é recusado em produto e em serviço, sem diferenciar maiúsculas', async () => {
  await assert.rejects(parte5.criarProduto(demo, { nome: 'pomada MODELADORA', preco: 10 }),
    (e) => e.status === 409 && e.codigo === 'nome_duplicado');
  await assert.rejects(parte5.criarServico(demo, { nome: 'corte', preco: 10 }),
    (e) => e.status === 409 && e.codigo === 'nome_duplicado');
});

test('demo: renomear para o próprio nome é permitido; para o nome de outro, não', async () => {
  await parte5.editarProduto(demo, require('../src/dados-teste').produtos[0].id, { nome: 'POMADA MODELADORA' });
  await assert.rejects(parte5.editarProduto(demo, require('../src/dados-teste').produtos[0].id, { nome: 'Óleo para barba' }),
    (e) => e.codigo === 'nome_duplicado');
  await parte5.editarProduto(demo, require('../src/dados-teste').produtos[0].id, { nome: 'Pomada modeladora' });
});

// ---------- Banco ----------

test('banco: lista de produtos é filtrada pela barbearia e pode trazer só os ativos', async () => {
  preparar({ data: [{ id: 'x', nome: 'Pomada', preco: '35.00', ativo: true }], error: null });
  const lista = await parte5.listarProdutos(dono, { apenasAtivos: true });
  assert.deepEqual(lista, [{ id: 'x', nome: 'Pomada', preco: 35, ativo: true }]);
  assert.equal(consultas[0].tabela, 'produto');
  assert.deepEqual(consultas[0].filtros, { estabelecimento_id: 'b-minha', ativo: true });
});

test('banco: criar produto confere o nome e grava na barbearia do usuário', async () => {
  preparar(
    { data: [{ id: 'y', nome: 'Óleo' }], error: null },
    { data: { id: 'novo', nome: 'Pomada', preco: 35, ativo: true }, error: null },
  );
  const criado = await parte5.criarProduto(dono, { nome: 'Pomada', preco: 35 });
  assert.equal(criado.id, 'novo');
  assert.equal(consultas[0].filtros.estabelecimento_id, 'b-minha');
  assert.deepEqual(consultas[1].dados, { estabelecimento_id: 'b-minha', nome: 'Pomada', preco: 35, ativo: true });
});

test('banco: nome repetido não chega a ser inserido', async () => {
  preparar({ data: [{ id: 'y', nome: 'Pomada' }], error: null });
  await assert.rejects(parte5.criarProduto(dono, { nome: ' pomada ', preco: 35 }), (e) => e.codigo === 'nome_duplicado');
  assert.equal(consultas.length, 1);
});

test('banco: corrida no nome (índice único 23505) vira 409 nome_duplicado', async () => {
  preparar({ data: [], error: null }, { data: null, error: { code: '23505' } });
  await assert.rejects(parte5.criarServico(dono, { nome: 'Corte', preco: 30 }),
    (e) => e.status === 409 && e.codigo === 'nome_duplicado');
});

test('banco: editar produto de outra barbearia responde 404', async () => {
  preparar({ data: null, error: null });
  await assert.rejects(parte5.editarProduto(dono, 'de-outro', { preco: 10 }), (e) => e.status === 404);
  assert.equal(consultas[0].filtros.estabelecimento_id, 'b-minha');
});

test('banco: renomear ignora o próprio item na conferência', async () => {
  preparar(
    { data: [{ id: 'x', nome: 'Pomada' }], error: null },
    { data: { id: 'x', nome: 'POMADA', preco: 35, ativo: true }, error: null },
  );
  const r = await parte5.editarProduto(dono, 'x', { nome: 'POMADA' });
  assert.equal(r.nome, 'POMADA');
});

test('banco: excluir produto filtra pela barbearia', async () => {
  preparar({ data: { id: 'x' }, error: null });
  assert.deepEqual(await parte5.excluirProduto(dono, 'x'), { ok: true });
  assert.equal(consultas[0].operacao, 'delete');
  assert.deepEqual(consultas[0].filtros, { id: 'x', estabelecimento_id: 'b-minha' });
});

test('banco: produto já vendido não é excluído (409 produto_em_uso)', async () => {
  preparar({ data: null, error: { code: '23503' } });
  await assert.rejects(parte5.excluirProduto(dono, 'x'), (e) => e.status === 409 && e.codigo === 'produto_em_uso');
});
