import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api, definirSessao, registrarSessaoAtualizada, registrarSessaoInvalida, registrarTrocaObrigatoria } from '../api/cliente';
import { CHAVE_SESSAO, lerSessao, removerSessao, salvarSessao } from '../api/armazenamentoSessao';
import { criarGerenciadorSessao, desconectada, EstadoSessao } from '../api/sessao-modelo';
export { rotaDoPerfil } from '../api/sessao-modelo';
export type { Perfil } from '../api/sessao-modelo';

type Contexto = EstadoSessao & Pick<ReturnType<typeof criarGerenciadorSessao>, 'entrar' | 'sair'> & { tentarNovamente: () => void };
const SessaoContext = createContext<Contexto | null>(null);

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSessao>({ ...desconectada, situacao: 'carregando' });
  const [gerenciador] = useState(() => criarGerenciadorSessao({
    armazenamento: { ler: lerSessao, salvar: salvarSessao, remover: removerSessao },
    definir: s => definirSessao({ token: s?.token ?? null, refreshToken: s?.refreshToken ?? null,
      barbearia: s?.barbearia ?? null, perfilDeTeste: null }),
    verificar: () => api.get('/me'), publicar: setEstado,
  }));
  useEffect(() => {
    registrarSessaoInvalida(() => { void gerenciador.sair().catch(() => undefined); });
    registrarTrocaObrigatoria(() => { void gerenciador.exigirTroca(); });
    registrarSessaoAtualizada((anterior, token, refreshToken) => gerenciador.atualizarTokens(anterior, token, refreshToken));
    void gerenciador.recuperar();
    const mudou = (e: StorageEvent) => { if (e.key === CHAVE_SESSAO || e.key === null) void gerenciador.recuperar(); };
    if (Platform.OS === 'web') window.addEventListener('storage', mudou);
    return () => {
      gerenciador.cancelar(); registrarSessaoInvalida(null); registrarTrocaObrigatoria(null); registrarSessaoAtualizada(null);
      if (Platform.OS === 'web') window.removeEventListener('storage', mudou);
    };
  }, [gerenciador]);
  return <SessaoContext.Provider value={{ ...estado, entrar: gerenciador.entrar, sair: gerenciador.sair,
    tentarNovamente: () => { void gerenciador.recuperar(); } }}>{children}</SessaoContext.Provider>;
}

export function useSessao() {
  const contexto = useContext(SessaoContext);
  if (!contexto) throw new Error('SessaoProvider ausente');
  return contexto;
}
