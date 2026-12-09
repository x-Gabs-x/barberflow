import { ComponentRef, useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import SeloStatus from '../../components/SeloStatus';
import { api, ErroApi } from '../../api/cliente';
import { cores } from '../../theme';

type Servico = { id: string; nome: string; preco: number; ativo: boolean };

type Aviso = { texto: string; erro: boolean } | null;

function lerPreco(texto: string) {
  const n = Number(texto.replace(',', '.'));
  return texto !== '' && !isNaN(n) && n > 0 ? n : null;
}

function mostrarPreco(preco: number) {
  return preco.toFixed(2).replace('.', ',');
}

export default function Servicos() {
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [precos, setPrecos] = useState<Record<string, string>>({});
  const [novoNome, setNovoNome] = useState('');
  const [novoPreco, setNovoPreco] = useState('');
  const [aviso, setAviso] = useState<Aviso>(null);
  const [filtro, setFiltro] = useState<'todos' | 'ativos' | 'inativos'>('todos');
  const [busca, setBusca] = useState('');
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

  function preencher(lista: Servico[]) {
    setServicos(lista);
    const valores: Record<string, string> = {};
    lista.forEach((s) => (valores[s.id] = mostrarPreco(s.preco)));
    setPrecos(valores);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    api.get<Servico[]>('/servicos').then((lista) => { if (ativo) preencher(lista); })
      .catch((e) => { if (ativo) setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }); });
    return () => { ativo = false; };
  }, []));

  async function salvarPreco(servico: Servico) {
    const preco = lerPreco(precos[servico.id]);
    if (preco === null) return avisar('Informe um preço válido.', true);
    try {
      await api.patch(`/servicos/${servico.id}`, { preco });
      setServicos(servicos.map((s) => (s.id === servico.id ? { ...s, preco } : s)));
      avisar(`Preço de ${servico.nome} salvo.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function alternarAtivo(servico: Servico) {
    try {
      await api.patch(`/servicos/${servico.id}`, { ativo: !servico.ativo });
      setServicos(servicos.map((s) => (s.id === servico.id ? { ...s, ativo: !s.ativo } : s)));
      avisar(`${servico.nome} ${servico.ativo ? 'desativado' : 'ativado'}.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function adicionar() {
    const preco = lerPreco(novoPreco);
    if (!novoNome.trim() || preco === null) return avisar('Preencha o nome e um preço válido.', true);
    try {
      const criado = await api.post<Servico>('/servicos', { nome: novoNome.trim(), preco });
      setServicos([...servicos, criado]);
      setPrecos({ ...precos, [criado.id]: mostrarPreco(criado.preco) });
      setNovoNome('');
      setNovoPreco('');
      avisar(`${criado.nome} adicionado.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  const listaFiltrada = servicos.filter((s) => {
    const correspondeStatus = filtro === 'todos' || (filtro === 'ativos' ? s.ativo : !s.ativo);
    return correspondeStatus && s.nome.toLocaleLowerCase('pt-BR').includes(busca.trim().toLocaleLowerCase('pt-BR'));
  });

  if (layoutWeb) return (
    <View style={estilos.telaWeb}>
      <View style={estilos.paginaWeb}>
      <View style={estilos.cabecalhoWeb}>
        <View style={{ gap: 4 }}>
          <Text style={estilos.marcaWeb}>Catálogo de serviços</Text>
          <Text style={estilos.tituloWeb}>Serviços</Text>
          <Text style={estilos.subtituloWeb}>Organize os serviços e mantenha os preços atualizados.</Text>
        </View>
        <View style={estilos.resumoWeb}>
          <Text style={estilos.resumoNumeroWeb}>{servicos.filter((s) => s.ativo).length}</Text>
          <Text style={estilos.resumoLegendaWeb}>serviços ativos</Text>
        </View>
      </View>
      {aviso ? <View style={[estilos.avisoWeb, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}><Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '600' }}>{aviso.texto}</Text></View> : null}
      <View style={estilos.gradeWeb}>
        <View style={estilos.colunaFormularioWeb}>
          <View style={estilos.cartaoWeb}>
            <Text style={estilos.tituloCartaoWeb}>Adicionar serviço</Text>
            <Text style={estilos.descricaoWeb}>Cadastre um novo item no catálogo da barbearia.</Text>
            <Campo rotulo="Nome do serviço" valor={novoNome} onChangeText={setNovoNome} placeholder="Ex.: Sobrancelha" />
            <Campo rotulo="Preço (R$)" valor={novoPreco} onChangeText={setNovoPreco} keyboardType="numeric" placeholder="0,00" />
            <Botao titulo="+ Adicionar serviço" onPress={adicionar} />
          </View>
          <View style={estilos.dicaWeb}><Text style={estilos.dicaTituloWeb}>Dica rápida</Text><Text style={estilos.descricaoWeb}>Serviços desativados deixam de aparecer para novos atendimentos. Os registros anteriores continuam preservados.</Text></View>
        </View>
        <ScrollView ref={rolagem} style={estilos.listaWeb} contentContainerStyle={estilos.listaConteudoWeb}>
          <View style={estilos.controlesWeb}>
            <TextInput value={busca} onChangeText={setBusca} placeholder="Buscar serviço..." placeholderTextColor={cores.textoSuave} style={estilos.buscaWeb} accessibilityLabel="Buscar serviço" />
            <View style={estilos.filtrosWeb}>{(['todos', 'ativos', 'inativos'] as const).map((opcao) => <Pressable key={opcao} accessibilityRole="button" accessibilityState={{ selected: filtro === opcao }} onPress={() => setFiltro(opcao)} style={[estilos.filtroWeb, filtro === opcao && estilos.filtroSelecionadoWeb]}><Text style={[estilos.filtroTextoWeb, filtro === opcao && estilos.filtroTextoSelecionadoWeb]}>{opcao === 'todos' ? `Todos · ${servicos.length}` : opcao === 'ativos' ? `Ativos · ${servicos.filter((s) => s.ativo).length}` : `Inativos · ${servicos.filter((s) => !s.ativo).length}`}</Text></Pressable>)}</View>
          </View>
          {listaFiltrada.length ? listaFiltrada.map((s) => <View key={s.id} style={[estilos.servicoWeb, !s.ativo && estilos.servicoInativoWeb]}>
            <View style={estilos.servicoCabecalhoWeb}><View style={{ flex: 1 }}><Text style={estilos.tituloCartaoWeb}>{s.nome}</Text><Text style={estilos.precoWeb}>R$ {mostrarPreco(s.preco)}</Text></View><SeloStatus tipo={s.ativo ? 'ativo' : 'inativo'} /></View>
            <View style={estilos.edicaoWeb}><View style={{ flex: 1 }}><Campo rotulo="Preço atualizado (R$)" valor={precos[s.id] ?? ''} onChangeText={(t) => setPrecos((atual) => ({ ...atual, [s.id]: t }))} keyboardType="numeric" /></View><Pressable accessibilityRole="button" onPress={() => { void salvarPreco(s); }} style={[estilos.botaoAcaoWeb, estilos.botaoAcaoPrimarioWeb]}><Text style={estilos.botaoAcaoTextoWeb}>Salvar preço</Text></Pressable></View>
            <Pressable accessibilityRole="button" onPress={() => { void alternarAtivo(s); }} style={[estilos.botaoAcaoWeb, estilos.botaoSoltoWeb, s.ativo ? estilos.botaoAcaoPerigoWeb : estilos.botaoAcaoOkWeb]}><Text style={estilos.botaoAcaoTextoWeb}>{s.ativo ? 'Desativar serviço' : 'Reativar serviço'}</Text></Pressable>
          </View>) : <View style={estilos.vazioWeb}><Text style={estilos.tituloCartaoWeb}>Nenhum serviço encontrado</Text><Text style={estilos.descricaoWeb}>Ajuste a busca ou escolha outro filtro.</Text></View>}
        </ScrollView>
      </View>
      </View>
    </View>
  );

  return (
    <ScrollView ref={rolagem} style={{ backgroundColor: cores.fundo }} contentContainerStyle={{ padding: 20, gap: 16 }}>
      {aviso ? (
        <View style={[estilos.aviso, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}>
          <Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '500' }}>{aviso.texto}</Text>
        </View>
      ) : null}

      <Card>
        <Text style={estilos.titulo}>Novo serviço</Text>
        <Campo rotulo="Nome" valor={novoNome} onChangeText={setNovoNome} placeholder="Ex.: Sobrancelha" />
        <Campo rotulo="Preço (R$)" valor={novoPreco} onChangeText={setNovoPreco} keyboardType="numeric" placeholder="0,00" />
        <Botao titulo="Adicionar serviço" onPress={adicionar} />
      </Card>

      <Text style={estilos.secao}>Serviços ({servicos.length})</Text>
      {servicos.map((s) => (
        <Card key={s.id} style={s.ativo ? undefined : { opacity: 0.6 }}>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Text style={estilos.titulo}>{s.nome}</Text>
              <Text style={estilos.preco}>R$ {mostrarPreco(s.preco)}</Text>
            </View>
            <SeloStatus tipo={s.ativo ? 'ativo' : 'inativo'} />
          </View>
          <Campo
            rotulo="Novo preço (R$)"
            valor={precos[s.id] ?? ''}
            onChangeText={(t) => setPrecos({ ...precos, [s.id]: t })}
            keyboardType="numeric"
          />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={s.ativo ? 'Desativar' : 'Ativar'}
                variante={s.ativo ? 'perigo' : 'secundario'}
                onPress={() => alternarAtivo(s)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Salvar preço" variante="secundario" onPress={() => salvarPreco(s)} />
            </View>
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  telaWeb: { flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: cores.fundo },
  paginaWeb: { flex: 1, minHeight: 0, width: '100%', maxWidth: 1420, alignSelf: 'center', paddingHorizontal: 36, paddingVertical: 30, gap: 22 },
  cabecalhoWeb: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18 },
  marcaWeb: { color: cores.cobalto, fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  tituloWeb: { color: cores.marinho, fontSize: 32, lineHeight: 38, fontWeight: '800' },
  subtituloWeb: { color: cores.textoSuave, fontSize: 15 },
  resumoWeb: { minWidth: 150, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14, backgroundColor: cores.acentoFundo, alignItems: 'center' },
  resumoNumeroWeb: { color: cores.cobalto, fontSize: 24, fontWeight: '800' },
  resumoLegendaWeb: { color: cores.textoSuave, fontSize: 12, fontWeight: '600' },
  gradeWeb: { flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch', gap: 20 },
  colunaFormularioWeb: { width: 310, gap: 14 },
  listaWeb: { flex: 1, minWidth: 420, minHeight: 0 },
  listaConteudoWeb: { gap: 12, paddingBottom: 8 },
  cartaoWeb: { backgroundColor: cores.branco, borderColor: cores.borda, borderWidth: 1, borderRadius: 16, padding: 20, gap: 14 },
  tituloCartaoWeb: { color: cores.marinho, fontSize: 17, fontWeight: '700' },
  descricaoWeb: { color: cores.textoSuave, fontSize: 13, lineHeight: 19 },
  dicaWeb: { padding: 16, borderRadius: 14, backgroundColor: cores.acentoFundo, gap: 6 },
  dicaTituloWeb: { color: cores.cobalto, fontSize: 13, fontWeight: '700' },
  avisoWeb: { padding: 12, borderRadius: 10, backgroundColor: cores.okFundo },
  controlesWeb: { backgroundColor: cores.branco, padding: 12, borderRadius: 14, borderColor: cores.borda, borderWidth: 1, gap: 10 },
  buscaWeb: { height: 42, borderWidth: 1, borderColor: cores.borda, borderRadius: 9, paddingHorizontal: 12, color: cores.texto, backgroundColor: cores.fundo },
  filtrosWeb: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filtroWeb: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: cores.fundo },
  filtroSelecionadoWeb: { backgroundColor: cores.azul },
  filtroTextoWeb: { color: cores.textoSuave, fontSize: 12, fontWeight: '600' },
  filtroTextoSelecionadoWeb: { color: cores.branco },
  servicoWeb: { padding: 16, borderRadius: 14, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.branco, gap: 12 },
  servicoInativoWeb: { opacity: 0.72 },
  servicoCabecalhoWeb: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  precoWeb: { color: cores.cobalto, fontSize: 20, fontWeight: '800', marginTop: 3 },
  edicaoWeb: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  botaoAcaoWeb: { height: 44, borderRadius: 9, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' },
  botaoSoltoWeb: { alignSelf: 'flex-start' },
  botaoAcaoPrimarioWeb: { backgroundColor: cores.cobalto },
  botaoAcaoPerigoWeb: { backgroundColor: cores.erro },
  botaoAcaoOkWeb: { backgroundColor: cores.ok },
  botaoAcaoTextoWeb: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  vazioWeb: { padding: 26, alignItems: 'center', backgroundColor: cores.branco, borderRadius: 14, borderWidth: 1, borderColor: cores.borda, gap: 6 },
  secao: { fontSize: 20, fontWeight: '700', color: cores.marinho, marginTop: 4 },
  titulo: { fontSize: 17, fontWeight: '600', color: cores.texto },
  preco: { fontSize: 22, fontWeight: '700', color: cores.acento, marginTop: 2 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
