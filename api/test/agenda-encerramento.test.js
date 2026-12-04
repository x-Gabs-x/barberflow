const test = require('node:test');
const assert = require('node:assert/strict');
const moduloSupabase = require.resolve('../src/supabase');
const registros = [];
const consultas = [];
let limiteServidor = 500;
const estabelecimento = 'loja-a';
const usuario = { id: 'a', perfil: 'parceiro', estabelecimento_id: estabelecimento };
function registro(id, inicio, fim, extra = {}) {
  return { id, estabelecimento_id: estabelecimento, barbeiro_id: 'a', inicio, fim, status: fim ? 'registrado' : 'em_andamento', servicos: [], comprovantes: [], ...extra };
}
require.cache[moduloSupabase] = { id: moduloSupabase, filename: moduloSupabase, loaded: true, exports: {
  from(tabela) {
    assert.equal(tabela, 'atendimento');
    const filtros = [], ordem = [], info = { filtros, ordem };
    consultas.push(info);
    const comparar = (campo, op, valor) => (r) => {
      if (op === 'is') return r[campo] === null && valor === 'null';
      if (r[campo] == null) return false;
      return op === 'gte' ? Date.parse(r[campo]) >= Date.parse(valor) : Date.parse(r[campo]) < Date.parse(valor);
    };
    const c = {
      select: () => c,
      eq(campo, valor) { filtros.push(r => r[campo] === valor); return c; },
      gte(campo, valor) { filtros.push(comparar(campo, 'gte', valor)); return c; },
      lt(campo, valor) { filtros.push(comparar(campo, 'lt', valor)); return c; },
      or(expressao) {
        info.or = expressao;
        const grupos = [...expressao.matchAll(/and\(([^()]+)\)/g)].map(m => m[1].split(',').map(cond => {
          const [, campo, op, valor] = cond.match(/^(\w+)\.(gte|lt|is)\.(.+)$/);
          return comparar(campo, op, valor);
        }));
        assert.equal(grupos.length, 2);
        filtros.push(r => grupos.some(g => g.every(f => f(r)))); return c;
      },
      order(campo) { ordem.push(campo); return c; },
      range(a, b) { info.range = [a, b]; return c; },
      then(resolve, reject) {
        const data = registros.filter(r => filtros.every(f => f(r))).sort((a,b) => Date.parse(a.inicio)-Date.parse(b.inicio) || a.id.localeCompare(b.id)).slice(info.range[0], Math.min(info.range[1]+1, info.range[0]+limiteServidor));
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    }; return c;
  },
} };
const parte3 = require('../src/servicos/parte3');
const demo = require('../src/servicos/demo-parte3');
const { barbearia } = require('../src/dados-teste');
const op = { porEncerramento: true };
const dia = '2026-12-03', seguinte = '2026-12-04';
const ids = lista => lista.map(a => a.id);
function preparar() {
  registros.splice(0, registros.length,
    registro('mesmo-dia', '2026-12-03T18:00:00-03:00', '2026-12-03T21:30:00-03:00'),
    registro('vira-dia', '2026-12-03T18:30:00-03:00', '2026-12-04T00:00:00-03:00'),
    registro('aberto', '2026-12-03T20:00:00-03:00', null),
    registro('limite', '2026-12-02T20:00:00-03:00', '2026-12-03T03:00:00Z'),
    registro('outro-barbeiro', '2026-12-03T17:00:00-03:00', '2026-12-03T20:00:00-03:00', { barbeiro_id: 'b' }),
    registro('outra-loja', '2026-12-03T17:00:00-03:00', '2026-12-03T20:00:00-03:00', { estabelecimento_id: 'loja-b' }));
  consultas.length = 0;
}
test('agenda inclui fim fora do expediente no mesmo dia e usa o limite local, sem repetir entre datas', async () => {
  preparar();
  assert.deepEqual(ids(await parte3.listarDia(usuario, dia, op)), ['limite','mesmo-dia','aberto']);
  assert.deepEqual(ids(await parte3.listarDia(usuario, seguinte, op)), ['vira-dia']);
  assert.equal(consultas[0].or, 'and(fim.gte.2026-12-03T00:00:00-03:00,fim.lt.2026-12-04T00:00:00-03:00),and(fim.is.null,inicio.gte.2026-12-03T00:00:00-03:00,inicio.lt.2026-12-04T00:00:00-03:00)');
});
test('agenda do dono inclui profissionais da própria loja e não altera competência da recepção', async () => {
  preparar();
  assert.deepEqual(ids(await parte3.listarDia({ ...usuario, perfil: 'dono' }, dia, op)), ['limite','outro-barbeiro','mesmo-dia','aberto']);
  assert.deepEqual(ids(await parte3.listarDia(usuario, dia)), ['mesmo-dia','vira-dia','aberto']);
  assert.equal(consultas[2].or, undefined);
});
test('agenda mantém paginação e ordenação determinística sem duplicidade', async () => {
  registros.splice(0, registros.length, ...Array.from({length: 1001}, (_, i) => registro(String(i).padStart(4,'0'), '2026-12-03T18:00:00-03:00', '2026-12-03T21:00:00-03:00')));
  consultas.length = 0;
  const lista = await parte3.listarDia(usuario, dia, op);
  assert.equal(lista.length, 1001); assert.equal(new Set(ids(lista)).size, 1001);
  assert.deepEqual(consultas.map(c => c.range), [[0,499],[500,999],[1000,1499],[1001,1500]]);
  assert.ok(consultas.every(c => c.ordem.join(',') === 'inicio,id'));
});
test('demo: encerrar fora do horário, incluindo meia-noite, mantém paridade da agenda e da competência original', () => {
  const anterior = { hora_abertura: barbearia.hora_abertura, hora_fechamento: barbearia.hora_fechamento };
  Object.assign(barbearia, { hora_abertura: '08:00', hora_fechamento: '19:00' });
  try {
    const req = { usuario: { ...usuario, id: 'agenda-demo' } };
    const dados = { cliente_id: 'c3', servicos: ['s1'], forma_pagamento: 'pix' };
    const a = demo.iniciar(req, '2026-12-03T18:00:00-03:00');
    demo.salvar(req, a.id, { ...dados, fim: '2026-12-03T23:00:00-03:00' }, true);
    const b = demo.iniciar(req, '2026-12-04T18:00:00-03:00');
    assert.deepEqual(ids(demo.listar(seguinte, req, op)), [b.id]);
    demo.salvar(req, b.id, { ...dados, fim: '2026-12-05T03:00:00Z' }, true);
    assert.deepEqual(ids(demo.listar(dia, req, op)), [a.id]);
    assert.deepEqual(ids(demo.listar(seguinte, req, op)), []);
    assert.deepEqual(ids(demo.listar('2026-12-05', req, op)), [b.id]);
    assert.deepEqual(ids(demo.listar(seguinte, req)), [b.id]);
    assert.equal(demo.emAndamento(req), null);
  } finally { Object.assign(barbearia, anterior); }
});

test('agenda não perde registros quando limite do PostgREST é menor que a página', async () => {
  preparar(); limiteServidor = 2;
  try { assert.deepEqual(ids(await parte3.listarDia(usuario, dia, op)), ['limite','mesmo-dia','aberto']);
    assert.deepEqual(consultas.map(c => c.range), [[0,499],[2,501],[3,502]]);
  } finally { limiteServidor = 500; }
});
