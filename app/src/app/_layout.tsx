import '../global.css';
import { Stack } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SessaoProvider, useSessao } from '../context/SessaoContext';
import { cores } from '../theme';

export default function RootLayout() {
  return <SessaoProvider><Navegador /></SessaoProvider>;
}

function Navegador() {
  const { situacao, tentarNovamente, trocarSenha, mensagem } = useSessao();
  if (situacao === 'carregando' || situacao === 'erro') {
    return <View style={estilos.carregamento}>
      <Text style={estilos.texto}>{situacao === 'carregando' ? 'Verificando sessão…' : (mensagem || 'Não foi possível verificar a sessão.')}</Text>
      {situacao === 'erro' ? <Pressable accessibilityRole="button" onPress={tentarNovamente} style={estilos.botao}>
        <Text style={estilos.botaoTexto}>Tentar novamente</Text>
      </Pressable> : null}
    </View>;
  }
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={situacao === 'autenticada' && trocarSenha}>
        <Stack.Screen name="acesso/nova-senha" />
      </Stack.Protected>
      <Stack.Protected guard={!trocarSenha}>
      <Stack.Screen name="index" />
      <Stack.Screen name="dono" />
      <Stack.Screen name="parceiro" />
      <Stack.Screen name="recepcao" />
      <Stack.Screen name="atendimento-dono" />
      <Stack.Screen name="explore" />
      <Stack.Screen name="termos" />
      <Stack.Screen name="privacidade" />
      <Stack.Screen
        name="acesso/login"
        options={Platform.OS === 'web' ? { presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } } : {}}
      />
      <Stack.Screen
        name="acesso/cadastro"
        options={Platform.OS === 'web' ? { presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } } : {}}
      />
      </Stack.Protected>
    </Stack>
  );
}

const estilos = StyleSheet.create({
  carregamento: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, backgroundColor: cores.fundo },
  texto: { color: cores.marinho, fontSize: 16, textAlign: 'center' },
  botao: { backgroundColor: cores.acento, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 8 },
  botaoTexto: { color: cores.branco, fontWeight: '700' },
});
