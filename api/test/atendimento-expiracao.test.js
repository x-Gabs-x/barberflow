const test = require('node:test');
const assert = require('node:assert/strict');

const moduloSupabase = require.resolve('../src/supabase');
let registro = null;
let consultaAtual = null;
require.cache[moduloSupabase] = {
  id: moduloSupabase,
  filename: moduloSupabase,
  loaded: true,
  exports: {
    from(tabela) {
      assert.equal(tabela, 'atendimento');
      const filtros = {};
      const consulta = { filtros, operacao: 'select' };
      consultaAtual = consulta;
      const query = {
        delete() { consulta.operacao = 'delete'; return query; },
        eq(campo, valor) { filtros[campo] = valor; return query; },
        is(campo, valor) { filtros[campo] = valor; return query; },
        lt(campo, valor) { filtros[`${campo}_lt`] = valor; return query; },
        select() { return query; },
        async maybeSingle() {
          const elegivel = registro &&
            registro.id === filtros.id &&
            registro.estabelecimento_id === filtros.estabelecimento_id &&
            registro.barbeiro_id === filtros.barbeiro_id &&
            registro.status === filtros.status &&
            registro.cliente_id === filtros.cliente_id &&
            Date.parse(registro.inicio) < Date.parse(filtros.inicio_lt);
          if (!elegivel) return { data: null, error: null };
          const removido = registro;
          registro = null;
          return { data: { id: removido.id }, error: null };
        },
      };
      return query;
    },
  },
};

const parte3 = require('../src/servicos/parte3');
const demo = require('../src/servicos/demo-parte3');
const { barbearia } = require('../src/dados-teste');
const usuario = { id: 'barbeiro-1', perfil: 'parceiro', estabelecimento_id: 'barbearia-1' };
const criarRegistro = (ajustes = {}) => ({
  id: 'atendimento-1',
  estabelecimento_id: usuario.estabelecimento_id,
  barbeiro_id: usuario.id,
  status: 'em_andamento',
  cliente_id: null,
  inicio: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
  ...ajustes,
});

test('expira somente atendimento do barbeiro sem cliente após cinco minutos', async () => {
  registro = criarRegistro();
  const resultado = await parte3.expirarAtendimentoSemCliente(usuario, registro.id);
  assert.deepEqual(resultado, { excluido: true });
  assert.equal(consultaAtual.operacao, 'delete');
  assert.equal(consultaAtual.filtros.id, 'atendimento-1');
  assert.equal(consultaAtual.filtros.estabelecimento_id, 'barbearia-1');
  assert.equal(consultaAtual.filtros.barbeiro_id, 'barbeiro-1');
  assert.equal(consultaAtual.filtros.status, 'em_andamento');
  assert.equal(consultaAtual.filtros.cliente_id, null);
  assert.ok(Date.parse(consultaAtual.filtros.inicio_lt) <= Date.now() - 5 * 60 * 1000);
});

test('não expira atendimento recente, com cliente, encerrado ou de outro barbeiro', async () => {
  for (const ajustes of [
    { inicio: new Date(Date.now() - 4 * 60 * 1000).toISOString() },
    { cliente_id: 'cliente-1' },
    { status: 'registrado' },
    { barbeiro_id: 'barbeiro-2' },
    { estabelecimento_id: 'barbearia-2' },
  ]) {
    registro = criarRegistro(ajustes);
    assert.deepEqual(await parte3.expirarAtendimentoSemCliente(usuario, registro.id), { excluido: false });
    assert.ok(registro);
  }
});

test('somente parceiro pode solicitar expiração', async () => {
  registro = criarRegistro();
  consultaAtual = null;
  await assert.rejects(
    parte3.expirarAtendimentoSemCliente({ ...usuario, perfil: 'dono' }, registro.id),
    (erro) => erro.status === 403
  );
  assert.equal(consultaAtual, null);
});

test('demo só remove atendimento vazio quando o prazo de cinco minutos venceu', () => {
  const horarioAnterior = { hora_abertura: barbearia.hora_abertura, hora_fechamento: barbearia.hora_fechamento };
  const req = { usuario: { id: 'usuario-de-teste', perfil: 'parceiro' } };
  const inicio = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  Object.assign(barbearia, { hora_abertura: '00:00:00', hora_fechamento: '23:59:59' });
  try {
    const atendimento = demo.iniciar(req, inicio);
    assert.equal(demo.expirarSemCliente(req, atendimento.id, Date.parse(inicio) + 4 * 60 * 1000), false);
    assert.equal(demo.expirarSemCliente(req, atendimento.id, Date.parse(inicio) + 6 * 60 * 1000), true);
    assert.equal(demo.emAndamento(req), null);
  } finally {
    Object.assign(barbearia, horarioAnterior);
  }
});

test('rota de expiração exige perfil de parceiro', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rota = fs.readFileSync(path.join(__dirname, '../src/rotas/atendimentos.js'), 'utf8');
  assert.match(rota, /router\.delete\('\/:id\/expirar-sem-cliente', exigirPerfil\('parceiro'\)/);
});
