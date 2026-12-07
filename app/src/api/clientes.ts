import { api } from './cliente';
import type { Cliente } from './parte3';

const ouvintes = new Set<() => void>();
export function aoAnonimizarCliente(ouvinte: () => void) { ouvintes.add(ouvinte); return () => { ouvintes.delete(ouvinte); }; }
export const clientesApi = {
  buscar: (q: string) => api.get<Cliente[]>(`/clientes?q=${encodeURIComponent(q)}`),
  async anonimizar(id: string) {
    const cliente = await api.delete<Cliente>(`/clientes/${encodeURIComponent(id)}`);
    for (const ouvinte of ouvintes) ouvinte();
    return cliente;
  },
};

export type EstadoAnonimizacao = { cliente: Cliente | null; enviando: boolean; erro: string; concluido: boolean };
// A confirmação é estado explícito: cancelar antes do envio nunca chama a API.
export function criarFluxoAnonimizacao(enviar: (id: string) => Promise<Cliente>, publicar: (e: EstadoAnonimizacao) => void) {
  let estado: EstadoAnonimizacao = { cliente: null, enviando: false, erro: '', concluido: false };
  const atualizar = (e: EstadoAnonimizacao) => { estado = e; publicar(e); };
  return {
    selecionar(cliente: Cliente) { if (!estado.enviando) atualizar({ cliente, enviando: false, erro: '', concluido: false }); },
    cancelar() { if (!estado.enviando) atualizar({ cliente: null, enviando: false, erro: '', concluido: false }); },
    async confirmar() {
      if (!estado.cliente || estado.enviando) return;
      const cliente = estado.cliente;
      atualizar({ ...estado, enviando: true, erro: '' });
      try {
        await enviar(cliente.id);
        atualizar({ cliente: null, enviando: false, erro: '', concluido: true });
      } catch (e) {
        atualizar({ cliente, enviando: false, concluido: false, erro: e instanceof Error ? e.message : 'Não foi possível anonimizar o cliente.' });
      }
    },
  };
}
