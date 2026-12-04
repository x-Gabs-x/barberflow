import type { Atendimento, EditarAtendimento } from './parte3';

type Forma = EditarAtendimento['forma_pagamento'];
export const MENSAGEM_INSUFICIENTE = 'O valor recebido é menor que o total.';

// Aceita decimal brasileiro ou ponto decimal. Não interpreta separadores de milhar
// nem arredonda entradas inválidas silenciosamente.
export function lerValorRecebido(texto: string): number {
  const valor = texto.trim();
  if (!valor) throw new Error('Informe o valor recebido em dinheiro ou selecione Valor exato.');
  if (!/^\d{1,8}(?:[,.]\d{1,2})?$/.test(valor)) {
    throw new Error('Informe um valor válido, com até 8 dígitos inteiros e 2 casas decimais, sem separador de milhar.');
  }
  return Number(valor.replace(',', '.'));
}

export function textoValorRecebido(valor: number | null): string {
  return valor == null ? '' : valor.toFixed(2).replace('.', ',');
}

export function dadosPagamento(forma: Forma, texto: string, totalConfirmado: number | null,
  anterior: Pick<Atendimento, 'forma_pagamento' | 'nsu'>): EditarAtendimento {
  if (!forma) throw new Error('Selecione a forma de pagamento.');
  const nsu = forma !== 'dinheiro' && anterior.forma_pagamento === forma ? anterior.nsu : null;
  if (forma !== 'dinheiro') return { forma_pagamento: forma, valor_recebido: null, nsu };
  const recebido = lerValorRecebido(texto);
  // Verificação antecipada contra o total oficial já retornado pela API.
  // O servidor continua responsável pela validação definitiva e pelo troco.
  if (totalConfirmado !== null && recebido < totalConfirmado) throw new Error(MENSAGEM_INSUFICIENTE);
  return { forma_pagamento: forma, valor_recebido: recebido, nsu: null };
}

export function dinheiroConfirmado(a: Pick<Atendimento, 'status' | 'forma_pagamento' | 'valor_recebido' | 'troco'>) {
  if (a.status === 'em_andamento' || !['dinheiro','misto'].includes(a.forma_pagamento ?? '') || a.valor_recebido == null || a.troco == null) return null;
  return { recebido: a.valor_recebido, troco: a.troco };
}
