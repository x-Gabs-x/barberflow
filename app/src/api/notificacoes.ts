import { api } from './cliente';

export type NotificacaoAtendimento = {
  id: string;
  atendimento_id: string;
  atendimento?: { inicio: string } | null;
  titulo: string;
  mensagem: string;
  criado_em: string;
  lida_em: string | null;
};

export type PaginaNotificacoes = {
  notificacoes: NotificacaoAtendimento[];
  nao_lidas: number;
  tem_mais: boolean;
};

export const notificacoesApi = {
  listar: (deslocamento = 0, lixeira = false) => api.get<PaginaNotificacoes>(`/notificacoes?deslocamento=${deslocamento}&lixeira=${lixeira}`),
  moverParaLixeira: () => api.patch<{ movidas: number }>('/notificacoes/lixeira', {}),
  restaurar: (id: string) => api.patch<{ id: string }>(`/notificacoes/${encodeURIComponent(id)}/restaurar`, {}),
  marcarLida: (id: string) => api.patch<{ id: string; lida_em: string }>(`/notificacoes/${encodeURIComponent(id)}/lida`, {}),
};
