const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const moduloSupabase = require.resolve('../src/supabase');
const registro = {
  id: 'real-a', barbeiro_id: 'real-b', status: 'registrado',
  inicio: '2026-12-03T15:00:00Z', fim: '2026-12-03T17:00:00Z',
  servicos: [{ servico_id: 's1', nome: 'Corte histórico', preco: '30.00' }],
  produtos: [{ produto_id: 'p1', nome: 'Produto histórico', quantidade: 2, preco_unitario: '15.25' }],
  valor_servicos: '30.00', valor_produtos: '30.50', valor_total: '60.50',
  valor_recebido: '70.00', troco: '9.50', forma_pagamento: 'dinheiro',
  escote_percentual: '40', valor_barbeiro: '24.20', valor_barbearia: '36.30',
  comprovantes: [{ caminho: 'old', criado_em: '2026-12-01' }, { caminho: 'new', criado_em: '2026-12-03' }],
};
const selects = [];
const assinaturas = [];
require.cache[moduloSupabase] = { id: moduloSupabase, filename: moduloSupabase, loaded: true, exports: {
  from(tabela) { return { select(colunas) {
    selects.push({ tabela, colunas });
    const consulta = { eq() { return consulta; }, order() { return consulta; }, limit() { return consulta; }, gte() { return consulta; }, lt() { return consulta; }, or() { return consulta; },
      range(a) { consulta.offset = a; return consulta; }, then(resolve, reject) { return Promise.resolve({ data: consulta.offset ? [] : [registro], error: null }).then(resolve, reject); }, async maybeSingle() { return { data: registro, error: null }; } };
    return consulta;
  } }; },
  async rpc() { return { data: registro.id, error: null }; },
  storage: { from() { return { async createSignedUrl(caminho, expira) { assinaturas.push([caminho, expira]); return { data: { signedUrl: 'https://example.invalid/signed' }, error: null }; } }; } },
} };
const parte3 = require('../src/servicos/parte3');
const demo = require('../src/servicos/demo-parte3');
const { produtos, barbearia } = require('../src/dados-teste');
const usuario = { id: 'real-b', perfil: 'parceiro', estabelecimento_id: 'real-e' };
const req = (id, perfil = 'parceiro', estabelecimento_id = 'barbearia-de-teste') => ({ usuario: { id, perfil, estabelecimento_id } });
const inicio = '2026-12-03T14:00:00-03:00', fim = '2026-12-03T21:00:00-03:00';
const itens = produtos.map((p, i) => ({ produto_id: p.id, quantidade: i + 1 }));
const base = { cliente_id: 'c3', servicos: ['s1', 's2'], produtos: itens, forma_pagamento: 'dinheiro' };
const financeiro = (a) => [a.valor_servicos, a.valor_produtos, a.valor_total, a.valor_recebido, a.troco];

test('API: usa snapshots, retorna números oficiais sem recalcular e preserva comprovante', async () => {
  const a = await parte3.serializar(registro);
  assert.deepEqual(financeiro(a), [30, 30.5, 60.5, 70, 9.5]);
  assert.deepEqual(a.produtos, [{ produto_id: 'p1', nome: 'Produto histórico', quantidade: 2, preco_unitario: 15.25 }]);
  assert.deepEqual(a.servicos, [{ id: 's1', nome: 'Corte histórico', preco: 30 }]);
  assert.equal(a.valor_barbeiro, 24.2);
  assert.equal(a.valor_barbearia, 36.3);
  assert.equal(a.comprovante_anexado, true);
  assert.equal(a.comprovante_url, 'https://example.invalid/signed');
  assert.deepEqual(assinaturas.at(-1), ['new', 900]);
  const semRecalculo = await parte3.serializar({ ...registro, valor_total: '61.00', valor_servicos: '31.00' });
  assert.equal(semRecalculo.valor_total, 61);
  assert.equal(semRecalculo.valor_servicos, 31);
});

test('API: distingue null de zero e suporta atendimento sem produtos e registros legados', async () => {
  const a = await parte3.serializar({ ...registro, produtos: [], valor_produtos: '0', valor_recebido: '30.00', troco: '0', valor_total: '30.00' });
  assert.deepEqual(financeiro(a), [30, 0, 30, 30, 0]);
  assert.deepEqual(a.produtos, []);
  const b = await parte3.serializar({ ...registro, produtos: null, valor_produtos: 0, valor_recebido: null, troco: null });
  assert.equal(b.valor_recebido, null); assert.equal(b.troco, null); assert.deepEqual(b.produtos, []);
  const c = await parte3.serializar({ id: 'old', status: 'registrado', valor_servicos: 30, valor_total: 30 });
  assert.deepEqual(financeiro(c), [30, 0, 30, null, null]);
});

test('API: iniciar, salvar, encerrar, obter e listar selecionam todos os novos campos', async () => {
  selects.length = 0;
  const respostas = [await parte3.iniciar(usuario, inicio), await parte3.salvar(usuario, registro.id, {}), await parte3.salvar(usuario, registro.id, {}, true), await parte3.obterAtendimento(registro.id, usuario), await parte3.obterEmAndamento(usuario), ...(await parte3.listarDia(usuario, '2026-12-03', { porEncerramento: true }))];
  for (const a of respostas) assert.deepEqual(financeiro(a), [30, 30.5, 60.5, 70, 9.5]);
  const completas = selects.filter(s => s.colunas !== 'barbeiro_id');
  assert.equal(completas.length, 7);
  for (const { colunas } of completas) {
    for (const campo of ['valor_servicos', 'valor_produtos', 'valor_total', 'valor_recebido', 'troco']) assert.ok(colunas.split(',').includes(campo));
    assert.match(colunas, /produtos:produto_atendimento\(produto_id,nome,quantidade,preco_unitario\)/);
  }
});

test('demo: dois serviços e dois produtos, preserva snapshots, null mantém e [] limpa', () => {
  const r = req('demo-1');
  const a = demo.iniciar(r, inicio);
  assert.deepEqual(financeiro(a), [0, 0, 0, null, null]);
  assert.deepEqual(a.produtos, []);
  const b = demo.salvar(r, a.id, { ...base, valor_recebido: 200 });
  assert.deepEqual(financeiro(b), [50, 60, 110, null, null]);
  assert.deepEqual(b.produtos, produtos.map((p, i) => ({ produto_id: p.id, nome: p.nome, quantidade: i + 1, preco_unitario: p.preco })));
  const preco = produtos[0].preco;
  try {
    produtos[0].preco = 40;
    assert.deepEqual(demo.salvar(r, a.id, { produtos: null }).produtos, b.produtos);
    assert.deepEqual(demo.salvar(r, a.id, { observacoes: 'mantém' }).produtos, b.produtos);
  } finally { produtos[0].preco = preco; }
  const c = demo.salvar(r, a.id, { produtos: [] });
  assert.deepEqual(c.produtos, []); assert.deepEqual(financeiro(c), [50, 0, 50, null, null]);
});

test('demo: produtos inválidos, repetidos, quantidade inválida, inativos e de outra barbearia não alteram registro', () => {
  const r = req('demo-2'); const a = demo.iniciar(r, inicio);
  const salvo = demo.salvar(r, a.id, base);
  const invalidos = [[itens[0], itens[0]], [{ ...itens[0], quantidade: 0 }], [{ ...itens[0], quantidade: 100 }], [{ ...itens[0], quantidade: 1.5 }], [{ produto_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', quantidade: 1 }]];
  for (const lista of invalidos) {
    assert.throws(() => demo.salvar(r, a.id, { produtos: lista, observacoes: 'não gravar' }), e => e.codigo === 'produtos_invalidos');
    assert.deepEqual(demo.obter(r, a.id), salvo);
  }
  const ativo = produtos[0].ativo, estabelecimento = produtos[0].estabelecimento_id;
  try {
    produtos[0].ativo = false;
    assert.throws(() => demo.salvar(r, a.id, { produtos: itens }), e => e.codigo === 'produtos_invalidos');
    produtos[0].ativo = true; produtos[0].estabelecimento_id = 'outra';
    assert.throws(() => demo.salvar(r, a.id, { produtos: itens }), e => e.codigo === 'produtos_invalidos');
  } finally { produtos[0].ativo = ativo; produtos[0].estabelecimento_id = estabelecimento; }
  assert.deepEqual(demo.obter(r, a.id), salvo);
});

test('demo: insuficiente não grava nada; excedente retorna troco e repasse do parceiro', () => {
  const r = req('demo-3'); const a = demo.iniciar(r, inicio);
  const salvo = demo.salvar(r, a.id, base);
  for (const valor_recebido of [0, 109.99]) {
    assert.throws(() => demo.salvar(r, a.id, { observacoes: 'não salvar', valor_recebido, fim }, true), e => e.status === 400 && e.codigo === 'valor_recebido_insuficiente' && e.message === 'O valor recebido é menor que o total.');
    assert.deepEqual(demo.obter(r, a.id), salvo);
  }
  const b = demo.salvar(r, a.id, { valor_recebido: 150.25, fim }, true);
  assert.deepEqual(financeiro(b), [50, 60, 110, 150.25, 40.25]);
  assert.equal(b.status, 'registrado'); assert.equal(b.valor_barbeiro, 44); assert.equal(b.valor_barbearia, 66);
  assert.deepEqual(demo.obter(r, a.id), b);
  assert.deepEqual(demo.listar('2026-12-03', r, { porEncerramento: true }).find(x => x.id === a.id), b);
});

test('demo: dinheiro exato implícito e explícito, pix/cartão sem troco, repasse do dono', () => {
  for (const [i, forma_pagamento, valor_recebido, esperado] of [[1, 'dinheiro', null, [110, 0]], [2, 'dinheiro', 110, [110, 0]], [3, 'pix', 200, [null, null]], [4, 'cartao', 200, [null, null]]]) {
    const r = req(`dono-${i}`, 'dono'); const a = demo.iniciar(r, inicio);
    const b = demo.salvar(r, a.id, { ...base, forma_pagamento, valor_recebido, fim }, true);
    assert.deepEqual(financeiro(b), [50, 60, 110, ...esperado]);
    assert.equal(b.escote_percentual, 100); assert.equal(b.valor_barbeiro, 80); assert.equal(b.valor_barbearia, 30);
  }
  const r = req('parceiro-encerrado-pelo-dono'); const a = demo.iniciar(r, inicio);
  const b = demo.salvar(req('dono-extra', 'dono'), a.id, { ...base, fim }, true);
  assert.equal(b.escote_percentual, 40); assert.equal(b.valor_barbeiro, 44);
});

test('demo: correção da recepção mantém dinheiro/troco coerentes sem alterar total', () => {
  const r = req('demo-4'); const a = demo.iniciar(r, inicio);
  demo.salvar(r, a.id, { ...base, valor_recebido: 150, fim }, true);
  const rec = req('recepcao', 'recepcao');
  const corrigir = (dados) => demo.recepcaoEditar(rec, a.id, 'corrigir', dados);
  assert.deepEqual(financeiro(corrigir({ observacoes: 'ok' })), [50, 60, 110, 150, 40]);
  assert.deepEqual(financeiro(corrigir({ forma_pagamento: 'dinheiro' })), [50, 60, 110, 150, 40]);
  assert.deepEqual(financeiro(corrigir({ forma_pagamento: 'pix' })), [50, 60, 110, null, null]);
  assert.deepEqual(financeiro(corrigir({ forma_pagamento: 'dinheiro' })), [50, 60, 110, 110, 0]);
  assert.throws(() => corrigir({ forma_pagamento: null }), e => e.codigo === 'pagamento_invalido');
  assert.equal(demo.obter(r, a.id).forma_pagamento, 'dinheiro');
});

test('HTTP demo: inicia, salva produtos, recusa dinheiro insuficiente e encerra com troco', async (t) => {
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.usuario = { id: 'usuario-de-teste', perfil: 'parceiro', estabelecimento_id: 'barbearia-de-teste' }; next(); });
  app.use('/atendimentos', require('../src/rotas/atendimentos'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const url = `http://127.0.0.1:${server.address().port}/atendimentos`;
  const enviar = async (path, method, body) => { const response = await fetch(url + path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return [response.status, await response.json()]; };
  const [status, a] = await enviar('/iniciar', 'POST', { inicio }); assert.equal(status, 201);
  const [statusPatch, b] = await enviar('/' + a.id, 'PATCH', base); assert.equal(statusPatch, 200); assert.deepEqual(financeiro(b), [50, 60, 110, null, null]);
  const [erro, mensagem] = await enviar('/' + a.id + '/encerrar', 'POST', { valor_recebido: 100, fim });
  assert.equal(erro, 400); assert.deepEqual(mensagem, { erro: 'valor_recebido_insuficiente', mensagem: 'O valor recebido é menor que o total.' });
  const [statusGet, c] = await enviar('/' + a.id, 'GET'); assert.equal(statusGet, 200); assert.deepEqual(financeiro(c), financeiro(b)); assert.equal(c.status, 'em_andamento');
  const [encerrado, d] = await enviar('/' + a.id + '/encerrar', 'POST', { valor_recebido: 150, fim });
  assert.equal(encerrado, 200); assert.deepEqual(financeiro(d), [50, 60, 110, 150, 40]);
});
