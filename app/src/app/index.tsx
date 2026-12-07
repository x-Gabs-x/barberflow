import { useSessao } from '../context/SessaoContext';
import { destinoSessao } from '../api/sessao-modelo';
import { Image } from 'expo-image';
import { Href, Redirect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useState } from 'react';
import { cores } from '../theme';

const linhas = Array.from({ length: 34 }, (_, index) => index);
const conteudoInformativo = {
  Sobre: {
    titulo: 'Gestão feita para barbearias',
    texto: 'O BarberFlow reúne em um só lugar as informações do dia a dia da barbearia. A equipe e o dono acompanham os atendimentos e mantêm a operação organizada com mais clareza.',
    imagem: require('../../assets/images/popup-salao.jpg'),
  },
  Funcionalidades: {
    titulo: 'Tudo organizado em um só lugar',
    texto: 'Cadastre barbeiros e serviços, acompanhe atendimentos, consulte relatórios e confira os valores de repasse e da barbearia no fechamento do dia.',
    imagem: require('../../assets/images/popup-maquina.jpg'),
  },
  'Como funciona': {
    titulo: 'Uma rotina simples, do início ao fechamento',
    texto: 'Configure os serviços e a equipe, registre os atendimentos ao longo do dia e confira o resumo financeiro. Ao final, o fechamento pode ser revisado e validado pelo dono.',
    imagem: require('../../assets/images/popup-barbearia.png'),
  },
} as const;

type TopicoInformativo = keyof typeof conteudoInformativo;

export default function TelaInicial() {
  const router = useRouter();
  const sessao = useSessao();
  const { width, height } = useWindowDimensions();
  const telaLarga = width >= 820;
  const [topicoAberto, setTopicoAberto] = useState<TopicoInformativo | null>(null);
  const [topicoEmFoco, setTopicoEmFoco] = useState<TopicoInformativo | null>(null);
  const [acaoEmFoco, setAcaoEmFoco] = useState<'entrar' | 'cadastro' | 'entendi' | null>(null);
  const larguraTitulo = Math.max(220, width - 88);
  const tamanhoTitulo = telaLarga ? 66 : Math.min(46, larguraTitulo * 0.105);
  const conteudoModal = topicoAberto ? conteudoInformativo[topicoAberto] : null;

  if (sessao.situacao === 'autenticada') return <Redirect href={destinoSessao(sessao) as Href} />;

  return (
    <View style={[estilos.tela, telaLarga ? estilos.ladoALado : estilos.empilhada]}>
      <StatusBar style="light" />

      {telaLarga && (
        <View style={estilos.navbarWeb}>
          <View style={estilos.linksNavbar}>
            {(Object.keys(conteudoInformativo) as TopicoInformativo[]).map((topico) => (
              <Pressable
                key={topico}
                accessibilityRole="button"
                onPress={() => setTopicoAberto(topico)}
                onHoverIn={() => setTopicoEmFoco(topico)}
                onHoverOut={() => setTopicoEmFoco(null)}
                style={({ pressed }) => [
                  estilos.itemNavbar,
                  topicoEmFoco === topico && estilos.itemNavbarHover,
                  topicoAberto === topico && estilos.itemNavbarAtivo,
                  pressed && estilos.itemNavbarPressionado,
                ]}
              >
                <Text style={estilos.linkNavbar}>{topico}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <View style={[estilos.painelBoasVindas, telaLarga ? estilos.painelLargo : estilos.painelMovel]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={StyleSheet.absoluteFill}>
            {linhas.map((linha) => (
              <View key={linha} style={[estilos.linhaTextura, { top: linha * 19 - 180 }]} />
            ))}
          </View>
          <View style={estilos.faixaCobalto} />
          <View style={estilos.faixaCobaltoFina} />
        </View>

        <View style={estilos.conteudo}>
          <View style={estilos.titulo}>
            <Text
              style={[estilos.tituloPrincipal, { fontSize: tamanhoTitulo, lineHeight: tamanhoTitulo * 1.12 }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
            >
              Sua Barbearia
            </Text>
            <Text
              style={[estilos.tituloCobalto, { fontSize: tamanhoTitulo * (telaLarga ? 1.1 : 0.92), lineHeight: tamanhoTitulo * 1.12 }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}
            >
              no controle
            </Text>
          </View>

          <View style={[estilos.acoes, telaLarga ? estilos.acoesLargas : estilos.acoesMoveis]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/acesso/login')}
              onHoverIn={() => setAcaoEmFoco('entrar')}
              onHoverOut={() => setAcaoEmFoco(null)}
              style={({ pressed }) => [
                estilos.botao,
                acaoEmFoco === 'entrar' && estilos.botaoHover,
                pressed && estilos.botaoPressionado,
              ]}
            >
              <Text style={estilos.textoBotao}>Entrar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/acesso/cadastro')}
              onHoverIn={() => setAcaoEmFoco('cadastro')}
              onHoverOut={() => setAcaoEmFoco(null)}
              style={({ pressed }) => [
                estilos.botao,
                estilos.botaoCadastro,
                acaoEmFoco === 'cadastro' && estilos.botaoHover,
                pressed && estilos.botaoPressionado,
              ]}
            >
              <Text style={estilos.textoBotao}>Criar conta</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <View style={[estilos.painelFoto, telaLarga ? estilos.fotoLarga : { height: height < 700 ? '32%' : '36%' }]}>
        <Image
          source={require('../../assets/images/Modelo.jpg')}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Barbeiro com corte degradê"
        />
        <View style={estilos.marcaFoto}>
          <Text style={[estilos.nomeMarca, { fontSize: telaLarga ? 48 : 30 }]}>
            <Text style={estilos.barber}>BARBER</Text>
            <Text style={estilos.flow}>FLOW</Text>
          </Text>
          <Text style={[estilos.slogan, telaLarga ? estilos.sloganLargo : estilos.sloganMovel]}>
            Atendimentos, validação e fechamento no dia em um só lugar
          </Text>
        </View>
      </View>

      <Modal
        visible={telaLarga && Boolean(topicoAberto)}
        transparent
        animationType="fade"
        onRequestClose={() => setTopicoAberto(null)}
      >
        <View style={estilos.fundoModal}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar janela"
            style={StyleSheet.absoluteFill}
            onPress={() => setTopicoAberto(null)}
          />
          {conteudoModal && (
            <View style={[estilos.cartaoModal, { width: Math.min(width - 40, 900), height: Math.min(height - 48, 540) }]}>
              <View style={estilos.painelTextoModal}>
                <View style={estilos.cabecalhoModal}>
                  <View style={estilos.rotuloModalWrap}>
                    <Text style={estilos.rotuloModal}>BARBERFLOW</Text>
                    <Text style={estilos.tituloModal}>{conteudoModal.titulo}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Fechar janela"
                    onPress={() => setTopicoAberto(null)}
                    style={estilos.fecharModal}
                  >
                    <Text style={estilos.textoFecharModal}>×</Text>
                  </Pressable>
                </View>
                <Text style={estilos.textoModal}>{conteudoModal.texto}</Text>
                <View style={estilos.topicosModal}>
                  {(Object.keys(conteudoInformativo) as TopicoInformativo[]).map((topico) => (
                    <Pressable
                      key={topico}
                      accessibilityRole="button"
                      accessibilityState={{ selected: topicoAberto === topico }}
                      onPress={() => setTopicoAberto(topico)}
                      onHoverIn={() => setTopicoEmFoco(topico)}
                      onHoverOut={() => setTopicoEmFoco(null)}
                      style={({ pressed }) => [
                        estilos.topicoModal,
                        topicoEmFoco === topico && estilos.topicoModalHover,
                        topicoAberto === topico && estilos.topicoModalAtivo,
                        pressed && estilos.topicoModalPressionado,
                      ]}
                    >
                      <Text style={[estilos.textoTopicoModal, topicoAberto === topico && estilos.textoTopicoModalAtivo]}>
                        {topico}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setTopicoAberto(null)}
                  onHoverIn={() => setAcaoEmFoco('entendi')}
                  onHoverOut={() => setAcaoEmFoco(null)}
                  style={({ pressed }) => [
                    estilos.botaoFecharModal,
                    acaoEmFoco === 'entendi' && estilos.botaoModalHover,
                    pressed && estilos.botaoPressionado,
                  ]}
                >
                  <Text style={estilos.botaoFecharModalTexto}>Entendi</Text>
                </Pressable>
              </View>
              <Image
                source={conteudoModal.imagem}
                contentFit="contain"
                style={estilos.imagemModal}
                accessibilityLabel={`Imagem relacionada a ${topicoAberto}`}
              />
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: '#080B10', overflow: 'hidden' },
  navbarWeb: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '57.8%',
    height: 76,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    backgroundColor: 'rgba(8,11,16,0.78)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  linksNavbar: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: 8 },
  itemNavbar: { paddingVertical: 12, paddingHorizontal: 4, borderRadius: 8 },
  itemNavbarHover: { backgroundColor: 'rgba(36,87,214,0.24)', transform: [{ translateY: -1 }] },
  itemNavbarAtivo: { backgroundColor: 'rgba(36,87,214,0.3)' },
  itemNavbarPressionado: { backgroundColor: 'rgba(36,87,214,0.48)', transform: [{ scale: 0.97 }] },
  linkNavbar: { color: '#E6EAF2', fontSize: 15, fontWeight: '600' },
  topicosModal: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 24 },
  topicoModal: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#39465A',
    backgroundColor: '#202B3A',
  },
  topicoModalHover: { borderColor: '#6E97FF', backgroundColor: '#293B59', transform: [{ translateY: -1 }] },
  topicoModalAtivo: { borderColor: cores.cobalto, backgroundColor: cores.cobalto },
  topicoModalPressionado: { transform: [{ scale: 0.96 }] },
  textoTopicoModal: { color: '#D5DCE8', fontSize: 12, fontWeight: '600' },
  textoTopicoModalAtivo: { color: '#FFFFFF' },
  fundoModal: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(4,8,15,0.72)',
  },
  cartaoModal: {
    maxWidth: 900,
    flexDirection: 'row',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#121A26',
    borderWidth: 1,
    borderColor: 'rgba(65,105,225,0.42)',
    shadowColor: '#000000',
    shadowOpacity: 0.24,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
    elevation: 16,
  },
  painelTextoModal: { flex: 1, justifyContent: 'center', padding: 28 },
  cabecalhoModal: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20 },
  rotuloModalWrap: { flex: 1, gap: 6 },
  rotuloModal: { color: cores.cobalto, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  tituloModal: { color: '#F2F4F7', fontSize: 27, fontWeight: '800' },
  fecharModal: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: '#202B3A',
  },
  textoFecharModal: { color: '#F2F4F7', fontSize: 26, lineHeight: 30 },
  textoModal: { marginTop: 18, color: '#D5DCE8', fontSize: 16, lineHeight: 25 },
  imagemModal: { flex: 1, height: '100%', backgroundColor: '#080B10' },
  botaoFecharModal: {
    alignSelf: 'flex-end',
    marginTop: 24,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: cores.cobalto,
  },
  botaoFecharModalTexto: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  ladoALado: { flexDirection: 'row' },
  empilhada: { flexDirection: 'column-reverse' },
  painelBoasVindas: { position: 'relative', backgroundColor: '#080B10', overflow: 'hidden', justifyContent: 'center' },
  painelLargo: { flex: 1.37 },
  painelMovel: { flex: 1, paddingHorizontal: 24 },
  linhaTextura: {
    position: 'absolute',
    left: '-35%',
    width: '170%',
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    transform: [{ rotate: '45deg' }],
  },
  faixaCobalto: {
    position: 'absolute',
    left: '-28%',
    bottom: '17%',
    width: '160%',
    height: 74,
    backgroundColor: 'rgba(36,87,214,0.46)',
    transform: [{ rotate: '-25deg' }],
  },
  faixaCobaltoFina: {
    position: 'absolute',
    left: '-28%',
    bottom: '25%',
    width: '160%',
    height: 16,
    backgroundColor: 'rgba(82,136,255,0.35)',
    transform: [{ rotate: '-25deg' }],
  },
  conteudo: { width: '100%', alignItems: 'center', justifyContent: 'center', zIndex: 1, paddingHorizontal: 12 },
  titulo: { width: '100%', maxWidth: 650, alignItems: 'center' },
  tituloPrincipal: {
    width: '100%',
    color: '#FFFFFF',
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: -2,
    textAlign: 'center',
    includeFontPadding: false,
  },
  tituloCobalto: {
    width: '100%',
    color: cores.cobalto,
    fontFamily: 'cursive',
    fontStyle: 'italic',
    fontWeight: '800',
    textAlign: 'center',
    marginTop: -8,
    includeFontPadding: false,
  },
  acoes: { alignItems: 'center' },
  acoesLargas: { marginTop: 64, gap: 48 },
  acoesMoveis: { marginTop: 30, gap: 18 },
  botao: {
    width: 194,
    minHeight: 48,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: cores.cobalto,
  },
  botaoCadastro: { width: 210 },
  botaoPressionado: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  botaoHover: {
    backgroundColor: cores.royal,
    transform: [{ scale: 1.04 }],
    shadowColor: cores.cobalto,
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 7,
  },
  botaoModalHover: {
    backgroundColor: cores.royal,
    transform: [{ scale: 1.04 }],
    shadowColor: cores.cobalto,
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 7,
  },
  textoBotao: { color: '#FFFFFF', fontSize: 26, fontWeight: '900', fontStyle: 'italic' },
  painelFoto: { position: 'relative', overflow: 'hidden', backgroundColor: '#080B10' },
  fotoLarga: { flex: 1 },
  marcaFoto: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: '18%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,11,16,0.5)',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  nomeMarca: { letterSpacing: -1, fontWeight: '300' },
  barber: { color: '#FFFFFF', fontWeight: '300' },
  flow: { color: cores.cobalto, fontWeight: '800' },
  slogan: { color: '#FFFFFF', fontStyle: 'italic', textAlign: 'center' },
  sloganLargo: { fontSize: 13 },
  sloganMovel: { fontSize: 10 },
});
