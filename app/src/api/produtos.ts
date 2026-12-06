import { api } from './cliente';

// Produtos vendidos na barbearia. A tela de atendimento usa `listar(true)`
// para mostrar só os produtos ativos; a tela do dono usa `listar()` para ver todos.
export type Produto = { id: string; nome: string; preco: number; ativo: boolean };

export const produtosApi = {
  listar: (apenasAtivos = false) => api.get<Produto[]>(apenasAtivos ? '/produtos?ativos=true' : '/produtos?ativos=false'),
  criar: (nome: string, preco: number) => api.post<Produto>('/produtos', { nome, preco }),
  editar: (id: string, mudancas: Partial<Pick<Produto, 'nome' | 'preco' | 'ativo'>>) =>
    api.patch<Produto>(`/produtos/${encodeURIComponent(id)}`, mudancas),
  excluir: (id: string) => api.delete<{ ok: boolean }>(`/produtos/${encodeURIComponent(id)}`),
};
