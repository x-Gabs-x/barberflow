const { test } = require('node:test');
const assert = require('node:assert/strict');
const carregar = require('./carregar-ts.cjs');
const { criarGerenciadorSessao, destinoSessao } = carregar('src/api/sessao-modelo.ts');
const salva = { token: 'token-de-teste', refreshToken: 'refresh-de-teste', barbearia: 'b2', perfil: 'parceiro', trocarSenha: false };
const adiar = () => { let resolver; const promessa = new Promise(r => { resolver = r; }); return { promessa, resolver }; };
const tick = () => new Promise(r => setImmediate(r));
function ambiente(verificar = async () => ({ perfil: 'parceiro', trocar_senha: false, estabelecimento_id: 'b2' })) {
  let disco = { ...salva }, memoria, estado;
  const armazenamento = { async ler() { return disco; }, async salvar(s) { disco = s; }, async remover() { disco = null; } };
  const g = criarGerenciadorSessao({ armazenamento, verificar, definir(s) { memoria = s; }, publicar(e) { estado = e; } });
  return { g, armazenamento, disco: () => disco, memoria: () => memoria, estado: () => estado };
}
for (const perfil of ['dono','parceiro','recepcao']) {
  test(`recupera ${perfil}, barbearia selecionada e perfil verificado pelo servidor`, async () => {
    const a = ambiente(async () => ({ perfil, trocar_senha: false, estabelecimento_id: 'b2' }));
    await a.g.recuperar();
    assert.equal(a.estado().perfil, perfil); assert.equal(a.disco().perfil, perfil); assert.equal(a.memoria().barbearia, 'b2');
    assert.equal(destinoSessao(a.estado()), perfil === 'recepcao' ? '/recepcao/atendimentos' : `/${perfil}/agenda`);
  });
}
test('troca obrigatória vem da API mesmo com flag falsa em disco', async () => {
  const a = ambiente(async () => ({ perfil: 'parceiro', trocar_senha: true })); await a.g.recuperar();
  assert.equal(destinoSessao(a.estado()), '/acesso/nova-senha'); assert.equal(a.disco().trocarSenha, true);
});
test('tokens renovados durante a recuperação também substituem o token expirado em disco', async () => {
  let a;
  a = ambiente(async () => {
    await a.g.atualizarTokens(salva.token, 'token-renovado', 'refresh-renovado');
    return { perfil: 'parceiro', trocar_senha: false, estabelecimento_id: 'b2' };
  });
  await a.g.recuperar();
  assert.equal(a.estado().situacao, 'autenticada');
  assert.equal(a.disco().token, 'token-renovado');
  assert.equal(a.disco().refreshToken, 'refresh-renovado');
  assert.equal(a.memoria().token, 'token-renovado');
});
test('logout remove memória e disco e bloqueia destino operacional', async () => {
  const a = ambiente(); await a.g.recuperar(); await a.g.sair();
  assert.equal(a.disco(), null); assert.equal(a.memoria(), null); assert.equal(destinoSessao(a.estado()), '/acesso/login');
});
for (const status of [401,403]) test(`recuperação HTTP ${status} limpa sessão`, async () => {
  const a = ambiente(async () => { throw { status }; }); await a.g.recuperar();
  assert.equal(a.disco(), null); assert.equal(a.estado().situacao, 'desconectada');
});
test('falha de rede conserva disco, bloqueia acesso e permite tentar novamente', async () => {
  let falhar = true;
  const a = ambiente(async () => { if (falhar) throw new TypeError('rede'); return { perfil: 'parceiro', trocar_senha: false }; });
  await a.g.recuperar(); assert.equal(a.estado().situacao, 'erro'); assert.equal(a.disco().token, salva.token); assert.equal(a.memoria(), null);
  falhar = false; await a.g.recuperar(); assert.equal(a.estado().situacao, 'autenticada');
});
test('perfil inválido ou outra barbearia nunca autoriza acesso', async () => {
  for (const usuario of [{ perfil: 'administrador', trocar_senha: false }, { perfil: 'dono', trocar_senha: false, estabelecimento_id: 'outra' }]) {
    const a = ambiente(async () => usuario); await a.g.recuperar(); assert.equal(a.disco(), null);
  }
});
test('resposta de recuperação atrasada não desfaz logout', async () => {
  const espera = adiar(), a = ambiente(() => espera.promessa);
  const recuperacao = a.g.recuperar(); await tick(); await a.g.sair();
  espera.resolver({ perfil: 'dono', trocar_senha: false }); await recuperacao;
  assert.equal(a.memoria(), null); assert.equal(a.disco(), null); assert.equal(a.estado().situacao, 'desconectada');
});
test('401 atrasado da recuperação não remove sessão recém-instalada', async () => {
  let rejeitar; const espera = new Promise((_, r) => { rejeitar = r; });
  const a = ambiente(() => espera); const recuperacao = a.g.recuperar(); await tick();
  await a.g.entrar('novo', 'b3', 'dono'); rejeitar({ status: 401 }); await recuperacao;
  assert.equal(a.disco().token, 'novo'); assert.equal(a.estado().barbearia, 'b3');
});
test('gravação lenta seguida de logout não ressuscita sessão em disco', async () => {
  const espera = adiar(), a = ambiente(), gravar = a.armazenamento.salvar;
  a.armazenamento.salvar = async s => { await espera.promessa; await gravar(s); };
  const login = a.g.entrar('novo','b3','dono'); await tick(); const logout = a.g.sair();
  espera.resolver(); await Promise.all([login,logout]); assert.equal(a.disco(), null); assert.equal(a.memoria(), null);
});
test('falha ao apagar sessão não a recupera ao tentar novamente', async () => {
  const a = ambiente(), remover = a.armazenamento.remover;
  a.armazenamento.remover = async () => { throw new Error('disco'); };
  await assert.rejects(a.g.sair()); assert.equal(a.estado().situacao, 'erro');
  a.armazenamento.remover = remover; await a.g.recuperar();
  assert.equal(a.disco(), null); assert.equal(a.estado().situacao, 'desconectada');
});
test('403 de troca obrigatória atualiza bloqueio e persistência', async () => {
  const a = ambiente(); await a.g.recuperar(); await a.g.exigirTroca();
  assert.equal(a.disco().trocarSenha, true); assert.equal(destinoSessao(a.estado()), '/acesso/nova-senha');
});

function storage() { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,v), removeItem: k => m.delete(k) }; }
test('Web: persiste token/perfil/barbearia em localStorage e sobrevive a nova aba/F5 simulados', async () => {
  const anterior = global.window;
  try {
    global.window = { localStorage: storage(), sessionStorage: storage() };
    let s = carregar('src/api/armazenamentoSessao.ts', { 'expo-secure-store': {}, 'react-native': { Platform: { OS: 'web' } } });
    await s.salvarSessao(salva);
    global.window = { localStorage: window.localStorage, sessionStorage: storage() };
    s = carregar('src/api/armazenamentoSessao.ts', { 'expo-secure-store': {}, 'react-native': { Platform: { OS: 'web' } } });
    assert.deepEqual(await s.lerSessao(), salva);
    window.sessionStorage.setItem('barberflow.sessao.v1', JSON.stringify(salva));
    await s.removerSessao(); assert.equal(await s.lerSessao(), null);
    window.localStorage.setItem(s.CHAVE_SESSAO, '{corrompido'); assert.equal(await s.lerSessao(), null);
  } finally { global.window = anterior; }
});
for (const os of ['android', 'ios']) test(`${os}: SecureStore grava, recupera e apaga sessão`, async () => {
  const dados = storage();
  const s = carregar('src/api/armazenamentoSessao.ts', { 'expo-secure-store': {
    getItemAsync: async k => dados.getItem(k), setItemAsync: async (k,v) => dados.setItem(k,v), deleteItemAsync: async k => dados.removeItem(k),
  }, 'react-native': { Platform: { OS: os } } });
  await s.salvarSessao(salva); assert.deepEqual(await s.lerSessao(), salva); await s.removerSessao(); assert.equal(await s.lerSessao(), null);
});

test('cliente HTTP ignora 401 antigo inclusive ao trocar barbearia com o mesmo token', async () => {
  const anterior = global.fetch;
  try {
    const c = carregar('src/api/cliente.ts', { 'expo-constants': { default: { expoConfig: {} } } });
    let invalida = 0; c.registrarSessaoInvalida(() => { invalida++; });
    c.definirSessao({ token: 'igual', barbearia: 'b1' });
    const espera = adiar(); global.fetch = () => espera.promessa;
    const chamada = c.api.get('/me');
    c.definirSessao({ token: 'igual', barbearia: 'b2' });
    espera.resolver(new Response(JSON.stringify({ erro: 'token_invalido' }), { status: 401 }));
    await assert.rejects(chamada); assert.equal(invalida, 0);
    global.fetch = async () => new Response('{}', { status: 401 });
    await assert.rejects(c.api.get('/me')); assert.equal(invalida, 1);
    await assert.rejects(c.enviarComprovante('a', new Blob([new Uint8Array([137,80,78,71,13,10,26,10])]), 'image/png')); assert.equal(invalida, 2);
    global.fetch = async () => { throw new TypeError('rede'); };
    await assert.rejects(c.api.get('/me')); assert.equal(invalida, 2);
  } finally { global.fetch = anterior; }
});

test('401 de rota protegida também sincroniza logout quando o cliente não tem token em memória', async () => {
  const anterior = global.fetch;
  try {
    const c = carregar('src/api/cliente.ts', { 'expo-constants': { default: { expoConfig: {} } } });
    let invalida = 0;
    c.registrarSessaoInvalida(() => { invalida++; });
    global.fetch = async () => new Response(JSON.stringify({ erro: 'sem_login' }), { status: 401 });
    await assert.rejects(c.api.get('/atendimentos'));
    assert.equal(invalida, 1);
    await assert.rejects(c.api.post('/auth/login', { cpf: 'invalido', senha: 'x' }));
    assert.equal(invalida, 1);
  } finally { global.fetch = anterior; }
});

test('cliente HTTP renova uma sessão expirada, persiste novos tokens e repete a chamada', async () => {
  const anterior = global.fetch;
  try {
    const c = carregar('src/api/cliente.ts', { 'expo-constants': { default: { expoConfig: {} } } });
    const chamadas = [];
    c.definirSessao({ token: 'token-expirado', refreshToken: 'refresh-antigo', barbearia: 'b1' });
    c.registrarSessaoAtualizada(async (anteriorToken, token, refreshToken) => {
      assert.equal(anteriorToken, 'token-expirado');
      c.definirSessao({ token, refreshToken });
      return true;
    });
    global.fetch = async (url, opcoes) => {
      chamadas.push({ url: String(url), autorizacao: opcoes.headers.Authorization, body: opcoes.body });
      if (String(url).endsWith('/auth/refresh')) {
        return new Response(JSON.stringify({ token: 'token-novo', refresh_token: 'refresh-novo' }), { status: 200 });
      }
      if (chamadas.filter((chamada) => !chamada.url.endsWith('/auth/refresh')).length === 1) {
        return new Response(JSON.stringify({ erro: 'token_invalido' }), { status: 401 });
      }
      return new Response(JSON.stringify({ id: 'usuario' }), { status: 200 });
    };
    assert.deepEqual(await c.api.get('/me'), { id: 'usuario' });
    assert.equal(chamadas.length, 3);
    assert.equal(chamadas[1].body, JSON.stringify({ refresh_token: 'refresh-antigo' }));
    assert.equal(chamadas[2].autorizacao, 'Bearer token-novo');
  } finally { global.fetch = anterior; }
});

test('chamadas simultâneas compartilham uma única renovação de sessão', async () => {
  const anterior = global.fetch;
  try {
    const c = carregar('src/api/cliente.ts', { 'expo-constants': { default: { expoConfig: {} } } });
    const espera = adiar();
    const tentativas = new Map();
    let renovacoes = 0;
    c.definirSessao({ token: 'token-expirado', refreshToken: 'refresh-antigo', barbearia: 'b1' });
    global.fetch = async (url) => {
      const endereco = String(url);
      if (endereco.endsWith('/auth/refresh')) {
        renovacoes++;
        await espera.promessa;
        return new Response(JSON.stringify({ token: 'token-novo', refresh_token: 'refresh-novo' }), { status: 200 });
      }
      const numero = (tentativas.get(endereco) || 0) + 1;
      tentativas.set(endereco, numero);
      return numero === 1
        ? new Response(JSON.stringify({ erro: 'token_invalido' }), { status: 401 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const primeira = c.api.get('/me/primeiro');
    const segunda = c.api.get('/me/segundo');
    await tick();
    assert.equal(renovacoes, 1);
    espera.resolver();
    assert.deepEqual(await Promise.all([primeira, segunda]), [{ ok: true }, { ok: true }]);
    assert.equal(renovacoes, 1);
  } finally { global.fetch = anterior; }
});
