import { aoAnonimizarCliente } from '../api/clientes';
import { ReactNode, useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Href, Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NotificacaoAtendimento, notificacoesApi } from '../api/notificacoes';
import { api } from '../api/cliente';
import { dataLocal, MembroEquipe, mensagemErro } from '../api/parte3';
import { cores, raio } from '../theme';
import { rotaDoPerfil, useSessao } from '../context/SessaoContext';
import { formatarTelefone } from '../utils/formatacao';
import AtendimentoParte3 from './AtendimentoParte3';

type Perfil = 'dono' | 'parceiro' | 'recepcao';
type ResumoBarbearia = { nome: string; telefone: string | null; hora_abertura: string; hora_fechamento: string };
const VERDE_MENTA = '#6EE7B7';
const VERMELHO_RUBI = '#E11D48';
const DURACAO_NOTIFICACAO = 5 * 60 * 1000;
const ICONES_ABAS: Partial<Record<string, SymbolViewProps['name']>> = {
  agenda: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  fechamento: { ios: 'banknote', android: 'point_of_sale', web: 'point_of_sale' },
  clientes: { ios: 'person.crop.circle', android: 'person', web: 'person' },
  equipe: { ios: 'person.2', android: 'groups', web: 'groups' },
  servicos: { ios: 'scissors', android: 'content_cut', web: 'content_cut' },
  produtos: { ios: 'bag', android: 'shopping_bag', web: 'shopping_bag' },
  configuracoes: { ios: 'gearshape', android: 'settings', web: 'settings' },
  atendimentos: { ios: 'list.clipboard', android: 'assignment', web: 'assignment' },
};
const ROTULOS_ABAS: Partial<Record<string, string>> = {
  agenda: 'Agenda',
  fechamento: 'Fechamento',
  clientes: 'Clientes',
  equipe: 'Equipe',
  servicos: 'Serviços',
  produtos: 'Produtos',
  configuracoes: 'Configurações',
  atendimentos: 'Atendimentos',
};

function dataHoraNotificacao(data: string) {
  const instante = new Date(data);
  if (Number.isNaN(instante.getTime())) return 'Data indisponível';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza',
  }).format(instante);
}

export default function NavegacaoOperacional({ perfil, children }: { perfil: Perfil; children: ReactNode }) {
  const sessao = useSessao();
  if (sessao.situacao !== 'autenticada' || !sessao.perfil) return <Redirect href="/acesso/login" />;
  if (sessao.trocarSenha) return <Redirect href={'/acesso/nova-senha' as Href} />;
  if (sessao.perfil !== perfil) return <Redirect href={rotaDoPerfil(sessao.perfil)} />;
  return <NavegacaoAutenticada perfil={perfil}>{children}</NavegacaoAutenticada>;
}

function NavegacaoAutenticada({ perfil, children }: { perfil: Perfil; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { sair } = useSessao();
  const { width, height, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const layoutWeb = Platform.OS === 'web' && width >= 900;
  const podeAbrirAtendimentoEmModal = Platform.OS === 'web' || width >= 768;
  const tamanhoRotuloAba = width < 400 ? 9 : 12;
  const alturaAbas = 64 + bottom + Math.ceil(16 * Math.max(0, fontScale - 1));
  const [revisaoClientes, setRevisaoClientes] = useState(0);
  useEffect(() => aoAnonimizarCliente(() => { setNotificacoes([]); setRevisaoClientes(v => v + 1); }), []);
  const [notificacoes, setNotificacoes] = useState<NotificacaoAtendimento[]>([]);
  const [naoLidas, setNaoLidas] = useState(0);
  const [pedidosEquipe, setPedidosEquipe] = useState<MembroEquipe[] | null>(null);
  const [secaoNotificacoes, setSecaoNotificacoes] = useState<'atendimentos' | 'outras'>('atendimentos');
  const [deslocamento, setDeslocamento] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState('');
  const [avisoNotificacoes, setAvisoNotificacoes] = useState('');
  const [operandoNotificacoes, setOperandoNotificacoes] = useState(false);
  const [sinoAberto, setSinoAberto] = useState(false);
  const [lixeiraAberta, setLixeiraAberta] = useState(false);
  const [revisaoNotificacoes, setRevisaoNotificacoes] = useState(0);
  const [novoAtendimentoAberto, setNovoAtendimentoAberto] = useState(false);
  const [recentesFechadas, setRecentesFechadas] = useState<ReadonlySet<string>>(() => new Set());
  const [agora, setAgora] = useState(0);
  const [barbearia, setBarbearia] = useState<ResumoBarbearia | null>(null);
  const [erroBarbearia, setErroBarbearia] = useState('');
  const [estadoCopiarTelefone, setEstadoCopiarTelefone] = useState<'copiado' | 'erro' | null>(null);

  useEffect(() => {
    if (!layoutWeb) return;
    let ativo = true;
    api.get<ResumoBarbearia>('/barbearia')
      .then((dados) => {
        if (!ativo) return;
        setBarbearia(dados);
        setErroBarbearia('');
        setEstadoCopiarTelefone(null);
      })
      .catch((falha: unknown) => {
        if (!ativo) return;
        setBarbearia(null);
        setErroBarbearia(mensagemErro(falha));
      });
    return () => { ativo = false; };
  }, [layoutWeb, pathname]);

  async function copiarTelefone() {
    if (!barbearia?.telefone) return;
    try {
      await navigator.clipboard.writeText(barbearia.telefone);
      setEstadoCopiarTelefone('copiado');
    } catch {
      setEstadoCopiarTelefone('erro');
    }
  }

  const horarioAgora = new Date(agora || Date.now());
  const minutosAgora = horarioAgora.getHours() * 60 + horarioAgora.getMinutes();
  const minutosAbertura = barbearia ? Number(barbearia.hora_abertura.slice(0, 2)) * 60 + Number(barbearia.hora_abertura.slice(3, 5)) : 0;
  const minutosFechamento = barbearia ? Number(barbearia.hora_fechamento.slice(0, 2)) * 60 + Number(barbearia.hora_fechamento.slice(3, 5)) : 0;
  const barbeariaAberta = Boolean(barbearia && minutosAgora >= minutosAbertura && minutosAgora < minutosFechamento);

  useEffect(() => {
    let ativo = true;
    const atualizar = async () => {
      const [resultadoPaginaAtiva, resultadoPedidos] = await Promise.all([
        notificacoesApi.listar().then((pagina) => ({ pagina })).catch((falha: unknown) => ({ falha })),
        perfil === 'dono' ? api.get<MembroEquipe[]>('/equipe/pedidos').then((pedidos) => ({ pedidos })).catch(() => null) : Promise.resolve(null),
      ]);
      if (!ativo) return;
      if ('pagina' in resultadoPaginaAtiva) {
        const resultadoLixeira = lixeiraAberta
          ? await notificacoesApi.listar(0, true).then((pagina) => ({ pagina })).catch((falha: unknown) => ({ falha }))
          : null;
        if (!ativo) return;
        const resultadoPagina = lixeiraAberta ? resultadoLixeira! : { pagina: resultadoPaginaAtiva.pagina };
        if ('pagina' in resultadoPagina) {
          const pagina = resultadoPagina.pagina;
          setNotificacoes((anteriores) => {
            if (!sinoAberto || lixeiraAberta) return pagina.notificacoes;
            const ids = new Set(pagina.notificacoes.map((n) => n.id));
            return [...pagina.notificacoes, ...anteriores.filter((n) => !ids.has(n.id))];
          });
          setNaoLidas(resultadoPaginaAtiva.pagina.nao_lidas);
          if (!sinoAberto || lixeiraAberta) {
            setDeslocamento(pagina.notificacoes.length);
            setTemMais(pagina.tem_mais);
          }
          setErro('');
        } else setErro(mensagemErro(resultadoPagina.falha));
      } else setErro(mensagemErro(resultadoPaginaAtiva.falha));
      if (resultadoPedidos && 'pedidos' in resultadoPedidos) setPedidosEquipe(resultadoPedidos.pedidos);
      setAgora(Date.now());
    };
    atualizar();
    const intervalo = setInterval(atualizar, 15000);
    return () => {
      ativo = false;
      clearInterval(intervalo);
    };
  }, [sinoAberto, lixeiraAberta, pathname, perfil, revisaoClientes, revisaoNotificacoes]);

  useEffect(() => {
    const proximaExpiracao = notificacoes
      .filter((n) => !n.lida_em)
      .map((n) => new Date(n.criado_em).getTime() + DURACAO_NOTIFICACAO)
      .filter((expiracao) => expiracao > agora)
      .sort((a, b) => a - b)[0];
    if (!proximaExpiracao) return;
    const temporizador = setTimeout(() => setAgora(Date.now()), Math.max(1, proximaExpiracao - Date.now() + 10));
    return () => clearTimeout(temporizador);
  }, [agora, notificacoes]);

  const recentes = notificacoes.filter((n) => {
    const idade = agora - new Date(n.criado_em).getTime();
    return !n.lida_em && !recentesFechadas.has(n.id) && idade >= 0 && idade < DURACAO_NOTIFICACAO;
  });
  const quantidadePedidosEquipe = perfil === 'dono' ? pedidosEquipe?.length ?? 0 : 0;
  const totalAlertas = naoLidas + quantidadePedidosEquipe;

  function fecharRecentes() {
    setRecentesFechadas((anteriores) => new Set([...anteriores, ...recentes.map((n) => n.id)]));
  }

  function novoAtendimento() {
    if (podeAbrirAtendimentoEmModal) {
      setNovoAtendimentoAberto(true);
      return;
    }
    router.navigate(perfil === 'dono' ? '/dono/novo' : '/parceiro/novo');
  }

  async function limparNotificacoes() {
    if (operandoNotificacoes || lixeiraAberta) return;
    setOperandoNotificacoes(true);
    setErro('');
    setAvisoNotificacoes('');
    try {
      const resultado = await notificacoesApi.moverParaLixeira();
      setNotificacoes([]);
      setNaoLidas(0);
      setDeslocamento(0);
      setTemMais(false);
      setAvisoNotificacoes(resultado.movidas
        ? `${resultado.movidas} notificação(ões) movida(s) para a lixeira.`
        : 'Não há notificações para limpar.');
      setLixeiraAberta(true);
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setOperandoNotificacoes(false);
    }
  }

  async function restaurarNotificacao(id: string) {
    if (operandoNotificacoes) return;
    setOperandoNotificacoes(true);
    setErro('');
    setAvisoNotificacoes('');
    try {
      await notificacoesApi.restaurar(id);
      setNotificacoes((anteriores) => anteriores.filter((item) => item.id !== id));
      setRevisaoNotificacoes((atual) => atual + 1);
      setAvisoNotificacoes('Notificação restaurada.');
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setOperandoNotificacoes(false);
    }
  }

  async function encerrarSessao() {
    await sair();
    if (Platform.OS === 'web') {
      router.replace('/');
      requestAnimationFrame(() => router.push('/acesso/login'));
      return;
    }
    router.replace('/acesso/login');
  }

  const navegacaoPorPerfil = {
    dono: [
      { titulo: 'Agenda', rota: '/dono/agenda' },
      { titulo: 'Fechamento', rota: '/dono/fechamento' },
      { titulo: 'Clientes', rota: '/dono/clientes' },
      { titulo: 'Equipe', rota: '/dono/equipe' },
      { titulo: 'Serviços', rota: '/dono/servicos' },
      { titulo: 'Produtos', rota: '/dono/produtos' },
      { titulo: 'Configurações', rota: '/dono/configuracoes' },
    ],
    parceiro: [{ titulo: 'Agenda', rota: '/parceiro/agenda' }],
    recepcao: [{ titulo: 'Atendimentos', rota: '/recepcao/atendimentos' }],
  }[perfil];

  async function abrirNotificacao(notificacao: NotificacaoAtendimento) {
    setSinoAberto(false);
    if (!notificacao.lida_em) {
      try {
        const atualizada = await notificacoesApi.marcarLida(notificacao.id);
        setNotificacoes((anteriores) => anteriores.map((item) =>
          item.id === atualizada.id ? { ...item, lida_em: atualizada.lida_em } : item));
        setNaoLidas((total) => Math.max(0, total - 1));
        setErro('');
      } catch (e) {
        setErro(mensagemErro(e));
      }
    }
    if (perfil === 'recepcao') {
      router.navigate({
        pathname: '/recepcao/atendimentos',
        params: { id: notificacao.atendimento_id, data: dataLocal(new Date(notificacao.atendimento?.inicio || notificacao.criado_em)) },
      });
    } else {
      router.navigate({
        pathname: perfil === 'dono' ? '/dono/novo' : '/parceiro/novo',
        params: { id: notificacao.atendimento_id },
      });
    }
  }

  async function carregarMais() {
    if (!temMais || carregandoMais) return;
    setCarregandoMais(true);
    try {
      const pagina = await notificacoesApi.listar(deslocamento, lixeiraAberta);
      setNotificacoes((anteriores) => {
        const ids = new Set(anteriores.map((n) => n.id));
        return [...anteriores, ...pagina.notificacoes.filter((n) => !ids.has(n.id))];
      });
      setDeslocamento((atual) => atual + pagina.notificacoes.length);
      setTemMais(pagina.tem_mais);
      if (!lixeiraAberta) setNaoLidas(pagina.nao_lidas);
      setErro('');
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregandoMais(false);
    }
  }

  function itemNotificacao(notificacao: NotificacaoAtendimento) {
    if (lixeiraAberta) {
      return (
        <View key={notificacao.id} style={estilos.notificacao}>
          <View style={estilos.notificacaoCabecalho}>
            <Text style={estilos.notificacaoTitulo}>{notificacao.titulo}</Text>
            <Text style={estilos.notificacaoData}>{dataHoraNotificacao(notificacao.criado_em)}</Text>
          </View>
          <Text style={estilos.suave}>{notificacao.mensagem}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Restaurar notificação: ${notificacao.titulo}`}
            disabled={operandoNotificacoes}
            onPress={() => { void restaurarNotificacao(notificacao.id); }}
            style={estilos.acaoNotificacao}
          >
            <SymbolView name={{ ios: 'arrow.uturn.backward', android: 'restore', web: 'restore' }} size={15} tintColor={cores.cobalto} aria-hidden />
            <Text style={estilos.link}>Restaurar</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <Pressable
        key={notificacao.id}
        accessibilityRole="button"
        accessibilityLabel={`${notificacao.titulo}, ${dataHoraNotificacao(notificacao.criado_em)}. Ver atendimento`}
        onPress={() => abrirNotificacao(notificacao)}
        style={[estilos.notificacao, !notificacao.lida_em && estilos.notificacaoNova]}
      >
        <View style={estilos.notificacaoCabecalho}>
          <Text style={estilos.notificacaoTitulo}>{notificacao.titulo}</Text>
          <Text style={estilos.notificacaoData}>{dataHoraNotificacao(notificacao.criado_em)}</Text>
        </View>
        <Text style={estilos.suave}>{notificacao.mensagem}</Text>
        <Text style={estilos.link}>Ver atendimento →</Text>
      </Pressable>
    );
  }

  return (
    <View style={[estilos.tela, layoutWeb && estilos.telaWeb]}>
      {layoutWeb ? (
        <View style={estilos.menuLateral}>
          <View style={estilos.marcaMenu}>
            <View style={estilos.seloMarca}><Text style={estilos.seloMarcaTexto}>BF</Text></View>
            <View>
              <Text style={estilos.nomeBarbearia}>BARBERFLOW</Text>
              <Text style={estilos.subtituloMarca}>GESTÃO OPERACIONAL</Text>
            </View>
          </View>
          <View style={estilos.resumoBarbeariaMenu}>
            <Text style={estilos.rotuloBarbeariaMenu}>SUA BARBEARIA</Text>
            {barbearia ? (
              <>
                <Text numberOfLines={2} style={estilos.nomeEstabelecimentoMenu}>{barbearia.nome}</Text>
                <View style={estilos.contatoBarbeariaMenu}>
                  <SymbolView name={{ ios: 'phone', android: 'call', web: 'call' }} size={14} tintColor="#B7C3D2" aria-hidden />
                  <Text numberOfLines={1} style={[estilos.textoMenu, estilos.dadoBarbeariaMenu]}>{barbearia.telefone ? formatarTelefone(barbearia.telefone) : 'Contato não informado'}</Text>
                  {barbearia.telefone ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Copiar número de telefone"
                      accessibilityHint="Copia o número da barbearia para a área de transferência"
                      onPress={() => { void copiarTelefone(); }}
                      style={estilos.botaoCopiarTelefone}
                    >
                      <SymbolView name={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }} size={14} tintColor={cores.branco} aria-hidden />
                    </Pressable>
                  ) : null}
                </View>
                {estadoCopiarTelefone ? (
                  <Text accessibilityLiveRegion="polite" style={estadoCopiarTelefone === 'copiado' ? estilos.telefoneCopiado : estilos.telefoneErro}>
                    {estadoCopiarTelefone === 'copiado' ? 'Número copiado' : 'Não foi possível copiar'}
                  </Text>
                ) : null}
                <Text style={[estilos.horarioBarbeariaMenu, { color: barbeariaAberta ? VERDE_MENTA : VERMELHO_RUBI }]}>
                  {barbearia.hora_abertura}–{barbearia.hora_fechamento}
                </Text>
                <Text style={[estilos.statusBarbeariaMenu, { color: barbeariaAberta ? VERDE_MENTA : VERMELHO_RUBI }]}>
                  {barbeariaAberta ? 'Aberta agora' : 'Fora do horário'}
                </Text>
              </>
            ) : (
              <Text style={estilos.dadoBarbeariaMenu}>{erroBarbearia || 'Carregando dados...'}</Text>
            )}
          </View>
          <View style={estilos.itensMenu}>
            {navegacaoPorPerfil.map((item) => {
              const ativo = pathname === item.rota || pathname.startsWith(`${item.rota}/`);
              const chaveIcone = item.rota.split('/').pop() ?? '';
              const nomeIcone = ICONES_ABAS[chaveIcone];
              const corIcone = ativo ? cores.branco : '#AAB6C7';
              return (
                <Pressable
                  key={item.rota}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.titulo}${chaveIcone === 'equipe' && quantidadePedidosEquipe ? `, ${quantidadePedidosEquipe} pedidos aguardando` : ''}`}
                  accessibilityState={{ selected: ativo }}
                  onPress={() => router.navigate(item.rota as never)}
                  style={[estilos.itemMenu, ativo && estilos.itemMenuAtivo]}
                >
                  <View style={estilos.itemMenuConteudo}>
                    {chaveIcone === 'fechamento' ? (
                      <Image
                        source={require('../../assets/images/Fechamento.png')}
                        contentFit="contain"
                        style={[estilos.iconeMenuFechamento, { tintColor: corIcone }]}
                        accessibilityLabel=""
                      />
                    ) : nomeIcone ? (
                      <SymbolView name={nomeIcone} size={20} tintColor={corIcone} aria-hidden />
                    ) : null}
                    <Text style={[estilos.textoMenu, ativo && estilos.textoMenuAtivo]}>{item.titulo}</Text>
                    {chaveIcone === 'equipe' && quantidadePedidosEquipe > 0 ? (
                      <View style={estilos.contadorEquipe}><Text style={estilos.contadorEquipeTexto}>{quantidadePedidosEquipe > 99 ? '99+' : quantidadePedidosEquipe}</Text></View>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
          <View style={estilos.rodapeMenu}>
            <View style={estilos.perfilMenu}>
              <View style={estilos.avatarPerfil}><Text style={estilos.avatarPerfilTexto}>{perfil === 'dono' ? 'D' : perfil === 'parceiro' ? 'P' : 'R'}</Text></View>
              <View style={estilos.dadosPerfil}>
                <Text style={estilos.rotuloPerfil}>PERFIL</Text>
                <Text style={estilos.nomePerfil}>{perfil === 'dono' ? 'Dono' : perfil === 'parceiro' ? 'Parceiro' : 'Recepção'}</Text>
              </View>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Sair da conta" onPress={() => { void encerrarSessao(); }} style={estilos.botaoSairWeb}>
              <Text style={estilos.botaoSairTextoWeb}>Sair</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <View style={[estilos.conteudo, layoutWeb && estilos.conteudoWeb]}>
      {layoutWeb ? (
        <View style={estilos.cabecalhoWeb}>
          <View style={estilos.acoesCabecalho}>
            {perfil !== 'recepcao' ? <Pressable accessibilityRole="button" accessibilityLabel="Novo atendimento" onPress={novoAtendimento} style={estilos.botaoNovo}><Text style={estilos.botaoNovoTexto}>+ Novo atendimento</Text></Pressable> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={`Notificações: ${naoLidas} não lidas de atendimentos e ${quantidadePedidosEquipe} pedidos de equipe`} accessibilityState={{ expanded: sinoAberto }} onPress={() => setSinoAberto((aberto) => !aberto)} style={[estilos.sino, totalAlertas > 0 && estilos.sinoDestacado]}>
              <SymbolView name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} size={23} tintColor={totalAlertas > 0 ? cores.branco : cores.marinho} fallback={<Text style={estilos.sinoFallback}>🔔</Text>} />
              {totalAlertas > 0 ? <View style={estilos.sinoContador}><Text style={estilos.sinoContadorTexto}>{totalAlertas > 99 ? '99+' : totalAlertas}</Text></View> : null}
            </Pressable>
          </View>
        </View>
      ) : null}
      <Tabs
        screenOptions={({ route }) => ({
          headerShown: !layoutWeb,
          headerStyle: { backgroundColor: cores.marinho },
          headerTintColor: cores.branco,
          tabBarStyle: layoutWeb ? { display: 'none' } : [estilos.barraAbas, { height: alturaAbas }],
          tabBarLabelPosition: layoutWeb ? undefined : 'below-icon',
          tabBarLabel: layoutWeb ? undefined : (ROTULOS_ABAS[route.name] ?? route.name),
          tabBarLabelStyle: layoutWeb ? undefined : {
            fontSize: tamanhoRotuloAba,
            lineHeight: 16,
            textAlign: 'center',
            flexShrink: 1,
          },
          tabBarItemStyle: layoutWeb ? undefined : { flex: 1, minWidth: 0, paddingHorizontal: 0 },
          tabBarBadge: !layoutWeb && route.name === 'equipe' && quantidadePedidosEquipe > 0
            ? quantidadePedidosEquipe > 99 ? '99+' : quantidadePedidosEquipe
            : undefined,
          tabBarBadgeStyle: { backgroundColor: cores.erro, color: cores.branco, fontSize: 10, fontWeight: '800' },
          tabBarIcon: layoutWeb ? undefined : ({ color }) => {
            const nome = ICONES_ABAS[route.name];
            if (route.name === 'fechamento') {
              return (
                <View style={estilos.iconeAba}>
                  <Image
                    source={require('../../assets/images/Fechamento.png')}
                    contentFit="contain"
                    style={[estilos.iconeAbaFechamento, { tintColor: color }]}
                    accessibilityLabel=""
                  />
                </View>
              );
            }
            return nome ? (
              <View style={estilos.iconeAba}>
                <SymbolView name={nome} size={21} tintColor={color} aria-hidden />
              </View>
            ) : null;
          },
          tabBarActiveTintColor: layoutWeb ? cores.cobalto : '#8AABFF',
          tabBarInactiveTintColor: '#B9C2D0',
          headerRight: () => (
            <View style={estilos.acoesCabecalho}>
              {perfil !== 'recepcao' ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Novo atendimento" onPress={novoAtendimento} style={[estilos.botaoNovo, width < 400 && estilos.botaoNovoCompacto]}>
                  <Text style={[estilos.botaoNovoTexto, width < 400 && estilos.botaoNovoTextoCompacto]} numberOfLines={1}>{width < 400 ? '+ Novo' : '+ Novo atendimento'}</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Notificações: ${naoLidas} não lidas de atendimentos e ${quantidadePedidosEquipe} pedidos de equipe`}
                accessibilityState={{ expanded: sinoAberto }}
                onPress={() => setSinoAberto((aberto) => !aberto)}
                style={[estilos.sino, totalAlertas > 0 && estilos.sinoDestacado]}
              >
                <SymbolView name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} size={23} tintColor={totalAlertas > 0 ? cores.marinho : cores.branco} fallback={<Text style={estilos.sinoFallback}>🔔</Text>} />
                {totalAlertas > 0 ? <View style={estilos.sinoContador}><Text style={estilos.sinoContadorTexto}>{totalAlertas > 99 ? '99+' : totalAlertas}</Text></View> : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sair da conta"
                onPress={() => { void encerrarSessao(); }}
                style={estilos.botaoSair}
              >
                <Text style={estilos.botaoSairTexto}>Sair</Text>
              </Pressable>
            </View>
          ),
        })}
      >
        {children}
      </Tabs>
      {sinoAberto || recentes.length > 0 ? (
        <View style={[estilos.flutuante, { width: Math.min(width - 32, 410) }]}>
          {sinoAberto ? (
            <View style={estilos.painelNotificacoes}>
              <View style={estilos.linha}>
                <Text style={estilos.secao}>{lixeiraAberta ? 'Lixeira de notificações' : 'Notificações'}</Text>
                <View style={estilos.acoesNotificacoes}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={lixeiraAberta ? 'Voltar para notificações' : 'Abrir notificações excluídas'}
                    onPress={() => { setLixeiraAberta((aberta) => !aberta); setDeslocamento(0); setTemMais(false); setAvisoNotificacoes(''); }}
                    style={estilos.iconeLixeiraNotificacoes}
                  >
                    <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} size={17} tintColor={lixeiraAberta ? cores.erro : cores.marinho} aria-hidden />
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Fechar notificações" onPress={() => setSinoAberto(false)}>
                    <Text style={estilos.fecharPainel}>×</Text>
                  </Pressable>
                </View>
              </View>
              <View style={estilos.abasNotificacoes}>
                <Pressable accessibilityRole="tab" accessibilityState={{ selected: secaoNotificacoes === 'atendimentos' }} onPress={() => setSecaoNotificacoes('atendimentos')} style={[estilos.abaNotificacao, secaoNotificacoes === 'atendimentos' && estilos.abaNotificacaoAtiva]}>
                  <Text style={[estilos.textoAbaNotificacao, secaoNotificacoes === 'atendimentos' && estilos.textoAbaNotificacaoAtiva]}>Atendimentos{naoLidas ? ` (${naoLidas})` : ''}</Text>
                </Pressable>
                <Pressable accessibilityRole="tab" accessibilityState={{ selected: secaoNotificacoes === 'outras' }} onPress={() => setSecaoNotificacoes('outras')} style={[estilos.abaNotificacao, secaoNotificacoes === 'outras' && estilos.abaNotificacaoAtiva]}>
                  <Text style={[estilos.textoAbaNotificacao, secaoNotificacoes === 'outras' && estilos.textoAbaNotificacaoAtiva]}>Demais informações{quantidadePedidosEquipe ? ` (${quantidadePedidosEquipe})` : ''}</Text>
                </Pressable>
              </View>
              {secaoNotificacoes === 'atendimentos' ? (
                <>
                  <View style={estilos.acoesNotificacoes}>
                    {!lixeiraAberta ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Limpar notificações e movê-las para a lixeira"
                        disabled={operandoNotificacoes}
                        onPress={() => { void limparNotificacoes(); }}
                        style={estilos.botaoLimparNotificacoes}
                      >
                        <Text style={estilos.textoLimparNotificacoes}>{operandoNotificacoes ? 'Movendo…' : 'Limpar notificações'}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {avisoNotificacoes ? <Text accessibilityRole="status" style={estilos.avisoNotificacoes}>{avisoNotificacoes}</Text> : null}
                  <Text style={estilos.suave}>{naoLidas} não lidas</Text>
                  {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text> : null}
                  {!erro && !notificacoes.length ? <Text style={estilos.suave}>{lixeiraAberta ? 'A lixeira está vazia.' : 'Nenhuma notificação.'}</Text> : null}
                  <ScrollView style={estilos.listaNotificacoes} nestedScrollEnabled>{notificacoes.map(itemNotificacao)}</ScrollView>
                  {temMais ? (
                    <Pressable accessibilityRole="button" disabled={carregandoMais} onPress={carregarMais}>
                      <Text style={estilos.link}>{carregandoMais ? 'Carregando…' : 'Carregar mais notificações'}</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : (
                <ScrollView style={estilos.listaNotificacoes} nestedScrollEnabled>
                  {pedidosEquipe?.length ? pedidosEquipe.map((pedido) => (
                    <Pressable key={pedido.id} accessibilityRole="button" onPress={() => { setSinoAberto(false); router.navigate({ pathname: '/dono/equipe', params: { refresh: String(Date.now()) } }); }} style={estilos.notificacao}>
                      <View style={estilos.notificacaoCabecalho}>
                        <Text style={estilos.notificacaoTitulo}>Pedido de {pedido.usuario.nome_completo}</Text>
                        <Text style={estilos.seloAguardando}>Aguardando</Text>
                      </View>
                      <Text style={estilos.suave}>Solicitação para entrar como {pedido.perfil === 'parceiro' ? 'barbeiro parceiro' : 'recepção'}.</Text>
                      <Text style={estilos.link}>Analisar pedido →</Text>
                    </Pressable>
                  )) : <Text style={estilos.suave}>Nenhuma outra informação pendente.</Text>}
                </ScrollView>
              )}
            </View>
          ) : (
            <View style={estilos.painelNotificacoes}>
              <View style={estilos.linha}>
                <Text style={estilos.rotulo}>Notificações recentes</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fechar notificações recentes"
                  hitSlop={8}
                  onPress={fecharRecentes}
                >
                  <Text style={[estilos.fecharPainel, estilos.fecharPainelRecentes]}>×</Text>
                </Pressable>
              </View>
              <ScrollView style={estilos.listaRecentes} nestedScrollEnabled>{recentes.map(itemNotificacao)}</ScrollView>
            </View>
          )}
        </View>
      ) : null}
      <Modal
        visible={novoAtendimentoAberto}
        transparent
        animationType="fade"
        onRequestClose={() => setNovoAtendimentoAberto(false)}
      >
        <View style={estilos.fundoModalAtendimento}>
          <View style={[estilos.modalAtendimento, { width: Math.min(width - 32, 1040), height: Math.min(height - 32, 900) }]}>
            <View style={estilos.cabecalhoModalAtendimento}>
              <Text style={estilos.tituloModalAtendimento}>Novo atendimento</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fechar novo atendimento"
                onPress={() => setNovoAtendimentoAberto(false)}
                style={estilos.fecharModalAtendimento}
              >
                <Text style={estilos.textoFecharModalAtendimento}>×</Text>
              </Pressable>
            </View>
            {novoAtendimentoAberto && perfil !== 'recepcao' ? (
              <AtendimentoParte3
                key={`${perfil}-novo-modal`}
                perfil={perfil}
                modalNovo
                aoFecharModal={() => setNovoAtendimentoAberto(false)}
              />
            ) : null}
          </View>
        </View>
      </Modal>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1 },
  barraAbas: { backgroundColor: cores.marinho, borderTopColor: '#2C3747', flexShrink: 0, paddingTop: 4 },
  telaWeb: { flexDirection: 'row', backgroundColor: '#E9EEF5', minHeight: '100vh' as any },
  menuLateral: { width: 252, flexShrink: 0, backgroundColor: cores.marinho, paddingTop: 28, paddingHorizontal: 18, paddingBottom: 18, minHeight: '100vh' as any, flexDirection: 'column' },
  marcaMenu: { flexDirection: 'row', alignItems: 'center', gap: 11, marginHorizontal: 4, marginBottom: 22 },
  seloMarca: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: cores.cobalto },
  seloMarcaTexto: { color: cores.branco, fontSize: 15, fontWeight: '900', letterSpacing: 0.3 },
  nomeBarbearia: { color: cores.branco, fontSize: 17, fontWeight: '900', letterSpacing: 0.6, fontFamily: 'Roboto Condensed' },
  subtituloMarca: { color: '#8793A4', fontSize: 9, fontWeight: '700', letterSpacing: 1.15, marginTop: 3 },
  resumoBarbeariaMenu: { marginBottom: 22, padding: 13, borderRadius: 12, backgroundColor: '#1B2737', borderWidth: 1, borderColor: '#2C3747', gap: 5 },
  rotuloBarbeariaMenu: { color: '#8793A4', fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  nomeEstabelecimentoMenu: { color: cores.branco, fontSize: 15, fontWeight: '800', lineHeight: 18, fontFamily: 'Roboto Condensed', letterSpacing: 0.4 },
  contatoBarbeariaMenu: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dadoBarbeariaMenu: { flex: 1, flexShrink: 1, color: '#D4DCE7' },
  botaoCopiarTelefone: { width: 28, height: 28, marginLeft: 'auto', borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#26364D' },
  telefoneCopiado: { color: VERDE_MENTA, fontSize: 10, fontWeight: '600' },
  telefoneErro: { color: VERMELHO_RUBI, fontSize: 10, fontWeight: '600' },
  horarioBarbeariaMenu: { marginTop: 2, fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  statusBarbeariaMenu: { fontSize: 10, fontWeight: '700' },
  itensMenu: { gap: 8 },
  itemMenu: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, borderRadius: 11, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  itemMenuConteudo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconeMenuFechamento: { width: 20, height: 20 },
  itemMenuAtivo: { backgroundColor: '#1D3150', borderLeftColor: cores.cobalto },
  textoMenu: { color: '#D4DCE7', fontSize: 16, fontWeight: '600' },
  textoMenuAtivo: { color: cores.branco, fontWeight: '700' },
  contadorEquipe: { minWidth: 18, height: 18, paddingHorizontal: 4, marginLeft: -8, borderRadius: 9, backgroundColor: cores.erro, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: -6 }] },
  contadorEquipeTexto: { color: cores.branco, fontSize: 10, fontWeight: '800' },
  iconeAba: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  iconeAbaFechamento: { width: 21, height: 21 },
  rodapeMenu: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 'auto' as any, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#2C3747' },
  perfilMenu: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatarPerfil: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#26364D' },
  avatarPerfilTexto: { color: cores.branco, fontSize: 15, fontWeight: '800' },
  dadosPerfil: { flex: 1, minWidth: 0 },
  rotuloPerfil: { color: '#B7C3D2', fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  nomePerfil: { color: cores.branco, fontSize: 15, fontWeight: '700', marginTop: 2 },
  conteudo: { flex: 1, minWidth: 0 },
  conteudoWeb: { minHeight: '100vh' as any },
  cabecalhoWeb: { height: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 24 },
  botaoSairWeb: { minHeight: 38, minWidth: 52, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#58677B', backgroundColor: '#1B2737' },
  botaoSairTextoWeb: { color: '#F2F5F9', fontSize: 13, fontWeight: '700' },
  acoesCabecalho: { flexDirection: 'row', alignItems: 'center', gap: 10, marginRight: 12 },
  botaoNovo: { backgroundColor: cores.cobalto, borderRadius: raio.botao, minHeight: 36, justifyContent: 'center', paddingHorizontal: 12 },
  botaoNovoCompacto: { paddingHorizontal: 8 },
  botaoNovoTexto: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  botaoNovoTextoCompacto: { fontSize: 11 },
  sino: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  botaoSair: { minHeight: 40, minWidth: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: raio.botao, borderWidth: 1, borderColor: cores.cobalto },
  botaoSairTexto: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  sinoDestacado: { backgroundColor: cores.cobalto },
  sinoFallback: { fontSize: 22, color: cores.branco },
  sinoContador: { position: 'absolute', top: -5, right: -7, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, backgroundColor: cores.erro, alignItems: 'center', justifyContent: 'center' },
  sinoContadorTexto: { color: cores.branco, fontSize: 11, fontWeight: '800' },
  acoesNotificacoes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  iconeLixeiraNotificacoes: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#EEF2F7' },
  botaoLimparNotificacoes: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#FCE8E8' },
  textoLimparNotificacoes: { color: cores.erro, fontSize: 11, fontWeight: '700' },
  avisoNotificacoes: { color: '#146C43', backgroundColor: '#E8F7EF', padding: 9, borderRadius: 8, fontSize: 12 },
  acaoNotificacao: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingHorizontal: 9, borderRadius: 8, backgroundColor: '#EEF2F7' },
  abasNotificacoes: { flexDirection: 'row', backgroundColor: '#EEF2F7', borderRadius: 10, padding: 3, gap: 3, marginTop: 8 },
  abaNotificacao: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 8 },
  abaNotificacaoAtiva: { backgroundColor: cores.branco, shadowColor: cores.marinho, shadowOpacity: 0.1, shadowRadius: 4, elevation: 1 },
  textoAbaNotificacao: { color: cores.textoSuave, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  textoAbaNotificacaoAtiva: { color: cores.marinho, fontWeight: '800' },
  seloAguardando: { backgroundColor: cores.avisoFundo, color: cores.aviso, fontSize: 10, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  flutuante: { position: 'absolute', top: 64, right: 16, zIndex: 10 },
  painelNotificacoes: { backgroundColor: cores.branco, borderColor: cores.borda, borderWidth: 1, borderRadius: raio.card, padding: 14, gap: 5, elevation: 8 },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  secao: { color: cores.marinho, fontSize: 20, fontWeight: '700' },
  rotulo: { color: cores.marinho, fontWeight: '700', fontSize: 13 },
  suave: { color: cores.textoSuave, fontSize: 12 },
  link: { color: cores.cobalto, fontWeight: '700', fontSize: 14 },
  erro: { color: cores.erro, backgroundColor: cores.erroFundo, padding: 12, borderRadius: raio.campo },
  listaNotificacoes: { maxHeight: 420 },
  listaRecentes: { maxHeight: 260 },
  fecharPainel: { color: cores.marinho, fontSize: 26, fontWeight: '600', paddingHorizontal: 8 },
  fecharPainelRecentes: { color: cores.erro },
  notificacao: { borderTopColor: cores.borda, borderTopWidth: 1, paddingTop: 10, marginTop: 8, gap: 5 },
  notificacaoNova: { borderLeftWidth: 3, borderLeftColor: cores.cobalto, paddingLeft: 10 },
  notificacaoCabecalho: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' },
  notificacaoTitulo: { color: cores.marinho, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  notificacaoData: { color: cores.textoSuave, fontSize: 11 },
  fundoModalAtendimento: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(4,8,15,0.68)' },
  modalAtendimento: { maxWidth: 1040, overflow: 'hidden', borderRadius: 18, backgroundColor: cores.fundo, borderWidth: 1, borderColor: cores.borda, elevation: 18 },
  cabecalhoModalAtendimento: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: cores.borda, backgroundColor: cores.branco },
  tituloModalAtendimento: { color: cores.marinho, fontSize: 17, fontWeight: '800' },
  fecharModalAtendimento: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: '#EEF2F7' },
  textoFecharModalAtendimento: { color: cores.marinho, fontSize: 25, lineHeight: 29 },
});
