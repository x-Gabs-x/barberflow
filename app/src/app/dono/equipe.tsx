import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import SeloStatus from '../../components/SeloStatus';
import { api, ErroApi } from '../../api/cliente';
import { AlteracaoEscote, equipeApi, ESCOTE_PADRAO, Membro, SenhaRedefinida } from '../../api/equipe';
import { cores } from '../../theme';
import { mascararCodigoEquipe } from '../../utils/formatacao';

type Aviso = { texto: string; erro: boolean } | null;
type HistoricoEscote = {
  id: string;
  vinculo_id: string;
  nome: string;
  percentual_anterior: number | null;
  percentual_novo: number | null;
  alterado_em: string | null;
  alterado_por: { id: string; nome_completo: string | null } | null;
};

const nomesPerfil = { dono: 'Dono', parceiro: 'Parceiro', recepcao: 'Recepção' };

function iniciais(nome: string) {
  const partes = nome.trim().split(' ');
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

// Escote: número inteiro de 0 a 100 (vírgula ou ponto não são aceitos).
function lerEscote(texto: string) {
  const limpo = texto.trim().replace('%', '');
  const n = Number(limpo);
  return limpo !== '' && Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

function dataHora(iso: string | null) {
  if (!iso) return 'data não informada';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'data não informada';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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

function Historico({ itens }: { itens: AlteracaoEscote[] | 'carregando' }) {
  if (itens === 'carregando') return <Text style={estilos.suave}>Carregando histórico…</Text>;
  if (!itens.length) return <Text style={estilos.suave}>Nenhuma alteração registrada.</Text>;
  return (
    <View style={estilos.historico}>
      {itens.map((h) => (
        <View key={h.id} style={estilos.itemHistorico}>
          <Text style={estilos.textoHistorico}>
            {h.percentual_anterior === null
              ? `Entrou com ${h.percentual_novo}%`
              : `${h.percentual_anterior}% → ${h.percentual_novo}%`}
          </Text>
          <Text style={estilos.detalheHistorico}>
            {dataHora(h.alterado_em)}
            {h.alterado_por?.nome_completo ? ` · por ${h.alterado_por.nome_completo}` : ''}
          </Text>
        </View>
      ))}
    </View>
  );
}

// Senha temporária gerada pelo dono: mostrada uma vez só, nos dois layouts (celular e computador).
function CartaoSenhaTemporaria({ senha, onFechar }: { senha: SenhaRedefinida; onFechar: () => void }) {
  return (
    <Card style={estilos.cartaoSenha}>
      <Text style={estilos.nome}>Senha temporária de {senha.usuario.nome_completo}</Text>
      <Text selectable style={estilos.senha}>{senha.senha_temporaria}</Text>
      <Text style={estilos.suave}>
        Passe esta senha pessoalmente. Ela vale até {dataHora(senha.expira_em)} e, no primeiro
        acesso, a pessoa vai precisar criar uma senha nova. Ela não aparece de novo depois que você fechar.
      </Text>
      {senha.demonstracao ? (
        <Text style={estilos.suave}>Modo de demonstração: nenhuma senha foi alterada de verdade.</Text>
      ) : null}
      <Botao titulo="Já anotei, fechar" variante="secundario" onPress={onFechar} />
    </Card>
  );
}

export default function Equipe() {
  const { refresh } = useLocalSearchParams<{ refresh?: string }>();
  const [equipe, setEquipe] = useState<Membro[]>([]);
  const [pedidos, setPedidos] = useState<Membro[]>([]);
  const [escotes, setEscotes] = useState<Record<string, string>>({});
  const [historicos, setHistoricos] = useState<Record<string, AlteracaoEscote[] | 'carregando'>>({});
  const [aviso, setAviso] = useState<Aviso>(null);
  const [confirmarRemocao, setConfirmarRemocao] = useState<string | null>(null);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [escoteEditado, setEscoteEditado] = useState('');
  const [salvandoEscote, setSalvandoEscote] = useState(false);
  const [conviteAberto, setConviteAberto] = useState(false);
  const [codigoConvite, setCodigoConvite] = useState('');
  const [codigoConviteVisivel, setCodigoConviteVisivel] = useState(false);
  const [historicoEscote, setHistoricoEscote] = useState<HistoricoEscote[]>([]);
  const [confirmarSenha, setConfirmarSenha] = useState<string | null>(null);
  const [senhaGerada, setSenhaGerada] = useState<SenhaRedefinida | null>(null);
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
    const valores: Record<string, string> = {};
    [...ativos, ...aguardando].forEach((m) => {
      const escote = m.escote_percentual ?? ESCOTE_PADRAO[m.perfil];
      valores[m.id] = escote === null ? '' : String(escote);
    });
    setEscotes(valores);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    setAviso(null);
    Promise.all([api.get<Membro[]>('/equipe'), api.get<Membro[]>('/equipe/pedidos')])
      .then(([ativos, aguardando]) => {
        if (!ativo) return;
        preencher(ativos, aguardando);
        setSelecionadoId((atual) => atual && ativos.some((m) => m.id === atual) ? atual : ativos.find((m) => m.perfil === 'parceiro')?.id ?? ativos[0]?.id ?? null);
        void api.get<HistoricoEscote[]>('/equipe/historico-escote').then((historico) => { if (ativo) setHistoricoEscote(historico); }).catch((e) => { if (ativo) mostrarErro(e); });
      })
      .catch((e) => { if (ativo) setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }); });
    return () => { ativo = false; };
  }, [refresh]));

  const selecionado = equipe.find((m) => m.id === selecionadoId) ?? null;

  useEffect(() => {
    setEscoteEditado(selecionado?.escote_percentual == null ? '' : String(selecionado.escote_percentual));
  }, [selecionadoId, selecionado?.escote_percentual]);

  async function carregarHistorico(membroId: string) {
    setHistoricos((h) => ({ ...h, [membroId]: 'carregando' }));
    try {
      const itens = await equipeApi.historicoEscote(membroId);
      setHistoricos((h) => ({ ...h, [membroId]: itens }));
    } catch (e) {
      setHistoricos((h) => {
        const { [membroId]: _, ...resto } = h;
        return resto;
      });
      mostrarErro(e);
    }
  }

  function alternarHistorico(membroId: string) {
    if (historicos[membroId]) {
      const { [membroId]: _, ...resto } = historicos;
      return setHistoricos(resto);
    }
    void carregarHistorico(membroId);
  }

  async function aprovar(pedido: Membro) {
    let escote: number | undefined;
    if (pedido.perfil !== 'recepcao') {
      const lido = lerEscote(escotes[pedido.id] ?? '');
      if (lido === null) return avisar('O escote deve ser um número inteiro de 0 a 100.', true);
      escote = lido;
    }
    try {
      const r = await equipeApi.aprovar(pedido.id, escote);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      setEquipe([...equipe, { ...pedido, status: 'ativo', escote_percentual: r.escote_percentual }]);
      avisar(`${pedido.usuario.nome_completo} entrou na equipe.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function recusar(pedido: Membro) {
    try {
      await equipeApi.recusar(pedido.id);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      avisar(`Pedido de ${pedido.usuario.nome_completo} recusado.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function salvarEscote(membro: Membro, texto = escotes[membro.id] ?? '') {
    const percentual = lerEscote(texto);
    if (percentual === null) return avisar('O escote deve ser um número inteiro de 0 a 100.', true);
    setSalvandoEscote(true);
    try {
      const r = await equipeApi.alterarEscote(membro.id, percentual);
      if (!r.alterado) return avisar(`O escote de ${membro.usuario.nome_completo} já é ${percentual}%.`);
      setEquipe(equipe.map((m) => (m.id === membro.id ? { ...m, escote_percentual: percentual } : m)));
      setEscotes((atuais) => ({ ...atuais, [membro.id]: String(percentual) }));
      if (historicos[membro.id]) void carregarHistorico(membro.id);
      avisar(`Escote de ${membro.usuario.nome_completo}: ${r.percentual_anterior ?? '-'}% → ${percentual}%. Vale para os próximos atendimentos.`);
    } catch (e) {
      mostrarErro(e);
    } finally {
      setSalvandoEscote(false);
    }
  }

  async function redefinirSenha(membro: Membro) {
    if (confirmarSenha !== membro.id) return setConfirmarSenha(membro.id);
    setConfirmarSenha(null);
    try {
      setSenhaGerada(await equipeApi.redefinirSenha(membro.id));
      setAviso(null);
      rolagem.current?.scrollTo({ y: 0, animated: true });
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
      await equipeApi.remover(membro.id);
      setEquipe(equipe.filter((m) => m.id !== membro.id));
      avisar(`${membro.usuario.nome_completo} foi removido da equipe.`);
    } catch (e) {
      mostrarErro(e);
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
            <Text style={estilos.marcaWeb}>Gestão da equipe</Text>
            <Text style={estilos.tituloWeb}>Equipe</Text>
            <Text style={estilos.subtituloWeb}>O escote é a porcentagem de cada serviço que fica com o barbeiro.</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => { void abrirConvite(); }} style={estilos.botaoNovoWeb}>
            <Text style={estilos.botaoNovoTextoWeb}>+ Novo barbeiro</Text>
          </Pressable>
        </View>

        {aviso ? <Text accessibilityRole="alert" style={[estilos.avisoWeb, aviso.erro ? estilos.avisoWebErro : estilos.avisoWebOk]}>{aviso.texto}</Text> : null}
        {senhaGerada ? <CartaoSenhaTemporaria senha={senhaGerada} onFechar={() => setSenhaGerada(null)} /> : null}
        {conviteAberto ? (
          <View style={estilos.conviteWeb}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={estilos.tituloConvite}>Convide um barbeiro para a equipe</Text>
              <Text style={estilos.suave}>Envie este código. A pessoa deve escolher “Entrar na equipe” no cadastro.</Text>
              <View style={estilos.linhaCodigoConvite}>
                <Text selectable style={estilos.codigoConvite}>{codigoConvite ? codigoConviteVisivel ? codigoConvite : mascararCodigoEquipe(codigoConvite) : 'Carregando código…'}</Text>
                {codigoConvite ? <Pressable accessibilityRole="button" accessibilityLabel={codigoConviteVisivel ? 'Ocultar código da equipe' : 'Mostrar código da equipe'} onPress={() => setCodigoConviteVisivel((visivel) => !visivel)} style={estilos.botaoOlhoConvite}>
                  <SymbolView name={codigoConviteVisivel ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' } : { ios: 'eye', android: 'visibility', web: 'visibility' }} size={20} tintColor={cores.acento} aria-hidden />
                </Pressable> : null}
              </View>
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
                {selecionado.perfil !== 'recepcao' ? <TextInput accessibilityLabel={`Escote de ${selecionado.perfil === 'dono' ? 'quem atende como dono' : 'quem atende como parceiro'} em porcentagem`} keyboardType="decimal-pad" value={escoteEditado} onChangeText={setEscoteEditado} style={estilos.inputEscoteWeb} /> : <View style={estilos.campoLeituraWeb}><Text style={estilos.textoCampoWeb}>Não recebe escote</Text></View>}
                <Text style={estilos.ajudaEditorWeb}>O novo percentual vale somente para atendimentos registrados daqui para frente.</Text>
                <View style={estilos.acoesEditorWeb}>
                  {selecionado.perfil !== 'dono' ? <Pressable accessibilityRole="button" onPress={() => { void remover(selecionado); }} style={estilos.botaoDesativarWeb}><Text style={estilos.botaoDesativarTextoWeb}>{confirmarRemocao === selecionado.id ? 'Confirmar' : 'Desativar'}</Text></Pressable> : null}
                  {selecionado.perfil !== 'recepcao' ? <Pressable accessibilityRole="button" disabled={salvandoEscote} onPress={() => { void salvarEscote(selecionado, escoteEditado); }} style={estilos.botaoSalvarWeb}><Text style={estilos.botaoSalvarTextoWeb}>{salvandoEscote ? 'Salvando…' : 'Salvar'}</Text></Pressable> : null}
                </View>
                {selecionado.perfil !== 'dono' ? (
                  <>
                    <Pressable accessibilityRole="button" onPress={() => { void redefinirSenha(selecionado); }} style={[estilos.botaoDesativarWeb, estilos.botaoSenhaWeb]}>
                      <Text style={estilos.botaoDesativarTextoWeb}>{confirmarSenha === selecionado.id ? 'Confirmar nova senha temporária' : 'Redefinir senha'}</Text>
                    </Pressable>
                    {confirmarSenha === selecionado.id ? (
                      <Text style={estilos.ajudaEditorWeb}>
                        Toque de novo para gerar uma senha temporária para {selecionado.usuario.nome_completo}. A senha atual deixa de funcionar.
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : <Text style={estilos.suave}>Selecione um integrante para ver os dados.</Text>}
          </View>
        </View>

        <View style={estilos.historicoWeb}>
          <Text style={estilos.tituloEditorWeb}>Histórico de alterações de escote</Text>
          {historicoEscote.length ? historicoEscote.slice(0, 5).map((item) => <View key={item.id} style={estilos.linhaHistoricoWeb}><Text style={estilos.textoHistoricoWeb}>{item.nome}: {item.percentual_anterior ?? '—'}% para {item.percentual_novo ?? '—'}%</Text><Text style={estilos.suave}>{item.alterado_em ? new Date(item.alterado_em).toLocaleString('pt-BR') : 'Data não disponível'}{item.alterado_por?.nome_completo ? ` · por ${item.alterado_por.nome_completo}` : ''}</Text></View>) : <Text style={estilos.suave}>Nenhuma alteração registrada ainda.</Text>}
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

      {senhaGerada ? <CartaoSenhaTemporaria senha={senhaGerada} onFechar={() => setSenhaGerada(null)} /> : null}

      <Text style={estilos.secao}>Pedidos de entrada ({pedidos.length})</Text>
      {pedidos.length === 0 ? (
        <Card>
          <Text style={estilos.suave}>Nenhum pedido aguardando.</Text>
        </Card>
      ) : null}
      {pedidos.map((p) => (
        <Card key={p.id}>
          <Cabecalho membro={p} status="aguardando" />
          {p.perfil !== 'recepcao' ? (
            <Campo
              rotulo={`Escote (%) · padrão ${ESCOTE_PADRAO[p.perfil]}%`}
              valor={escotes[p.id] ?? ''}
              onChangeText={(t) => setEscotes({ ...escotes, [p.id]: t })}
              keyboardType="numeric"
              placeholder={String(ESCOTE_PADRAO[p.perfil])}
            />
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
          {m.perfil !== 'recepcao' && m.escote_percentual !== null ? (
            <Text style={estilos.suave}>
              Fica com {m.escote_percentual}% · Barbearia {100 - m.escote_percentual}%
            </Text>
          ) : null}
          {m.perfil !== 'recepcao' ? (
            <>
              <Campo
                rotulo="Escote (%)"
                valor={escotes[m.id] ?? ''}
                onChangeText={(t) => setEscotes({ ...escotes, [m.id]: t })}
                keyboardType="numeric"
              />
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <Botao
                    titulo={historicos[m.id] ? 'Ocultar histórico' : 'Ver histórico'}
                    variante="secundario"
                    onPress={() => alternarHistorico(m.id)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Salvar escote" desabilitado={salvandoEscote} onPress={() => salvarEscote(m)} />
                </View>
              </View>
              {historicos[m.id] ? <Historico itens={historicos[m.id]} /> : null}
            </>
          ) : null}
          {m.perfil !== 'dono' ? (
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Botao
                  titulo={confirmarSenha === m.id ? 'Confirmar' : 'Redefinir senha'}
                  variante="secundario"
                  onPress={() => redefinirSenha(m)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Botao
                  titulo={confirmarRemocao === m.id ? 'Confirmar remoção' : 'Remover'}
                  variante="perigo"
                  onPress={() => remover(m)}
                />
              </View>
            </View>
          ) : null}
          {confirmarSenha === m.id ? (
            <Text style={estilos.suave}>
              Toque em Confirmar para gerar uma senha temporária para {m.usuario.nome_completo}. A senha atual deixa de funcionar.
            </Text>
          ) : null}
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
  marcaWeb: { color: cores.acento, fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  tituloWeb: { color: cores.marinho, fontSize: 32, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.2 },
  subtituloWeb: { color: cores.textoSuave, fontSize: 14 },
  botaoNovoWeb: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 12, backgroundColor: cores.acento },
  botaoNovoTextoWeb: { color: cores.branco, fontWeight: '700', fontSize: 14 },
  avisoWeb: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, overflow: 'hidden' },
  avisoWebOk: { backgroundColor: cores.okFundo, color: cores.ok },
  avisoWebErro: { backgroundColor: cores.erroFundo, color: cores.erro },
  conviteWeb: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#D7E2F1', backgroundColor: '#F4F7FC' },
  tituloConvite: { color: cores.marinho, fontSize: 15, fontWeight: '700' },
  linhaCodigoConvite: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  codigoConvite: { flex: 1, color: cores.acento, fontSize: 18, fontWeight: '800', letterSpacing: 1.3, marginTop: 4 },
  botaoOlhoConvite: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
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
  botaoSenhaWeb: { flex: 0, marginTop: 9 },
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
  historico: { gap: 8, borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 10 },
  itemHistorico: { gap: 2 },
  textoHistorico: { fontSize: 15, fontWeight: '600', color: cores.texto },
  detalheHistorico: { fontSize: 13, color: cores.textoSuave },
  cartaoSenha: { borderColor: cores.cobalto, borderWidth: 1 },
  senha: { fontSize: 28, fontWeight: '700', letterSpacing: 2, color: cores.marinho },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
