import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import Campo from '../../components/Campo';
import Botao from '../../components/Botao';
import { api, ErroApi, errosPorCampo, capturarSessaoAtual } from '../../api/cliente';
import { Perfil, rotaDoPerfil, useSessao } from '../../context/SessaoContext';
import { cores } from '../../theme';

export default function NovaSenha() {
  const sessao = useSessao();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [carregando, setCarregando] = useState(false);
  const emAndamento = useRef(false);

  async function salvar() {
    if (emAndamento.current) return;
    const problemas: Record<string, string> = {};
    if (!atual) problemas.senha_atual = 'Informe a senha atual.';
    if (nova.length < 8 || nova.length > 72 || !/[A-Za-z]/.test(nova) || !/\d/.test(nova)) {
      problemas.nova_senha = 'Use de 8 a 72 caracteres, com pelo menos uma letra e um número.';
    }
    if (nova !== confirmacao) problemas.confirmacao = 'As senhas não coincidem.';
    setCampos(problemas);
    setErro('');
    if (Object.keys(problemas).length) return;
    emAndamento.current = true;
    setCarregando(true);
    const vigente = capturarSessaoAtual();
    try {
      const resposta = await api.patch<{ token: string; refresh_token: string; perfil: Perfil; estabelecimento_id: string }>('/me/senha', {
        senha_atual: atual, nova_senha: nova,
      });
      if (!vigente()) return;
      await sessao.entrar(resposta.token, resposta.estabelecimento_id, resposta.perfil, false, resposta.refresh_token);
      setAtual(''); setNova(''); setConfirmacao('');
    } catch (e) {
      setCampos(errosPorCampo(e));
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível concluir ou salvar a sessão. Entre novamente se a senha já foi alterada.');
    } finally { emAndamento.current = false; setCarregando(false); }
  }

  if (sessao.situacao !== 'autenticada' || !sessao.perfil) return <Redirect href="/acesso/login" />;
  if (!sessao.trocarSenha) return <Redirect href={rotaDoPerfil(sessao.perfil)} />;
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={estilos.tela}>
      <View style={estilos.formulario}>
        <Text style={estilos.titulo}>Criar nova senha</Text>
        <Text>Crie sua senha pessoal para continuar. Use a senha temporária no campo de senha atual.</Text>
        <Campo rotulo="Senha atual" valor={atual} onChangeText={setAtual} secureTextEntry maxLength={72} erro={campos.senha_atual} editavel={!carregando} />
        <Campo rotulo="Nova senha" valor={nova} onChangeText={setNova} secureTextEntry maxLength={72} erro={campos.nova_senha} editavel={!carregando} />
        <Text>De 8 a 72 caracteres, com pelo menos uma letra e um número.</Text>
        <Campo rotulo="Confirmar nova senha" valor={confirmacao} onChangeText={setConfirmacao} secureTextEntry maxLength={72} erro={campos.confirmacao} editavel={!carregando} />
        {erro ? <Text accessibilityRole="alert" style={{ color: cores.erro }}>{erro}</Text> : null}
        <Botao titulo={carregando ? 'Salvando…' : 'Salvar nova senha'} onPress={salvar} desabilitado={carregando} />
        <Botao titulo="Sair" variante="secundario" onPress={() => { void sessao.sair().catch(() => setErro('Não foi possível apagar a sessão. Tente sair novamente.')); }} desabilitado={carregando} />
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const estilos = StyleSheet.create({
  tela: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: cores.fundo },
  formulario: { width: '100%', maxWidth: 480, gap: 16 },
  titulo: { fontSize: 26, fontWeight: '700', color: cores.marinho },
});
