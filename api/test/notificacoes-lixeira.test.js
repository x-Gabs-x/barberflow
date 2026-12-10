const test = require('node:test');
const assert = require('node:assert/strict');

const chamadas = [];
let erroConsulta = null;
const supabase = {
  from(tabela) {
    const chamada = { tabela, filtros: [], atualizacao: null, selecao: null };
    chamadas.push(chamada);
    const consulta = {
      select(campos, opcoes) { chamada.selecao = { campos, opcoes }; return consulta; },
      update(dados) { chamada.atualizacao = dados; return consulta; },
      eq(campo, valor) { chamada.filtros.push(['eq', campo, valor]); return consulta; },
      is(campo, valor) { chamada.filtros.push(['is', campo, valor]); return consulta; },
      not(campo, operacao, valor) { chamada.filtros.push(['not', campo, operacao, valor]); return consulta; },
      order() { return consulta; },
      range() { return consulta; },
      async maybeSingle() { return { data: chamada.resultado ?? { id: 'n1' }, error: null }; },
      then(resolver) {
        return Promise.resolve(chamada.resposta || { data: [{ id: 'n1' }], count: 0, error: erroConsulta }).then(resolver);
      },
    };
    return consulta;
  },
};

const supabasePath = require.resolve('../src/supabase');
const parte3Path = require.resolve('../src/servicos/parte3');
const supabaseAnterior = require.cache[supabasePath];
const parte3Anterior = require.cache[parte3Path];
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: supabase };
require.cache[parte3Path] = { id: parte3Path, filename: parte3Path, loaded: true, exports: {
  falha(status, codigo, mensagem) { return Object.assign(new Error(mensagem), { status, codigo }); },
  conferirBanco(error) { if (error) throw new Error('erro de banco'); },
  responderFalha() {},
} };
const { listar, moverParaLixeira, restaurar } = require('../src/servicos/notificacoes');

test.after(() => {
  if (supabaseAnterior) require.cache[supabasePath] = supabaseAnterior;
  else delete require.cache[supabasePath];
  if (parte3Anterior) require.cache[parte3Path] = parte3Anterior;
  else delete require.cache[parte3Path];
});

test('lista notificações ativas excluindo as arquivadas e contabiliza apenas não lidas ativas', async () => {
  chamadas.length = 0;
  await listar({ id: 'usuario-1', estabelecimento_id: 'barbearia-1' });
  assert.deepEqual(chamadas[0].filtros.slice(0, 3), [
    ['eq', 'estabelecimento_id', 'barbearia-1'],
    ['eq', 'usuario_id', 'usuario-1'],
    ['is', 'excluida_em', null],
  ]);
  assert.deepEqual(chamadas[1].filtros.slice(-2), [
    ['is', 'excluida_em', null],
    ['is', 'lida_em', null],
  ]);
});

test('lista lixeira separada e não conta itens excluídos como não lidos', async () => {
  chamadas.length = 0;
  const pagina = await listar({ id: 'usuario-1', estabelecimento_id: 'barbearia-1' }, 0, true);
  assert.deepEqual(chamadas[0].filtros.slice(-1), [['not', 'excluida_em', 'is', null]]);
  assert.equal(chamadas.length, 1);
  assert.equal(pagina.nao_lidas, 0);
});

test('informa que a migração da lixeira está pendente quando a coluna ainda não existe', async () => {
  chamadas.length = 0;
  erroConsulta = { code: 'PGRST204' };
  const erroOriginal = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      listar({ id: 'usuario-1', estabelecimento_id: 'barbearia-1' }),
      { status: 503, codigo: 'migracao_notificacoes_pendente' },
    );
  } finally {
    erroConsulta = null;
    console.error = erroOriginal;
  }
});

test('move para lixeira apenas notificações do usuário e barbearia autenticados', async () => {
  chamadas.length = 0;
  await moverParaLixeira({ id: 'usuario-1', estabelecimento_id: 'barbearia-1' });
  assert.deepEqual(chamadas[0].atualizacao && Object.keys(chamadas[0].atualizacao), ['excluida_em']);
  assert.deepEqual(chamadas[0].filtros, [
    ['eq', 'estabelecimento_id', 'barbearia-1'],
    ['eq', 'usuario_id', 'usuario-1'],
    ['is', 'excluida_em', null],
  ]);
});

test('restaura somente notificação da própria conta e barbearia', async () => {
  chamadas.length = 0;
  await restaurar({ id: 'usuario-1', estabelecimento_id: 'barbearia-1' }, 'notificacao-1');
  assert.deepEqual(chamadas[0].atualizacao, { excluida_em: null });
  assert.deepEqual(chamadas[0].filtros, [
    ['eq', 'id', 'notificacao-1'],
    ['eq', 'estabelecimento_id', 'barbearia-1'],
    ['eq', 'usuario_id', 'usuario-1'],
    ['not', 'excluida_em', 'is', null],
  ]);
});
