const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

const moduloSupabase = require.resolve('../src/supabase');
const chamadas = [];
const consultas = [];
let erroRpc = null;
let existe = true;
const registro = { id: 'atendimento-teste', barbeiro_id: 'barbeiro-real', status: 'em_andamento', servicos: [], comprovantes: [], valor_total: 115 };
const usuario = { id: 'barbeiro-real', perfil: 'parceiro', estabelecimento_id: 'barbearia-teste' };
const p1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const p2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const itens = [{ produto_id: p1, quantidade: 1 }, { produto_id: p2, quantidade: 2 }];
require.cache[moduloSupabase] = { id: moduloSupabase, filename: moduloSupabase, loaded: true, exports: {
  from(tabela) { return { select(colunas) {
    const filtros = {};
    consultas.push({ tabela, colunas, filtros });
    const consulta = {
      eq(campo, valor) { filtros[campo] = valor; return consulta; },
      async maybeSingle() { return { data: existe ? registro : null, error: null }; },
    };
    return consulta;
  } }; },
  async rpc(nome, dados) { chamadas.push({ nome, dados }); return { data: registro.id, error: erroRpc }; },
} };
const parte3 = require('../src/servicos/parte3');
const { produtosAtendimento, valorRecebido } = require('../src/validar-dados');

function resetar() { chamadas.length = 0; consultas.length = 0; erroRpc = null; existe = true; }

test('BS 2.3: encaminha todos os argumentos da RPC, preserva escopo e flags anteriores', async () => {
  resetar();
  const body = { cliente_id: null, servicos: ['servico-a', 'servico-b'], produtos: itens, observacoes: '', forma_pagamento: 'dinheiro', nsu: null, valor_recebido: 150.25, fim: '2026-12-03T23:00:00Z' };
  await parte3.salvar(usuario, registro.id, body, true);
  assert.deepEqual(chamadas, [{ nome: 'bf_atendimento_salvar', dados: {
    p_id: registro.id, p_estabelecimento: usuario.estabelecimento_id, p_barbeiro: usuario.id,
    p_cliente: null, p_definir_cliente: true, p_servicos: body.servicos,
    p_observacoes: '', p_definir_observacoes: true, p_forma_pagamento: 'dinheiro', p_definir_forma_pagamento: true,
    p_nsu: null, p_definir_nsu: true, p_inicio: null, p_fim: body.fim, p_encerrar: true,
    p_produtos: itens, p_valor_recebido: 150.25,
  } }]);
  for (const c of consultas) assert.deepEqual(c.filtros, { id: registro.id, estabelecimento_id: usuario.estabelecimento_id, barbeiro_id: usuario.id });
});

test('BS 2.3: omissão e null mantêm produtos; [] limpa; zero não vira null', async () => {
  resetar();
  for (const [body, produtos, recebido] of [[{}, null, null], [{ produtos: null, valor_recebido: null }, null, null], [{ produtos: [], valor_recebido: 0 }, [], 0], [{ produtos: itens }, itens, null]]) {
    await parte3.salvar(usuario, registro.id, body);
    const { dados } = chamadas.at(-1);
    assert.deepEqual(dados.p_produtos, produtos);
    assert.equal(dados.p_valor_recebido, recebido);
    assert.equal(dados.p_encerrar, false);
    assert.equal(dados.p_fim, null);
    assert.equal(dados.p_definir_cliente, false);
  }
});

test('BS 2.3: dono preserva o profissional do registro; parceiro sem acesso não chama RPC', async () => {
  resetar();
  await parte3.salvar({ ...usuario, id: 'dono-id', perfil: 'dono' }, registro.id, { produtos: itens });
  assert.equal(chamadas[0].dados.p_barbeiro, registro.barbeiro_id);
  assert.equal(consultas[0].filtros.barbeiro_id, undefined);
  resetar(); existe = false;
  try {
    await assert.rejects(parte3.salvar(usuario, registro.id, { produtos: itens }), e => e.status === 404);
    assert.equal(chamadas.length, 0);
  } finally { existe = true; }
});

test('BS 2.3: Zod aceita 0–20 produtos, quantidades de 1–99 e normaliza UUIDs', () => {
  const vinte = Array.from({ length: 20 }, (_, i) => ({ produto_id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, quantidade: i === 0 ? 1 : 99 }));
  for (const v of [[], itens, vinte]) assert.equal(produtosAtendimento.safeParse(v).success, true);
  assert.equal(produtosAtendimento.parse([{ produto_id: p1.toUpperCase(), quantidade: 1 }])[0].produto_id, p1);
  for (const v of [[...vinte, { produto_id: p2, quantidade: 1 }], [{ produto_id: p1, quantidade: 0 }], [{ produto_id: p1, quantidade: 100 }], [{ produto_id: p1, quantidade: 1.5 }], [{ produto_id: p1, quantidade: '2' }], [{ produto_id: 'invalido', quantidade: 1 }], [{ produto_id: p1 }], [{ produto_id: p1, quantidade: 1, preco: 0 }], [itens[0], { produto_id: p1.toUpperCase(), quantidade: 2 }], {}, '[]']) assert.equal(produtosAtendimento.safeParse(v).success, false, JSON.stringify(v));
});

test('BS 2.3: valor recebido respeita numeric(10,2), sem coerção ou arredondamento silencioso', () => {
  for (const v of [0, 0.01, 115, 150.25, 99999999.99]) assert.equal(valorRecebido.safeParse(v).success, true, String(v));
  for (const v of [-1, 0.001, 12.345, 100000000, '150.25', NaN, Infinity, true, {}]) assert.equal(valorRecebido.safeParse(v).success, false, String(v));
});

test('BS 2.3: HTTP PATCH e POST /encerrar validam novos campos, preservam contrato legado e recusam dados inválidos antes da RPC', async (t) => {
  resetar();
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.usuario = { ...usuario, perfil: req.headers['x-perfil'] || usuario.perfil }; next(); });
  app.use('/atendimentos', require('../src/rotas/atendimentos'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const url = `http://127.0.0.1:${server.address().port}/atendimentos/${registro.id}`;
  const enviar = (body, encerrar = false, perfil = 'parceiro') => fetch(url + (encerrar ? '/encerrar' : ''), { method: encerrar ? 'POST' : 'PATCH', headers: { 'content-type': 'application/json', 'x-perfil': perfil }, body: JSON.stringify(body) });
  for (const encerrar of [false, true]) {
    for (const body of [{ produtos: itens, valor_recebido: 150.25 }, { produtos: null, valor_recebido: null }, { produtos: [], valor_recebido: 0 }, { observacoes: 'legado' }]) {
      const resposta = await enviar(body, encerrar);
      assert.equal(resposta.status, 200, JSON.stringify(await resposta.json()));
      assert.deepEqual(chamadas.at(-1).dados.p_produtos, body.produtos ?? null);
      assert.equal(chamadas.at(-1).dados.p_valor_recebido, body.valor_recebido ?? null);
      assert.equal(chamadas.at(-1).dados.p_encerrar, encerrar);
    }
    const antes = chamadas.length;
    for (const body of [{ produtos: [{ produto_id: p1, quantidade: 100 }] }, { produtos: [itens[0], itens[0]] }, { valor_recebido: -1 }, { valor_recebido: '150' }, { valor_recebido: 1.234 }, { valor_total: 1 }, { troco: 10 }]) {
      const resposta = await enviar(body, encerrar);
      assert.equal(resposta.status, 400);
      assert.equal((await resposta.json()).erro, 'dados_invalidos');
    }
    assert.equal(chamadas.length, antes);
  }
  assert.equal((await enviar({ produtos: itens }, false, 'recepcao')).status, 403);
  const erros = [
    ['BF_PRODUTOS_INVALIDOS', 400, 'produtos_invalidos', 'Selecione apenas produtos ativos desta barbearia, sem repetição.'],
    ['BF_VALOR_RECEBIDO_INSUFICIENTE', 400, 'valor_recebido_insuficiente', 'O valor recebido é menor que o total.'],
    ['BF_FORA_DO_HORARIO', 409, 'fora_do_horario', 'A barbearia está fechada neste horário.'],
  ];
  for (const [message, status, erro, mensagem] of erros) {
    erroRpc = { code: 'P0001', message };
    const resposta = await enviar({ produtos: itens, valor_recebido: 50 }, true);
    assert.equal(resposta.status, status);
    assert.deepEqual(await resposta.json(), { erro, mensagem });
  }
  erroRpc = { code: 'PGRST202', message: 'Missing RPC' };
  const antes = chamadas.length;
  const resposta = await enviar({ produtos: itens }, true);
  assert.equal(resposta.status, 503);
  assert.equal((await resposta.json()).erro, 'migracao_pendente');
  assert.equal(chamadas.length, antes + 1, 'Não repetir RPC omitindo produtos');
  erroRpc = null;
});

test('BS 2.3: nomes dos argumentos e erros conferem com SQL da Fase 2', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../sql/Fase 2/20261123_atendimento_produtos_troco.sql'), 'utf8');
  assert.match(sql, /p_produtos jsonb default null/i);
  assert.match(sql, /p_valor_recebido numeric default null/i);
  assert.match(sql, /if p_produtos is not null then[\s\S]*delete from public\.produto_atendimento/i);
  assert.match(sql, /raise exception 'BF_PRODUTOS_INVALIDOS'/);
  assert.match(sql, /raise exception 'BF_VALOR_RECEBIDO_INSUFICIENTE'/);
  assert.match(sql, /v_recebido := coalesce\(p_valor_recebido, v_total\)/);
});
