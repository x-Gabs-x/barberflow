import { ComponentRef, useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import { api, ErroApi } from '../../api/cliente';
import { cores, raio } from '../../theme';
import { digitos, formatarTelefone, mascararCodigoEquipe } from '../../utils/formatacao';

type Barbearia = {
  id: string;
  nome: string;
  codigo: string;
  data_inicio: string | null;
  criada_em: string;
  telefone: string | null;
  cidade: string | null;
  hora_abertura: string;
  hora_fechamento: string;
};

type Aviso = { texto: string; erro: boolean } | null;

const horaValida = (h: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);

export default function Configuracoes() {
  const [codigo, setCodigo] = useState('');
  const [codigoVisivel, setCodigoVisivel] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cidade, setCidade] = useState('');
  const [abertura, setAbertura] = useState('');
  const [fechamento, setFechamento] = useState('');
  const [aviso, setAviso] = useState<Aviso>(null);
  const { width } = useWindowDimensions();
  const layoutWeb = Platform.OS === 'web' && width >= 900;
  const rolagem = useRef<ComponentRef<typeof ScrollView>>(null);

  function avisar(texto: string, erro = false) {
    setAviso({ texto, erro });
    rolagem.current?.scrollTo({ y: 0, animated: true });
  }

  function mostrarErro(e: unknown) {
    avisar(e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', true);
  }

  function preencher(b: Barbearia) {
    setCodigo(b.codigo);
    setNome(b.nome);
    setTelefone(digitos(b.telefone ?? '').slice(0, 11));
    setCidade(b.cidade ?? '');
    setAbertura(b.hora_abertura);
    setFechamento(b.hora_fechamento);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    api.get<Barbearia>('/barbearia').then((barbearia) => { if (ativo) preencher(barbearia); })
      .catch((e) => { if (ativo) setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }); });
    return () => { ativo = false; };
  }, []));

  async function salvar() {
    if (!nome.trim()) return avisar('O nome da barbearia é obrigatório.', true);
    if (!horaValida(abertura) || !horaValida(fechamento)) return avisar('Use o formato HH:MM nos horários.', true);
    if (abertura >= fechamento) return avisar('A abertura deve ser antes do fechamento.', true);
    try {
      const salva = await api.patch<Barbearia>('/barbearia', {
        nome: nome.trim(),
        telefone: digitos(telefone).slice(0, 11) || null,
        cidade: cidade.trim() || null,
        hora_abertura: abertura,
        hora_fechamento: fechamento,
      });
      preencher(salva);
      avisar('Configurações salvas.');
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function novoCodigo() {
    try {
      const r = await api.post<{ codigo: string }>('/barbearia/novo-id');
      setCodigo(r.codigo);
      avisar('Novo código gerado. O código antigo não serve mais.');
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function copiarCodigo() {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) throw new Error('clipboard indisponível');
      await navigator.clipboard.writeText(codigo);
      avisar('Código copiado. Envie para quem vai entrar na equipe.');
    } catch {
      avisar('Não foi possível copiar automaticamente. Selecione e copie o código.', true);
    }
  }

  if (layoutWeb) return (
    <ScrollView ref={rolagem} style={estilos.telaWeb} contentContainerStyle={estilos.paginaWeb}>
      <View style={estilos.cabecalhoWeb}>
        <View style={{ gap: 4 }}>
          <Text style={estilos.marcaWeb}>Preferências da barbearia</Text>
          <Text style={estilos.tituloWeb}>Configurações</Text>
          <Text style={estilos.subtituloWeb}>Dados, horários e acesso da sua barbearia.</Text>
        </View>
        <View style={estilos.seloPrivacidadeWeb}><Text style={estilos.seloPrivacidadeTextoWeb}>Área do proprietário</Text></View>
      </View>
      {aviso ? <View style={[estilos.avisoWeb, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}><Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '600' }}>{aviso.texto}</Text></View> : null}
      <View style={estilos.gradeWeb}>
        <View style={estilos.dadosWeb}>
          <View style={estilos.cartaoWeb}>
            <View style={estilos.tituloLinhaWeb}><View style={estilos.numeroSecaoWeb}><Text style={estilos.numeroSecaoTextoWeb}>01</Text></View><View style={{ flex: 1, gap: 3 }}><Text style={estilos.tituloCartaoWeb}>Dados da barbearia</Text><Text style={estilos.descricaoWeb}>Informações exibidas para a sua equipe.</Text></View></View>
            <Campo rotulo="Nome da barbearia" valor={nome} onChangeText={setNome} placeholder="Nome da barbearia" />
            <View style={estilos.linhaCamposWeb}>
              <View style={{ flex: 1 }}><Campo rotulo="Telefone (opcional)" valor={formatarTelefone(telefone)} onChangeText={(valor) => setTelefone(digitos(valor).slice(0, 11))} keyboardType="phone-pad" maxLength={15} placeholder="(00) 00000-0000" /></View>
              <View style={{ flex: 1 }}><Campo rotulo="Cidade (opcional)" valor={cidade} onChangeText={setCidade} placeholder="Cidade" /></View>
            </View>
          </View>
          <View style={estilos.cartaoWeb}>
            <View style={estilos.tituloLinhaWeb}><View style={estilos.numeroSecaoWeb}><Text style={estilos.numeroSecaoTextoWeb}>02</Text></View><View style={{ flex: 1, gap: 3 }}><Text style={estilos.tituloCartaoWeb}>Horário de funcionamento</Text><Text style={estilos.descricaoWeb}>A agenda considera este intervalo como horário padrão.</Text></View></View>
            <View style={estilos.linhaCamposWeb}>
              <View style={{ flex: 1 }}><Campo rotulo="Abre às" valor={abertura} onChangeText={setAbertura} placeholder="08:00" /></View>
              <View style={{ flex: 1 }}><Campo rotulo="Fecha às" valor={fechamento} onChangeText={setFechamento} placeholder="19:00" /></View>
            </View>
            <View style={estilos.faixaInfoWeb}><Text style={estilos.faixaInfoTextoWeb}>Use o formato 24 horas. Exemplo: 08:00 às 19:00.</Text></View>
          </View>
          <Pressable accessibilityRole="button" onPress={() => { void salvar(); }} style={({ pressed }) => [estilos.botaoSalvarWeb, pressed && estilos.botaoPressionadoWeb]}><Text style={estilos.botaoSalvarTextoWeb}>Salvar alterações</Text></Pressable>
        </View>
        <View style={estilos.colunaCodigoWeb}>
          <View style={estilos.cartaoCodigoWeb}>
            <View style={estilos.numeroSecaoClaroWeb}><Text style={estilos.numeroSecaoTextoClaroWeb}>03</Text></View>
            <Text style={estilos.tituloCodigoWeb}>Código da equipe</Text>
            <Text style={estilos.descricaoCodigoWeb}>Compartilhe este código para que parceiros e recepção solicitem acesso.</Text>
            <View style={estilos.codigoBoxWeb}>
              <Text selectable style={estilos.codigoWeb}>{codigo ? codigoVisivel ? codigo : mascararCodigoEquipe(codigo) : '—'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={codigoVisivel ? 'Ocultar código da equipe' : 'Mostrar código da equipe'} onPress={() => setCodigoVisivel((visivel) => !visivel)} style={estilos.botaoOlhoWeb}>
                <SymbolView name={codigoVisivel ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' } : { ios: 'eye', android: 'visibility', web: 'visibility' }} size={20} tintColor={cores.branco} aria-hidden />
              </Pressable>
            </View>
            <Pressable accessibilityRole="button" onPress={() => { void copiarCodigo(); }} style={({ pressed }) => [estilos.botaoCopiarWeb, pressed && estilos.botaoCopiarPressionadoWeb]}><Text style={estilos.botaoCopiarTextoWeb}>Copiar código</Text></Pressable>
            <View style={estilos.divisorWeb} />
            <Text style={estilos.descricaoCodigoWeb}>Gerar outro código invalida o atual para novos pedidos. Quem já está na equipe mantém o acesso.</Text>
            <Pressable accessibilityRole="button" onPress={() => { void novoCodigo(); }} style={({ pressed }) => [estilos.botaoNovoCodigoWeb, pressed && estilos.botaoNovoCodigoPressionadoWeb]}><Text style={estilos.botaoNovoCodigoTextoWeb}>Gerar novo código</Text></Pressable>
          </View>
          <View style={estilos.dicaWeb}><Text style={estilos.dicaTituloWeb}>Acesso seguro</Text><Text style={estilos.descricaoWeb}>Apenas o proprietário pode visualizar e renovar o código da equipe.</Text></View>
        </View>
      </View>
    </ScrollView>
  );

  return (
    <ScrollView ref={rolagem} style={{ backgroundColor: cores.fundo }} contentContainerStyle={{ padding: 20, gap: 16 }}>
      {aviso ? (
        <View style={[estilos.aviso, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}>
          <Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '500' }}>{aviso.texto}</Text>
        </View>
      ) : null}

      <View style={estilos.cartaoCodigo}>
        <Text style={{ color: '#B9C2D0', fontSize: 14 }}>Código da barbearia</Text>
        <View style={estilos.codigoLinha}>
          <Text selectable style={estilos.codigo}>{codigo ? codigoVisivel ? codigo : mascararCodigoEquipe(codigo) : '—'}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={codigoVisivel ? 'Ocultar código da equipe' : 'Mostrar código da equipe'} onPress={() => setCodigoVisivel((visivel) => !visivel)} style={estilos.botaoOlho}>
            <SymbolView name={codigoVisivel ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' } : { ios: 'eye', android: 'visibility', web: 'visibility' }} size={20} tintColor="#B9C2D0" aria-hidden />
          </Pressable>
        </View>
        <Text style={{ color: '#B9C2D0', fontSize: 13 }}>Passe este código para a equipe pedir entrada.</Text>
        <Botao titulo="Gerar novo código" variante="secundario" onPress={novoCodigo} />
      </View>

      <Card>
        <Text style={estilos.titulo}>Dados da barbearia</Text>
        <Campo rotulo="Nome" valor={nome} onChangeText={setNome} />
        <Campo rotulo="Telefone" valor={formatarTelefone(telefone)} onChangeText={(valor) => setTelefone(digitos(valor).slice(0, 11))} keyboardType="phone-pad" maxLength={15} placeholder="(83) 90000-0000" />
        <Campo rotulo="Cidade" valor={cidade} onChangeText={setCidade} />
      </Card>

      <Card>
        <Text style={estilos.titulo}>Horário de funcionamento</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Abre às" valor={abertura} onChangeText={setAbertura} placeholder="08:00" />
          </View>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Fecha às" valor={fechamento} onChangeText={setFechamento} placeholder="19:00" />
          </View>
        </View>
      </Card>

      <Botao titulo="Salvar configurações" onPress={salvar} />
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  telaWeb: { flex: 1, backgroundColor: cores.fundo },
  paginaWeb: { width: '100%', maxWidth: 1320, alignSelf: 'center', paddingHorizontal: 36, paddingVertical: 30, gap: 22 },
  cabecalhoWeb: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  marcaWeb: { color: cores.cobalto, fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  tituloWeb: { color: cores.marinho, fontSize: 32, lineHeight: 38, fontWeight: '800' },
  subtituloWeb: { color: cores.textoSuave, fontSize: 15 },
  seloPrivacidadeWeb: { backgroundColor: cores.acentoFundo, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20 },
  seloPrivacidadeTextoWeb: { color: cores.cobalto, fontSize: 12, fontWeight: '700' },
  gradeWeb: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  dadosWeb: { flex: 1, minWidth: 480, gap: 14 },
  colunaCodigoWeb: { width: 310, gap: 14 },
  cartaoWeb: { backgroundColor: cores.branco, borderColor: cores.borda, borderWidth: 1, borderRadius: 16, padding: 20, gap: 16 },
  tituloLinhaWeb: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  numeroSecaoWeb: { width: 36, height: 36, borderRadius: 11, backgroundColor: cores.acentoFundo, alignItems: 'center', justifyContent: 'center' },
  numeroSecaoTextoWeb: { color: cores.cobalto, fontSize: 12, fontWeight: '800' },
  tituloCartaoWeb: { color: cores.marinho, fontSize: 17, fontWeight: '700' },
  descricaoWeb: { color: cores.textoSuave, fontSize: 13, lineHeight: 19 },
  linhaCamposWeb: { flexDirection: 'row', gap: 14 },
  faixaInfoWeb: { backgroundColor: cores.fundo, borderRadius: 9, padding: 11 },
  faixaInfoTextoWeb: { color: cores.textoSuave, fontSize: 12 },
  botaoSalvarWeb: { minHeight: 46, borderRadius: 10, backgroundColor: cores.cobalto, alignItems: 'center', justifyContent: 'center' },
  botaoPressionadoWeb: { backgroundColor: cores.royal, transform: [{ scale: 0.99 }] },
  botaoSalvarTextoWeb: { color: cores.branco, fontSize: 14, fontWeight: '700' },
  cartaoCodigoWeb: { backgroundColor: cores.marinho, borderRadius: 16, padding: 20, gap: 13 },
  numeroSecaoClaroWeb: { width: 36, height: 36, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  numeroSecaoTextoClaroWeb: { color: cores.branco, fontSize: 12, fontWeight: '800' },
  tituloCodigoWeb: { color: cores.branco, fontSize: 20, fontWeight: '700' },
  descricaoCodigoWeb: { color: '#D1D9E6', fontSize: 13, lineHeight: 19 },
  codigoBoxWeb: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  codigoWeb: { flex: 1, color: cores.branco, fontSize: 21, fontWeight: '800', letterSpacing: 1.2, textAlign: 'center' },
  botaoOlhoWeb: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  botaoCopiarWeb: { minHeight: 42, borderRadius: 9, backgroundColor: cores.cobalto, alignItems: 'center', justifyContent: 'center' },
  botaoCopiarPressionadoWeb: { backgroundColor: cores.royal },
  botaoCopiarTextoWeb: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  divisorWeb: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  botaoNovoCodigoWeb: { minHeight: 42, borderRadius: 9, borderWidth: 1, borderColor: '#8290A5', alignItems: 'center', justifyContent: 'center' },
  botaoNovoCodigoPressionadoWeb: { backgroundColor: 'rgba(255,255,255,0.10)' },
  botaoNovoCodigoTextoWeb: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  dicaWeb: { padding: 15, borderRadius: 13, backgroundColor: cores.acentoFundo, gap: 5 },
  dicaTituloWeb: { color: cores.cobalto, fontSize: 13, fontWeight: '700' },
  avisoWeb: { padding: 12, borderRadius: 10, backgroundColor: cores.okFundo },
  titulo: { fontSize: 17, fontWeight: '600', color: cores.marinho },
  cartaoCodigo: { backgroundColor: cores.marinho, borderRadius: raio.card, padding: 20, gap: 8 },
  codigoLinha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  codigo: { flex: 1, color: cores.acento, fontSize: 28, fontWeight: '700', letterSpacing: 2 },
  botaoOlho: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
