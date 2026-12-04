const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const moduloSupabase = require.resolve('../src/supabase');
const chamadas = [];
let erroRpc = null;
let horarios = { hora_abertura: null, hora_fechamento: null };
const registro = { id: 'id-mock', barbeiro_id: 'profissional', inicio: '2026-12-03T18:00:00-03:00', fim: '2026-12-03T20:00:00-03:00', status: 'registrado', servicos: [], comprovantes: [] };
require.cache[moduloSupabase] = { id: moduloSupabase, filename: moduloSupabase, loaded: true, exports: {
  rpc: async (nome, dados) => { chamadas.push({ nome, dados }); return { data: registro.id, error: erroRpc }; },
  from: (tabela) => ({ select: () => {
    const consulta = { eq: () => consulta, gte: () => consulta, lt: () => consulta, or: () => consulta, order: () => consulta,
      limit: () => consulta, range: () => consulta, then: (resolve, reject) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
      single: async () => ({ data: horarios, error: null }),
      maybeSingle: async () => ({ data: registro, error: null }) };
    return consulta;
  } }),
} };
const parte3 = require('../src/servicos/parte3');
const demo = require('../src/servicos/demo-parte3');
const { barbearia } = require('../src/dados-teste');
const mensagem = 'A barbearia está fechada neste horário.';
const fechado = (e) => e.status === 409 && e.codigo === 'fora_do_horario' && e.message === mensagem;
const usuario = { id: 'profissional', perfil: 'parceiro', estabelecimento_id: 'barbearia' };
const reqDemo = (id) => ({ usuario: { ...usuario, id } });

function comHorario(abertura, fechamento, fn) {
  const anterior = { hora_abertura: barbearia.hora_abertura, hora_fechamento: barbearia.hora_fechamento };
  Object.assign(barbearia, { hora_abertura: abertura, hora_fechamento: fechamento });
  try { return fn(); } finally { Object.assign(barbearia, anterior); }
}

test('RF18: RPC real mapeia erro sem consultar ou criar atendimento adicional', async () => {
  chamadas.length = 0;
  erroRpc = { code: 'P0001', message: 'BF_FORA_DO_HORARIO' };
  try {
    await assert.rejects(parte3.iniciar(usuario, '2026-12-03T23:00:00Z'), fechado);
    assert.deepEqual(chamadas, [{ nome: 'bf_atendimento_iniciar', dados: {
      p_estabelecimento: 'barbearia', p_barbeiro: 'profissional', p_inicio: '2026-12-03T23:00:00Z',
    } }]);
  } finally { erroRpc = null; }
});

test('RF18: encerrar na API não envia novo início nem aplica bloqueio ao fim', async () => {
  chamadas.length = 0;
  const resultado = await parte3.salvar(usuario, registro.id, { fim: '2026-12-03T23:00:00Z' }, true);
  assert.equal(resultado.status, 'registrado');
  assert.equal(chamadas[0].nome, 'bf_atendimento_salvar');
  assert.equal(chamadas[0].dados.p_inicio, null);
  assert.equal(chamadas[0].dados.p_fim, '2026-12-03T23:00:00Z');
  assert.equal(chamadas[0].dados.p_encerrar, true);
});

test('RF18: demo usa São Paulo, inclui limites e não cria atendimento rejeitado', () => comHorario('08:00', '19:00', () => {
  const r = reqDemo('limites');
  assert.throws(() => demo.iniciar(r, '2026-12-03T10:59:59.999Z'), fechado);
  assert.throws(() => demo.iniciar(r, '2026-12-03T22:00:00.001Z'), fechado);
  assert.equal(demo.emAndamento(r), null);
  assert.equal(demo.iniciar(r, '2026-12-03T11:00:00Z').status, 'em_andamento');
  assert.equal(demo.iniciar(reqDemo('fechamento'), '2026-12-03T22:00:00Z').status, 'em_andamento');
}));

test('RF18: demo permite encerrar após fechamento e não altera início indevidamente', () => comHorario('08:00', '19:00', () => {
  const r = reqDemo('encerramento');
  const a = demo.iniciar(r, '2026-12-03T18:30:00-03:00');
  assert.throws(() => demo.salvar(r, a.id, { inicio: '2026-12-03T20:00:00-03:00', observacoes: 'alterado' }), fechado);
  assert.equal(demo.obter(r, a.id).inicio, a.inicio);
  assert.equal(demo.obter(r, a.id).observacoes, '');
  const encerrado = demo.salvar(r, a.id, { cliente_id: 'c3', servicos: ['s1'], forma_pagamento: 'pix', fim: '2026-12-03T20:00:00-03:00' }, true);
  assert.equal(encerrado.status, 'registrado');
  assert.equal(encerrado.fim, '2026-12-03T20:00:00-03:00');
}));

test('RF18: demo libera sem um dos horários e suporta janela noturna conforme SQL', () => {
  comHorario(null, '19:00', () => assert.equal(demo.iniciar(reqDemo('sem-abertura'), '2026-12-03T02:00:00-03:00').status, 'em_andamento'));
  comHorario('08:00', null, () => assert.equal(demo.iniciar(reqDemo('sem-fechamento'), '2026-12-03T02:00:00-03:00').status, 'em_andamento'));
  comHorario(null, null, () => assert.equal(demo.iniciar(reqDemo('sem-horario'), '2026-12-03T02:00:00-03:00').status, 'em_andamento'));
  comHorario('20:00', '02:00', () => {
    assert.equal(demo.iniciar(reqDemo('noturno-1'), '2026-12-03T21:00:00-03:00').status, 'em_andamento');
    assert.equal(demo.iniciar(reqDemo('noturno-2'), '2026-12-04T01:00:00-03:00').status, 'em_andamento');
    assert.throws(() => demo.iniciar(reqDemo('noturno-3'), '2026-12-03T12:00:00-03:00'), fechado);
  });
});

test('RF18: HTTP real e demo retornam contrato 409, e agenda respeita configuração', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.usuario = req.headers['x-teste-demo'] ? { ...usuario, id: 'usuario-de-teste' } : usuario; next(); });
  app.use('/atendimentos', require('../src/rotas/atendimentos'));
  app.use('/agenda', require('../src/rotas/agenda'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (isDemo) => fetch(`${url}/atendimentos/iniciar`, { method: 'POST', headers: { 'content-type': 'application/json', ...(isDemo ? { 'x-teste-demo': '1' } : {}) }, body: JSON.stringify({ inicio: '2026-12-03T23:00:00Z' }) });
  erroRpc = { code: 'P0001', message: 'BF_FORA_DO_HORARIO' };
  try {
    for (const isDemo of [false, true]) {
      const resposta = await post(isDemo);
      assert.equal(resposta.status, 409);
      assert.deepEqual(await resposta.json(), { erro: 'fora_do_horario', mensagem });
    }
  } finally { erroRpc = null; }
  const real = await (await fetch(`${url}/agenda`)).json();
  assert.equal(real.hora_abertura, null);
  assert.equal(real.hora_fechamento, null);
  const anterior = { hora_abertura: barbearia.hora_abertura, hora_fechamento: barbearia.hora_fechamento };
  try {
    Object.assign(barbearia, { hora_abertura: '09:30', hora_fechamento: '18:30' });
    const dados = await (await fetch(`${url}/agenda`, { headers: { 'x-teste-demo': '1' } })).json();
    assert.equal(dados.hora_abertura, '09:30');
    assert.equal(dados.hora_fechamento, '18:30');
  } finally { Object.assign(barbearia, anterior); }
});
