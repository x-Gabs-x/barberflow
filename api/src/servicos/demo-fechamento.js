const { falha } = require('./parte3');
const dados = require('./demo-parte3');

const fechamentos = new Map();
const statusSomaveis = new Set(['validado_recepcao', 'validado_dono']);

function chaveDia(dia) { return `usuario-de-teste:${dia}`; }

function resumo(usuario, dia) {
  const atendimentos = dados.listar(dia, { usuario }).filter((a) => statusSomaveis.has(a.status));
  const barbeiros = new Map();
  const pagamentos = { dinheiro: 0, pix: 0, cartao: 0, credito: 0, debito: 0, cartao_sem_tipo: 0 };
  const centavos = v => Math.round((v ?? 0) * 100);
  let total = 0, totalServicos = 0, totalProdutos = 0, totalBarbearia = 0, recebido = 0, troco = 0;
  for (const a of atendimentos) {
    total += centavos(a.valor_total);
    totalServicos += centavos(a.valor_servicos);
    totalProdutos += centavos(a.valor_produtos);
    totalBarbearia += centavos(a.valor_barbearia);
    const itens = a.pagamentos ?? [{ forma:a.forma_pagamento, valor:a.valor_total, valor_recebido:a.forma_pagamento==='dinheiro' ? (a.valor_recebido ?? a.valor_total) : null }];
    for (const p of itens) {
      const v = centavos(p.valor);
      if (['credito','debito','cartao'].includes(p.forma)) { pagamentos.cartao += v; pagamentos[p.forma==='cartao'?'cartao_sem_tipo':p.forma] += v; }
      else if (p.forma === 'dinheiro' || p.forma === 'pix') pagamentos[p.forma] += v;
      if (p.forma==='dinheiro') recebido += centavos(p.valor_recebido);
    }
    troco += centavos(a.troco);
    const atual = barbeiros.get(a.barbeiro.id) || {
      barbeiro_id: a.barbeiro.id,
      nome_completo: a.barbeiro.nome_completo,
      total: 0,
      valor_servicos: 0,
      valor_produtos: 0,
      valor_barbeiro: 0,
      valor_barbearia: 0,
    };
    atual.total += centavos(a.valor_total);
    atual.valor_servicos += centavos(a.valor_servicos);
    atual.valor_produtos += centavos(a.valor_produtos);
    atual.valor_barbeiro += centavos(a.valor_barbeiro);
    atual.valor_barbearia += centavos(a.valor_barbearia);
    barbeiros.set(a.barbeiro.id, atual);
  }
  return {
    data: dia,
    status: fechamentos.get(chaveDia(dia))?.status || 'aberto',
    total: total / 100,
    total_servicos: totalServicos / 100,
    total_produtos: totalProdutos / 100,
    total_barbearia: totalBarbearia / 100,
    caixa: { dinheiro_recebido: recebido / 100, troco: troco / 100, saldo_dinheiro: pagamentos.dinheiro / 100 },
    quantidade_atendimentos: atendimentos.length,
    por_barbeiro: [...barbeiros.values()].map(b => ({ ...b, total: b.total / 100, valor_servicos: b.valor_servicos / 100, valor_produtos: b.valor_produtos / 100, valor_barbeiro: b.valor_barbeiro / 100, valor_barbearia: b.valor_barbearia / 100 })).sort((a,b) => a.nome_completo.localeCompare(b.nome_completo, 'pt-BR')),
    por_forma_pagamento: Object.fromEntries(Object.entries(pagamentos).map(([k,v]) => [k,v / 100])),
    demonstracao: true,
  };
}

function validarDono(usuario) {
  if (usuario.perfil !== 'dono') throw falha(403, 'sem_permissao', 'Seu perfil não pode fazer isso.');
}

function confirmar(usuario, dia) {
  validarDono(usuario);
  const chave = chaveDia(dia);
  if ((fechamentos.get(chave)?.status || 'aberto') !== 'aberto') {
    throw falha(409, 'fechamento_status_invalido', 'O fechamento foi alterado e não pode mais receber esta ação.');
  }
  const lista = dados.listar(dia, { usuario });
  for (const a of lista) {
    if (a.status === 'validado_recepcao') dados.definirStatus(a.id, 'validado_dono');
  }
  fechamentos.set(chave, { status: 'confirmado' });
  return { ok: true, data: dia, status: 'confirmado', demonstracao: true };
}

function devolver(usuario, dia, justificativa) {
  validarDono(usuario);
  const chave = chaveDia(dia);
  const status = fechamentos.get(chave)?.status || 'aberto';
  if (!['aberto', 'confirmado'].includes(status)) {
    throw falha(409, 'fechamento_status_invalido', 'O fechamento foi alterado e não pode mais receber esta ação.');
  }
  if (!justificativa.trim() || justificativa.length > 300) {
    throw falha(400, 'justificativa_invalida', 'Informe uma justificativa com até 300 caracteres.');
  }
  for (const a of dados.listar(dia, { usuario })) {
    if (a.status === 'validado_dono' || a.status === 'validado_recepcao') dados.definirStatus(a.id, 'registrado');
  }
  fechamentos.set(chave, { status: 'aberto', justificativa });
  return { ok: true, data: dia, status: 'aberto', demonstracao: true };
}

module.exports = { resumo, confirmar, devolver };
