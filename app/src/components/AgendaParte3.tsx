import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import Botao from './Botao';
import Card from './Card';
import { cores, raio } from '../theme';
import { escopoRascunho, ErroApi } from '../api/cliente';
import { rascunhos } from '../api/armazenamentoRascunho';
import { corresponde, pertenceAoEscopo } from '../api/rascunho-atendimento';
import { dinheiroConfirmado } from '../api/pagamento-atendimento';
import { AgendaDia, MembroEquipe, Perfil, dataLocal, diaPorExtenso, dinheiro, horaLocal, mensagemErro, mudarDia, parte3Api, statusNome } from '../api/parte3';

type Props = { perfil: Perfil };
const PRAZO_SELECAO_CLIENTE_MS = 5 * 60 * 1000;

export default function AgendaParte3({ perfil }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const { data: dataSolicitada, encerrado } = useLocalSearchParams<{ data?: string; encerrado?: string }>();
  const diaSolicitado = typeof dataSolicitada === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dataSolicitada) &&
    Number.isFinite(Date.parse(dataSolicitada)) && new Date(dataSolicitada).toISOString().slice(0, 10) === dataSolicitada
    ? dataSolicitada : undefined;
  const [dia, setDia] = useState(() => diaSolicitado || dataLocal());
  const [agenda, setAgenda] = useState<AgendaDia | null>(null);
  const [equipe, setEquipe] = useState<MembroEquipe[]>([]);
  const [filtro, setFiltro] = useState('todos');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [rascunhoId, setRascunhoId] = useState<string | null>(null);
  const [rascunhoVerificadoId, setRascunhoVerificadoId] = useState<string | null>(null);
  const [rascunhoClienteId, setRascunhoClienteId] = useState<string | null>(null);
  const [avisoPrazo, setAvisoPrazo] = useState('');
  const [agora, setAgora] = useState(Date.now());
  const [tentativaExpiracao, setTentativaExpiracao] = useState(0);
  const [descartando, setDescartando] = useState(false);
  const descartePendente = useRef(false);
  const expiracaoTentada = useRef<string | null>(null);
  const escopoDoRascunho = useRef<Awaited<ReturnType<typeof escopoRascunho>>>(null);
  const [versao, setVersao] = useState(0);
  const [alturaVisivel, setAlturaVisivel] = useState(0);
  const [alturaTopo, setAlturaTopo] = useState(0);
  const largura = width >= 720;
  const { padding, paddingBottom, gap } = estilos.pagina;
  const alturaLista = Math.max(200, alturaVisivel - alturaTopo - padding - paddingBottom - gap);

  useEffect(() => {
    if (perfil !== 'parceiro' || Platform.OS === 'web') return;
    const intervalo = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(intervalo);
  }, [perfil]);

  useEffect(() => {
    if (diaSolicitado && encerrado) {
      setDia(diaSolicitado);
      setFiltro('todos');
      setVersao((a) => a + 1);
    }
  }, [diaSolicitado, encerrado]);

  useFocusEffect(useCallback(() => {
    let ativo = true;
    setCarregando(true);
    setErro('');
    setRascunhoId(null);
    setRascunhoVerificadoId(null);
    setRascunhoClienteId(null);
    expiracaoTentada.current = null;
    escopoDoRascunho.current = null;
    const agendaP = parte3Api.agenda(dia);
    const equipeP = perfil === 'dono' ? parte3Api.equipe().catch(() => []) : Promise.resolve([]);
    Promise.all([agendaP, equipeP])
      .then(([dados, membros]) => {
        if (!ativo) return;
        setAgenda(dados);
        setEquipe(membros);
        // A agenda é a tela inicial após login. Oferecer recuperação somente
        // quando a identidade e o atendimento forem confirmados pelo servidor.
        void (async () => {
          const a = dados.em_andamento;
          if (!a || a.status !== 'em_andamento') return;
          const escopo = await escopoRascunho();
          if (!escopo || !ativo || !escopo.vigente()) return;
          const r = await rascunhos.ler(escopo);
          if (!ativo || !escopo.vigente()) return;
          if (!r) {
            setRascunhoVerificadoId(a.id);
            return;
          }
          if (a && a.status === 'em_andamento' && corresponde(r, a) && pertenceAoEscopo(escopo, a)) {
            escopoDoRascunho.current = escopo;
            setRascunhoId(a.id);
            setRascunhoClienteId(r.campos.cliente?.id ? a.id : null);
            setRascunhoVerificadoId(a.id);
            return;
          }
          // Uma resposta de encerramento pode ter sido perdida antes do app fechar.
          // Nunca iniciar outra venda a partir de um rascunho antigo.
          try {
            const atual = await parte3Api.atendimento(r.id);
            if (ativo && escopo.vigente() && (atual.status !== 'em_andamento' || !corresponde(r, atual))) await rascunhos.remover(escopo, r);
          } catch (e) {
            if (ativo && escopo.vigente() && e instanceof ErroApi && e.status === 404) await rascunhos.remover(escopo, r);
          }
          if (ativo && escopo.vigente()) setRascunhoVerificadoId(a.id);
        })().catch((e) => { if (ativo) setErro(mensagemErro(e)); });
      })
      .catch((e) => { if (ativo) setErro(mensagemErro(e)); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [dia, perfil, versao]));

  // Não renderiza resultados da data anterior durante a troca de dia.
  const agendaAtual = agenda?.data === dia ? agenda : null;
  const todos = agendaAtual?.atendimentos || [];
  const ultimoEncerrado = !carregando && diaSolicitado === dia && typeof encerrado === 'string'
    ? todos.find((a) => a.id === encerrado && a.status !== 'em_andamento' && a.status !== 'rejeitado') : undefined;
  const trocoEncerrado = ultimoEncerrado ? dinheiroConfirmado(ultimoEncerrado) : null;
  const filtrados = filtro === 'todos' ? todos : todos.filter((a) => a.barbeiro.id === filtro);
  const equipeComAtendimentos = equipe.filter((m) => todos.some((a) => a.barbeiro.id === m.usuario.id));
  const encerrados = filtrados.filter((a) => !['em_andamento', 'rejeitado'].includes(a.status));
  const total = encerrados.reduce((ac, a) => ac + a.valor_total, 0);
  const atendimentoEmAndamentoNaLista = todos.find((a) => a.id === agendaAtual?.em_andamento?.id);
  const emAndamento = atendimentoEmAndamentoNaLista
    ? atendimentoEmAndamentoNaLista.status === 'em_andamento' ? atendimentoEmAndamentoNaLista : null
    : agendaAtual?.em_andamento?.status === 'em_andamento' ? agendaAtual.em_andamento : null;
  const abrir = (id?: string, recuperarRascunho = false) => router.push({
    pathname: perfil === 'dono' ? '/dono/novo' : '/parceiro/novo',
    params: id ? { id, ...(recuperarRascunho ? { restaurar: '1' } : {}) } : {},
  });
  const deveMostrarPrazo = Platform.OS !== 'web' && perfil === 'parceiro' && !!emAndamento &&
    !emAndamento.cliente && rascunhoClienteId !== emAndamento.id;
  const podeExpirarSemCliente = deveMostrarPrazo && rascunhoVerificadoId === emAndamento?.id;
  const limiteSelecaoCliente = emAndamento ? Date.parse(emAndamento.inicio) + PRAZO_SELECAO_CLIENTE_MS : 0;
  const segundosRestantes = deveMostrarPrazo
    ? Math.max(0, Math.ceil((limiteSelecaoCliente - agora) / 1000))
    : null;
  const prazoEsgotado = segundosRestantes === 0;
  const textoContagem = segundosRestantes === null ? '' :
    `${Math.floor(segundosRestantes / 60).toString().padStart(2, '0')}:${(segundosRestantes % 60).toString().padStart(2, '0')}`;

  useEffect(() => {
    if (pathname !== '/parceiro/agenda' || !podeExpirarSemCliente || !prazoEsgotado || !emAndamento || expiracaoTentada.current === emAndamento.id) return;
    const alvo = emAndamento;
    expiracaoTentada.current = alvo.id;
    let ativo = true;
    const expirar = async () => {
      try {
        const escopo = await escopoRascunho();
        if (!ativo) return;
        if (escopo && escopo.vigente() && pertenceAoEscopo(escopo, alvo)) {
          const rascunho = await rascunhos.ler(escopo);
          if (!ativo) return;
          if (rascunho && corresponde(rascunho, alvo) && rascunho.campos.cliente?.id) {
            const atualizado = await parte3Api.salvar(alvo.id, { cliente_id: rascunho.campos.cliente.id });
            if (!ativo) return;
            setAgenda((anterior) => anterior ? {
              ...anterior,
              em_andamento: atualizado,
              atendimentos: anterior.atendimentos.map((a) => a.id === atualizado.id ? atualizado : a),
            } : anterior);
            setRascunhoId(alvo.id);
            setRascunhoClienteId(alvo.id);
            setRascunhoVerificadoId(alvo.id);
            return;
          }
        }

        const resultado = await parte3Api.expirarSemCliente(alvo.id);
        if (!ativo) return;
        if (resultado.excluido) {
          setAgenda((atual) => atual ? {
            ...atual,
            em_andamento: null,
            atendimentos: atual.atendimentos.filter((a) => a.id !== alvo.id),
          } : atual);
          setRascunhoId(null);
          setRascunhoClienteId(null);
          setRascunhoVerificadoId(null);
          setAvisoPrazo('Atendimento removido automaticamente: o prazo terminou sem selecionar um cliente.');
          if (escopo && escopo.vigente()) {
            try { await rascunhos.remover(escopo, alvo); }
            catch { setErro('O atendimento foi removido, mas não foi possível limpar o rascunho local.'); }
          }
          return;
        }

        const atual = await parte3Api.atendimento(alvo.id);
        if (!ativo) return;
        if (atual.status === 'em_andamento' && atual.cliente) {
          setAgenda((anterior) => anterior ? {
            ...anterior,
            em_andamento: atual,
            atendimentos: anterior.atendimentos.map((a) => a.id === atual.id ? atual : a),
          } : anterior);
          setRascunhoClienteId(atual.id);
          setRascunhoVerificadoId(atual.id);
          return;
        }
        if (atual.status !== 'em_andamento') {
          setAgenda((anterior) => anterior ? {
            ...anterior,
            em_andamento: null,
            atendimentos: anterior.atendimentos.filter((a) => a.id !== atual.id),
          } : anterior);
          return;
        }
        expiracaoTentada.current = null;
        setTimeout(() => { if (ativo) setTentativaExpiracao((n) => n + 1); }, 2000);
      } catch (e) {
        if (ativo) setErro(mensagemErro(e));
      }
    };
    void expirar();
    return () => { ativo = false; };
  }, [prazoEsgotado, emAndamento?.id, pathname, podeExpirarSemCliente, rascunhoVerificadoId, router, tentativaExpiracao]);

  function atualizarAgenda() {
    expiracaoTentada.current = null;
    setVersao((atual) => atual + 1);
  }

  async function descartarRascunho() {
    if (!emAndamento || rascunhoId !== emAndamento.id || descartePendente.current) return;
    const alvo = emAndamento;
    descartePendente.current = true; setDescartando(true); setErro('');
    try {
      const escopo = escopoDoRascunho.current;
      if (!escopo || !escopo.vigente() || !pertenceAoEscopo(escopo, alvo)) throw new Error('Sessão alterada. Atualize a agenda.');
      const r = await rascunhos.ler(escopo);
      if (r && corresponde(r, alvo) && escopo.vigente()) await rascunhos.remover(escopo, alvo);
      if (escopo.vigente() && escopoDoRascunho.current === escopo) {
        escopoDoRascunho.current = null;
        setRascunhoId(id => id===alvo.id?null:id);
      }
    } catch (e) { setErro(mensagemErro(e)); }
    finally { descartePendente.current=false; setDescartando(false); }
  }

  return (
    <ScrollView
      style={estilos.fundo}
      contentContainerStyle={estilos.pagina}
      keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => setAlturaVisivel(nativeEvent.layout.height)}
    >
      <View style={estilos.topo} onLayout={({ nativeEvent }) => setAlturaTopo(nativeEvent.layout.height)}>
        <View style={estilos.cabecalho}>
          <View style={{ flex: 1, gap: 5 }}>
        <Text style={estilos.marca}>Agenda da barbearia</Text>
            <Text style={estilos.titulo}>{perfil === 'dono' ? 'Agenda da barbearia' : 'Minha agenda'}</Text>
            <Text style={estilos.subtitulo}>Acompanhe os atendimentos e organize o dia.</Text>
          </View>
        </View>

        {agenda?.demonstracao ? <Text style={estilos.demo}>AMBIENTE DE TESTE · Os atendimentos ficam somente na memória e não são gravados no Supabase.</Text> : null}
        {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text> : null}
        {avisoPrazo ? <View style={estilos.avisoPrazo}>
          <Text accessibilityRole="alert" style={estilos.avisoPrazoTexto}>{avisoPrazo}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar aviso" onPress={() => setAvisoPrazo('')}>
            <Text style={estilos.avisoPrazoFechar}>×</Text>
          </Pressable>
        </View> : null}
        {ultimoEncerrado ? <Card style={{ borderColor: cores.cobalto }}>
          <Text accessibilityRole="alert" style={estilos.nome}>Atendimento encerrado com sucesso.</Text>
          <Text style={estilos.suave}>Total: {dinheiro(ultimoEncerrado.valor_total)}</Text>
          {trocoEncerrado ? <><Text style={estilos.suave}>Valor recebido em dinheiro: {dinheiro(trocoEncerrado.recebido)}</Text><Text style={estilos.metricasNumero}>Troco: {dinheiro(trocoEncerrado.troco)}</Text></> : null}
          <Pressable accessibilityRole="button" onPress={() => abrir(ultimoEncerrado.id)}><Text style={estilos.link}>Ver atendimento →</Text></Pressable>
        </Card> : null}
        <Card>
          <View style={estilos.linha}>
            <Pressable accessibilityRole="button" accessibilityLabel="Dia anterior" style={estilos.mudarDia} onPress={() => setDia(mudarDia(dia, -1))}><Text style={estilos.botaoSeta}>‹</Text></Pressable>
            <View style={{ flex: 1, alignItems: 'center', gap: 3 }}>
              <Text style={estilos.data}>{diaPorExtenso(dia)}</Text>
              <Text style={estilos.suave}>{agenda ? (agenda.hora_abertura && agenda.hora_fechamento ? `${agenda.hora_abertura} – ${agenda.hora_fechamento}` : 'Horário não cadastrado') : 'Carregando horários'}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Próximo dia" style={estilos.mudarDia} onPress={() => setDia(mudarDia(dia, 1))}><Text style={estilos.botaoSeta}>›</Text></Pressable>
          </View>
          <View style={estilos.linhaCentral}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ir para hoje"
              hitSlop={8}
              style={estilos.acaoAgenda}
              onPress={() => { setDia(dataLocal()); atualizarAgenda(); }}
            ><Text style={estilos.link}>Ir para hoje</Text></Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Atualizar agenda"
              hitSlop={8}
              style={estilos.acaoAgenda}
              onPress={atualizarAgenda}
            ><Text style={estilos.link}>Atualizar ↻</Text></Pressable>
          </View>
        </Card>

        {perfil === 'dono' && equipeComAtendimentos.length > 0 ? (
          <View style={estilos.grupo}>
            <Text style={estilos.rotulo}>Filtrar por profissional</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={estilos.filtros}>
              {[{ id: 'todos', nome: 'Todos' }, ...equipeComAtendimentos.filter((m) => m.perfil !== 'recepcao' && m.status === 'ativo').map((m) => ({ id: m.usuario.id, nome: m.usuario.nome_completo }))].map((opcao) => (
                <Pressable key={opcao.id} onPress={() => setFiltro(opcao.id)} style={[estilos.pilula, filtro === opcao.id && estilos.pilulaSelecionada]}>
                  <Text style={[estilos.pilulaTexto, filtro === opcao.id && estilos.pilulaTextoSelecionada]}>{opcao.nome}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={[estilos.resumo, largura && estilos.resumoLargo]}>
          <View style={estilos.metricas}><Text style={estilos.metricasRotulo}>ATENDIMENTOS</Text><Text style={estilos.metricasNumero}>{filtrados.length}</Text></View>
          <View style={estilos.metricas}><Text style={estilos.metricasRotulo}>CORTES ENCERRADOS</Text><Text style={estilos.metricasNumero}>{encerrados.length}</Text></View>
          <View style={estilos.metricas}><Text style={estilos.metricasRotulo}>TOTAL REGISTRADO</Text><Text style={estilos.metricasNumero}>{dinheiro(total)}</Text></View>
        </View>

        {emAndamento && (filtro === 'todos' || filtro === emAndamento.barbeiro.id) ? (
          <Card style={{ borderColor: cores.cobalto, borderWidth: 2 }}>
            <View style={estilos.linha}><Text style={estilos.rotulo}>● EM ANDAMENTO</Text><Text style={estilos.suave}>Iniciado às {horaLocal(emAndamento.inicio)}</Text></View>
            <Text style={estilos.nome}>{emAndamento.cliente?.nome_completo || 'Cliente ainda não selecionado'}</Text>
            {segundosRestantes !== null ? <View accessibilityLiveRegion="polite" style={prazoEsgotado ? estilos.prazoExpirado : estilos.prazoCliente}>
              <Text style={[estilos.prazoRotulo, prazoEsgotado && estilos.prazoExpiradoTexto]}>TEMPO PARA SELECIONAR CLIENTE</Text>
              <Text style={[estilos.prazoContagem, prazoEsgotado && estilos.prazoExpiradoTexto]}>{textoContagem}</Text>
              <Text style={[estilos.prazoDescricao, prazoEsgotado && estilos.prazoExpiradoTexto]}>{prazoEsgotado ? 'Prazo encerrado. Removendo atendimento sem cliente...' : 'Selecione ou cadastre um cliente antes de chegar a zero.'}</Text>
            </View> : null}
            {rascunhoId === emAndamento.id ? <Text style={estilos.suave}>Há um rascunho local com informações ainda não confirmadas.</Text> : null}
            <Botao titulo={rascunhoId === emAndamento.id ? 'Continuar rascunho' : 'Continuar meu atendimento'} onPress={() => abrir(emAndamento.id, rascunhoId === emAndamento.id)} desabilitado={descartando} />
            {rascunhoId === emAndamento.id ? <Botao titulo={descartando?'Descartando…':'Descartar rascunho local'} variante="secundario" onPress={() => void descartarRascunho()} desabilitado={descartando} /> : null}
          </Card>
        ) : null}

        <View style={estilos.linha}>
          <Text style={estilos.secao}>Atendimentos do dia</Text>
          {carregando ? <ActivityIndicator color={cores.cobalto} /> : null}
        </View>
      </View>
      {!carregando && agendaAtual && !filtrados.length ? (
        <Card><Text style={estilos.vazio}>Nenhum atendimento registrado nesta data.</Text><Text style={estilos.suave}>Inicie um atendimento para ele aparecer na agenda.</Text></Card>
      ) : null}
      {filtrados.length > 0 ? (
        <ScrollView
          key={`${dia}:${filtro}`}
          style={[estilos.lista, { maxHeight: alturaLista }]}
          contentContainerStyle={estilos.itensLista}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          {filtrados.map((a) => (
            <Card key={a.id}>
              <View style={estilos.linha}>
                <View style={estilos.horario}><Text style={estilos.horarioTexto}>{horaLocal(a.inicio)}</Text>{dataLocal(new Date(a.inicio)) !== dia ? <Text style={estilos.horarioDetalhe}>{dataLocal(new Date(a.inicio)).split('-').reverse().join('/')}</Text> : null}<Text style={estilos.horarioDetalhe}>{a.fim ? horaLocal(a.fim) : 'em curso'}</Text></View>
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={estilos.nome}>{a.cliente?.nome_completo || 'Cliente não informado'}</Text>
                  {perfil === 'dono' ? <Text style={estilos.suave}>Profissional: {a.barbeiro.nome_completo}</Text> : null}
                  <Text style={estilos.suave}>{a.servicos.length ? a.servicos.map((s) => s.nome).join(' + ') : 'Serviços não selecionados'}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 7 }}><Text style={estilos.valor}>{dinheiro(a.valor_total)}</Text><Text style={estilos.status}>{statusNome(a.status)}</Text></View>
              </View>
              <View style={estilos.rodape}>
                <Text style={estilos.suave}>{a.comprovante_anexado ? '✓ Comprovante anexado' : 'Sem comprovante'}</Text>
                {a.status === 'em_andamento' && (perfil === 'parceiro' || a.id === agendaAtual?.em_andamento?.id) ? (
                  <Pressable onPress={() => abrir(a.id, rascunhoId === a.id)}><Text style={estilos.link}>Continuar →</Text></Pressable>
                ) : a.status !== 'em_andamento' ? (
                  <Pressable accessibilityRole="button" onPress={() => abrir(a.id)}><Text style={estilos.link}>Ver atendimento →</Text></Pressable>
                ) : null}
              </View>
            </Card>
          ))}
        </ScrollView>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: cores.fundo },
  pagina: { width: '100%', maxWidth: 1080, alignSelf: 'center', padding: 20, gap: 18, paddingBottom: 48 },
  topo: { gap: 18 },
  lista: { flexGrow: 0, marginHorizontal: -6 },
  itensLista: { gap: 18, paddingHorizontal: 6, paddingVertical: 4 },
  cabecalho: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, paddingVertical: 8 },
  marca: { color: cores.cobalto, letterSpacing: 0.2, fontSize: 12, fontWeight: '700' },
  titulo: { fontSize: 27, fontWeight: '800', color: cores.marinho },
  subtitulo: { fontSize: 14, color: cores.textoSuave },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'space-between' },
  linhaCentral: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 26 },
  acaoAgenda: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  mudarDia: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: cores.fundo, borderRadius: raio.campo },
  botaoSeta: { color: cores.marinho, fontWeight: '600', fontSize: 28 },
  data: { color: cores.marinho, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  suave: { color: cores.textoSuave, fontSize: 12 },
  link: { color: cores.cobalto, fontWeight: '700', fontSize: 14 },
  grupo: { gap: 8 }, rotulo: { color: cores.marinho, fontWeight: '700', fontSize: 13 },
  filtros: { flexDirection: 'row', gap: 8 },
  pilula: { borderColor: cores.borda, borderWidth: 1, borderRadius: 24, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: cores.branco },
  pilulaSelecionada: { backgroundColor: cores.marinho, borderColor: cores.marinho },
  pilulaTexto: { color: cores.textoSuave, fontSize: 13 }, pilulaTextoSelecionada: { color: cores.branco, fontWeight: '700' },
  resumo: { gap: 12 }, resumoLargo: { flexDirection: 'row' },
  metricas: { flex: 1, minWidth: 140, backgroundColor: cores.branco, borderWidth: 1, borderColor: cores.borda, borderRadius: raio.card, padding: 18, gap: 8 },
  metricasRotulo: { color: cores.textoSuave, fontSize: 11, letterSpacing: 1, fontWeight: '700' },
  metricasNumero: { color: cores.marinho, fontSize: 22, fontWeight: '800' },
  secao: { color: cores.marinho, fontSize: 20, fontWeight: '700' },
  vazio: { color: cores.marinho, fontWeight: '600', fontSize: 15 },
  horario: { alignItems: 'center', justifyContent: 'center', minWidth: 64, backgroundColor: cores.fundo, padding: 10, borderRadius: 10 },
  horarioTexto: { color: cores.marinho, fontWeight: '800', fontSize: 16 }, horarioDetalhe: { color: cores.textoSuave, fontSize: 11 },
  nome: { color: cores.marinho, fontWeight: '700', fontSize: 16 },
  valor: { color: cores.marinho, fontWeight: '700', fontSize: 15 },
  status: { color: cores.aviso, backgroundColor: cores.avisoFundo, fontSize: 11, overflow: 'hidden', borderRadius: 8, padding: 5 },
  rodape: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, borderTopColor: cores.borda, borderTopWidth: 1, paddingTop: 10 },
  erro: { color: cores.erro, backgroundColor: cores.erroFundo, padding: 12, borderRadius: raio.campo },
  avisoPrazo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, color: cores.aviso, backgroundColor: cores.avisoFundo, padding: 12, borderRadius: raio.campo },
  avisoPrazoTexto: { flex: 1, color: cores.aviso, fontWeight: '600' },
  avisoPrazoFechar: { color: cores.aviso, fontSize: 22, fontWeight: '700', paddingHorizontal: 4 },
  prazoCliente: { backgroundColor: cores.avisoFundo, padding: 12, borderRadius: raio.campo, alignItems: 'center', gap: 3 },
  prazoExpirado: { backgroundColor: cores.erroFundo, padding: 12, borderRadius: raio.campo, alignItems: 'center', gap: 3 },
  prazoRotulo: { color: cores.aviso, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  prazoContagem: { color: cores.aviso, fontSize: 27, lineHeight: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  prazoDescricao: { color: cores.aviso, textAlign: 'center', fontWeight: '600' },
  prazoExpiradoTexto: { color: cores.erro },
  demo: { color: cores.aviso, backgroundColor: cores.avisoFundo, padding: 12, borderRadius: raio.campo },
});
