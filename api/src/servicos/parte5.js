const supabase = require('../supabase');
const dados = require('../dados-teste');
const { gerarCodigo } = require('./cadastrar-dono');

// Parte 5: equipe, serviços e configurações da barbearia.
// Com o perfil de teste (x-dev-perfil) os dados ficam na memória da API;
// com login de verdade tudo é gravado no Supabase, sempre filtrado pela barbearia do usuário.

class FalhaParte5 extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
const falha = (status, codigo, mensagem) => new FalhaParte5(status, codigo, mensagem);

function ehDemo(usuario) {
  return usuario.id === 'usuario-de-teste';
}

function conferirBanco(error) {
  if (!error) return;
  if (error.code === '22P02') throw falha(404, 'nao_encontrado', 'Registro não encontrado.');
  if (error.code === '23505') throw falha(409, 'registro_duplicado', 'Este registro já existe.');
  console.error('Parte 5 / Supabase:', error);
  throw falha(500, 'erro_banco', 'Não foi possível concluir a operação no banco de dados.');
}

function responderFalha(res, erro) {
  if (erro instanceof FalhaParte5) {
    return res.status(erro.status).json({ erro: erro.codigo, mensagem: erro.message });
  }
  console.error(erro);
  return res.status(500).json({ erro: 'erro_interno', mensagem: 'Algo deu errado. Tente novamente em instantes.' });
}

// Usado nas rotas: chama a função e responde com o resultado ou com o erro tratado.
const responder = (fn, status = 200) => async (req, res) => {
  try {
    res.status(status).json(await fn(req));
  } catch (erro) {
    responderFalha(res, erro);
  }
};

const numeroOuNulo =(v) => (v === null || v === undefined ? null : Number(v));

// ---------- Equipe ----------

const camposVinculo = 'id,perfil,status,escote_percentual,usuario:usuario!vinculo_usuario_id_fkey(id,nome_completo,telefone)';


function formatarMembro(v) {
  return {
    id: v.id,
    usuario: { id: v.usuario.id, nome_completo: v.usuario.nome_completo, telefone: v.usuario.telefone ?? null },
    perfil: v.perfil,
    escote_percentual: numeroOuNulo(v.escote_percentual),
    status: v.status,
  };
}

async function listarEquipe(usuario, status) {
  if (ehDemo(usuario)) return dados.equipe.filter((m) => m.status === status);
  const { data, error } = await supabase.from('vinculo').select(camposVinculo)
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .eq('status', status)
    .order('criado_em', { ascending: true });
  conferirBanco(error);
  return data.map(formatarMembro);
}

async function listarHistoricoEscote(usuario) {
  if (ehDemo(usuario)) return dados.historicoEscote.map((h) => ({ ...h, nome: dados.equipe.find((m) => m.id === h.vinculo_id)?.usuario.nome_completo ?? 'Barbeiro' }));
  const equipe = await listarEquipe(usuario, 'ativo');
  const ids = equipe.filter((m) => m.perfil !== 'recepcao').map((m) => m.id);
  if (!ids.length) return [];
  const nomesVinculo = new Map(equipe.map((m) => [m.id, m.usuario.nome_completo]));
  const { data, error } = await supabase.from('historico_escote')
    .select('id,vinculo_id,percentual_anterior,percentual_novo,alterado_por,alterado_em')
    .in('vinculo_id', ids);
  conferirBanco(error);
  const idsUsuarios = [...new Set(data.map((item) => item.alterado_por).filter(Boolean))];
  let nomesUsuario = new Map();
  if (idsUsuarios.length) {
    const resposta = await supabase.from('usuario').select('id,nome_completo').in('id', idsUsuarios);
    conferirBanco(resposta.error);
    nomesUsuario = new Map(resposta.data.map((item) => [item.id, item.nome_completo]));
  }
  return data.map((item) => ({
    id: item.id,
    vinculo_id: item.vinculo_id,
    nome: nomesVinculo.get(item.vinculo_id) ?? 'Barbeiro',
    percentual_anterior: numeroOuNulo(item.percentual_anterior),
    percentual_novo: numeroOuNulo(item.percentual_novo),
    alterado_em: item.alterado_em,
    alterado_por: item.alterado_por
      ? { id: item.alterado_por, nome_completo: nomesUsuario.get(item.alterado_por) ?? null }
      : null,
  })).sort(maisRecentePrimeiro);
}

async function buscarVinculo(usuario, id, status) {
  if (ehDemo(usuario)) {
    const membro = dados.equipe.find((m) => m.id === id && m.status === status);
    if (!membro) throw falha(404, 'nao_encontrado', 'Pessoa não encontrada.');
    return membro;
  }
  const { data, error } = await supabase.from('vinculo').select(camposVinculo)
    .eq('id', id)
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .eq('status', status)
    .maybeSingle();
  conferirBanco(error);
  if (!data) throw falha(404, 'nao_encontrado', 'Pessoa não encontrada.');
  return formatarMembro(data);
}

// Só altera se o vínculo ainda estiver no status esperado (evita aprovar duas vezes, por exemplo).
async function atualizarVinculo(usuario, id, statusAtual, mudancas) {
  if (ehDemo(usuario)) {
    Object.assign(dados.equipe.find((m) => m.id === id), mudancas);
    return;
  }
  const { data, error } = await supabase.from('vinculo').update(mudancas)
    .eq('id', id)
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .eq('status', statusAtual)
    .select('id')
    .maybeSingle();
  conferirBanco(error);
  if (!data) throw falha(404, 'nao_encontrado', 'Pessoa não encontrada.');
}

// ---------- Escote configurável ----------
// O escote é a parte do valor que fica com quem atendeu (0 a 100%).
// Padrão do banco (trigger bf_escote_padrao): parceiro 40%, dono 100%; recepção não tem escote.
// O dono pode mudar o escote de cada pessoa; toda mudança fica em historico_escote.
// Atendimentos já encerrados guardam o percentual da época, então mudar o escote
// só vale para os próximos atendimentos.

const ESCOTE_PADRAO = { dono: 100, parceiro: 40, recepcao: null };

async function registrarEscote(usuario, vinculoId, anterior, novo) {
  if (ehDemo(usuario)) {
    dados.historicoEscote.push({
      id: `h${dados.historicoEscote.length + 1}`,
      vinculo_id: vinculoId,
      percentual_anterior: anterior,
      percentual_novo: novo,
      alterado_por: usuario.id,
      alterado_em: new Date().toISOString(),
    });
    return;
  }
  const { error } = await supabase.from('historico_escote').insert({
    vinculo_id: vinculoId,
    percentual_anterior: anterior,
    percentual_novo: novo,
    alterado_por: usuario.id,
  });
  conferirBanco(error);
}

// Na aprovação o dono pode informar o escote; sem informar, vale o padrão do perfil.
async function aprovarPedido(usuario, id, escote) {
  const pedido = await buscarVinculo(usuario, id, 'aguardando');
  // Recepção não tem escote: um valor enviado por engano é ignorado.
  const escoteFinal = pedido.perfil === 'recepcao'
    ? null
    : escote ?? pedido.escote_percentual ?? ESCOTE_PADRAO[pedido.perfil];
  await atualizarVinculo(usuario, id, 'aguardando', { status: 'ativo', escote_percentual: escoteFinal });
  // Primeira linha do histórico: o escote com que a pessoa entrou na equipe.
  if (escoteFinal !== null) await registrarEscote(usuario, id, null, escoteFinal);
  return { ok: true, escote_percentual: escoteFinal };
}

async function recusarPedido(usuario, id) {
  await buscarVinculo(usuario, id, 'aguardando');
  await atualizarVinculo(usuario, id, 'aguardando', { status: 'recusado' });
  return { ok: true };
}

async function alterarEscote(usuario, id, percentual) {
  if (ehDemo(usuario)) {
    const membro = await buscarVinculo(usuario, id, 'ativo');
    if (membro.perfil === 'recepcao') {
      throw falha(400, 'sem_escote', 'A recepção não recebe escote.');
    }
    const anterior = membro.escote_percentual;
    if (anterior === percentual) {
      return { ok: true, alterado: false, percentual_anterior: anterior, percentual_novo: percentual };
    }
    await atualizarVinculo(usuario, id, 'ativo', { escote_percentual: percentual });
    await registrarEscote(usuario, id, anterior, percentual);
    return { ok: true, alterado: true, percentual_anterior: anterior, percentual_novo: percentual };
  }

  const { data, error } = await supabase.rpc('bf_escote_alterar', {
    p_usuario: usuario.id,
    p_estabelecimento: usuario.estabelecimento_id,
    p_vinculo: id,
    p_percentual: percentual,
  });
  if (error) {
    const mensagem = String(error.message || '');
    if (mensagem.includes('BF_ESCOTE_SEM_PERMISSAO')) {
      throw falha(403, 'sem_permissao', 'Somente o dono desta barbearia pode alterar escotes.');
    }
    if (mensagem.includes('BF_VINCULO_NAO_ENCONTRADO')) {
      throw falha(404, 'nao_encontrado', 'Pessoa não encontrada.');
    }
    if (mensagem.includes('BF_PERFIL_SEM_ESCOTE')) {
      throw falha(400, 'sem_escote', 'A recepção não recebe escote.');
    }
    if (mensagem.includes('BF_ESCOTE_INVALIDO')) {
      throw falha(400, 'escote_invalido', 'Informe um escote entre 0% e 100% para um dono ou parceiro.');
    }
    conferirBanco(error);
  }
  if (!data || typeof data !== 'object' || typeof data.alterado !== 'boolean') {
    throw falha(503, 'escote_indisponivel', 'Não foi possível confirmar a alteração do escote.');
  }
  return {
    ok: true,
    alterado: data.alterado,
    percentual_anterior: numeroOuNulo(data.percentual_anterior),
    percentual_novo: numeroOuNulo(data.percentual_novo),
  };
}

const formatarHistorico = (h, nomes) => ({
  id: h.id,
  percentual_anterior: numeroOuNulo(h.percentual_anterior),
  percentual_novo: numeroOuNulo(h.percentual_novo),
  alterado_em: h.alterado_em ?? h.criado_em ?? null,
  alterado_por: h.alterado_por
    ? { id: h.alterado_por, nome_completo: nomes.get(h.alterado_por) ?? null }
    : null,
});

// Compara como data (os registros podem vir com fusos diferentes: Z ou -03:00).
const instante = (h) => Date.parse(h.alterado_em ?? '') || 0;
const maisRecentePrimeiro = (a, b) => instante(b) - instante(a);

async function historicoEscote(usuario, id) {
  const membro = await buscarVinculo(usuario, id, 'ativo');
  if (membro.perfil === 'recepcao') return [];

  if (ehDemo(usuario)) {
    const nomes = new Map(dados.equipe.map((m) => [m.usuario.id, m.usuario.nome_completo]));
    nomes.set(usuario.id, 'Dono de Teste');
    return dados.historicoEscote
      .filter((h) => h.vinculo_id === id)
      .map((h) => formatarHistorico(h, nomes))
      .sort(maisRecentePrimeiro);
  }

  // select('*'): a coluna de data pode se chamar alterado_em ou criado_em, conforme o banco.
  const { data, error } = await supabase.from('historico_escote').select('*').eq('vinculo_id', id);
  conferirBanco(error);

  const ids = [...new Set(data.map((h) => h.alterado_por).filter(Boolean))];
  let nomes = new Map();
  if (ids.length) {
    const resposta = await supabase.from('usuario').select('id,nome_completo').in('id', ids);
    conferirBanco(resposta.error);
    nomes = new Map(resposta.data.map((u) => [u.id, u.nome_completo]));
  }
  return data.map((h) => formatarHistorico(h, nomes)).sort(maisRecentePrimeiro);
}

async function removerMembro(usuario, id) {
  const membro = await buscarVinculo(usuario, id, 'ativo');
  if (membro.perfil === 'dono') {
    throw falha(400, 'dono_nao_removivel', 'O dono não pode ser removido da equipe.');
  }
  await atualizarVinculo(usuario, id, 'ativo', { status: 'removido' });
  return { ok: true };
}

// ---------- Catálogo: serviços e produtos ----------
// Serviços e produtos têm nome, preço e ativo. O nome não se repete na mesma barbearia:
// a comparação ignora maiúsculas/minúsculas e espaços, como o índice único do banco
// (lower(btrim(nome))). A API confere antes para dar uma mensagem clara; o índice
// continua sendo a garantia final caso dois pedidos cheguem ao mesmo tempo.

const chaveNome = (nome) => String(nome).trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

const catalogos = {
  servico: {
    tabela: 'servico',
    demo: () => dados.servicos,
    prefixoDemo: 's',
    naoEncontrado: 'Serviço não encontrado.',
    duplicado: (nome) => `Já existe um serviço chamado "${nome}" nesta barbearia.`,
  },
  produto: {
    tabela: 'produto',
    demo: () => dados.produtos,
    prefixoDemo: 'p',
    naoEncontrado: 'Produto não encontrado.',
    duplicado: (nome) => `Já existe um produto chamado "${nome}" nesta barbearia.`,
  },
};

const camposItem = 'id,nome,preco,ativo';
const formatarItem = (i) => ({ id: i.id, nome: i.nome, preco: Number(i.preco), ativo: i.ativo });

function conferirBancoCatalogo(error, catalogo, nome) {
  if (error?.code === '23505') throw falha(409, 'nome_duplicado', catalogo.duplicado(nome));
  conferirBanco(error);
}

async function conferirNomeLivre(catalogo, usuario, nome, ignorarId = null) {
  let lista;
  if (ehDemo(usuario)) {
    lista = catalogo.demo();
  } else {
    const { data, error } = await supabase.from(catalogo.tabela).select('id,nome')
      .eq('estabelecimento_id', usuario.estabelecimento_id);
    conferirBanco(error);
    lista = data;
  }
  const chave = chaveNome(nome);
  if (lista.some((i) => i.id !== ignorarId && chaveNome(i.nome) === chave)) {
    throw falha(409, 'nome_duplicado', catalogo.duplicado(nome));
  }
}

async function listarItens(tipo, usuario, { apenasAtivos = false } = {}) {
  const catalogo = catalogos[tipo];
  if (ehDemo(usuario)) {
    return catalogo.demo()
      .filter((i) => !apenasAtivos || i.ativo)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  let consulta = supabase.from(catalogo.tabela).select(camposItem)
    .eq('estabelecimento_id', usuario.estabelecimento_id);
  if (apenasAtivos) consulta = consulta.eq('ativo', true);
  const { data, error } = await consulta.order('nome', { ascending: true });
  conferirBanco(error);
  return data.map(formatarItem);
}

async function criarItem(tipo, usuario, { nome, preco }) {
  const catalogo = catalogos[tipo];
  await conferirNomeLivre(catalogo, usuario, nome);
  if (ehDemo(usuario)) {
    const lista = catalogo.demo();
    const novo = { id: `${catalogo.prefixoDemo}${Date.now().toString(36)}${lista.length + 1}`, nome, preco, ativo: true };
    lista.push(novo);
    return novo;
  }
  const { data, error } = await supabase.from(catalogo.tabela)
    .insert({ estabelecimento_id: usuario.estabelecimento_id, nome, preco, ativo: true })
    .select(camposItem)
    .single();
  conferirBancoCatalogo(error, catalogo, nome);
  return formatarItem(data);
}

async function editarItem(tipo, usuario, id, mudancas) {
  const catalogo = catalogos[tipo];
  if (ehDemo(usuario)) {
    const item = catalogo.demo().find((i) => i.id === id);
    if (!item) throw falha(404, 'nao_encontrado', catalogo.naoEncontrado);
    if (mudancas.nome !== undefined) await conferirNomeLivre(catalogo, usuario, mudancas.nome, id);
    return Object.assign(item, mudancas);
  }
  if (mudancas.nome !== undefined) await conferirNomeLivre(catalogo, usuario, mudancas.nome, id);
  const { data, error } = await supabase.from(catalogo.tabela).update(mudancas)
    .eq('id', id)
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .select(camposItem)
    .maybeSingle();
  conferirBancoCatalogo(error, catalogo, mudancas.nome);
  if (!data) throw falha(404, 'nao_encontrado', catalogo.naoEncontrado);
  return formatarItem(data);
}

const listarServicos = (usuario, opcoes) => listarItens('servico', usuario, opcoes);
const criarServico = (usuario, corpo) => criarItem('servico', usuario, corpo);
const editarServico = (usuario, id, mudancas) => editarItem('servico', usuario, id, mudancas);

const listarProdutos = (usuario, opcoes) => listarItens('produto', usuario, opcoes);
const criarProduto = (usuario, corpo) => criarItem('produto', usuario, corpo);
const editarProduto = (usuario, id, mudancas) => editarItem('produto', usuario, id, mudancas);

// Produto já vendido continua ligado ao atendimento (produto_atendimento.produto_id),
// então o banco recusa a exclusão. Nesse caso o dono deve desativar o produto.
async function excluirProduto(usuario, id) {
  const catalogo = catalogos.produto;
  if (ehDemo(usuario)) {
    const lista = catalogo.demo();
    const posicao = lista.findIndex((p) => p.id === id);
    if (posicao === -1) throw falha(404, 'nao_encontrado', catalogo.naoEncontrado);
    lista.splice(posicao, 1);
    return { ok: true };
  }
  const { data, error } = await supabase.from('produto').delete()
    .eq('id', id)
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .select('id')
    .maybeSingle();
  if (error?.code === '23503') {
    throw falha(409, 'produto_em_uso', 'Este produto já foi vendido em atendimentos. Desative-o em vez de excluir.');
  }
  conferirBanco(error);
  if (!data) throw falha(404, 'nao_encontrado', catalogo.naoEncontrado);
  return { ok: true };
}

// ---------- Barbearia ----------

const camposBarbearia = 'id,nome,codigo,data_inicio,criado_em,telefone,cidade,hora_abertura,hora_fechamento';

function formatarBarbearia(b) {
  return {
    id: b.id,
    nome: b.nome,
    codigo: b.codigo,
    data_inicio: b.data_inicio,
    criada_em: b.criado_em ?? b.criada_em,
    telefone: b.telefone,
    cidade: b.cidade,
    hora_abertura: String(b.hora_abertura).slice(0, 5),
    hora_fechamento: String(b.hora_fechamento).slice(0, 5),
  };
}

async function obterBarbearia(usuario) {
  if (ehDemo(usuario)) return formatarBarbearia(dados.barbearia);
  const { data, error } = await supabase.from('estabelecimento').select(camposBarbearia)
    .eq('id', usuario.estabelecimento_id)
    .maybeSingle();
  conferirBanco(error);
  if (!data) throw falha(404, 'nao_encontrado', 'Barbearia não encontrada.');
  return formatarBarbearia(data);
}

async function editarBarbearia(usuario, mudancas) {
  const atual = await obterBarbearia(usuario);
  const abertura = mudancas.hora_abertura ?? atual.hora_abertura;
  const fechamento = mudancas.hora_fechamento ?? atual.hora_fechamento;
  if (abertura >= fechamento) {
    throw falha(400, 'horario_invalido', 'O fechamento deve ser depois da abertura.');
  }
  if (ehDemo(usuario)) {
    Object.assign(dados.barbearia, mudancas);
    return formatarBarbearia(dados.barbearia);
  }
  const { data, error } = await supabase.from('estabelecimento').update(mudancas)
    .eq('id', usuario.estabelecimento_id)
    .select(camposBarbearia)
    .single();
  conferirBanco(error);
  return formatarBarbearia(data);
}

async function gerarNovoCodigo(usuario) {
  if (ehDemo(usuario)) {
    dados.barbearia.codigo = gerarCodigo();
    return { codigo: dados.barbearia.codigo };
  }
  // O código é único no banco; em caso raro de repetição, tenta outro.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data, error } = await supabase.from('estabelecimento').update({ codigo: gerarCodigo() })
      .eq('id', usuario.estabelecimento_id)
      .select('codigo')
      .single();
    if (error?.code === '23505') continue;
    conferirBanco(error);
    return { codigo: data.codigo };
  }
  throw falha(500, 'erro_banco', 'Não foi possível gerar um novo código. Tente novamente.');
}

module.exports = {
  responder, responderFalha, falha, ehDemo, buscarVinculo,
  listarEquipe, listarHistoricoEscote, aprovarPedido, recusarPedido, alterarEscote, historicoEscote, removerMembro,
  listarServicos, criarServico, editarServico,
  listarProdutos, criarProduto, editarProduto, excluirProduto, chaveNome,
  obterBarbearia, editarBarbearia, gerarNovoCodigo,
};
