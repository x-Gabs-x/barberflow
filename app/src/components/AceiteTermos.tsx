import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Link } from 'expo-router';
import { cores } from '../theme';
import { AVISO_DE_PRIVACIDADE, AVISO_INTRODUCAO, TERMOS_DE_USO } from '../legal/textos';

type DocumentoLegal = 'termos' | 'privacidade';

type Props = {
  aceito: boolean;
  onChange: (valor: boolean) => void;
  erro?: string;
};

export default function AceiteTermos({ aceito, onChange, erro }: Props) {
  const { width, height } = useWindowDimensions();
  const [documentoAberto, setDocumentoAberto] = useState<DocumentoLegal | null>(null);
  const tituloDocumento = documentoAberto === 'termos' ? 'Termos de Uso' : 'Aviso de Privacidade';
  const secoesDocumento = documentoAberto === 'termos' ? TERMOS_DE_USO : AVISO_DE_PRIVACIDADE;
  const introducaoDocumento = documentoAberto === 'privacidade' ? AVISO_INTRODUCAO : undefined;

  return (
    <View style={{ gap: 6 }}>
      <View style={estilos.linha}>
        <Pressable
          onPress={() => onChange(!aceito)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: aceito }}
          style={[estilos.caixa, aceito && estilos.marcada, erro ? { borderColor: cores.erro } : null]}
        >
          {aceito ? <Text style={estilos.marca}>✓</Text> : null}
        </Pressable>
        <Text style={estilos.texto}>
          Li e aceito os{' '}
          {Platform.OS === 'web' ? (
            <Text accessibilityRole="link" onPress={() => setDocumentoAberto('termos')} style={estilos.link}>Termos de Uso</Text>
          ) : (
            <Link href="/termos" style={estilos.link}>Termos de Uso</Link>
          )}{' '}
          e o{' '}
          {Platform.OS === 'web' ? (
            <Text accessibilityRole="link" onPress={() => setDocumentoAberto('privacidade')} style={estilos.link}>Aviso de Privacidade</Text>
          ) : (
            <Link href="/privacidade" style={estilos.link}>Aviso de Privacidade</Link>
          )}
          .
        </Text>
      </View>
      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}

      <Modal
        visible={Platform.OS === 'web' && Boolean(documentoAberto)}
        transparent
        animationType="fade"
        onRequestClose={() => setDocumentoAberto(null)}
      >
        <View style={estilos.fundoModal}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar documento"
            style={StyleSheet.absoluteFill}
            onPress={() => setDocumentoAberto(null)}
          />
          {documentoAberto && (
            <View style={[estilos.modalLegal, { width: Math.min(width - 40, 840), maxHeight: height - 48 }]}>
              <View style={estilos.cabecalhoModal}>
                <View style={estilos.titulosModal}>
                  <Text style={estilos.marcaModal}>BARBERFLOW</Text>
                  <Text style={estilos.tituloModal}>{tituloDocumento}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fechar documento"
                  onPress={() => setDocumentoAberto(null)}
                  style={estilos.fecharModal}
                >
                  <Text style={estilos.textoFecharModal}>×</Text>
                </Pressable>
              </View>
              <ScrollView style={[estilos.conteudoLegal, { maxHeight: Math.max(180, height - 240) }]}>
                {introducaoDocumento ? <Text style={estilos.paragrafoLegal}>{introducaoDocumento}</Text> : null}
                {secoesDocumento.map((secao) => (
                  <View key={secao.titulo} style={estilos.secaoLegal}>
                    <Text style={estilos.subtituloLegal}>{secao.titulo}</Text>
                    {secao.texto ? <Text style={estilos.paragrafoLegal}>{secao.texto}</Text> : null}
                    {secao.itens?.map((item) => (
                      <Text key={item.destaque} style={estilos.paragrafoLegal}>
                        {'• '}
                        <Text style={estilos.destaqueLegal}>{item.destaque}</Text> {item.texto}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  caixa: {
    width: 24,
    height: 24,
    borderWidth: 1.5,
    borderColor: cores.borda,
    borderRadius: 6,
    backgroundColor: cores.branco,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marcada: { backgroundColor: cores.acento, borderColor: cores.acento },
  marca: { color: cores.branco, fontWeight: '700', fontSize: 15 },
  texto: { flex: 1, fontSize: 14, lineHeight: 20, color: cores.texto },
  link: { color: cores.royal, fontWeight: '700', textDecorationLine: 'underline' },
  erro: { fontSize: 13, color: cores.erro },
  fundoModal: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(4,8,15,0.72)' },
  modalLegal: { maxWidth: 840, padding: 26, borderRadius: 20, backgroundColor: '#121A26', borderWidth: 1, borderColor: 'rgba(65,105,225,0.42)', shadowColor: '#000000', shadowOpacity: 0.28, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 16 },
  cabecalhoModal: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, marginBottom: 18 },
  titulosModal: { flex: 1, gap: 6 },
  marcaModal: { color: cores.cobalto, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  tituloModal: { color: '#F2F4F7', fontSize: 26, fontWeight: '800' },
  fecharModal: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#202B3A' },
  textoFecharModal: { color: '#F2F4F7', fontSize: 26, lineHeight: 30 },
  conteudoLegal: { flexGrow: 0 },
  secaoLegal: { gap: 7, marginBottom: 18 },
  subtituloLegal: { color: '#F2F4F7', fontSize: 16, fontWeight: '700' },
  paragrafoLegal: { color: '#D5DCE8', fontSize: 14, lineHeight: 22 },
  destaqueLegal: { color: '#F2F4F7', fontWeight: '700' },
});
