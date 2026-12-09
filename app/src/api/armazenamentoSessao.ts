import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { SessaoLida, SessaoPersistida, perfilValido } from './sessao-modelo';

export type { SessaoPersistida } from './sessao-modelo';
export const CHAVE_SESSAO = 'barberflow.sessao.v2';
const LEGADA = 'barberflow.sessao.v1';

export async function lerSessao(): Promise<SessaoLida | null> {
  if (Platform.OS === 'web' && typeof window === 'undefined') return null;
  const valor = Platform.OS === 'web'
    ? (window.localStorage.getItem(CHAVE_SESSAO) ?? window.sessionStorage.getItem(LEGADA))
    : (await SecureStore.getItemAsync(CHAVE_SESSAO) ?? await SecureStore.getItemAsync(LEGADA));
  if (!valor) return null;
  try {
    const dados = JSON.parse(valor);
    if (dados && typeof dados.token === 'string' && dados.token && typeof dados.barbearia === 'string' && dados.barbearia) {
      return { token: dados.token, barbearia: dados.barbearia,
        ...(typeof dados.refreshToken === 'string' && dados.refreshToken ? { refreshToken: dados.refreshToken } : {}),
        ...(perfilValido(dados.perfil) ? { perfil: dados.perfil } : {}),
        trocarSenha: dados.trocarSenha === true };
    }
  } catch { /* recuperação remove dados corrompidos */ }
  return null;
}

export async function salvarSessao(sessao: SessaoPersistida): Promise<void> {
  const valor = JSON.stringify(sessao);
  if (Platform.OS === 'web') {
    window.localStorage.setItem(CHAVE_SESSAO, valor);
    window.sessionStorage.removeItem(LEGADA);
  } else {
    await SecureStore.setItemAsync(CHAVE_SESSAO, valor);
    await SecureStore.deleteItemAsync(LEGADA);
  }
}

export async function removerSessao(): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    const resultados = await Promise.allSettled([
      Promise.resolve().then(() => window.localStorage.removeItem(CHAVE_SESSAO)),
      Promise.resolve().then(() => window.sessionStorage.removeItem(LEGADA)),
    ]);
    const falha = resultados.find(r => r.status === 'rejected');
    if (falha?.status === 'rejected') throw falha.reason;
  } else {
    const resultados = await Promise.allSettled([SecureStore.deleteItemAsync(CHAVE_SESSAO), SecureStore.deleteItemAsync(LEGADA)]);
    const falha = resultados.find(r => r.status === 'rejected');
    if (falha?.status === 'rejected') throw falha.reason;
  }
}
