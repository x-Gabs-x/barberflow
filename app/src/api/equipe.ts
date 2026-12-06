import { api } from './cliente';

export type PerfilEquipe = 'dono' | 'parceiro' | 'recepcao';

export type Membro = {
  id: string;
  usuario: { id: string; nome_completo: string; telefone?: string | null };
  perfil: PerfilEquipe;
  escote_percentual: number | null;
  status: 'ativo' | 'aguardando';
};

export type AlteracaoEscote = {
  id: string;
  percentual_anterior: number | null;
  percentual_novo: number;
  alterado_em: string | null;
  alterado_por: { id: string; nome_completo: string | null } | null;
};

// Senha temporária gerada pelo dono: aparece uma vez só, para ser passada pessoalmente.
export type SenhaRedefinida = {
  ok: boolean;
  usuario: { id: string; nome_completo: string; telefone?: string | null };
  senha_temporaria: string;
  expira_em: string;
  demonstracao?: boolean;
};

// Padrão do banco quando o dono não informa outro valor.
export const ESCOTE_PADRAO: Record<PerfilEquipe, number | null> = { dono: 100, parceiro: 40, recepcao: null };

export const equipeApi = {
  ativos: () => api.get<Membro[]>('/equipe'),
  pedidos: () => api.get<Membro[]>('/equipe/pedidos'),
  aprovar: (id: string, escote?: number) =>
    api.post<{ ok: boolean; escote_percentual: number | null }>(
      `/equipe/pedidos/${encodeURIComponent(id)}/aprovar`,
      escote === undefined ? {} : { escote_percentual: escote }
    ),
  recusar: (id: string) => api.post<{ ok: boolean }>(`/equipe/pedidos/${encodeURIComponent(id)}/recusar`),
  alterarEscote: (id: string, percentual: number) =>
    api.patch<{ ok: boolean; alterado: boolean; percentual_anterior: number | null; percentual_novo: number }>(
      `/equipe/${encodeURIComponent(id)}/escote`, { percentual }
    ),
  historicoEscote: (id: string) => api.get<AlteracaoEscote[]>(`/equipe/${encodeURIComponent(id)}/escote/historico`),
  redefinirSenha: (id: string) =>
    api.post<SenhaRedefinida>(`/equipe/${encodeURIComponent(id)}/redefinir-senha`),
  remover: (id: string) => api.delete<{ ok: boolean }>(`/equipe/${encodeURIComponent(id)}`),
};
