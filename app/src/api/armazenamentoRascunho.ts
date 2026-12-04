import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { criarRepositorio, criarArmazenamentoSegmentado, type ArmazenamentoRascunho } from './rascunho-atendimento';

const nativo = criarArmazenamentoSegmentado({
  ler: chave => SecureStore.getItemAsync(chave),
  escrever: (chave, valor) => SecureStore.setItemAsync(chave, valor),
  apagar: chave => SecureStore.deleteItemAsync(chave),
});
const web: ArmazenamentoRascunho = {
  async ler(chave) { return window.localStorage.getItem(chave); },
  async escrever(chave, valor) { window.localStorage.setItem(chave, valor); },
  async apagar(chave) { window.localStorage.removeItem(chave); },
};
export const rascunhos = criarRepositorio(Platform.OS === 'web' ? web : nativo);
