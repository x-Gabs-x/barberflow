import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import { ErroApi, errosPorCampo } from '../../api/cliente';
import { fechamentoApi, ResumoFechamento } from '../../api/fechamento';
import { Atendimento, dataLocal, diaPorExtenso, dinheiro, horaLocal, mensagemErro, mudarDia, statusNome } from '../../api/parte3';
import { validacaoApi } from '../../api/validacao';
import PagamentoEditor from '../../components/PagamentoEditor';
import { linhasDoAtendimento, montarPagamentosRecebidos, LinhaPagamento } from '../../api/pagamentos-detalhados';
import { detalhesPagamento } from '../../api/pagamentos-detalhados';
import { cores, raio } from '../../theme';

const pagamentos = [
  { campo: 'dinheiro', nome: 'Dinheiro' },
  { campo: 'pix', nome: 'Pix' },
  { campo: 'credito', nome: 'Cartão de crédito' },
  { campo: 'debito', nome: 'Cartão de débito' },
  { campo: 'cartao_sem_tipo', nome: 'Cartão (sem tipo)' },
] as const;

export default function Tela() {
  const { width, height } = useWindowDimensions();
  const layoutWeb = Platform.OS === 'web' && width >= 900;
  const alturaLista = Math.min(520, height * 0.55);
  const [dia, setDia] = useState(dataLocal());
  const [resumo, setResumo] = useState<ResumoFechamento | null>(null);
  const [atendimentos, setAtendimentos] = useState<Atendimento[]>([]);
  const [atendimentoAberto, setAtendimentoAberto] = useState<string | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [observacoesEdicao, setObservacoesEdicao] = useState('');
  const [pagamentosEdicao, setPagamentosEdicao] = useState<LinhaPagamento[]>([]);
  const [justificativa, setJustificativa] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [executando, setExecutando] = useState(false);
  const [validandoId, setValidandoId] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState('');
  const [errosCampo, setErrosCampo] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState('');

  useFocusEffect(useCallback(() => {
    let ativo = true;
    setCarregando(true);
    setErro('');
    Promise.all([fechamentoApi.resumo(dia), fechamentoApi.atendimentos(dia)])
      .then(([dados, lista]) => {
        if (!ativo) return;
        setResumo(dados);
        setAtendimentos(lista);
      })
      .catch((e: unknown) => { if (ativo) setErro(mensagemErro(e)); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [dia, versao]));

  async function confirmar() {
    if (executando) return;
    setExecutando(true);
    setErro('');
    setErrosCampo({});
    setAviso('');
    try {
      await fechamentoApi.confirmar(dia);
      setAviso('Fechamento confirmado. Os atendimentos validados foram registrados nos totais do dia.');
      setVersao((atual) => atual + 1);
    } catch (e) {
      setErro(mensagemErro(e));
      if (e instanceof ErroApi) setErrosCampo(errosPorCampo(e));
    } finally {
      setExecutando(false);
    }
  }

  async function devolver() {
    if (executando) return;
    const motivo = justificativa.trim();
    if (!motivo) {
      setErrosCampo({ justificativa: 'Informe a justificativa da devolução.' });
      return;
    }
    if (motivo.length > 300) {
      setErrosCampo({ justificativa: 'A justificativa deve ter até 300 caracteres.' });
      return;
    }
    setExecutando(true);
    setErro('');
    setErrosCampo({});
    setAviso('');
    try {
      await fechamentoApi.devolver(dia, motivo);
      setJustificativa('');
      setAviso('Dia devolvido à recepção para conferência.');
      setVersao((atual) => atual + 1);
    } catch (e) {
      setErro(mensagemErro(e));
      if (e instanceof ErroApi) setErrosCampo(errosPorCampo(e));
    } finally {
      setExecutando(false);
    }
  }

  function iniciarEdicao(atendimento: Atendimento) {
    setEditandoId(atendimento.id);
    setObservacoesEdicao(atendimento.observacoes || '');
    setPagamentosEdicao(linhasDoAtendimento(atendimento));
  }

  async function salvarCorrecao(atendimento: Atendimento) {
    if (executando) return;
    setExecutando(true); setErro(''); setAviso('');
    try {
      const pagamentosMudaram = JSON.stringify(pagamentosEdicao) !== JSON.stringify(linhasDoAtendimento(atendimento));
      const atualizado = await validacaoApi.corrigir(atendimento.id, {
        observacoes: observacoesEdicao,
        ...(pagamentosMudaram ? { pagamentos: montarPagamentosRecebidos(pagamentosEdicao, atendimento.valor_total) } : {}),
      });
      setAtendimentos((lista) => lista.map((item) => item.id === atualizado.id ? atualizado : item));
      setEditandoId(null); setAtendimentoAberto(atendimento.id);
      setAviso(pagamentosMudaram
        ? 'Correção salva. O dono pode validar diretamente após anexar um novo comprovante, pois o pagamento mudou.'
        : 'Correção salva. O dono pode validar o atendimento diretamente, sem uma nova validação da recepção.');
      setVersao((atual) => atual + 1);
    } catch (e) {
      setErro(mensagemErro(e));
      if (e instanceof ErroApi) setErrosCampo(errosPorCampo(e));
    } finally { setExecutando(false); }
  }

  async function validarAtendimento(atendimento: Atendimento) {
    if (validandoId) return;
    if (!atendimento.revisao) {
      setErro('Atualize os dados do atendimento antes de validar.');
      return;
    }
    if (!atendimento.comprovante_anexado) {
      setErro('Anexe o comprovante antes de validar este atendimento.');
      return;
    }
    setValidandoId(atendimento.id);
    setErro('');
    setAviso('');
    try {
      await validacaoApi.validar(atendimento.id, atendimento.revisao);
      setAviso(`Atendimento de ${atendimento.cliente?.nome_completo || 'cliente'} validado e incluído no fechamento.`);
      setAtendimentoAberto(null);
      setVersao((atual) => atual + 1);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setValidandoId(null);
    }
  }

  return (
    <ScrollView style={estilos.tela} contentContainerStyle={estilos.pagina} keyboardShouldPersistTaps="handled">
      <View style={estilos.cabecalho}>
        <Text style={estilos.marca}>BARBERFLOW  /  GESTÃO</Text>
        <Text style={estilos.titulo}>Fechamento do dia</Text>
        <Text style={estilos.suave}>Confira os atendimentos e comprovantes do dia. O total é calculado pela soma dos atendimentos validados.</Text>
      </View>
      {erro ? <Text style={estilos.erro} accessibilityRole="alert">{erro}</Text> : null}
      {aviso ? <Text style={estilos.aviso}>{aviso}</Text> : null}
      <Card>
        <View style={estilos.linha}>
          <Pressable accessibilityRole="button" accessibilityLabel="Dia anterior" style={estilos.seta} onPress={() => { setAtendimentoAberto(null); setDia((atual) => mudarDia(atual, -1)); }}>
            <Text style={estilos.setaTexto}>‹</Text>
          </Pressable>
          <View style={estilos.dia}>
            <Text style={estilos.data}>{diaPorExtenso(dia)}</Text>
            <View style={estilos.acoesDia}>
              <Pressable onPress={() => { setAtendimentoAberto(null); setDia(dataLocal()); }}><Text style={estilos.link}>Ir para hoje</Text></Pressable>
              <Pressable accessibilityRole="button" onPress={() => setVersao((atual) => atual + 1)}><Text style={estilos.link}>Atualizar ↻</Text></Pressable>
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Próximo dia" style={estilos.seta} onPress={() => { setAtendimentoAberto(null); setDia((atual) => mudarDia(atual, 1)); }}>
            <Text style={estilos.setaTexto}>›</Text>
          </Pressable>
        </View>
      </Card>

      {carregando ? <ActivityIndicator color={cores.cobalto} /> : null}
      {!carregando && resumo ? (
        <>
          {resumo.demonstracao ? <Text style={estilos.aviso}>Modo de teste: os dados não são persistidos no banco.</Text> : null}
          <Card>
            <Text style={estilos.secao}>Resultado financeiro do dia</Text>
            <View style={estilos.metricasFinanceiras}>
              <View style={estilos.metricaFinanceira}>
                <Text style={estilos.rotuloFinanceiro}>TOTAL DO DIA</Text>
                <Text style={estilos.valorFinanceiro}>{dinheiro(resumo.total)}</Text>
                <Text style={estilos.suave}>Atendimentos validados</Text>
              </View>
              <View style={estilos.metricaFinanceira}>
                <Text style={estilos.rotuloFinanceiro}>REPASSE AOS BARBEIROS</Text>
                <Text style={estilos.valorFinanceiro}>{dinheiro(resumo.por_barbeiro.reduce((total, barbeiro) => total + barbeiro.valor_barbeiro, 0))}</Text>
                <Text style={estilos.suave}>Total destinado à equipe</Text>
              </View>
              <View style={estilos.metricaFinanceira}>
                <Text style={estilos.rotuloFinanceiro}>PARTE DA BARBEARIA</Text>
                <Text style={estilos.valorFinanceiro}>{dinheiro(resumo.total_barbearia)}</Text>
                <Text style={estilos.suave}>Antes das despesas operacionais</Text>
              </View>
              <View style={estilos.metricaFinanceira}>
                <Text style={estilos.rotuloFinanceiro}>ATENDIMENTOS</Text>
                <Text style={estilos.valorFinanceiro}>{resumo.quantidade_atendimentos}</Text>
                <Text style={estilos.suave}>Validados no dia</Text>
              </View>
            </View>
          </Card>
          <Card>
            <View style={estilos.linha}>
              <Text style={estilos.secao}>Situação</Text>
              <Text style={[estilos.estado, resumo.status === 'confirmado' ? estilos.confirmado : estilos.aberto]}>
                {resumo.status === 'confirmado' ? 'Confirmado' : 'Aberto'}
              </Text>
            </View>
            <Text style={estilos.suave}>{resumo.quantidade_atendimentos} atendimento(s) validados pela recepção ou pelo dono.</Text>
          </Card>

          <View style={[estilos.quadroFechamento, layoutWeb && estilos.quadroFechamentoWeb]}>
            <Card style={estilos.painelBarbearia}>
              <Text style={estilos.secao}>Barbearia</Text>
              <Text style={estilos.suave}>Composição total do dia</Text>
              <View style={estilos.divisor} />
              <View style={estilos.linha}><Text style={estilos.suave}>Serviços</Text><Text style={estilos.valor}>{dinheiro(resumo.total_servicos)}</Text></View>
              <View style={estilos.linha}><Text style={estilos.suave}>Produtos</Text><Text style={estilos.valor}>{dinheiro(resumo.total_produtos)}</Text></View>
              <View style={estilos.destaqueBarbearia}>
                <Text style={estilos.suave}>Parte da barbearia</Text>
                <Text style={estilos.valorFinanceiro}>{dinheiro(resumo.total_barbearia)}</Text>
              </View>
            </Card>
            <Card style={estilos.painelBarbeiros}>
              <Text style={estilos.secao}>Distribuição por barbeiro</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View style={estilos.tabelaBarbeiros}>
                  <View style={[estilos.linhaTabela, estilos.cabecalhoTabela]}>
                    <Text style={[estilos.celulaNome, estilos.textoCabecalhoTabela]}>BARBEIRO</Text>
                    <Text style={estilos.textoCabecalhoTabela}>SERVIÇOS</Text>
                    <Text style={estilos.textoCabecalhoTabela}>PRODUTOS</Text>
                    <Text style={estilos.textoCabecalhoTabela}>REPASSE</Text>
                    <Text style={estilos.textoCabecalhoTabela}>BARBEARIA</Text>
                  </View>
                  {resumo.por_barbeiro.map((barbeiro) => (
                    <View key={barbeiro.barbeiro_id} style={estilos.linhaTabela}>
                      <Text style={[estilos.celulaNome, estilos.textoTabela]} numberOfLines={1}>{barbeiro.nome_completo}</Text>
                      <Text style={estilos.textoTabela}>{dinheiro(barbeiro.valor_servicos)}</Text>
                      <Text style={estilos.textoTabela}>{dinheiro(barbeiro.valor_produtos)}</Text>
                      <Text style={[estilos.textoTabela, estilos.valor]}>{dinheiro(barbeiro.valor_barbeiro)}</Text>
                      <Text style={[estilos.textoTabela, estilos.valor]}>{dinheiro(barbeiro.valor_barbearia)}</Text>
                    </View>
                  ))}
                  {!resumo.por_barbeiro.length ? <Text style={estilos.suave}>Nenhum atendimento validado para este dia.</Text> : null}
                </View>
              </ScrollView>
            </Card>
          </View>

          <View style={[estilos.quadroFechamento, layoutWeb && estilos.quadroFechamentoWeb]}>
            <Card style={estilos.painelCaixa}>
              <Text style={estilos.secao}>Fluxo de caixa · dinheiro</Text>
              <View style={estilos.linha}><Text style={estilos.suave}>Recebido</Text><Text style={estilos.valor}>{dinheiro(resumo.caixa.dinheiro_recebido)}</Text></View>
              <View style={estilos.linha}><Text style={estilos.suave}>Troco dado</Text><Text style={estilos.valor}>{dinheiro(resumo.caixa.troco)}</Text></View>
              <View style={estilos.divisor} />
              <View style={estilos.linha}><Text style={estilos.nome}>Saldo em dinheiro</Text><Text style={estilos.valorFinanceiro}>{dinheiro(resumo.caixa.saldo_dinheiro)}</Text></View>
            </Card>
            <Card style={estilos.painelPagamentos}>
              <Text style={estilos.secao}>Por forma de pagamento</Text>
              {pagamentos.map((pagamento) => (
                <View key={pagamento.campo} style={estilos.linha}>
                  <Text style={estilos.suave}>{pagamento.nome}</Text>
                  <Text style={estilos.valor}>{dinheiro(resumo.por_forma_pagamento[pagamento.campo] ?? (pagamento.campo==='cartao_sem_tipo'?resumo.por_forma_pagamento.cartao:0))}</Text>
                </View>
              ))}
            </Card>
          </View>

          <Card>
            <View style={estilos.linha}>
              <Text style={estilos.secao}>Atendimentos do dia ({atendimentos.length})</Text>
            </View>
            <Text style={estilos.suave}>Toque em um atendimento para ver os serviços, valores e conferir o comprovante. Só entram no total os atendimentos validados.</Text>
            {atendimentos.length === 0 ? (
              <Text style={estilos.suave}>Nenhum atendimento registrado para este dia.</Text>
            ) : (
              <ScrollView
                key={dia}
                style={[estilos.listaAtendimentos, { maxHeight: alturaLista }]}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {atendimentos.map((atendimento) => {
                  const aberto = atendimentoAberto === atendimento.id;
                  return (
                    <View key={atendimento.id} style={estilos.atendimento}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${aberto ? 'Fechar' : 'Ver'} atendimento de ${atendimento.cliente?.nome_completo || 'cliente não informado'}`}
                        onPress={() => setAtendimentoAberto(aberto ? null : atendimento.id)}
                        style={estilos.linha}
                      >
                        <View style={{ flex: 1, gap: 5 }}>
                          <Text style={estilos.nome}>{atendimento.cliente?.nome_completo || 'Cliente não informado'}</Text>
                          <Text style={estilos.suave}>{atendimento.barbeiro.nome_completo} · {horaLocal(atendimento.inicio)}{atendimento.fim ? `–${horaLocal(atendimento.fim)}` : ''}</Text>
                          <Text style={[estilos.estado, atendimento.status === 'rejeitado' ? estilos.rejeitado : atendimento.status === 'validado_recepcao' || atendimento.status === 'validado_dono' ? estilos.confirmado : estilos.aberto]}>{statusNome(atendimento.status)}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                          <Text style={estilos.valor}>{dinheiro(atendimento.valor_total)}</Text>
                          <Text style={atendimento.comprovante_anexado ? estilos.comprovanteOk : estilos.comprovanteFalta}>{atendimento.comprovante_anexado ? 'Comprovante anexado' : 'Sem comprovante'}</Text>
                        </View>
                      </Pressable>
                      {aberto ? (
                        <View style={estilos.detalhesAtendimento}>
                          <Text style={estilos.nome}>Especificação do atendimento</Text>
                          <Text style={estilos.suave}>Barbeiro: {atendimento.barbeiro.nome_completo}</Text>
                          <Text style={estilos.suave}>Cliente: {atendimento.cliente?.nome_completo || 'Não informado'}{atendimento.cliente?.cpf ? ` · CPF ${atendimento.cliente.cpf}` : ''}</Text>
                          {atendimento.servicos.map((servico, indice) => (
                            <View key={`${servico.id}-${indice}`} style={estilos.linha}>
                              <Text style={estilos.texto}>{servico.nome}</Text>
                              <Text style={estilos.texto}>{dinheiro(servico.preco)}</Text>
                            </View>
                          ))}
                          <View style={estilos.linha}><Text style={estilos.nome}>Total</Text><Text style={estilos.valor}>{dinheiro(atendimento.valor_total)}</Text></View>
                          <Text style={estilos.suave}>Pagamento:</Text>{detalhesPagamento(atendimento).map((p,i)=><Text key={i} style={estilos.suave}>{p}</Text>)}
                          <Text style={estilos.suave}>Observações: {atendimento.observacoes || 'Nenhuma'}</Text>
                          <Text style={estilos.suave}>Repasse: barbeiro {atendimento.escote_percentual ?? 0}% ({dinheiro(atendimento.valor_barbeiro)}) · barbearia {100 - (atendimento.escote_percentual ?? 0)}% ({dinheiro(atendimento.valor_barbearia)})</Text>
                          <Text style={estilos.nome}>Conferência do comprovante</Text>
                          {atendimento.comprovante_url ? (
                            <Pressable onPress={() => Linking.openURL(atendimento.comprovante_url!)} accessibilityRole="link">
                              <Text style={estilos.link}>Abrir comprovante para conferir ↗</Text>
                            </Pressable>
                          ) : <Text style={estilos.comprovanteFalta}>Nenhum comprovante foi anexado.</Text>}
                          {editandoId === atendimento.id ? (
                            <View style={estilos.edicaoDono}>
                              <Text style={estilos.nome}>Corrigir conferência</Text>
                              <Text style={estilos.suave}>Depois de salvar, o dono pode validar o atendimento diretamente. Se alterar o pagamento, será necessário anexar um novo comprovante.</Text>
                              <Campo rotulo="Observa??es" valor={observacoesEdicao} onChangeText={setObservacoesEdicao} placeholder="Observa??es do atendimento" />
                              <Text style={estilos.nome}>Formas de pagamento</Text>
                              <PagamentoEditor linhas={pagamentosEdicao} onChange={setPagamentosEdicao} total={atendimento.valor_total} desabilitado={executando} />
                              <Botao titulo={executando ? 'Salvando...' : 'Salvar correção'} desabilitado={executando} onPress={() => { void salvarCorrecao(atendimento); }} />
                              <Botao titulo="Cancelar edição" variante="secundario" desabilitado={executando} onPress={() => setEditandoId(null)} />
                            </View>
                          ) : null}
                          {atendimento.status === 'registrado' ? (
                            <Botao
                              titulo={validandoId === atendimento.id ? 'Validando…' : 'Validar atendimento'}
                              desabilitado={Boolean(validandoId) || !atendimento.comprovante_anexado}
                              onPress={() => { void validarAtendimento(atendimento); }}
                            />
                          ) : null}
                          {resumo.status === 'aberto' && editandoId !== atendimento.id && ['registrado', 'validado_recepcao', 'validado_dono'].includes(atendimento.status) ? (
                            <Botao titulo="Corrigir atendimento" variante="secundario" onPress={() => iniciarEdicao(atendimento)} />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </Card>

          {resumo.status === 'aberto' ? (
            <Card>
              <Text style={estilos.secao}>Confirmar fechamento</Text>
              <Text style={estilos.suave}>A confirmação atualiza os atendimentos e o fechamento em uma única operação.</Text>
              <Botao titulo={executando ? 'Confirmando...' : 'Confirmar dia'} desabilitado={executando || carregando} onPress={confirmar} />
            </Card>
          ) : null}
          {atendimentos.some((a) => a.status === 'validado_recepcao' || a.status === 'validado_dono') ? (
            <Card>
              <Text style={estilos.secao}>Devolver para nova conferência</Text>
              <Text style={estilos.suave}>Os atendimentos validados deste dia voltarão como pendentes para a recepção. A justificativa ? obrigatória.</Text>
              <Campo rotulo="Justificativa" valor={justificativa} onChangeText={(valor) => { setJustificativa(valor); setErrosCampo((atuais) => ({ ...atuais, justificativa: '' })); }} placeholder="Explique o motivo da devolução" erro={errosCampo.justificativa} />
              <Text style={estilos.contador}>{justificativa.length}/300</Text>
              <Botao variante="perigo" titulo={executando ? 'Devolvendo...' : 'Devolver para a recepção'} desabilitado={executando || carregando || justificativa.length > 300} onPress={devolver} />
            </Card>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.fundo },
  pagina: { width: '100%', maxWidth: 1240, alignSelf: 'center', padding: 20, paddingBottom: 64, gap: 16 },
  cabecalho: { gap: 8, paddingVertical: 8 },
  marca: { color: cores.cobalto, letterSpacing: 2, fontSize: 11, fontWeight: '800' },
  titulo: { fontSize: 28, fontWeight: '800', color: cores.marinho, fontFamily: Platform.OS === 'web' ? 'Roboto Condensed' : undefined, textTransform: Platform.OS === 'web' ? 'uppercase' : undefined, letterSpacing: Platform.OS === 'web' ? 0.25 : undefined },
  suave: { color: cores.textoSuave, fontSize: 13, lineHeight: 19 },
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  dia: { flex: 1, alignItems: 'center', gap: 7 },
  acoesDia: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  seta: { borderRadius: raio.campo, backgroundColor: cores.fundo, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  setaTexto: { color: cores.marinho, fontSize: 29 },
  data: { fontSize: 18, color: cores.marinho, fontWeight: '700', textAlign: 'center' },
  link: { color: cores.cobalto, fontSize: 13, fontWeight: '700' },
  secao: { color: cores.marinho, fontSize: 18, fontWeight: '700' },
  rotulo: { color: cores.textoSuave, fontSize: 13, fontWeight: '600', marginTop: 16 },
  metricasFinanceiras: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricaFinanceira: { flex: 1, minWidth: 180, backgroundColor: cores.fundo, borderRadius: raio.campo, padding: 14, gap: 6 },
  rotuloFinanceiro: { color: cores.textoSuave, fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  valorFinanceiro: { color: cores.marinho, fontSize: 26, fontWeight: '800' },
  valor: { color: cores.marinho, fontSize: 15, fontWeight: '700' },
  nome: { color: cores.marinho, fontSize: 16, fontWeight: '700' },
  texto: { color: cores.marinho, fontSize: 14 },
  quadroFechamento: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 },
  quadroFechamentoWeb: { flexWrap: 'nowrap' },
  painelBarbearia: { flex: 0.85, minWidth: 230 },
  painelBarbeiros: { flex: 2.5, minWidth: 340 },
  painelCaixa: { flex: 1.2, minWidth: 270 },
  painelPagamentos: { flex: 1, minWidth: 250 },
  divisor: { height: 1, backgroundColor: cores.borda, marginVertical: 4 },
  destaqueBarbearia: { backgroundColor: '#EDF3FF', borderRadius: raio.campo, padding: 13, gap: 5, marginTop: 8 },
  tabelaBarbeiros: { minWidth: 700 },
  linhaTabela: { flexDirection: 'row', alignItems: 'center', minHeight: 46, borderBottomWidth: 1, borderBottomColor: cores.borda },
  cabecalhoTabela: { minHeight: 38, borderBottomWidth: 1, borderBottomColor: cores.borda },
  celulaNome: { width: 170, paddingRight: 12 },
  textoCabecalhoTabela: { width: 132, color: cores.textoSuave, fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  textoTabela: { width: 132, color: cores.marinho, fontSize: 13 },
  item: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 14, marginTop: 14, gap: 8 },
  estado: { fontSize: 12, fontWeight: '700', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, overflow: 'hidden' },
  aberto: { backgroundColor: cores.avisoFundo, color: cores.aviso },
  confirmado: { backgroundColor: cores.okFundo, color: cores.ok },
  rejeitado: { backgroundColor: cores.erroFundo, color: cores.erro },
  listaAtendimentos: { flexGrow: 0 },
  atendimento: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 14, marginTop: 14, gap: 12 },
  edicaoDono: { gap: 12, padding: 14, backgroundColor: cores.fundo, borderRadius: raio.campo },
  detalhesAtendimento: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 14, gap: 10 },
  comprovanteOk: { color: cores.ok, fontSize: 12, fontWeight: '700' },
  comprovanteFalta: { color: cores.erro, fontSize: 12, fontWeight: '700' },
  contador: { textAlign: 'right', color: cores.textoSuave, fontSize: 12 },
  erro: { color: cores.erro, backgroundColor: cores.erroFundo, padding: 12, borderRadius: raio.campo },
  aviso: { color: cores.ok, backgroundColor: cores.okFundo, padding: 12, borderRadius: raio.campo },
});
