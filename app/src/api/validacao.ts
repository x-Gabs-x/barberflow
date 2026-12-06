import { api } from './cliente';
import { Atendimento, PagamentoDetalhado } from './parte3';
export type CorrecaoRecepcao = {
  pagamentos?: PagamentoDetalhado[];
  observacoes?: string | null;
  forma_pagamento?: 'dinheiro' | 'pix' | 'cartao';
  nsu?: string | null;
};
export const validacaoApi = {
  corrigir: (id: string, dados: CorrecaoRecepcao) => api.patch<Atendimento>(`/atendimentos/${encodeURIComponent(id)}/corrigir`, dados),
  validar: (id: string, revisao: string) => api.post<Atendimento>(`/atendimentos/${encodeURIComponent(id)}/validar`, { revisao }),
};

export const recepcaoApi = {
  listar: (dia: string) => api.get<Atendimento[]>(`/atendimentos?data=${encodeURIComponent(dia)}`),
  validar: validacaoApi.validar,
  rejeitar: (id: string, justificativa: string) => api.post<Atendimento>(`/atendimentos/${encodeURIComponent(id)}/rejeitar`, { justificativa }),
  corrigir: (id: string, dados: CorrecaoRecepcao) => api.patch<Atendimento>(`/atendimentos/${encodeURIComponent(id)}/corrigir`, dados),
};
