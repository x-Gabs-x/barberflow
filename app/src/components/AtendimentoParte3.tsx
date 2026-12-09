import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import Botao from './Botao';
import Card from './Card';
import Campo from './Campo';
import { cores, raio } from '../theme';
import { ErroApi, enviarComprovante, escopoRascunho } from '../api/cliente';
import { alternarServico, normalizarSelecionados } from '../api/combinacoes';
import { alterarQuantidade, alteracoesSelecao, dadosSelecao, selecaoConfirmada, SelecaoAtendimento } from '../api/selecao-atendimento';
import { dadosPagamento, dinheiroConfirmado } from '../api/pagamento-atendimento';
import { detalhesPagamento, linhaPagamento, linhasDoAtendimento, montarPagamentosRecebidos, LinhaPagamento } from '../api/pagamentos-detalhados';
import PagamentoEditor from './PagamentoEditor';
import { rascunhos } from '../api/armazenamentoRascunho';
import { criarRascunho, corresponde, pertenceAoEscopo, type Rascunho } from '../api/rascunho-atendimento';
import { Atendimento, Cliente, Pessoa, EditarAtendimento, Perfil, Produto, ProdutoAtendimento, Servico, diaDoAtendimento, dinheiro, horaLocal, mensagemErro, parte3Api, statusNome } from '../api/parte3';
import { digitos, formatarCpf, formatarTelefone } from '../utils/formatacao';

type Arquivo = { nome: string; tamanho: number; tipo: string; arquivo: Blob };
const PRAZO_SELECAO_CLIENTE_MS = 5 * 60 * 1000;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesDaBase64(base64: string) {
  const conteudo = base64.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor(conteudo.length * 3 / 4));
  let buffer = 0;
  let bits = 0;
  let indiceByte = 0;
  for (const caractere of conteudo) {
    const valor = BASE64.indexOf(caractere);
    if (valor < 0) throw new Error('A câmera retornou uma imagem inválida.');
    buffer = (buffer << 6) | valor;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[indiceByte++] = (buffer >> bits) & 0xff;
    }
  }
  return bytes.slice(0, indiceByte);
}

export default function AtendimentoParte3({ perfil }: { perfil: Perfil }) {
  const { id, restaurar } = useLocalSearchParams<{ id?: string; restaurar?: string }>();
  const router = useRouter();
  const [atendimento, setAtendimento] = useState<Atendimento | null>(null);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [produtosSelecionados, setProdutosSelecionados] = useState<ProdutoAtendimento[]>([]);
  const [erroCatalogo, setErroCatalogo] = useState('');
  const [sincronizando, setSincronizando] = useState(false);
  const [erroResumo, setErroResumo] = useState('');
  const [cliente, setCliente] = useState<Pessoa | null>(null);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [resultadoBusca, setResultadoBusca] = useState<{ consulta: string; clientes: Cliente[]; erro?: boolean } | null>(null);
  const [cpfNovo, setCpfNovo] = useState('');
  const [nomeNovo, setNomeNovo] = useState('');
  const [telefoneNovo, setTelefoneNovo] = useState('');
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [linhasPagamento, setLinhasPagamento] = useState<LinhaPagamento[]>([]);
  const [erroPagamento, setErroPagamento] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [arquivo, setArquivo] = useState<Arquivo | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [editandoRegistrado, setEditandoRegistrado] = useState(false);
  const [correcaoIncerta, setCorrecaoIncerta] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [demonstracao, setDemonstracao] = useState(false);
  const [requerLogin, setRequerLogin] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [agoraPrazo, setAgoraPrazo] = useState(Date.now());
  const [tentativaExpiracaoPrazo, setTentativaExpiracaoPrazo] = useState(0);
  const [escopoLocal, setEscopoLocal] = useState<Awaited<ReturnType<typeof escopoRascunho>>>(null);
  const [recuperacao, setRecuperacao] = useState<Rascunho | null>(null);
  const [erroRascunho, setErroRascunho] = useState('');
  const [comprovanteRestaurar, setComprovanteRestaurar] = useState(false);
  const [decidindoRascunho, setDecidindoRascunho] = useState(false);
  const escopoAtivo = useRef<Awaited<ReturnType<typeof escopoRascunho>>>(null);
  const inicioPendente = useRef<Promise<Atendimento> | null>(null);
  const selecaoPendente = useRef<Promise<Atendimento> | null>(null);
  const versaoTela = useRef(0);
  const ultimoAtendimento = useRef<string | null>(null);
  const camposIncertos = useRef({ servicos: false, produtos: false });
  const encerramentoPendente = useRef(false);
  const uploadPendente = useRef(false);
  const expiracaoPrazoTentada = useRef<string | null>(null);
  const recuperacaoAutomaticaTentada = useRef<string | null>(null);

  const registrado = atendimento?.status === 'registrado';
  const corrigindo = registrado && editandoRegistrado;
  const bloqueado = !!atendimento && atendimento.status !== 'em_andamento' && !corrigindo;
  const idBancoValido = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  const servicosUsaveis = servicos.filter((s) => demonstracao || idBancoValido(s.id));
  const servicosAtivos = servicosUsaveis.filter((s) => s.ativo);
  const podeEditar = !!atendimento && !bloqueado;
  const selecao = { servicos: selecionados, produtos: produtosSelecionados };
  const alteracoes = atendimento ? alteracoesSelecao(atendimento, selecao) : { servicos: false, produtos: false };
  const resumoPendente = podeEditar && (alteracoes.servicos || alteracoes.produtos || sincronizando || !!erroResumo);
  const pagamentoConfirmado = atendimento ? dinheiroConfirmado(atendimento) : null;
  const selecaoOcupada = carregando || salvando || sincronizando;
  const servicosExibidos = bloqueado ? atendimento!.servicos.map((s) => ({ ...s, ativo: true })) : [
    ...servicosUsaveis.filter((s) => s.ativo || selecionados.includes(s.id)),
    ...(atendimento?.servicos ?? []).filter((s) => selecionados.includes(s.id) && !servicosUsaveis.some((c) => c.id === s.id)).map((s) => ({ ...s, ativo: false })),
  ];
  const produtosAtivos = produtos.filter((p) => p.ativo && (demonstracao || idBancoValido(p.id)));
  const produtosIndisponiveis = produtosSelecionados.filter((p) => !produtosAtivos.some((c) => c.id === p.produto_id));
  const agendaRota = perfil === 'dono' ? '/dono/agenda' : '/parceiro/agenda';
  const consultaCliente = buscaCliente.trim();
  const buscaAtual = resultadoBusca?.consulta === consultaCliente ? resultadoBusca : null;
  const buscandoClientes = consultaCliente.length >= 2 && !buscaAtual;
  const buscaSemResultados = consultaCliente.length >= 2 && !!buscaAtual && !buscaAtual.erro && !buscaAtual.clientes.length;
  const podeContarPrazo = Platform.OS !== 'web' && perfil === 'parceiro' &&
    atendimento?.status === 'em_andamento' && !cliente;
  const segundosPrazo = podeContarPrazo && atendimento
    ? Math.max(0, Math.ceil((Date.parse(atendimento.inicio) + PRAZO_SELECAO_CLIENTE_MS - agoraPrazo) / 1000))
    : null;
  const prazoEsgotado = segundosPrazo === 0;
  const textoPrazo = segundosPrazo === null ? '' :
    `${Math.floor(segundosPrazo / 60).toString().padStart(2, '0')}:${(segundosPrazo % 60).toString().padStart(2, '0')}`;

  useEffect(() => {
    if (!podeContarPrazo) return;
    const intervalo = setInterval(() => setAgoraPrazo(Date.now()), 1000);
    return () => clearInterval(intervalo);
  }, [podeContarPrazo]);

  const exibirErro = useCallback((erroApi: unknown, contexto?: string) => {
    setErro(contexto ? `${contexto}: ${mensagemErro(erroApi)}` : mensagemErro(erroApi));
    if (erroApi instanceof ErroApi && erroApi.status === 401) setRequerLogin(true);
  }, []);

  function preencher(a: Atendimento) {
    if (ultimoAtendimento.current !== a.id) setArquivo(null);
    ultimoAtendimento.current = a.id;
    setAtendimento(a);
    setEditandoRegistrado(false);
    setCorrecaoIncerta(false);
    if (a.demonstracao) setDemonstracao(true);
    const c = a.cliente;
    setCliente(c);
    setSelecionados(a.status === 'em_andamento' ? normalizarSelecionados(a.servicos.map((s) => s.id), a.servicos) : a.servicos.map((s) => s.id).filter(Boolean));
    setProdutosSelecionados(selecaoConfirmada(a).produtos);
    setErroResumo('');
    camposIncertos.current = { servicos: false, produtos: false };
    setLinhasPagamento(linhasDoAtendimento(a));
    setErroPagamento('');
    setObservacoes(a.observacoes || '');
    setBuscaCliente('');
    setResultadoBusca(null);
    setNomeNovo('');
    setCpfNovo('');
    setTelefoneNovo('');
    setComprovanteRestaurar(false);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    versaoTela.current += 1;
    recuperacaoAutomaticaTentada.current = null;
    setCarregando(true);
    escopoAtivo.current = null;
    setEscopoLocal(null);
    setRecuperacao(null);
    setErroRascunho('');
    setDecidindoRascunho(false);
    setAtendimento(null);
    setDemonstracao(false);
    setErro('');
    setErroCatalogo('');
    const carregar = async () => {
      // Não recarregar um snapshot anterior a uma gravação ainda em trânsito.
      if (selecaoPendente.current) await selecaoPendente.current.catch(() => undefined);
      if (!ativo) return;
      setSincronizando(false);
      const [lista, dados, catalogo, identidade] = await Promise.all([
        parte3Api.servicos(),
        id ? parte3Api.atendimento(id) : parte3Api.agenda(),
        parte3Api.produtos().then((lista) => ({ lista, erro: '' })).catch((e: unknown) => {
          if (e instanceof ErroApi && e.status === 401) throw e;
          return { lista: [] as Produto[], erro: mensagemErro(e) };
        }),
        escopoRascunho().catch(() => null),
      ]);
      if (!ativo) return;
      setServicos(lista);
      setProdutos(catalogo.lista);
      setErroCatalogo(catalogo.erro);
      const abrirConfirmado = async (a: Atendimento) => {
        let r: Rascunho | null = null;
        let podePersistir = !!identidade && identidade.vigente() && pertenceAoEscopo(identidade, a);
        if (identidade && podePersistir) {
          try {
            const salvo = await rascunhos.ler(identidade);
            if (salvo && corresponde(salvo, a)) {
              if (a.status === 'em_andamento') r = salvo;
              else await rascunhos.remover(identidade, a);
            }
          } catch {
            podePersistir = false;
            if (ativo) setErroRascunho('Não foi possível ler o armazenamento local. Reabra o atendimento para tentar recuperar o rascunho.');
          }
        }
        if (!ativo || (identidade && !identidade.vigente())) return;
        preencher(a);
        if (!identidade && a.status === 'em_andamento') setErroRascunho('Não foi possível identificar a sessão para salvar o rascunho local.');
        if (podePersistir && identidade) {
          escopoAtivo.current = identidade;
          setEscopoLocal(identidade);
          setRecuperacao(r);
        }
      };
      if (!('atendimentos' in dados)) {
        await abrirConfirmado(dados);
        return;
      }
      setDemonstracao(!!dados.demonstracao);
      if (dados.em_andamento) {
        const emAndamento = dados.em_andamento;
        const inicioMs = Date.parse(emAndamento.inicio);
        const prazoVencido = Platform.OS !== 'web' && perfil === 'parceiro' && !id &&
          !emAndamento.cliente && Number.isFinite(inicioMs) && Date.now() - inicioMs >= PRAZO_SELECAO_CLIENTE_MS;
        if (prazoVencido) {
          if (identidade?.vigente() && pertenceAoEscopo(identidade, emAndamento)) {
            const rascunho = await rascunhos.ler(identidade);
            if (rascunho && corresponde(rascunho, emAndamento) && rascunho.campos.cliente?.id) {
              const atualizado = await parte3Api.salvar(emAndamento.id, { cliente_id: rascunho.campos.cliente.id });
              await abrirConfirmado(atualizado);
              return;
            }
          }
          const resultado = await parte3Api.expirarSemCliente(emAndamento.id);
          if (resultado.excluido) {
            const novo = await parte3Api.iniciar();
            await abrirConfirmado(novo);
            return;
          }
          await abrirConfirmado(await parte3Api.atendimento(emAndamento.id));
          return;
        }
        await abrirConfirmado(emAndamento);
        return;
      }

      setAtendimento(null);
      const promessa = inicioPendente.current ?? parte3Api.iniciar();
      inicioPendente.current = promessa;
      let novo: Atendimento;
      try {
        novo = await promessa;
      } catch (e) {
        // Só recupera atendimento existente em conflitos de concorrência.
        // RF18 deve chegar ao aviso da tela, sem consultar a agenda novamente.
        if (!(e instanceof ErroApi && e.status === 409 &&
          ['atendimento_sobreposto', 'registro_duplicado'].includes(e.codigo))) throw e;
        const agendaAtual = await parte3Api.agenda();
        if (!agendaAtual.em_andamento) throw e;
        novo = agendaAtual.em_andamento;
      } finally {
        if (inicioPendente.current === promessa) inicioPendente.current = null;
      }
      if (!ativo) return;
      await abrirConfirmado(novo);
    };
    carregar().catch((e) => { if (ativo) exibirErro(e); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; escopoAtivo.current = null; versaoTela.current += 1; };
  }, [exibirErro, id, tentativa]));

  useEffect(() => {
    if (!prazoEsgotado || !atendimento) {
      expiracaoPrazoTentada.current = null;
      return;
    }
    if (expiracaoPrazoTentada.current === atendimento.id) return;
    const alvo = atendimento;
    expiracaoPrazoTentada.current = alvo.id;
    let ativo = true;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    const tentarNovamente = () => {
      expiracaoPrazoTentada.current = null;
      temporizador = setTimeout(() => {
        if (ativo) setTentativaExpiracaoPrazo((atual) => atual + 1);
      }, 2000);
    };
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
            setAtendimento((atual) => atual?.id === atualizado.id ? { ...atual, cliente: atualizado.cliente } : atual);
            setCliente(atualizado.cliente);
            return;
          }
        }

        const resultado = await parte3Api.expirarSemCliente(alvo.id);
        if (!ativo) return;
        if (resultado.excluido) {
          if (escopo && escopo.vigente()) {
            try { await rascunhos.remover(escopo, alvo); }
            catch { if (ativo) setErroRascunho('O atendimento expirou, mas não foi possível limpar o rascunho local.'); }
          }
          if (ativo) router.replace(agendaRota);
          return;
        }

        const atual = await parte3Api.atendimento(alvo.id);
        if (!ativo) return;
        if (atual.status === 'em_andamento' && atual.cliente) {
          setAtendimento(atual);
          setCliente(atual.cliente);
          setAviso('Cliente confirmado; o atendimento foi preservado.');
          return;
        }
        if (atual.status !== 'em_andamento') {
          router.replace(agendaRota);
          return;
        }
        tentarNovamente();
      } catch (falha) {
        if (ativo) {
          exibirErro(falha, 'Não foi possível expirar o atendimento');
          tentarNovamente();
        }
      }
    };
    void expirar();
    return () => {
      ativo = false;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [agendaRota, atendimento, exibirErro, prazoEsgotado, router, tentativaExpiracaoPrazo]);

  // Sem debounce: preserva inclusive seleções ainda em trânsito. Não gravar antes
  // da decisão de recuperação nem durante a troca de atendimento/sessão.
  useEffect(() => {
    if (!escopoLocal || !escopoLocal.vigente() || escopoAtivo.current !== escopoLocal || !atendimento || carregando || recuperacao || decidindoRascunho) return;
    if (!pertenceAoEscopo(escopoLocal, atendimento)) return;
    const r = criarRascunho(atendimento, { cliente, servicos: selecionados, produtos: produtosSelecionados,
      pagamento: atendimento.forma_pagamento, valorRecebido: '', linhasPagamento, linhasConfirmadas: linhasDoAtendimento(atendimento), observacoes, comprovantePendente: !!arquivo || comprovanteRestaurar });
    const operacao = r ? rascunhos.salvar(escopoLocal, r) : rascunhos.remover(escopoLocal, atendimento);
    operacao.then(() => {
      if (escopoAtivo.current === escopoLocal) setErroRascunho('');
    }).catch(() => {
      if (escopoAtivo.current === escopoLocal) setErroRascunho('Não foi possível salvar o rascunho neste dispositivo. Mantenha a tela aberta e tente novamente.');
    });
  }, [escopoLocal, atendimento, carregando, recuperacao, decidindoRascunho, cliente, selecionados, produtosSelecionados, linhasPagamento, observacoes, arquivo, comprovanteRestaurar]);

  async function decidirRascunho(restaurar: boolean) {
    if (!recuperacao || !atendimento || !escopoLocal || !escopoLocal.vigente() || decidindoRascunho || escopoAtivo.current !== escopoLocal) return;
    const versao = versaoTela.current;
    setDecidindoRascunho(true);
    try {
      // Reconsulta também no momento da decisão: a venda pode ter sido encerrada
      // enquanto a pergunta de recuperação estava visível.
      const atual = await parte3Api.atendimento(atendimento.id);
      if (versaoTela.current !== versao || !escopoLocal.vigente()) return;
      if (atual.status !== 'em_andamento' || !pertenceAoEscopo(escopoLocal, atual) || !corresponde(recuperacao, atual) || !restaurar) {
        await rascunhos.remover(escopoLocal, recuperacao);
        if (versaoTela.current !== versao) return;
        preencher(atual);
        setArquivo(null);
        setRecuperacao(null);
        setAviso(atual.status !== 'em_andamento' ? 'O atendimento já foi encerrado no servidor. O rascunho não foi reaplicado.' : 'Dados atuais do servidor carregados.');
        return;
      }
      preencher(atual);
      const c = recuperacao.campos;
      if (c.cliente !== undefined) {
        const clienteAtual = c.cliente ? await parte3Api.clienteAtivo(c.cliente.id).catch((e: unknown) => {
          if (e instanceof ErroApi && e.status === 404) return null;
          throw e;
        }) : null;
        if (versaoTela.current !== versao || !escopoLocal.vigente()) return;
        setCliente(clienteAtual);
      }
      let itensAusentes = false;
      if (c.servicos !== undefined) {
        const validos = c.servicos.filter(id => servicos.some(s => s.id === id && s.ativo) || atual.servicos.some(s => s.id === id));
        itensAusentes = validos.length !== c.servicos.length;
        setSelecionados(validos);
      }
      if (c.produtos !== undefined) {
        // Preços locais não são oficiais. Reaproveitar os snapshots do servidor ou
        // do catálogo, mantendo itens indisponíveis visíveis para revisão.
        setProdutosSelecionados(c.produtos.map(p => {
          const oficial = atual.produtos.find(x => x.produto_id !== null && x.produto_id === p.produto_id);
          const catalogo = produtos.find(x => x.id === p.produto_id);
          return { ...p, nome: oficial?.nome ?? catalogo?.nome ?? p.nome, preco_unitario: oficial?.preco_unitario ?? catalogo?.preco ?? p.preco_unitario };
        }));
      }
      if (c.linhasPagamento !== undefined) setLinhasPagamento(c.linhasPagamento);
      else if (c.pagamento !== undefined || c.valorRecebido !== undefined) {
        const forma = c.pagamento === undefined ? atual.forma_pagamento : c.pagamento;
        setLinhasPagamento(forma && forma !== 'misto' ? [{...linhaPagamento(forma), recebido:c.valorRecebido??'', nsu:forma===atual.forma_pagamento?atual.nsu??'':''}] : []);
      }
      if (c.observacoes !== undefined) setObservacoes(c.observacoes);
      setComprovanteRestaurar(!!c.comprovantePendente && !arquivo);
      setRecuperacao(null);
      setAviso('Rascunho recuperado. Revise os dados e confirme a seleção se houver alterações antes de encerrar.' + (itensAusentes ? ' Há serviços do rascunho que não estão mais disponíveis; revise a seleção.' : ''));
    } catch (e) { if (versaoTela.current === versao) exibirErro(e, 'Não foi possível recuperar o rascunho'); }
    finally { if (versaoTela.current === versao) setDecidindoRascunho(false); }
  }

  useEffect(() => {
    if (restaurar !== '1' || !recuperacao || !atendimento || !escopoLocal || !escopoLocal.vigente() ||
      escopoAtivo.current !== escopoLocal || carregando || decidindoRascunho ||
      recuperacaoAutomaticaTentada.current === recuperacao.id) return;
    recuperacaoAutomaticaTentada.current = recuperacao.id;
    void decidirRascunho(true);
  }, [restaurar, recuperacao, atendimento, escopoLocal, carregando, decidindoRascunho]);

  useEffect(() => {
    const consulta = buscaCliente.trim();
    if (!podeEditar || consulta.length < 2) return;

    let ativo = true;
    const temporizador = setTimeout(() => {
      parte3Api.buscarCliente(consulta)
        .then((clientes) => {
          if (ativo) setResultadoBusca({ consulta, clientes });
        })
        .catch((e) => {
          if (ativo) {
            setResultadoBusca({ consulta, clientes: [], erro: true });
            exibirErro(e);
          }
        });
    }, 250);
    return () => {
      ativo = false;
      clearTimeout(temporizador);
    };
  }, [buscaCliente, exibirErro, podeEditar]);

  function alterarBuscaCliente(texto: string) {
    setBuscaCliente(texto);
    setResultadoBusca(null);
    const consulta = texto.trim();
    if (/^[\d.\-\s]+$/.test(consulta)) {
      setCpfNovo(consulta.replace(/\D/g, '').slice(0, 11));
      setNomeNovo('');
    } else {
      setNomeNovo(consulta);
      setCpfNovo('');
    }
    setTelefoneNovo('');
  }

  function selecionarCliente(selecionado: Cliente) {
    setCliente(selecionado);
    setBuscaCliente('');
    setResultadoBusca(null);
    setErro('');
    setAviso(`Cliente selecionado: ${selecionado.nome_completo}`);
    if (Platform.OS !== 'web' && perfil === 'parceiro' && atendimento?.status === 'em_andamento') {
      void parte3Api.salvar(atendimento.id, { cliente_id: selecionado.id })
        .then((atualizado) => {
          setAtendimento((anterior) => anterior?.id === atualizado.id ? { ...anterior, cliente: atualizado.cliente } : anterior);
        })
        .catch((falha: unknown) => exibirErro(falha, 'Não foi possível sincronizar o cliente; a seleção ficou salva no rascunho local'));
    }
  }

  async function cadastrarCliente() {
    const cpf = cpfNovo.replace(/\D/g, '');
    if (cpf.length !== 11) { setErro('Informe os 11 dígitos do CPF do novo cliente.'); return; }
    if (!nomeNovo.trim()) { setErro('Informe o nome completo do cliente.'); return; }
    setSalvando(true);
    setErro('');
    try {
      const telefone = telefoneNovo.replace(/\D/g, '');
      const c = await parte3Api.cadastrarCliente({
        cpf,
        nome_completo: nomeNovo.trim(),
        ...(telefone ? { telefone } : {}),
      });
      selecionarCliente(c);
      setCpfNovo('');
      setNomeNovo('');
      setTelefoneNovo('');
      setAviso('Cliente cadastrado e selecionado para o atendimento.');
    } catch (e) { exibirErro(e); }
    finally { setSalvando(false); }
  }

  async function sincronizarSelecao(proxima: SelecaoAtendimento) {
    if (!atendimento || bloqueado || carregando || salvando || encerramentoPendente.current || selecaoPendente.current) return;
    setSelecionados(proxima.servicos);
    setProdutosSelecionados(proxima.produtos);
    setErroResumo('');
    setErroPagamento('');
    // Um atendimento registrado é corrigido de forma atômica, com o pagamento.
    if (corrigindo) return;
    const versao = versaoTela.current;
    let promessa: Promise<Atendimento> | null = null;
    try {
      const dados = dadosSelecao(atendimento, proxima, camposIncertos.current);
      if (!Object.keys(dados).length) return;
      setSincronizando(true);
      // Se houver falha de transporte, a gravação pode ter sido aplicada.
      camposIncertos.current = { servicos: dados.servicos !== undefined, produtos: dados.produtos !== undefined };
      promessa = parte3Api.salvar(atendimento.id, dados);
      selecaoPendente.current = promessa;
      const salvo = await promessa;
      if (versaoTela.current !== versao) return;
      // Somente o servidor confirma os itens, preços e totais. Não sobrescrever
      // cliente, observações, pagamento ou comprovante ainda em preenchimento.
      camposIncertos.current = { servicos: false, produtos: false };
      if (salvo.status !== 'em_andamento') { preencher(salvo); return; }
      setAtendimento(salvo);
      const confirmada = selecaoConfirmada(salvo);
      setSelecionados(confirmada.servicos);
      setProdutosSelecionados(confirmada.produtos);
    } catch (e) {
      if (versaoTela.current !== versao) return;
      setErroResumo(mensagemErro(e));
      if (e instanceof ErroApi && e.status === 401) setRequerLogin(true);
    } finally {
      if (selecaoPendente.current === promessa) selecaoPendente.current = null;
      if (versaoTela.current === versao) setSincronizando(false);
    }
  }

  function trocarServico(idServico: string) {
    const proximos = alternarServico(selecionados, idServico, servicosExibidos);
    if (proximos.length > 20) { setErro('Selecione no máximo 20 serviços.'); return; }
    void sincronizarSelecao({ ...selecao, servicos: proximos });
  }

  function trocarQuantidade(produto: Produto, delta: 1 | -1) {
    const proximos = alterarQuantidade(produtosSelecionados, produto, delta);
    if (proximos !== produtosSelecionados) void sincronizarSelecao({ ...selecao, produtos: proximos });
  }

  function removerProdutoIndisponivel(produto: ProdutoAtendimento) {
    void sincronizarSelecao({ ...selecao, produtos: produtosSelecionados.filter((p) => p !== produto) });
  }

  function restaurarSelecao() {
    if (!atendimento || selecaoPendente.current || encerramentoPendente.current) return;
    // Um erro de transporte pode ocorrer depois de o servidor gravar. Reconsultar
    // em vez de assumir que o último snapshot local ainda é o oficial.
    const versao = versaoTela.current;
    setSincronizando(true);
    const promessa = parte3Api.atendimento(atendimento.id);
    selecaoPendente.current = promessa;
    promessa.then((a) => {
      if (versaoTela.current !== versao) return;
      if (a.status !== 'em_andamento') { preencher(a); return; }
      setAtendimento(a);
      const confirmada = selecaoConfirmada(a);
      setSelecionados(confirmada.servicos);
      setProdutosSelecionados(confirmada.produtos);
      camposIncertos.current = { servicos: false, produtos: false };
      setErroResumo('');
    }).catch((e) => {
      if (versaoTela.current === versao) {
        setErroResumo(mensagemErro(e));
        if (e instanceof ErroApi && e.status === 401) setRequerLogin(true);
      }
    }).finally(() => {
      if (selecaoPendente.current === promessa) selecaoPendente.current = null;
      if (versaoTela.current === versao) setSincronizando(false);
    });
  }

  async function recarregarProdutos() {
    const versao = versaoTela.current;
    try {
      const lista = await parte3Api.produtos();
      if (versaoTela.current === versao) { setProdutos(lista); setErroCatalogo(''); }
    } catch (e) {
      if (versaoTela.current === versao) {
        setErroCatalogo(mensagemErro(e));
        if (e instanceof ErroApi && e.status === 401) setRequerLogin(true);
      }
    }
  }

  async function selecionarComprovante(uri: string, nome: string, tipo: string, tamanho?: number, arquivoLocal?: Blob | null) {
    if (salvando || encerramentoPendente.current || uploadPendente.current) return;
    const versao = versaoTela.current;
    try {
      if (tamanho && tamanho > 6 * 1024 * 1024) {
        setErro('O arquivo deve ter até 6 MB.');
        return;
      }
      const binario = arquivoLocal || await (await fetch(uri)).blob();
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(tipo)) {
        setErro('Selecione um JPG, PNG ou PDF.'); return;
      }
      if (binario.size > 6 * 1024 * 1024) { setErro('O arquivo deve ter até 6 MB.'); return; }
      if (versaoTela.current !== versao || encerramentoPendente.current) return;
      setArquivo({ nome, tamanho: binario.size, tipo, arquivo: binario });
      setComprovanteRestaurar(false);
    } catch (e) { if (versaoTela.current === versao) exibirErro(e, 'Não foi possível preparar o comprovante'); }
  }

  async function escolherArquivo() {
    if (salvando || encerramentoPendente.current || uploadPendente.current) return;
    const versao = versaoTela.current;
    setErro('');
    try {
      const resultado = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'application/pdf'], copyToCacheDirectory: true, multiple: false,
      });
      if (resultado.canceled || !resultado.assets.length || versaoTela.current !== versao) return;
      const escolhido = resultado.assets[0];
      const tipo = escolhido.mimeType === 'image/jpg' ? 'image/jpeg' :
        ['image/jpeg', 'image/png', 'application/pdf'].includes(escolhido.mimeType || '') ? escolhido.mimeType! :
        /\.pdf$/i.test(escolhido.name) ? 'application/pdf' :
        /\.png$/i.test(escolhido.name) ? 'image/png' :
        /\.jpe?g$/i.test(escolhido.name) ? 'image/jpeg' : '';
      await selecionarComprovante(escolhido.uri, escolhido.name, tipo, escolhido.size, escolhido.file);
    } catch (e) { if (versaoTela.current === versao) exibirErro(e, 'Não foi possível abrir os arquivos'); }
  }

  async function tirarFotoComprovante() {
    if (salvando || encerramentoPendente.current || uploadPendente.current) return;
    const versao = versaoTela.current;
    setErro('');
    try {
      const permissao = await ImagePicker.requestCameraPermissionsAsync();
      if (!permissao.granted) {
        setErro(permissao.canAskAgain
          ? 'Permita o acesso à câmera para fotografar o comprovante.'
          : 'O acesso à câmera está bloqueado. Habilite-o nas configurações do dispositivo.');
        return;
      }
      const resultado = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (resultado.canceled || !resultado.assets.length || versaoTela.current !== versao) return;
      const foto = resultado.assets[0];
      const contexto = ImageManipulator.manipulate(foto.uri, { maxWidth: 2048, maxHeight: 2048 });
      try {
        const imagem = await contexto.renderAsync();
        try {
          const jpeg = await imagem.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
          if (versaoTela.current !== versao || encerramentoPendente.current) return;
          if (!jpeg.base64) throw new Error('Não foi possível converter a foto para JPEG.');
          const bytes = bytesDaBase64(jpeg.base64);
          if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
            throw new Error('A câmera não gerou um JPEG válido. Tente tirar a foto novamente.');
          }
          const arquivoJpeg = new Blob([bytes], { type: 'image/jpeg' });
          await selecionarComprovante(jpeg.uri, `comprovante-${Date.now()}.jpg`, 'image/jpeg', arquivoJpeg.size, arquivoJpeg);
        } finally {
          imagem.release();
        }
      } finally {
        contexto.release();
      }
    } catch (e) { if (versaoTela.current === versao) exibirErro(e, 'Não foi possível abrir a câmera'); }
  }

  async function enviarArquivo(idAtendimento: string) {
    if (!arquivo) return;
    const comprovante = await enviarComprovante(idAtendimento, arquivo.arquivo, arquivo.tipo, atendimento?.revisao);
    setAtendimento((atual) => atual?.id === idAtendimento ? { ...atual, ...comprovante } : atual);
    setArquivo((atual) => atual === arquivo ? null : atual);
  }

  function dadosFormulario(): EditarAtendimento {
    // A seleção já foi gravada e confirmada. Não reenviar e reprecificar os itens.
    return { cliente_id: cliente?.id || null, observacoes,
      pagamentos: montarPagamentosRecebidos(linhasPagamento, atendimento!.valor_total) };
  }

  async function encerrarAtendimento() {
    if (!atendimento || salvando || bloqueado || carregando || encerramentoPendente.current || uploadPendente.current || selecaoPendente.current) return;
    if (recuperacao || comprovanteRestaurar) return setErro('Resolva a recuperação do rascunho e do comprovante antes de encerrar.');
    if (resumoPendente) return setErro('Confirme o resumo antes de encerrar o atendimento.');
    if (!cliente) return setErro('Selecione ou cadastre um cliente antes de encerrar.');
    if (!selecionados.length) return setErro('Selecione pelo menos um serviço.');
    if (!linhasPagamento.length) return setErro('Selecione a forma de pagamento.');
    let dados: EditarAtendimento;
    try { dados = dadosFormulario(); }
    catch (e) { setErroPagamento(mensagemErro(e)); return; }
    encerramentoPendente.current = true;
    const versao = versaoTela.current;
    setSalvando(true); setErro(''); setAviso(''); setErroPagamento('');
    let chamouEncerramento = false;
    const escopoEncerramento = escopoLocal;
    const concluir = (encerrado: Atendimento) => {
      if (escopoEncerramento && pertenceAoEscopo(escopoEncerramento, encerrado)) {
        if (escopoAtivo.current === escopoEncerramento) escopoAtivo.current = null;
        void rascunhos.remover(escopoEncerramento, encerrado).catch(() => undefined);
      }
      if (versaoTela.current !== versao) return;
      // A agenda exibe o resultado consultado na API, sem parâmetros monetários na URL.
      preencher(encerrado);
      router.replace({ pathname: agendaRota, params: { data: diaDoAtendimento(encerrado), encerrado: encerrado.id } });
    };
    try {
      if (arquivo) await enviarArquivo(atendimento.id);
      if (versaoTela.current !== versao) return;
      chamouEncerramento = true;
      const encerrado = await parte3Api.encerrar(atendimento.id, dados);
      concluir(encerrado);
    } catch (e) {
      if (versaoTela.current !== versao) return;
      if (e instanceof ErroApi && e.codigo === 'valor_recebido_insuficiente') {
        setErroPagamento(mensagemErro(e));
        // A seleção pode ter mudado no servidor desde o último resumo.
        try {
          const atual = await parte3Api.atendimento(atendimento.id);
          if (versaoTela.current !== versao) return;
          if (atual.status !== 'em_andamento') { preencher(atual); return; }
          setAtendimento(atual);
          const confirmada = selecaoConfirmada(atual);
          setSelecionados(confirmada.servicos);
          setProdutosSelecionados(confirmada.produtos);
        } catch { /* preservar o formulário e o erro original */ }
        return;
      }
      // Uma resposta perdida não significa que a venda não foi registrada.
      if (chamouEncerramento && (!(e instanceof ErroApi) || e.status >= 500 || e.codigo === 'atendimento_fechado')) {
        try {
          const atual = await parte3Api.atendimento(atendimento.id);
          if (versaoTela.current !== versao) return;
          if (atual.fim && ['registrado', 'validado_recepcao', 'validado_dono'].includes(atual.status)) { concluir(atual); return; }
        } catch { /* exibir o erro original e permitir recuperação */ }
      }
      if (versaoTela.current === versao) exibirErro(e);
    } finally { encerramentoPendente.current = false; setSalvando(false); }
  }

  async function salvarCorrecao() {
    if (!atendimento || !corrigindo || correcaoIncerta || selecaoOcupada || encerramentoPendente.current || uploadPendente.current) return;
    if (!cliente || !selecionados.length || !linhasPagamento.length) return setErro('Informe cliente, serviços e pagamento antes de salvar.');
    let dados: EditarAtendimento;
    try {
      dados = { ...dadosSelecao(atendimento, selecao), cliente_id: cliente.id, observacoes,
        ...(!atendimento.pagamentos && !resumoPendente && JSON.stringify(linhasPagamento) === JSON.stringify(linhasDoAtendimento(atendimento)) && atendimento.forma_pagamento && atendimento.forma_pagamento !== 'misto'
          ? (atendimento.forma_pagamento === 'dinheiro' && atendimento.valor_recebido == null ? { forma_pagamento: 'dinheiro' as const, valor_recebido: null, nsu: null } : dadosPagamento(atendimento.forma_pagamento, linhasPagamento[0]?.recebido ?? '', atendimento.valor_total, atendimento))
          : { pagamentos: montarPagamentosRecebidos(linhasPagamento, resumoPendente ? null : atendimento.valor_total) }) };
    } catch (e) { setErroPagamento(mensagemErro(e)); return; }
    const versao = versaoTela.current;
    encerramentoPendente.current = true;
    setSalvando(true); setErro(''); setAviso(''); setErroPagamento('');
    try {
      const salvo = await parte3Api.salvar(atendimento.id, dados);
      if (versaoTela.current !== versao) return;
      preencher(salvo);
      setAviso('Correção salva. Confira o total e o troco. Se o comprovante deixou de estar vigente, anexe um que corresponda à venda atual.');
    } catch (e) {
      if (versaoTela.current !== versao) return;
      if (e instanceof ErroApi && e.codigo === 'valor_recebido_insuficiente') setErroPagamento(mensagemErro(e));
      else exibirErro(e);
      if (e instanceof ErroApi && e.codigo === 'atendimento_fechado') {
        try {
          const atual = await parte3Api.atendimento(atendimento.id);
          if (versaoTela.current === versao) { preencher(atual); setArquivo(null); }
        } catch { /* manter erro e não presumir sucesso */ }
      } else if (!(e instanceof ErroApi) || e.status >= 500) {
        setAviso('Não foi possível confirmar a gravação. Recarregue o atendimento antes de tentar novamente.');
        // Não repetir uma correção de resultado incerto nem afirmar que foi salva.
        setCorrecaoIncerta(true);
        setErroResumo('Gravação não confirmada. Recarregue o atendimento.');
      }
    } finally { encerramentoPendente.current = false; setSalvando(false); }
  }

  async function anexarDepois() {
    if (!atendimento || !arquivo || salvando || uploadPendente.current || encerramentoPendente.current) return;
    uploadPendente.current = true;
    const versao = versaoTela.current;
    setSalvando(true); setErro('');
    try {
      await enviarArquivo(atendimento.id);
      const atual = await parte3Api.atendimento(atendimento.id);
      if (versaoTela.current === versao) { preencher(atual); setAviso('Comprovante enviado com sucesso.'); }
    } catch (e) { if (versaoTela.current === versao) exibirErro(e); }
    finally { uploadPendente.current = false; setSalvando(false); }
  }

  return (
    <ScrollView style={estilos.tela} contentContainerStyle={estilos.pagina} keyboardShouldPersistTaps="handled">
      <View style={estilos.cabecalho}>
        <Pressable accessibilityRole="button" disabled={salvando} onPress={() => router.replace(agendaRota)}><Text style={estilos.link}>‹ Voltar para agenda</Text></Pressable>
        <Text style={estilos.marca}>BARBERFLOW  /  ATENDIMENTOS</Text>
        <Text style={estilos.titulo}>{corrigindo ? 'Corrigir atendimento registrado' : bloqueado ? 'Resumo do atendimento' : atendimento ? 'Atendimento em andamento' : 'Novo atendimento'}</Text>
        <Text style={estilos.subtitulo}>Registre cliente, serviços, produtos, pagamento e comprovante em uma única ficha.</Text>
      </View>
      {demonstracao ? <Text style={estilos.demo}>AMBIENTE DE TESTE · Dados temporários, sem gravação real no Supabase.</Text> : null}
      {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text> : null}
      {requerLogin ? <Botao titulo="Ir para o login e continuar" onPress={() => router.replace('/acesso/login')} /> : null}
      {aviso ? <Text style={estilos.aviso}>{aviso}</Text> : null}
      {erroRascunho ? <Text accessibilityRole="alert" style={estilos.erro}>{erroRascunho}</Text> : null}
      {carregando ? <ActivityIndicator color={cores.cobalto} size="large" /> : null}

      {!carregando && !atendimento && erro && !requerLogin
        ? <Botao titulo="Tentar novamente" onPress={() => setTentativa((atual) => atual + 1)} />
        : null}

      {!carregando && atendimento && recuperacao && restaurar === '1' ? <View style={estilos.recuperandoRascunho}>
        <ActivityIndicator color={cores.cobalto} />
        <Text style={estilos.suave}>Recuperando o atendimento e as seleções salvas…</Text>
      </View> : null}
      {!carregando && atendimento && recuperacao && restaurar !== '1' ? <Card>
        <Text style={estilos.secao}>Rascunho encontrado neste dispositivo</Text>
        <Text style={estilos.suave}>Há informações não confirmadas deste atendimento. O servidor foi consultado. Você pode continuar o preenchimento ou descartar apenas os dados locais e usar a versão salva no servidor.</Text>
        <Botao titulo={decidindoRascunho ? 'Verificando…' : 'Continuar rascunho'} onPress={() => void decidirRascunho(true)} desabilitado={decidindoRascunho} />
        <Botao titulo="Descartar rascunho local" variante="secundario" onPress={() => void decidirRascunho(false)} desabilitado={decidindoRascunho} />
      </Card> : null}
      {!carregando && atendimento && !recuperacao ? (
        <>
          <Card>
            <View style={estilos.linha}><Text style={estilos.secao}>Dados gerais</Text><Text style={estilos.status}>{statusNome(atendimento.status)}</Text></View>
            <Text style={estilos.suave}>Início: {horaLocal(atendimento.inicio)}  {atendimento.fim ? ` •  Término: ${horaLocal(atendimento.fim)}` : ''}</Text>
            <Text style={estilos.suave}>Profissional: {atendimento.barbeiro.nome_completo}</Text>
            {segundosPrazo !== null ? <View accessibilityLiveRegion="polite" style={prazoEsgotado ? estilos.prazoExpirado : estilos.prazoCliente}>
              <Text style={[estilos.prazoRotulo, prazoEsgotado && estilos.prazoExpiradoTexto]}>TEMPO PARA SELECIONAR CLIENTE</Text>
              <Text style={[estilos.prazoContagem, prazoEsgotado && estilos.prazoExpiradoTexto]}>{textoPrazo}</Text>
              <Text style={[estilos.prazoDescricao, prazoEsgotado && estilos.prazoExpiradoTexto]}>
                {prazoEsgotado ? 'Prazo encerrado. Removendo atendimento sem cliente...' : 'Selecione ou cadastre um cliente antes de chegar a zero.'}
              </Text>
            </View> : null}
          </Card>

          <Card>
            <Text style={estilos.secao}>01  ·  Cliente</Text>
            {cliente ? (
              <View style={estilos.selecionado}>
                <Text style={estilos.nome}>{cliente.nome_completo}</Text>
                {cliente.cpf ? <Text style={estilos.suave}>CPF: {cliente.cpf}</Text> : null}
                {podeEditar ? <Pressable onPress={() => setCliente(null)}><Text style={estilos.link}>Trocar cliente</Text></Pressable> : null}
              </View>
            ) : !podeEditar ? <Text style={estilos.suave}>Cliente não informado.</Text> : null}
            {podeEditar ? (
              <>
                <Campo
                  rotulo="Buscar cliente por nome ou CPF"
                  valor={buscaCliente}
                  onChangeText={alterarBuscaCliente}
                  placeholder="Digite o nome ou CPF"
                  autoCapitalize="words"
                />
                {buscandoClientes ? <ActivityIndicator color={cores.cobalto} /> : null}
                {buscaAtual && buscaAtual.clientes.length > 0 ? (
                  <View style={estilos.dropdown}>
                    {buscaAtual.clientes.map((resultado) => (
                      <Pressable
                        key={resultado.id}
                        accessibilityRole="button"
                        onPress={() => selecionarCliente(resultado)}
                        style={estilos.opcaoCliente}
                      >
                        <Text style={estilos.nome}>{resultado.nome_completo}</Text>
                        <Text style={estilos.suave}>CPF: {formatarCpf(resultado.cpf)}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {buscaSemResultados ? <View style={estilos.grupo}>
                  <Text style={estilos.rotulo}>NOVO CLIENTE</Text>
                  <Text style={estilos.suave}>Nenhum cliente encontrado. Preencha os dados para cadastrá-lo e vinculá-lo ao atendimento.</Text>
                  <Campo
                    rotulo="Nome completo"
                    valor={nomeNovo}
                    onChangeText={setNomeNovo}
                    placeholder="Nome do cliente"
                    autoCapitalize="words"
                  />
                  <Campo
                    rotulo="CPF"
                    valor={formatarCpf(cpfNovo)}
                    onChangeText={(texto) => setCpfNovo(digitos(texto).slice(0, 11))}
                    placeholder="000.000.000-00"
                    keyboardType="numeric"
                    maxLength={14}
                  />
                  <Campo
                    rotulo="Telefone (opcional)"
                    valor={formatarTelefone(telefoneNovo)}
                    onChangeText={(texto) => setTelefoneNovo(digitos(texto).slice(0, 11))}
                    placeholder="(83) 99999-9999"
                    keyboardType="phone-pad"
                    maxLength={15}
                  />
                  <Botao titulo="Cadastrar cliente e vincular ao atendimento" onPress={cadastrarCliente} desabilitado={salvando} />
                </View> : null}
              </>
            ) : null}
          </Card>

          <Card>
            <Text style={estilos.secao}>02  ·  Serviços executados</Text>
            {!bloqueado && !servicosAtivos.length ? (
              <View style={estilos.avisoServicos}>
                <Text style={estilos.avisoTexto}>Nenhum serviço cadastrado, solicite o cadastramento para prosseguir.</Text>
                {perfil === 'dono' ? <Botao titulo="Cadastrar serviços" onPress={() => router.push('/dono/servicos')} /> : null}
              </View>
            ) : null}
            {servicosExibidos.map((s) => (
              <Pressable key={s.id} disabled={bloqueado || selecaoOcupada || (!s.ativo && !selecionados.includes(s.id))} onPress={() => trocarServico(s.id)} style={[estilos.opcaoServico, selecionados.includes(s.id) && estilos.opcaoSelecionada]}>
                <View style={[estilos.checkbox, selecionados.includes(s.id) && estilos.checkboxMarcado]}><Text style={estilos.checkTexto}>{selecionados.includes(s.id) ? '✓' : ''}</Text></View>
                <View style={{ flex: 1 }}><Text style={estilos.nome}>{s.nome}</Text>{!s.ativo ? <Text style={estilos.suave}>Inativo ou indisponível</Text> : null}</View>
                <Text style={estilos.valor}>{dinheiro(Number(s.preco))}</Text>
              </Pressable>
            ))}
            {!bloqueado ? <Text style={estilos.suave}>Combos substituem os serviços avulsos incluídos neles. Os valores são confirmados pela API.</Text> : null}
          </Card>

          <Card>
            <Text style={estilos.secao}>03  ·  Produtos extras</Text>
            {bloqueado ? (
              atendimento.produtos.length ? atendimento.produtos.map((p, i) => (
                <View key={`${p.produto_id ?? 'historico'}-${i}`} style={estilos.linha}>
                  <View style={{ flex: 1 }}><Text style={estilos.nome}>{p.nome}</Text><Text style={estilos.suave}>{p.quantidade} × {dinheiro(p.preco_unitario)}</Text></View>
                </View>
              )) : <Text style={estilos.suave}>Nenhum produto neste atendimento.</Text>
            ) : (
              <>
                {erroCatalogo ? <>
                  <Text accessibilityRole="alert" style={estilos.erro}>Não foi possível carregar os produtos: {erroCatalogo}</Text>
                  <Botao titulo="Recarregar produtos" variante="secundario" onPress={recarregarProdutos} desabilitado={selecaoOcupada} />
                </> : !produtosAtivos.length ? <Text style={estilos.suave}>Nenhum produto ativo cadastrado. Você pode continuar apenas com serviços.</Text> : null}
                {produtosAtivos.map((p) => {
                  const quantidade = produtosSelecionados.find((item) => item.produto_id === p.id)?.quantidade ?? 0;
                  const podeAdicionar = !selecaoOcupada && quantidade < 99 && (quantidade > 0 || produtosSelecionados.length < 20);
                  return <View key={p.id} style={[estilos.opcaoServico, quantidade > 0 && estilos.opcaoSelecionada]}>
                    <View style={{ flex: 1 }}><Text style={estilos.nome}>{p.nome}</Text><Text style={estilos.suave}>{dinheiro(p.preco)} / un.</Text></View>
                    <View style={estilos.controleQuantidade}>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Diminuir quantidade de ${p.nome}`} disabled={selecaoOcupada || quantidade === 0} onPress={() => trocarQuantidade(p, -1)} style={[estilos.botaoQuantidade, (selecaoOcupada || quantidade === 0) && estilos.faseDesabilitada]}><Text style={estilos.nome}>−</Text></Pressable>
                      <Text accessibilityLabel={`Quantidade de ${p.nome}: ${quantidade}`} style={estilos.quantidade}>{quantidade}</Text>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Aumentar quantidade de ${p.nome}`} disabled={!podeAdicionar} onPress={() => trocarQuantidade(p, 1)} style={[estilos.botaoQuantidade, !podeAdicionar && estilos.faseDesabilitada]}><Text style={estilos.nome}>+</Text></Pressable>
                    </View>
                  </View>;
                })}
                {produtosIndisponiveis.map((p, i) => <View key={`${p.produto_id ?? 'historico'}-${i}`} style={estilos.opcaoServico}>
                  <View style={{ flex: 1 }}><Text style={estilos.nome}>{p.nome}</Text><Text style={estilos.suave}>{p.quantidade} × {dinheiro(p.preco_unitario)} · {erroCatalogo ? 'Catálogo indisponível' : 'Fora do catálogo ativo'}</Text></View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remover ${p.nome}`} disabled={selecaoOcupada || !!erroCatalogo} onPress={() => removerProdutoIndisponivel(p)}><Text style={estilos.link}>Remover</Text></Pressable>
                </View>)}
                <Text style={estilos.suave}>Produtos são opcionais. Até 20 produtos distintos, com 1 a 99 unidades de cada.</Text>
              </>
            )}
          </Card>

          <Card>
            <Text style={estilos.secao}>04  ·  Resumo</Text>
            {resumoPendente ? <>
              {sincronizando ? <View style={estilos.linha}><Text style={estilos.suave}>Atualizando resumo com a API…</Text><ActivityIndicator color={cores.cobalto} /></View> : <>
                <Text accessibilityRole="alert" style={estilos.erro}>{erroResumo || 'A seleção ainda não foi confirmada pela API.'}</Text>
                {!corrigindo ? <>
                  <Botao titulo="Confirmar seleção novamente" onPress={() => void sincronizarSelecao(selecao)} desabilitado={selecaoOcupada} />
                  <Botao titulo="Recuperar seleção salva" variante="secundario" onPress={restaurarSelecao} desabilitado={selecaoOcupada} />
                </> : <Text style={estilos.suave}>Salve a correção para confirmar os novos totais junto com o pagamento. Último total confirmado: {dinheiro(atendimento.valor_total)}.</Text>}
              </>}
              <Text style={estilos.suave}>O total será exibido após a confirmação da API.</Text>
            </> : <>
              <Text style={estilos.rotulo}>Serviços</Text>
              {atendimento.servicos.length ? atendimento.servicos.map((s, i) => <View key={`${s.id}-${i}`} style={estilos.linha}><Text style={[estilos.suave, { flex: 1 }]}>{s.nome}</Text><Text style={estilos.valor}>{dinheiro(s.preco)}</Text></View>) : <Text style={estilos.suave}>Nenhum serviço selecionado.</Text>}
              <View style={estilos.linha}><Text style={estilos.nome}>Subtotal de serviços</Text><Text style={estilos.valor}>{dinheiro(atendimento.valor_servicos)}</Text></View>
              <View style={estilos.grupo}>
                <Text style={estilos.rotulo}>Produtos</Text>
                {atendimento.produtos.length ? atendimento.produtos.map((p, i) => <View key={`${p.produto_id ?? 'historico'}-${i}`} style={estilos.linha}><Text style={[estilos.suave, { flex: 1 }]}>{p.nome} · {p.quantidade} × {dinheiro(p.preco_unitario)}</Text></View>) : <Text style={estilos.suave}>Nenhum produto selecionado.</Text>}
                <View style={estilos.linha}><Text style={estilos.nome}>Subtotal de produtos</Text><Text style={estilos.valor}>{dinheiro(atendimento.valor_produtos)}</Text></View>
              </View>
              <View style={estilos.total}><Text style={estilos.nome}>Valor total</Text><Text style={estilos.valorDestaque}>{dinheiro(atendimento.valor_total)}</Text></View>
              <Text style={estilos.suave}>Valores confirmados pela API.</Text>
            </>}
          </Card>

          <Card>
            <Text style={estilos.secao}>05  ·  Pagamento</Text>
            {podeEditar ? <PagamentoEditor linhas={linhasPagamento} onChange={v=>{setLinhasPagamento(v);setErroPagamento('');setErro('');}} total={resumoPendente?null:atendimento.valor_total} desabilitado={salvando} erro={erroPagamento} /> : detalhesPagamento(atendimento).map((texto,i)=><Text key={i} style={estilos.suave}>{texto}</Text>)}
            {pagamentoConfirmado && !corrigindo ? <View style={estilos.grupo}>
              <View style={estilos.linha}><Text style={estilos.nome}>Valor recebido em dinheiro</Text><Text style={estilos.valor}>{dinheiro(pagamentoConfirmado.recebido)}</Text></View>
              <View style={estilos.total}><Text style={estilos.nome}>Troco</Text><Text style={estilos.valorDestaque}>{dinheiro(pagamentoConfirmado.troco)}</Text></View>
            </View> : null}
            {!bloqueado ? <Campo rotulo="Observações (opcional)" valor={observacoes} onChangeText={setObservacoes} maxLength={500} placeholder="Detalhes adicionais do atendimento" />
              : atendimento.observacoes ? <Text style={estilos.suave}>Observações: {atendimento.observacoes}</Text> : null}
          </Card>

          <Card>
            <Text style={estilos.secao}>06  ·  Comprovante</Text>
            <Text style={estilos.suave}>Um comprovante para o total de serviços e produtos. JPG, PNG ou PDF até 6 MB. O comprovante fica protegido no Supabase Storage e é necessário para a recepção validar o atendimento.</Text>
            <View style={estilos.selecionado}>
              <Text style={atendimento.comprovante_anexado && !arquivo ? estilos.sucessoTexto : estilos.avisoTexto}>
                {arquivo ? 'Comprovante selecionado, aguardando envio' : atendimento.comprovante_anexado ? '✓ Comprovante anexado' : 'Sem comprovante enviado'}
              </Text>
              {atendimento.comprovante_url ? <Pressable onPress={() => Linking.openURL(atendimento.comprovante_url!)}><Text style={estilos.link}>Visualizar comprovante ↗</Text></Pressable> : null}
            </View>
            {comprovanteRestaurar && !bloqueado ? <View style={estilos.grupo}>
              <Text accessibilityRole="alert" style={estilos.erro}>O arquivo selecionado antes de fechar o aplicativo não foi armazenado. Selecione novamente o comprovante ou descarte a seleção anterior.</Text>
              <Botao titulo="Descartar seleção anterior" variante="secundario" onPress={() => setComprovanteRestaurar(false)} desabilitado={salvando} />
            </View> : null}
            {!corrigindo && (!bloqueado || atendimento.status === 'registrado') ? (
              <>
                {Platform.OS !== 'web' ? <Botao titulo="Tirar foto do comprovante" variante="secundario" onPress={tirarFotoComprovante} desabilitado={salvando} /> : null}
                <Botao titulo={arquivo || atendimento.comprovante_anexado ? "Substituir comprovante" : "Selecionar comprovante"} variante="secundario" onPress={escolherArquivo} desabilitado={salvando} />
                {arquivo ? <View style={estilos.grupo}><Text style={estilos.suave}>Selecionado: {arquivo.nome} ({Math.ceil(arquivo.tamanho / 1024)} KB)</Text><Botao titulo="Remover seleção" variante="secundario" desabilitado={salvando} onPress={() => setArquivo(null)} /></View> : null}
                {bloqueado && arquivo ? <Botao titulo="Enviar comprovante" onPress={anexarDepois} desabilitado={salvando} /> : null}
              </>
            ) : null}
            {corrigindo ? <Text style={estilos.suave}>Após salvar, confira se o comprovante corresponde ao novo total e substitua-o se necessário.</Text> : null}
          </Card>

          {bloqueado ? (
            <Card>
              <Text style={estilos.secao}>Atendimento {statusNome(atendimento.status).toLowerCase()}</Text>
              <Text style={estilos.suave}>Total: {dinheiro(atendimento.valor_total)}. Repasse do profissional: {dinheiro(atendimento.valor_barbeiro)}. Barbearia: {dinheiro(atendimento.valor_barbearia)}.</Text>
              {registrado ? <Botao titulo="Corrigir atendimento" onPress={() => { setArquivo(null); setEditandoRegistrado(true); setErro(''); setAviso(''); }} desabilitado={salvando} /> : null}
              <Botao titulo="Voltar para agenda" onPress={() => router.replace(agendaRota)} />
            </Card>
          ) : corrigindo ? (
            <View style={estilos.acoes}>
              {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text> : null}
              {erroPagamento ? <Text accessibilityRole="alert" style={estilos.erro}>{erroPagamento}</Text> : null}
              <Text style={estilos.suave}>O horário original e o status registrado serão preservados. A recepção pode validar a qualquer momento.</Text>
              <Botao titulo={salvando ? 'Salvando…' : 'Salvar correção'} onPress={salvarCorrecao} desabilitado={selecaoOcupada || correcaoIncerta} />
              <Botao titulo="Cancelar / recarregar atendimento" variante="secundario" onPress={() => setTentativa((atual) => atual + 1)} desabilitado={salvando} />
            </View>
          ) : (
            <View style={estilos.acoes}>
              {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text> : null}
              {erroPagamento ? <Text accessibilityRole="alert" style={estilos.erro}>{erroPagamento}</Text> : null}
              <Text style={estilos.suave}>Ao encerrar, o atendimento será enviado para a recepção. {arquivo ? 'O comprovante selecionado será enviado antes do encerramento.' : atendimento.comprovante_anexado ? 'O comprovante já está anexado.' : 'Sem comprovante, ele poderá ser registrado, mas não validado.'}</Text>
              <Botao titulo={salvando ? 'Encerrando…' : 'Encerrar atendimento'} onPress={encerrarAtendimento} desabilitado={selecaoOcupada || resumoPendente || comprovanteRestaurar} />
            </View>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.fundo },
  pagina: { width: '100%', maxWidth: 850, alignSelf: 'center', padding: 20, paddingBottom: 55, gap: 16 },
  cabecalho: { gap: 6, paddingVertical: 8 },
  marca: { color: cores.cobalto, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  titulo: { color: cores.marinho, fontSize: 27, fontWeight: '800', fontFamily: Platform.OS === 'web' ? 'Roboto Condensed' : undefined, textTransform: Platform.OS === 'web' ? 'uppercase' : undefined, letterSpacing: Platform.OS === 'web' ? 0.25 : undefined },
  subtitulo: { color: cores.textoSuave, fontSize: 14, lineHeight: 21 },
  secao: { color: cores.marinho, fontSize: 18, fontWeight: '700' },
  rotulo: { color: cores.marinho, fontSize: 16, fontWeight: '700' },
  nome: { color: cores.marinho, fontSize: 15, fontWeight: '700' },
  suave: { color: cores.textoSuave, fontSize: 13, lineHeight: 20 },
  link: { color: cores.cobalto, fontWeight: '700', fontSize: 14 },
  grupo: { gap: 12, borderTopColor: cores.borda, borderTopWidth: 1, marginTop: 6, paddingTop: 14 },
  selecionado: { borderRadius: raio.campo, backgroundColor: cores.fundo, padding: 14, gap: 6 },
  dropdown: { maxHeight: 260, borderWidth: 1, borderColor: cores.borda, borderRadius: raio.campo, overflow: 'hidden', backgroundColor: cores.branco },
  opcaoCliente: { padding: 12, gap: 3, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: cores.borda },
  avisoServicos: { gap: 12, padding: 14, borderRadius: raio.campo, backgroundColor: cores.avisoFundo },
  opcaoServico: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: cores.borda, borderRadius: raio.campo, padding: 14 },
  opcaoSelecionada: { borderColor: cores.cobalto, backgroundColor: cores.avisoFundo },
  checkbox: { height: 23, width: 23, borderWidth: 1, borderColor: cores.borda, borderRadius: 6, backgroundColor: cores.branco, alignItems: 'center', justifyContent: 'center' },
  checkboxDesabilitado: { backgroundColor: cores.fundo },
  checkboxMarcado: { backgroundColor: cores.cobalto, borderColor: cores.cobalto },
  checkTexto: { color: cores.marinho, fontWeight: '700', fontSize: 13 },
  valor: { color: cores.marinho, fontSize: 15, fontWeight: '700' },
  valorDestaque: { color: cores.cobalto, fontSize: 23, fontWeight: '800' },
  total: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  controleQuantidade: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  botaoQuantidade: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: cores.borda, borderRadius: raio.campo, backgroundColor: cores.branco },
  quantidade: { minWidth: 24, textAlign: 'center', fontSize: 15, fontWeight: '700', color: cores.marinho },
  formas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  forma: { flex: 1, minWidth: 90, borderWidth: 1, borderColor: cores.borda, paddingVertical: 13, paddingHorizontal: 10, borderRadius: raio.campo, alignItems: 'center' },
  formaAtiva: { backgroundColor: cores.marinho, borderColor: cores.cobalto },
  faseDesabilitada: { opacity: 0.65 },
  formaTexto: { color: cores.textoSuave, fontWeight: '700' }, formaTextoAtiva: { color: cores.branco },
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  status: { backgroundColor: cores.avisoFundo, color: cores.aviso, borderRadius: 8, padding: 7, fontWeight: '600', fontSize: 12, overflow: 'hidden' },
  prazoCliente: { backgroundColor: cores.avisoFundo, borderRadius: raio.campo, padding: 12, alignItems: 'center', gap: 3 },
  prazoExpirado: { backgroundColor: cores.erroFundo, borderRadius: raio.campo, padding: 12, alignItems: 'center', gap: 3 },
  prazoRotulo: { color: cores.aviso, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  prazoContagem: { color: cores.aviso, fontSize: 27, lineHeight: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  prazoDescricao: { color: cores.aviso, textAlign: 'center', fontWeight: '600' },
  prazoExpiradoTexto: { color: cores.erro },
  recuperandoRascunho: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, padding: 14 },
  acoes: { gap: 12 },
  erro: { backgroundColor: cores.erroFundo, color: cores.erro, borderRadius: raio.campo, padding: 12 },
  aviso: { backgroundColor: cores.okFundo, color: cores.ok, borderRadius: raio.campo, padding: 12 },
  demo: { backgroundColor: cores.avisoFundo, color: cores.aviso, borderRadius: raio.campo, padding: 12 },
  sucessoTexto: { color: cores.ok, fontWeight: '700' }, avisoTexto: { color: cores.aviso, fontWeight: '700' },
});
