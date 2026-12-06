import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Botao from '../../components/Botao';
import Card from '../../components/Card';
import SeloStatus from '../../components/SeloStatus';
import { api, ErroApi } from '../../api/cliente';
import { cores } from '../../theme';

type Membro = {
  id: string;
  usuario: { id: string; nome_completo: string; telefone?: string | null };
  perfil: 'dono' | 'parceiro' | 'recepcao';
  escote_percentual: number | null;
  status: 'ativo' | 'aguardando';
};

type Aviso = { texto: string; erro: boolean } | null;
type HistoricoEscote = { vinculo_id: string; nome: string; percentual_anterior: number | null; percentual_novo: number | null };

const nomesPerfil = { dono: 'Dono', parceiro: 'Parceiro', recepcao: 'Recepção' };

function iniciais(nome: string) {
  const partes = nome.trim().split(' ');
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

function Cabecalho({ membro, status }: { membro: Membro; status: 'ativo' | 'aguardando' }) {
  return (
    <View style={estilos.linha}>
      <View style={[estilos.avatar, Platform.OS === 'web' && estilos.avatarWeb]}>
        <Text style={[estilos.avatarTexto, Platform.OS === 'web' && estilos.avatarTextoWeb]}>{iniciais(membro.usuario.nome_completo)}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={estilos.nome}>{membro.usuario.nome_completo}</Text>
        <Text style={estilos.suave}>{nomesPerfil[membro.perfil]}</Text>
      </View>
      <SeloStatus tipo={status} />
    </View>
  );
}

export default function Equipe() {
  const { refresh } = useLocalSearchParams<{ refresh?: string }>();
  const [equipe, setEquipe] = useState<Membro[]>([]);
  const [pedidos, setPedidos] = useState<Membro[]>([]);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [confirmarRemocao, setConfirmarRemocao] = useState<string | null>(null);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [escoteEditado, setEscoteEditado] = useState('');
  const [salvandoEscote, setSalvandoEscote] = useState(false);
  const [conviteAberto, setConviteAberto] = useState(false);
  const [codigoConvite, setCodigoConvite] = useState('');
  const [historicoEscote, setHistoricoEscote] = useState<HistoricoEscote[]>([]);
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

  function preencher(ativos: Membro[], aguardando: Membro[]) {
    setEquipe(ativos);
    setPedidos(aguardando);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    setAviso(null);
    Promise.all([api.get<Membro[]>('/equipe'), api.get<Membro[]>('/equipe/pedidos')])
      .then(([ativos, aguardando]) => {
        if (!ativo) return;
        preencher(ativos, aguardando);
        setSelecionadoId((atual) => atual && ativos.some((m) => m.id === atual) ? atual : ativos.find((m) => m.perfil === 'parceiro')?.id ?? ativos[0]?.id ?? null);
        void api.get<HistoricoEscote[]>('/equipe/historico-escote').then((historico) => { if (ativo) setHistoricoEscote(historico); }).catch(() => { if (ativo) setHistoricoEscote([]); });
      })
      .catch((e) => { if (ativo) setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }); });
    return () => { ativo = false; };
  }, [refresh]));

  const selecionado = equipe.find((m) => m.id === selecionadoId) ?? null;

  useEffect(() => {
    setEscoteEditado(selecionado?.escote_percentual == null ? '' : String(selecionado.escote_percentual));
  }, [selecionadoId, selecionado?.escote_percentual]);

  async function aprovar(pedido: Membro) {
    try {
      await api.post(`/equipe/pedidos/${pedido.id}/aprovar`);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      setEquipe([...equipe, { ...pedido, status: 'ativo', escote_percentual: pedido.perfil === 'dono' ? 100 : pedido.perfil === 'parceiro' ? 40 : null }]);
      avisar(`${pedido.usuario.nome_completo} entrou na equipe.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function recusar(pedido: Membro) {
    try {
      await api.post(`/equipe/pedidos/${pedido.id}/recusar`);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      avisar(`Pedido de ${pedido.usuario.nome_completo} recusado.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function remover(membro: Membro) {
    if (confirmarRemocao !== membro.id) {
      return setConfirmarRemocao(membro.id);
    }
    setConfirmarRemocao(null);
    try {
      await api.delete(`/equipe/${membro.id}`);
      setEquipe(equipe.filter((m) => m.id !== membro.id));
      avisar(`${membro.usuario.nome_completo} foi removido da equipe.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function salvarEscote() {
    if (!selecionado || selecionado.perfil !== 'parceiro') return;
    const percentual = Number(escoteEditado.replace(',', '.'));
    if (!Number.isFinite(percentual) || percentual < 0 || percentual > 100) {
      return avisar('Informe um escote entre 0% e 100%.', true);
    }
    setSalvandoEscote(true);
    try {
      const atualizado = await api.patch<{ ok: boolean; escote_percentual: number }>(`/equipe/${selecionado.id}/escote`, { percentual });
      setEquipe((atual) => atual.map((m) => m.id === selecionado.id ? { ...m, escote_percentual: atualizado.escote_percentual } : m));
      void api.get<HistoricoEscote[]>('/equipe/historico-escote').then(setHistoricoEscote).catch(() => undefined);
      avisar('Escote atualizado. Os atendimentos anteriores não mudam.');
    } catch (e) {
      mostrarErro(e);
    } finally {
      setSalvandoEscote(false);
    }
  }

  async function abrirConvite() {
    setConviteAberto((aberto) => !aberto);
    if (codigoConvite) return;
    try {
      const barbearia = await api.get<{ codigo: string }>('/barbearia');
      setCodigoConvite(barbearia.codigo);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function copiarConvite() {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) throw new Error('clipboard indisponível');
      await navigator.clipboard.writeText(codigoConvite);
      avisar('Código copiado. Envie para o barbeiro criar o acesso.');
    } catch {
      avisar('Não foi possível copiar automaticamente. Selecione e copie o código.', true);
    }
  }

  if (layoutWeb) {
    return (
      <ScrollView ref={rolagem} style={estilos.telaWeb} contentContainerStyle={estilos.paginaWeb}>
        <View style={estilos.cabecalhoWeb}>
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={estilos.marcaWeb}>EQUIPE  /  GESTÃO</Text>
            <Text style={estilos.tituloWeb}>Equipe</Text>
            <Text style={estilos.subtituloWeb}>O escote é a porcentagem de cada serviço que fica com o barbeiro.</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => { void abrirConvite(); }} style={estilos.botaoNovoWeb}>
            <Text style={estilos.botaoNovoTextoWeb}>+ Novo barbeiro</Text>
          </Pressable>
        </View>

        {aviso ? <Text accessibilityRole="alert" style={[estilos.avisoWeb, aviso.erro ? estilos.avisoWebErro : estilos.avisoWebOk]}>{aviso.texto}</Text> : null}
        {conviteAberto ? (
          <View style={estilos.conviteWeb}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={estilos.tituloConvite}>Convide um barbeiro para a equipe</Text>
              <Text style={estilos.suave}>Envie este código. A pessoa deve escolher “Entrar na equipe” no cadastro.</Text>
              <Text selectable style={estilos.codigoConvite}>{codigoConvite || 'Carregando código…'}</Text>
            </View>
            {codigoConvite ? <Pressable accessibilityRole="button" onPress={() => { void copiarConvite(); }} style={estilos.botaoCopiar}><Text style={estilos.botaoCopiarTexto}>Copiar código</Text></Pressable> : null}
          </View>
        ) : null}

        <View style={estilos.gradeWeb}>
          <View style={estilos.colunaTabelaWeb}>
            <View style={estilos.tabelaWeb}>
              <ScrollView horizontal nestedScrollEnabled>
                <View style={estilos.tabelaLarguraWeb}>
                  <View style={[estilos.linhaTabelaWeb, estilos.cabecalhoTabelaWeb]}>
                    <Text style={[estilos.celulaTabelaWeb, estilos.colunaNome]}>NOME</Text>
                    <Text style={[estilos.celulaTabelaWeb, estilos.colunaTelefone]}>TELEFONE</Text>
                    <Text style={[estilos.celulaTabelaWeb, estilos.colunaEscote]}>ESCOTE</Text>
                    <Text style={[estilos.celulaTabelaWeb, estilos.colunaStatus]}>STATUS</Text>
                    <Text style={[estilos.celulaTabelaWeb, estilos.colunaAcao]}>AÇÃO</Text>
                  </View>
                  {equipe.map((membro) => {
                    const ativo = membro.id === selecionadoId;
                    const selecionar = () => { setSelecionadoId(membro.id); setConfirmarRemocao(null); };
                    return (
                      <View key={membro.id} style={[estilos.linhaTabelaWeb, estilos.itemTabelaWeb, ativo && estilos.itemTabelaSelecionadoWeb]}>
                        <Pressable accessibilityRole="button" accessibilityState={{ selected: ativo }} accessibilityLabel={`Selecionar ${membro.usuario.nome_completo}`} onPress={selecionar} style={estilos.celulasClicaveisWeb}>
                          <View style={[estilos.celulaTabelaWeb, estilos.colunaNome, estilos.nomeTabelaWeb]}><Text style={estilos.nomeLinhaWeb}>{membro.perfil === 'dono' ? 'Você (dono)' : membro.usuario.nome_completo}</Text></View>
                          <Text style={[estilos.celulaTabelaWeb, estilos.colunaTelefone]}>{membro.usuario.telefone || '—'}</Text>
                          <Text style={[estilos.celulaTabelaWeb, estilos.colunaEscote, estilos.dadoTabelaForte]}>{membro.escote_percentual == null ? 'A definir' : `${membro.escote_percentual}%`}</Text>
                          <View style={[estilos.celulaTabelaWeb, estilos.colunaStatus]}><SeloStatus tipo="ativo" /></View>
                        </Pressable>
                        <View style={[estilos.celulaTabelaWeb, estilos.colunaAcao, estilos.acoesTabelaWeb]}>
                          <Pressable accessibilityRole="button" onPress={selecionar}><Text style={estilos.linkTabelaWeb}>Editar</Text></Pressable>
                          {membro.perfil !== 'dono' ? <Pressable accessibilityRole="button" onPress={() => { void remover(membro); }}><Text style={estilos.linkRemoverWeb}>{confirmarRemocao === membro.id ? 'Confirmar' : 'Desativar'}</Text></Pressable> : null}
                        </View>
                      </View>
                    );
                  })}
                  {!equipe.length ? <Text style={estilos.vazioWeb}>Nenhum integrante ativo.</Text> : null}
                </View>
              </ScrollView>
            </View>
          </View>

          <View style={estilos.editorWeb}>
            <Text style={estilos.tituloEditorWeb}>{selecionado ? 'Editar barbeiro' : 'Equipe'}</Text>
            {selecionado ? (
              <>
                <Text style={estilos.rotuloEditorWeb}>Nome</Text>
                <View style={estilos.campoLeituraWeb}><Text style={estilos.textoCampoWeb}>{selecionado.perfil === 'dono' ? 'Você (dono)' : selecionado.usuario.nome_completo}</Text></View>
                <Text style={estilos.rotuloEditorWeb}>Telefone</Text>
                <View style={estilos.campoLeituraWeb}><Text style={estilos.textoCampoWeb}>{selecionado.usuario.telefone || 'Não informado'}</Text></View>
                <Text style={estilos.rotuloEditorWeb}>Escote (%)</Text>
                {selecionado.perfil === 'parceiro' ? <TextInput accessibilityLabel="Escote do barbeiro em porcentagem" keyboardType="decimal-pad" value={escoteEditado} onChangeText={setEscoteEditado} style={estilos.inputEscoteWeb} /> : <View style={estilos.campoLeituraWeb}><Text style={estilos.textoCampoWeb}>{selecionado.escote_percentual ?? 'A definir'}</Text></View>}
                <Text style={estilos.ajudaEditorWeb}>O novo percentual vale somente para atendimentos registrados daqui para frente.</Text>
                <View style={estilos.acoesEditorWeb}>
                  {selecionado.perfil !== 'dono' ? <Pressable accessibilityRole="button" onPress={() => { void remover(selecionado); }} style={estilos.botaoDesativarWeb}><Text style={estilos.botaoDesativarTextoWeb}>{confirmarRemocao === selecionado.id ? 'Confirmar' : 'Desativar'}</Text></Pressable> : null}
                  {selecionado.perfil === 'parceiro' ? <Pressable accessibilityRole="button" disabled={salvandoEscote} onPress={() => { void salvarEscote(); }} style={estilos.botaoSalvarWeb}><Text style={estilos.botaoSalvarTextoWeb}>{salvandoEscote ? 'Salvando…' : 'Salvar'}</Text></Pressable> : null}
                </View>
              </>
            ) : <Text style={estilos.suave}>Selecione um integrante para ver os dados.</Text>}
          </View>
        </View>

        <View style={estilos.historicoWeb}>
          <Text style={estilos.tituloEditorWeb}>Histórico de alterações de escote</Text>
          {historicoEscote.length ? historicoEscote.slice(-5).reverse().map((item, index) => <View key={`${item.vinculo_id}-${index}`} style={estilos.linhaHistoricoWeb}><Text style={estilos.textoHistoricoWeb}>{item.nome}: {item.percentual_anterior ?? '—'}% para {item.percentual_novo ?? '—'}%</Text><Text style={estilos.suave}>Alteração registrada</Text></View>) : <Text style={estilos.suave}>Nenhuma alteração registrada ainda.</Text>}
        </View>

        {pedidos.length ? (
          <View style={estilos.pedidosWeb}>
            <Text style={estilos.secaoWeb}>Pedidos de entrada ({pedidos.length})</Text>
            {pedidos.map((pedido) => <Card key={pedido.id}><Cabecalho membro={pedido} status="aguardando" /><Text style={estilos.suave}>Escote definido na aprovação para este perfil.</Text><View style={estilos.linha}><View style={{ flex: 1 }}><Botao titulo="Recusar" variante="perigo" onPress={() => { void recusar(pedido); }} /></View><View style={{ flex: 1 }}><Botao titulo="Aprovar" onPress={() => { void aprovar(pedido); }} /></View></View></Card>)}
          </View>
        ) : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView ref={rolagem} style={{ backgroundColor: cores.fundo }} contentContainerStyle={{ padding: 20, gap: 16 }}>
      {aviso ? (
        <View style={[estilos.aviso, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}>
          <Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '500' }}>{aviso.texto}</Text>
        </View>
      ) : null}

      <Text style={estilos.secao}>Pedidos de entrada ({pedidos.length})</Text>
      {pedidos.length === 0 ? (
        <Card>
          <Text style={estilos.suave}>Nenhum pedido aguardando.</Text>
        </Card>
      ) : null}
      {pedidos.map((p) => (
        <Card key={p.id}>
          <Cabecalho membro={p} status="aguardando" />
          {p.perfil === 'parceiro' ? (
            <Text style={estilos.suave}>Escote definido automaticamente: 40% para o barbeiro.</Text>
          ) : null}
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao titulo="Recusar" variante="perigo" onPress={() => recusar(p)} />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Aprovar" onPress={() => aprovar(p)} />
            </View>
          </View>
        </Card>
      ))}

      <Text style={estilos.secao}>Equipe ({equipe.length})</Text>
      {equipe.map((m) => (
        <Card key={m.id}>
          <Cabecalho membro={m} status="ativo" />
          {m.perfil === 'parceiro' ? (
            <Text style={estilos.suave}>Fica com 40% · Barbearia 60%</Text>
          ) : m.perfil === 'dono' ? (
            <Text style={estilos.suave}>Quando atende como barbeiro, fica com 100% do valor.</Text>
          ) : null}
          <View style={estilos.linha}>
            {m.perfil !== 'dono' ? (
              <View style={{ flex: 1 }}>
                <Botao
                  titulo={confirmarRemocao === m.id ? 'Confirmar' : 'Remover'}
                  variante="perigo"
                  onPress={() => remover(m)}
                />
              </View>
            ) : null}
          </View>
          {confirmarRemocao === m.id ? (
            <Text style={{ color: cores.erro, fontSize: 13 }}>
              Toque em Confirmar para remover {m.usuario.nome_completo} da equipe.
            </Text>
          ) : null}
        </Card>
      ))}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  telaWeb: { flex: 1, backgroundColor: cores.fundo },
  paginaWeb: { width: '100%', maxWidth: 1160, alignSelf: 'center', padding: 28, paddingBottom: 56, gap: 18 },
  cabecalhoWeb: { flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 2 },
  marcaWeb: { color: cores.acento, fontSize: 11, fontWeight: '800', letterSpacing: 1.7 },
  tituloWeb: { color: cores.marinho, fontSize: 32, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.2 },
  subtituloWeb: { color: cores.textoSuave, fontSize: 14 },
  botaoNovoWeb: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 12, backgroundColor: cores.acento },
  botaoNovoTextoWeb: { color: cores.branco, fontWeight: '700', fontSize: 14 },
  avisoWeb: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, overflow: 'hidden' },
  avisoWebOk: { backgroundColor: cores.okFundo, color: cores.ok },
  avisoWebErro: { backgroundColor: cores.erroFundo, color: cores.erro },
  conviteWeb: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#D7E2F1', backgroundColor: '#F4F7FC' },
  tituloConvite: { color: cores.marinho, fontSize: 15, fontWeight: '700' },
  codigoConvite: { color: cores.acento, fontSize: 18, fontWeight: '800', letterSpacing: 1.3, marginTop: 4 },
  botaoCopiar: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10, backgroundColor: cores.branco, borderWidth: 1, borderColor: cores.borda },
  botaoCopiarTexto: { color: cores.marinho, fontSize: 13, fontWeight: '700' },
  gradeWeb: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 18 },
  colunaTabelaWeb: { flex: 1, minWidth: 500 },
  tabelaWeb: { overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: '#D7DEE8', backgroundColor: cores.branco },
  tabelaLarguraWeb: { minWidth: 680, flex: 1 },
  linhaTabelaWeb: { flexDirection: 'row', alignItems: 'center' },
  celulasClicaveisWeb: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  cabecalhoTabelaWeb: { minHeight: 42, backgroundColor: '#F7F9FC', borderBottomWidth: 1, borderBottomColor: '#DDE3EC' },
  itemTabelaWeb: { minHeight: 62, borderBottomWidth: 1, borderBottomColor: '#E7EBF1', paddingVertical: 7 },
  itemTabelaSelecionadoWeb: { backgroundColor: '#E7EDF8' },
  celulaTabelaWeb: { color: cores.textoSuave, fontSize: 13, paddingHorizontal: 12 },
  colunaNome: { width: '32%' },
  colunaTelefone: { width: '29%' },
  colunaEscote: { width: '17%' },
  colunaStatus: { width: '22%' },
  colunaAcao: { width: '25%' },
  nomeTabelaWeb: { flexDirection: 'row', alignItems: 'center' },
  nomeLinhaWeb: { color: cores.texto, fontSize: 14, fontWeight: '600' },
  dadoTabelaForte: { color: cores.marinho, fontWeight: '700' },
  acoesTabelaWeb: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  linkTabelaWeb: { color: '#29466D', fontSize: 13, textDecorationLine: 'underline' },
  linkRemoverWeb: { color: cores.erro, fontSize: 13, textDecorationLine: 'underline' },
  vazioWeb: { color: cores.textoSuave, padding: 18, fontSize: 14 },
  editorWeb: { width: 320, maxWidth: '100%', padding: 18, gap: 9, borderRadius: 16, borderWidth: 1, borderColor: '#D7DEE8', backgroundColor: cores.branco },
  tituloEditorWeb: { color: cores.marinho, fontSize: 18, fontWeight: '700', marginBottom: 2 },
  rotuloEditorWeb: { color: cores.textoSuave, fontSize: 13, fontWeight: '600', marginTop: 2 },
  campoLeituraWeb: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#D1D9E4', borderRadius: 9, backgroundColor: '#FBFCFE' },
  textoCampoWeb: { color: cores.texto, fontSize: 14 },
  inputEscoteWeb: { height: 44, paddingHorizontal: 12, borderWidth: 1.5, borderColor: cores.marinho, borderRadius: 9, backgroundColor: cores.branco, color: cores.texto, fontSize: 15 },
  ajudaEditorWeb: { color: cores.textoSuave, fontSize: 12, lineHeight: 17 },
  acoesEditorWeb: { flexDirection: 'row', gap: 9, marginTop: 7 },
  botaoDesativarWeb: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: cores.branco, borderWidth: 1, borderColor: cores.borda },
  botaoDesativarTextoWeb: { color: cores.marinho, fontWeight: '600', fontSize: 13 },
  botaoSalvarWeb: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: cores.acento },
  botaoSalvarTextoWeb: { color: cores.branco, fontWeight: '700', fontSize: 13 },
  historicoWeb: { width: '100%', maxWidth: 760, padding: 18, gap: 9, borderRadius: 16, borderWidth: 1, borderColor: '#D7DEE8', backgroundColor: cores.branco },
  linhaHistoricoWeb: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 5, borderTopWidth: 1, borderTopColor: '#E7EBF1' },
  textoHistoricoWeb: { color: cores.texto, fontSize: 13, fontWeight: '500' },
  pedidosWeb: { gap: 12 },
  secaoWeb: { color: cores.marinho, fontSize: 18, fontWeight: '700' },
  secao: { fontSize: 20, fontWeight: '700', color: cores.marinho, marginTop: 4 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: cores.marinho,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarWeb: { backgroundColor: '#F1F5FA', borderWidth: 1, borderColor: '#DCE5EF' },
  avatarTexto: { color: cores.acento, fontWeight: '700', fontSize: 16 },
  avatarTextoWeb: { color: cores.info },
  nome: { fontSize: 17, fontWeight: '600', color: cores.texto },
  suave: { fontSize: 14, color: cores.textoSuave },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
