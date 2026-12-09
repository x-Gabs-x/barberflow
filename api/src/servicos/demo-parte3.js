const crypto = require('node:crypto');
const { servicos, produtos, barbearia } = require('../dados-teste');
const { falha, dataLocalAgora } = require('./parte3');
const { validarSelecao } = require('./combinacoes');
const { conferirPagamentos } = require('./pagamentos');
const { produtosAtendimento, valorRecebido } = require('../validar-dados');
const centavos = (valor) => Math.round(valor * 100);
const reais = (valor) => valor / 100;
const PRAZO_SELECAO_CLIENTE_MS = 5 * 60 * 1000;
const clientes = [{ id: 'c3', cpf: '52998224725', nome_completo: 'Renato Barros', telefone: '83900000000' }];
const atendimentos = [];
const hashesComprovantes = new Map();
let seq = 0;
function ativo(req) { return req.usuario.id === 'usuario-de-teste'; }
function clonar(obj) { return JSON.parse(JSON.stringify(obj)); }
function identificador(req) {
  return `${req.usuario.id}:${req.usuario.perfil}`;
}
function obter(id, req) {
  const a = atendimentos.find((item) => item.id === id);
  if (!a || (req && req.usuario.perfil !== 'dono' && a.barbeiro.id !== identificador(req)))
    throw falha(404, 'nao_encontrado', 'Atendimento não encontrado.');
  return a;
}
function listar(dia = dataLocalAgora(), req, { porEncerramento = false } = {}) {
  return clonar(atendimentos.filter((a) => {
    if (req?.usuario.perfil === 'parceiro' && a.barbeiro.id !== identificador(req)) return false;
    const referencia = porEncerramento ? (a.fim ?? a.inicio) : a.inicio;
    const dataDia = new Date(referencia).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    return dataDia === dia;
  }).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio) || a.id.localeCompare(b.id)));
}
// Espelha bf_dentro_do_horario apenas no modo demo; a API real delega ao banco.
function conferirHorario(momento) {
  const { hora_abertura: abertura, hora_fechamento: fechamento } = barbearia;
  if (abertura == null || fechamento == null) return;
  const data = new Date(momento);
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', hourCycle: 'h23',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(data);
  const valor = (tipo) => Number(partes.find((p) => p.type === tipo).value);
  const segundos = (horario) => {
    const [h, m, s = 0] = horario.split(':').map(Number);
    return h * 3600 + m * 60 + s;
  };
  const hora = valor('hour') * 3600 + valor('minute') * 60 + valor('second') + data.getUTCMilliseconds() / 1000;
  const abre = segundos(abertura), fecha = segundos(fechamento);
  const dentro = abre <= fecha ? hora >= abre && hora <= fecha : hora >= abre || hora <= fecha;
  if (!dentro) throw falha(409, 'fora_do_horario', 'A barbearia está fechada neste horário.');
}
function iniciar(req, inicio) {
  const momento = inicio || new Date().toISOString();
  conferirHorario(momento);
  if (atendimentos.some((a) => a.status === 'em_andamento' && a.barbeiro.id === identificador(req)))
    throw falha(409, 'atendimento_sobreposto', 'Já existe um atendimento em andamento.');
  const a = { id: `demo-${++seq}`, revisao: crypto.randomUUID(), barbeiro: { id: identificador(req), nome_completo: req.usuario.perfil === 'dono' ? 'Dono de Teste' : 'Parceiro de Teste' },
    cliente: null, inicio: momento, fim: null, servicos: [], produtos: [],
    valor_servicos: 0, valor_produtos: 0, valor_total: 0, valor_recebido: null, troco: null, justificativa_rejeicao: null,
    observacoes: '', forma_pagamento: null, nsu: null, comprovante_url: null, comprovante_anexado: false,
    escote_percentual: null, valor_barbeiro: 0, valor_barbearia: 0, status: 'em_andamento' };
  atendimentos.push(a);
  return clonar(a);
}
function expirarSemCliente(req, id, agora = Date.now()) {
  const a = obter(id, req);
  if (a.status !== 'em_andamento' || a.cliente || Date.parse(a.inicio) > agora - PRAZO_SELECAO_CLIENTE_MS) return false;
  const indice = atendimentos.findIndex((item) => item.id === id);
  if (indice < 0) return false;
  atendimentos.splice(indice, 1);
  return true;
}
function salvar(req, id, body, encerrar = false) {
  const original = obter(id, req);
  const a = clonar(original); // A RPC é transacional: só publicar após todas as validações.
  if (a.barbeiro.id !== identificador(req) && req.usuario.perfil !== 'dono')
    throw falha(403, 'sem_permissao', 'Atendimento pertence a outro profissional.');
  const registrado = a.status === 'registrado';
  if (!['em_andamento', 'registrado'].includes(a.status) || (registrado && (encerrar || body.inicio != null || body.fim != null)))
    throw falha(409, 'atendimento_fechado', 'Atendimento já encerrado ou validado.');
  if ((original.pagamentos && !body.pagamentos) || (body.pagamentos && (!encerrar && !registrado || ['forma_pagamento','nsu','valor_recebido'].some(k => Object.hasOwn(body,k))))) throw falha(400,'pagamentos_invalidos','Confira as formas, valores e parcelas do pagamento.');
  if (body.inicio != null) conferirHorario(body.inicio);
  if (body.cliente_id !== undefined) {
    const cliente = body.cliente_id === null ? null : clientes.find((c) => c.id === body.cliente_id);
    if (body.cliente_id !== null && (!cliente || (cliente.anonimizado_em && a.cliente?.id !== cliente.id))) throw falha(400, 'cliente_invalido', 'Cliente não encontrado.');
    a.cliente = cliente ? clonar(cliente) : null;
  }
  if (body.servicos !== undefined) {
    const ids = [...new Set(body.servicos)];
    if (ids.length !== body.servicos.length || ids.some((id) => !servicos.some((s) => s.id === id && s.ativo)))
      throw falha(400, 'servicos_invalidos', 'Selecione serviços ativos, sem repetir.');
    const lista = ids.map((id) => { const s = servicos.find((x) => x.id === id); return { id, nome: s.nome, preco: s.preco }; });
    if (!validarSelecao(lista)) throw falha(400, 'servicos_sobrepostos', 'O combo já inclui um dos serviços selecionados.');
    a.servicos = lista;
  }
  if (body.produtos != null) {
    const resultado = produtosAtendimento.safeParse(body.produtos);
    const estabelecimento = req.usuario.estabelecimento_id ?? 'barbearia-de-teste';
    if (!resultado.success || resultado.data.some((item) => !produtos.some((p) => p.id === item.produto_id && p.ativo && p.estabelecimento_id === estabelecimento)))
      throw falha(400, 'produtos_invalidos', 'Selecione apenas produtos ativos desta barbearia, sem repetição.');
    a.produtos = resultado.data.map((item) => {
      const p = produtos.find((produto) => produto.id === item.produto_id);
      return { produto_id: p.id, nome: p.nome, quantidade: item.quantidade, preco_unitario: p.preco };
    });
  }
  const totalServicos = a.servicos.reduce((n, s) => n + centavos(s.preco), 0);
  const totalProdutos = a.produtos.reduce((n, p) => n + p.quantidade * centavos(p.preco_unitario), 0);
  const total = totalServicos + totalProdutos;
  a.valor_servicos = reais(totalServicos);
  a.valor_produtos = reais(totalProdutos);
  a.valor_total = reais(total);
  a.valor_recebido = null;
  a.troco = null;
  for (const campo of ['observacoes', 'forma_pagamento', 'nsu', 'inicio']) {
    if (body[campo] !== undefined) a[campo] = body[campo];
  }
  if (encerrar || registrado) {
    if (!a.cliente) throw falha(400, 'cliente_obrigatorio', 'Informe o cliente.');
    if (!a.servicos.length) throw falha(400, 'servicos_obrigatorios', 'Selecione os serviços.');
    if (!a.forma_pagamento && !body.pagamentos) throw falha(400, 'pagamento_obrigatorio', 'Informe a forma de pagamento.');
    const fim = registrado ? original.fim : (body.fim || new Date().toISOString());
    if (Date.parse(fim) <= Date.parse(a.inicio)) throw falha(400, 'fim_invalido', 'O fim deve ser posterior ao início.');
    if (body.pagamentos) Object.assign(a, conferirPagamentos(body.pagamentos,a.valor_total));
    else if (a.forma_pagamento === 'dinheiro') {
      if (body.valor_recebido != null && !valorRecebido.safeParse(body.valor_recebido).success)
        throw falha(400, 'dados_invalidos', 'Confira os campos informados.');
      const anterior = registrado && original.forma_pagamento === 'dinheiro' ? original.valor_recebido : null;
      const recebido = body.valor_recebido == null ? (anterior == null ? total : centavos(anterior)) : centavos(body.valor_recebido);
      if (recebido < total) throw falha(400, 'valor_recebido_insuficiente', 'O valor recebido é menor que o total.');
      a.valor_recebido = reais(recebido);
      a.troco = reais(recebido - total);
    }
    a.fim = fim;
    a.status = 'registrado';
    // O dono pode encerrar o atendimento de um parceiro: usar o perfil do profissional do registro.
    const dono = a.barbeiro.id.endsWith(':dono');
    a.escote_percentual = registrado ? original.escote_percentual : (dono ? 100 : 40);
    if (a.escote_percentual == null) throw falha(409, 'escote_nao_configurado', 'O escote deste barbeiro ainda não foi configurado pela barbearia.');
    const repasse = Math.round(totalServicos * a.escote_percentual / 100)
      + Math.round(totalProdutos * (dono ? 50 : 40) / 100);
    a.valor_barbeiro = reais(repasse);
    a.valor_barbearia = reais(total - repasse);
  }
  if (a.valor_total !== original.valor_total || (registrado && (JSON.stringify(a.pagamentos) !== JSON.stringify(original.pagamentos) || a.forma_pagamento !== original.forma_pagamento || a.cliente?.id !== original.cliente?.id))) {
    a.comprovante_anexado = false;
    a.comprovante_url = null;
    hashesComprovantes.delete(a.id);
  }
  a.revisao = crypto.randomUUID();
  Object.assign(original, a);
  return clonar(a);
}
function comprovante(req, id, bytes, revisao) {
  const eRecepcao = req.usuario.perfil === 'recepcao';
  const a = obter(id, eRecepcao ? undefined : req);
  if (!eRecepcao && a.barbeiro.id !== identificador(req))
    throw falha(403, 'sem_permissao', 'Atendimento pertence a outro profissional.');
  if (eRecepcao && a.status !== 'registrado')
    throw falha(409, 'atendimento_fechado', 'A recepção só pode anexar comprovantes em atendimentos pendentes de validação.');
  if (!eRecepcao && !['em_andamento', 'registrado'].includes(a.status))
    throw falha(409, 'atendimento_fechado', 'Atendimento já validado.');
  if (revisao != null && revisao !== a.revisao) throw falha(409, 'revisao_desatualizada', 'O atendimento foi alterado. Atualize os dados e confira novamente.');
  const hash = bytes ? crypto.createHash('sha256').update(bytes).digest('hex') : null;
  if (hash && a.comprovante_anexado && hashesComprovantes.get(id) === hash) return clonar(a);
  if (hash) hashesComprovantes.set(id, hash); else hashesComprovantes.delete(id);
  a.revisao = crypto.randomUUID();
  a.comprovante_anexado = true;
  return clonar(a);
}
function listarClientes(consulta) {
  const termo = String(consulta || '').trim().toLocaleLowerCase('pt-BR');
  const digitos = termo.replace(/\D/g, '');
  return clonar(clientes.filter((c) => !c.anonimizado_em && (!termo
    || (digitos.length > 0 && c.cpf?.includes(digitos))
    || c.nome_completo.toLocaleLowerCase('pt-BR').includes(termo))));
}
function obterClienteAtivo(id) {
  const cliente = clientes.find(c => c.id === id && !c.anonimizado_em);
  if (!cliente) throw falha(404, 'cliente_nao_encontrado', 'Cliente indisponível para seleção.');
  return clonar(cliente);
}
function anonimizarCliente(id) {
  const c = clientes.find(c => c.id === id);
  if (!c) throw falha(404, 'cliente_nao_encontrado', 'Cliente não encontrado.');
  Object.assign(c, { nome_completo: 'Cliente removido', cpf: null, telefone: null, anonimizado_em: c.anonimizado_em || new Date().toISOString() });
  for (const a of atendimentos) if (a.cliente?.id === id) a.cliente = clonar(c);
  return clonar(c);
}
function cadastrarCliente(dados) {
  if (clientes.some((c) => c.cpf === dados.cpf)) throw falha(409, 'cliente_existente', 'Este CPF já está cadastrado.');
  const c = { id: `demo-cliente-${++seq}`, ...dados };
  clientes.push(c);
  return clonar(c);
}
function recepcaoEditar(req, id, acao, dados) {
  if (!['recepcao', 'dono'].includes(req.usuario.perfil)) throw falha(403, 'sem_permissao', 'Perfil sem permissão.');
  const a = obter(id);
  if (acao === 'validar') {
    if (a.status !== 'registrado') throw falha(409, 'status_invalido', 'Atendimento indisponível para validação.');
    if (dados?.revisao != null && dados.revisao !== a.revisao) throw falha(409, 'revisao_desatualizada', 'O atendimento foi alterado. Atualize os dados e confira novamente.');
    if (!a.comprovante_anexado) throw falha(409, 'comprovante_obrigatorio', 'Anexe um comprovante antes da validação.');
    a.status = req.usuario.perfil === 'dono' ? 'validado_dono' : 'validado_recepcao';
  } else if (acao === 'corrigir') {
    const dono = req.usuario.perfil === 'dono';
    if (!dono && req.usuario.perfil !== 'recepcao') throw falha(403, 'sem_permissao', 'Perfil sem permissao para corrigir.');
    if (dono ? !['registrado', 'validado_recepcao', 'validado_dono'].includes(a.status) : a.status !== 'registrado') throw falha(409, 'status_invalido', 'Atendimento indisponivel para correcao.');
    if (a.pagamentos && !dados.pagamentos && (Object.hasOwn(dados,'forma_pagamento') || Object.hasOwn(dados,'nsu'))) throw falha(400,'pagamentos_invalidos','Confira as formas, valores e parcelas do pagamento.');
    if (dados.pagamentos) {
      if (Object.hasOwn(dados,'forma_pagamento') || Object.hasOwn(dados,'nsu')) throw falha(400,'pagamentos_invalidos','Confira as formas, valores e parcelas do pagamento.');
      const p = conferirPagamentos(dados.pagamentos,a.valor_total);
      if (JSON.stringify(p.pagamentos) !== JSON.stringify(a.pagamentos)) { a.comprovante_anexado = false; a.comprovante_url = null; hashesComprovantes.delete(id); }
      Object.assign(a,p);
    }
    if (Object.hasOwn(dados, 'forma_pagamento') && !['dinheiro', 'pix', 'cartao'].includes(dados.forma_pagamento))
      throw falha(400, 'pagamento_invalido', 'Forma de pagamento inválida.');
    if (Object.hasOwn(dados, 'forma_pagamento')) {
      if (dados.forma_pagamento !== a.forma_pagamento) { a.comprovante_anexado = false; a.comprovante_url = null; hashesComprovantes.delete(id); }
      a.valor_recebido = dados.forma_pagamento === 'dinheiro' ? (a.valor_recebido ?? a.valor_total) : null;
      a.troco = dados.forma_pagamento === 'dinheiro' ? (a.troco ?? 0) : null;
    }
    for (const campo of ['observacoes', 'forma_pagamento', 'nsu']) {
      if (Object.hasOwn(dados, campo)) a[campo] = dados[campo];
    }
    if (dono) {
      a.status = 'registrado';
      a.validado_recepcao_por = null; a.validado_recepcao_em = null;
      a.validado_dono_por = null; a.validado_dono_em = null;
    }
  } else if (acao === 'rejeitar') {
    if (a.status !== 'registrado' && !(req.usuario.perfil === 'dono' && a.status === 'validado_recepcao'))
      throw falha(409, 'status_invalido', 'Atendimento indisponível para rejeição.');
    if (!dados.justificativa?.trim()) throw falha(400, 'justificativa_obrigatoria', 'Informe a justificativa.');
    a.status = 'rejeitado';
    a.justificativa_rejeicao = dados.justificativa.trim();
  }
  a.revisao = crypto.randomUUID();
  return clonar(a);
}
function definirStatus(id, status) {
  const a = obter(id);
  a.status = status;
  a.revisao = crypto.randomUUID();
  return clonar(a);
}
module.exports = { recepcaoEditar, ativo, listar, definirStatus, emAndamento: (req) => clonar(atendimentos.find((a) => a.status === 'em_andamento' && (!req || a.barbeiro.id === identificador(req))) || null), iniciar, expirarSemCliente, salvar, obter: (req, id) => clonar(obter(id, req)), comprovante, listarClientes, cadastrarCliente, obterClienteAtivo, anonimizarCliente };
