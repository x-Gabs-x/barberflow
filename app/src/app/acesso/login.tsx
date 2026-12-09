import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Href, Redirect, useRouter } from 'expo-router';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import { api, ErroApi, errosPorCampo } from '../../api/cliente';
import { Perfil, rotaDoPerfil, useSessao } from '../../context/SessaoContext';
import { cores, raio } from '../../theme';
import { digitos, formatarCpf } from '../../utils/formatacao';

type Barbearia = { id: string; nome: string; perfil: Perfil };
type RespostaLogin = {
  token: string;
  refresh_token: string;
  usuario: { id: string; nome_completo: string; perfil: Perfil };
  barbearias: Barbearia[];
  // true quando a pessoa entrou com a senha temporária gerada pelo dono.
  trocar_senha?: boolean;
};

// Tela "Criar nova senha" (PATCH /me/senha). Contrato em api/docs/redefinir-senha.md.
const ROTA_NOVA_SENHA = '/acesso/nova-senha' as Href;

function mensagemDoErro(erro: unknown) {
  if (!(erro instanceof ErroApi)) return 'Não foi possível acessar a API. Verifique sua conexão e tente novamente.';
  if (erro.status === 429) return 'Há muitas tentativas de login. Aguarde um pouco e tente novamente.';
  return erro.message;
}

export default function TelaLogin() {
  const router = useRouter();
  const { entrar: guardarSessao, sair, situacao, perfil, trocarSenha } = useSessao();
  const [cpf, setCpf] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [mensagemErro, setMensagemErro] = useState('');
  const [erros, setErros] = useState<Record<string, string>>({});
  const [resposta, setResposta] = useState<RespostaLogin | null>(null);

  async function entrar() {
    if (carregando) return;
    setCarregando(true);
    setMensagemErro('');
    setErros({});
    setResposta(null);
    // Login é público: não envie ao endpoint uma sessão de teste ou anterior.
    try {
      await sair();
      const dados = await api.post<RespostaLogin>('/auth/login', { cpf, senha });
      if (!dados.barbearias?.length) {
        setMensagemErro('Sua conta não possui uma barbearia ativa para acessar.');
        return;
      }
      if (dados.barbearias.length === 1) {
        await selecionarBarbearia(dados, dados.barbearias[0]);
      } else {
        setResposta(dados);
      }
    } catch (erro) {
      setErros(errosPorCampo(erro));
      setMensagemErro(mensagemDoErro(erro));
    } finally {
      setCarregando(false);
    }
  }

  async function selecionarBarbearia(dados: RespostaLogin, barbearia: Barbearia) {
    try {
      setCarregando(true);
      await guardarSessao(dados.token, barbearia.id, barbearia.perfil, dados.trocar_senha === true, dados.refresh_token);
      // Com senha temporária a API só libera /me até a senha nova ser criada.
      router.replace(dados.trocar_senha ? ROTA_NOVA_SENHA : rotaDoPerfil(barbearia.perfil));
    } catch {
      setMensagemErro('Não foi possível salvar sua sessão. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  if (situacao === 'autenticada' && perfil) return <Redirect href={trocarSenha ? ROTA_NOVA_SENHA : rotaDoPerfil(perfil)} />;

  return (
    <KeyboardAvoidingView style={estilos.tela} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={estilos.conteudo}
      >
        <View style={estilos.cartao}>
          <View style={estilos.cabecalho}>
            <Text style={estilos.marca}>BARBERFLOW</Text>
            {Platform.OS === 'web' ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar login" onPress={() => router.back()} style={estilos.fechar}>
                <Text style={estilos.textoFechar}>×</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={estilos.titulo}>{resposta ? 'Escolha sua barbearia' : 'Acesse sua conta'}</Text>
          <Text style={estilos.subtitulo}>
            {resposta
              ? 'Sua conta tem mais de uma barbearia ativa. Selecione onde deseja entrar.'
              : 'Entre com seu CPF e sua senha para continuar.'}
          </Text>

          {resposta ? (
            <View style={estilos.lista}>
              {resposta.barbearias.map((barbearia) => (
                <Pressable
                  key={barbearia.id}
                  onPress={() => { if (!carregando) void selecionarBarbearia(resposta, barbearia); }}
                  disabled={carregando}
                  accessibilityRole="button"
                  accessibilityLabel={`Entrar em ${barbearia.nome}`}
                  style={({ pressed }) => [estilos.opcao, pressed && estilos.opcaoPressionada]}
                >
                  <View style={estilos.opcaoTexto}>
                    <Text style={estilos.nomeBarbearia}>{barbearia.nome}</Text>
                    <Text style={estilos.perfil}>{barbearia.perfil === 'dono' ? 'Dono' : barbearia.perfil === 'parceiro' ? 'Parceiro' : 'Recepção'}</Text>
                  </View>
                  <Text style={estilos.seta}>›</Text>
                </Pressable>
              ))}
              <Botao titulo="Voltar ao login" variante="secundario" onPress={() => setResposta(null)} />
              {mensagemErro ? <Text accessibilityRole="alert" style={estilos.erroGeral}>{mensagemErro}</Text> : null}
            </View>
          ) : (
            <View style={estilos.formulario}>
              <Campo
                rotulo="CPF"
                valor={formatarCpf(cpf)}
                onChangeText={(texto) => setCpf(digitos(texto).slice(0, 11))}
                placeholder="000.000.000-00"
                keyboardType="numeric"
                maxLength={14}
                erro={erros.cpf}
              />
              <Campo
                rotulo="Senha"
                valor={senha}
                onChangeText={setSenha}
                placeholder="Sua senha"
                secureTextEntry
                returnKeyType="go"
                onSubmitEditing={() => { void entrar(); }}
                erro={erros.senha}
              />
              {mensagemErro ? <Text accessibilityRole="alert" style={estilos.erroGeral}>{erros.geral ?? mensagemErro}</Text> : null}
              <Botao titulo={carregando ? 'Entrando…' : 'Entrar'} onPress={entrar} desabilitado={carregando} corPrincipal={cores.cobalto} corTextoPrincipal={carregando ? cores.marinho : cores.branco} />
              <View style={estilos.rodape}>
                <Text style={estilos.textoRodape}>Ainda não tem conta?</Text>
                <Pressable onPress={() => router.push('/acesso/cadastro')} accessibilityRole="link">
                  <Text style={estilos.link}>Criar conta</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: Platform.OS === 'web' ? 'rgba(4,8,15,0.72)' : cores.fundo },
  conteudo: { flexGrow: 1, justifyContent: 'center', padding: 20, paddingVertical: 32 },
  cartao: { width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: cores.branco, borderRadius: raio.card, padding: 24, gap: 12, borderWidth: 1, borderColor: cores.borda },
  marca: { color: cores.cobalto, fontSize: 13, fontWeight: '800', letterSpacing: 2 },
  cabecalho: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fechar: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#E9EEF6' },
  textoFechar: { color: cores.marinho, fontSize: 25, lineHeight: 29 },
  titulo: { color: cores.marinho, fontSize: 28, lineHeight: 34, fontWeight: '700' },
  subtitulo: { color: cores.textoSuave, fontSize: 15, lineHeight: 22, marginBottom: 8 },
  formulario: { gap: 18 },
  lista: { gap: 12, marginTop: 8 },
  opcao: { minHeight: 68, borderRadius: raio.campo, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: cores.branco },
  opcaoPressionada: { backgroundColor: cores.fundo },
  opcaoTexto: { gap: 4 },
  nomeBarbearia: { color: cores.texto, fontSize: 16, fontWeight: '600' },
  perfil: { color: cores.textoSuave, fontSize: 13 },
  seta: { color: cores.cobalto, fontSize: 28, lineHeight: 30 },
  erroGeral: { color: cores.erro, backgroundColor: cores.erroFundo, borderRadius: 8, padding: 12, fontSize: 14, lineHeight: 20 },
  rodape: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 2 },
  textoRodape: { color: cores.textoSuave, fontSize: 14 },
  link: { color: cores.cobalto, fontSize: 14, fontWeight: '700' },
});
