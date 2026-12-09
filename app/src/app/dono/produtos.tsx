import { ComponentRef, useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import SeloStatus from '../../components/SeloStatus';
import { ErroApi } from '../../api/cliente';
import { Produto, produtosApi } from '../../api/produtos';
import { cores } from '../../theme';

type Aviso = { texto: string; erro: boolean } | null;
type Rascunho = { nome: string; preco: string };

function lerPreco(texto: string) {
  const n = Number(texto.replace(',', '.'));
  return texto.trim() !== '' && !isNaN(n) && n > 0 ? n : null;
}

function mostrarPreco(preco: number) {
  return preco.toFixed(2).replace('.', ',');
}

const chaveNome = (nome: string) => nome.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

export default function Produtos() {
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [rascunhos, setRascunhos] = useState<Record<string, Rascunho>>({});
  const [novoNome, setNovoNome] = useState('');
  const [novoPreco, setNovoPreco] = useState('');
  const [aviso, setAviso] = useState<Aviso>(null);
  const [confirmarExclusao, setConfirmarExclusao] = useState<string | null>(null);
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

  function rascunhoDe(p: Produto): Rascunho {
    return { nome: p.nome, preco: mostrarPreco(p.preco) };
  }

  function preencher(lista: Produto[]) {
    setProdutos(lista);
    const valores: Record<string, Rascunho> = {};
    lista.forEach((p) => (valores[p.id] = rascunhoDe(p)));
    setRascunhos(valores);
  }

  function trocarProduto(atualizado: Produto) {
    setProdutos((lista) => lista.map((p) => (p.id === atualizado.id ? atualizado : p)));
    setRascunhos((r) => ({ ...r, [atualizado.id]: rascunhoDe(atualizado) }));
  }

  function nomeJaUsado(nome: string, ignorarId?: string) {
    const chave = chaveNome(nome);
    return produtos.some((p) => p.id !== ignorarId && chaveNome(p.nome) === chave);
  }

  useFocusEffect(useCallback(() => {
    let ativo = true;
    produtosApi.listar()
      .then((lista) => { if (ativo) preencher(lista); })
      .catch((e) => { if (ativo) setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }); });
    return () => { ativo = false; };
  }, []));

  async function adicionar() {
    const nome = novoNome.trim().replace(/\s+/g, ' ');
    const preco = lerPreco(novoPreco);
    if (!nome || preco === null) return avisar('Preencha o nome e um preço maior que zero.', true);
    if (nomeJaUsado(nome)) return avisar(`Já existe um produto chamado "${nome}".`, true);
    try {
      const criado = await produtosApi.criar(nome, preco);
      setProdutos((lista) => [...lista, criado].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
      setRascunhos((r) => ({ ...r, [criado.id]: rascunhoDe(criado) }));
      setNovoNome('');
      setNovoPreco('');
      avisar(`${criado.nome} adicionado.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function salvar(produto: Produto) {
    const rascunho = rascunhos[produto.id];
    const nome = rascunho.nome.trim().replace(/\s+/g, ' ');
    const preco = lerPreco(rascunho.preco);
    if (!nome) return avisar('O nome não pode ficar vazio.', true);
    if (preco === null) return avisar('Informe um preço maior que zero.', true);
    if (nomeJaUsado(nome, produto.id)) return avisar(`Já existe um produto chamado "${nome}".`, true);

    const mudancas: { nome?: string; preco?: number } = {};
    if (nome !== produto.nome) mudancas.nome = nome;
    if (preco !== produto.preco) mudancas.preco = preco;
    if (!Object.keys(mudancas).length) return avisar('Nada mudou.');
    try {
      trocarProduto(await produtosApi.editar(produto.id, mudancas));
      avisar(`${nome} salvo.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function alternarAtivo(produto: Produto) {
    try {
      trocarProduto(await produtosApi.editar(produto.id, { ativo: !produto.ativo }));
      avisar(`${produto.nome} ${produto.ativo ? 'desativado' : 'ativado'}.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function excluir(produto: Produto) {
    if (confirmarExclusao !== produto.id) return setConfirmarExclusao(produto.id);
    setConfirmarExclusao(null);
    try {
      await produtosApi.excluir(produto.id);
      setProdutos((lista) => lista.filter((p) => p.id !== produto.id));
      avisar(`${produto.nome} excluído.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  const ativos = produtos.filter((p) => p.ativo).length;
  const listaFiltrada = produtos.filter((p) => {
    const correspondeStatus = filtro === 'todos' || (filtro === 'ativos' ? p.ativo : !p.ativo);
    return correspondeStatus && p.nome.toLocaleLowerCase('pt-BR').includes(busca.trim().toLocaleLowerCase('pt-BR'));
  });

  if (layoutWeb) return (
    <View style={estilos.telaWeb}>
      <View style={estilos.paginaWeb}>
        <View style={estilos.cabecalhoWeb}>
          <View style={{ gap: 4 }}>
            <Text style={estilos.marcaWeb}>Catálogo da barbearia</Text>
            <Text style={estilos.tituloWeb}>Produtos</Text>
            <Text style={estilos.subtituloWeb}>Gerencie os produtos, preços e disponibilidade para venda.</Text>
          </View>
          <View style={estilos.resumoWeb}>
            <Text style={estilos.resumoNumeroWeb}>{ativos}</Text>
            <Text style={estilos.resumoLegendaWeb}>produtos ativos</Text>
          </View>
        </View>
        {aviso ? <View style={[estilos.avisoWeb, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}><Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '600' }}>{aviso.texto}</Text></View> : null}
        <View style={estilos.gradeWeb}>
          <View style={estilos.colunaFormularioWeb}>
            <View style={estilos.cartaoWeb}>
              <Text style={estilos.tituloCartaoWeb}>Adicionar produto</Text>
              <Text style={estilos.descricaoWeb}>Cadastre um produto e o preço usado nos próximos atendimentos.</Text>
              <Campo rotulo="Nome do produto" valor={novoNome} onChangeText={setNovoNome} placeholder="Ex.: Pomada modeladora" />
              <Campo rotulo="Preço (R$)" valor={novoPreco} onChangeText={setNovoPreco} keyboardType="numeric" placeholder="0,00" />
              <Botao titulo="+ Adicionar produto" onPress={adicionar} />
            </View>
            <View style={estilos.dicaWeb}>
              <Text style={estilos.dicaTituloWeb}>Sem controle de estoque</Text>
              <Text style={estilos.descricaoWeb}>Desativar um produto remove-o de novas vendas, sem alterar os atendimentos anteriores.</Text>
            </View>
          </View>
          <ScrollView ref={rolagem} style={estilos.listaWeb} contentContainerStyle={estilos.listaConteudoWeb}>
            <View style={estilos.controlesWeb}>
              <TextInput value={busca} onChangeText={setBusca} placeholder="Buscar produto..." placeholderTextColor={cores.textoSuave} style={estilos.buscaWeb} accessibilityLabel="Buscar produto" />
              <View style={estilos.filtrosWeb}>
                {(['todos', 'ativos', 'inativos'] as const).map((opcao) => (
                  <Pressable key={opcao} accessibilityRole="button" accessibilityState={{ selected: filtro === opcao }} onPress={() => setFiltro(opcao)} style={[estilos.filtroWeb, filtro === opcao && estilos.filtroSelecionadoWeb]}>
                    <Text style={[estilos.filtroTextoWeb, filtro === opcao && estilos.filtroTextoSelecionadoWeb]}>
                      {opcao === 'todos' ? `Todos · ${produtos.length}` : opcao === 'ativos' ? `Ativos · ${ativos}` : `Inativos · ${produtos.length - ativos}`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {listaFiltrada.length ? listaFiltrada.map((p) => (
              <View key={p.id} style={[estilos.produtoWeb, !p.ativo && estilos.produtoInativoWeb]}>
                <View style={estilos.produtoCabecalhoWeb}>
                  <View style={{ flex: 1 }}>
                    <Text style={estilos.tituloCartaoWeb}>{p.nome}</Text>
                    <Text style={estilos.precoWeb}>R$ {mostrarPreco(p.preco)}</Text>
                  </View>
                  <SeloStatus tipo={p.ativo ? 'ativo' : 'inativo'} />
                </View>
                <View style={estilos.edicaoWeb}>
                  <View style={{ flex: 1 }}>
                    <Campo
                      rotulo="Nome do produto"
                      valor={rascunhos[p.id]?.nome ?? ''}
                      onChangeText={(t) => setRascunhos((atual) => ({ ...atual, [p.id]: { ...atual[p.id], nome: t } }))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Campo
                      rotulo="Preço atualizado (R$)"
                      valor={rascunhos[p.id]?.preco ?? ''}
                      onChangeText={(t) => setRascunhos((atual) => ({ ...atual, [p.id]: { ...atual[p.id], preco: t } }))}
                      keyboardType="numeric"
                    />
                  </View>
                </View>
                <View style={estilos.acoesProdutoWeb}>
                  <Pressable accessibilityRole="button" onPress={() => { void salvar(p); }} style={[estilos.botaoAcaoWeb, estilos.botaoAcaoPrimarioWeb]}>
                    <Text style={estilos.botaoAcaoTextoWeb}>Salvar alterações</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => { void alternarAtivo(p); }} style={[estilos.botaoAcaoWeb, p.ativo ? estilos.botaoAcaoPerigoWeb : estilos.botaoAcaoOkWeb]}>
                    <Text style={estilos.botaoAcaoTextoWeb}>{p.ativo ? 'Desativar produto' : 'Reativar produto'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => { void excluir(p); }} style={[estilos.botaoAcaoWeb, estilos.botaoAcaoPerigoWeb]}>
                    <Text style={estilos.botaoAcaoTextoWeb}>{confirmarExclusao === p.id ? 'Confirmar exclusão' : 'Excluir produto'}</Text>
                  </Pressable>
                </View>
                {confirmarExclusao === p.id ? (
                  <Text style={estilos.descricaoWeb}>Produtos já vendidos não podem ser excluídos; nesse caso, desative o produto.</Text>
                ) : null}
              </View>
            )) : (
              <View style={estilos.vazioWeb}>
                <Text style={estilos.tituloCartaoWeb}>{produtos.length ? 'Nenhum produto encontrado' : 'Nenhum produto cadastrado'}</Text>
                <Text style={estilos.descricaoWeb}>{produtos.length ? 'Ajuste a busca ou escolha outro filtro.' : 'Use o formulário ao lado para adicionar o primeiro produto.'}</Text>
              </View>
            )}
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
        <Text style={estilos.titulo}>Novo produto</Text>
        <Campo rotulo="Nome" valor={novoNome} onChangeText={setNovoNome} placeholder="Ex.: Pomada modeladora" />
        <Campo rotulo="Preço (R$)" valor={novoPreco} onChangeText={setNovoPreco} keyboardType="numeric" placeholder="0,00" />
        <Botao titulo="Adicionar produto" onPress={adicionar} />
      </Card>

      <Text style={estilos.secao}>Produtos ({ativos} ativos de {produtos.length})</Text>
      {produtos.length === 0 ? (
        <Card>
          <Text style={estilos.suave}>Nenhum produto cadastrado ainda.</Text>
        </Card>
      ) : null}
      {produtos.map((p) => (
        <Card key={p.id} style={p.ativo ? undefined : { opacity: 0.6 }}>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Text style={estilos.titulo}>{p.nome}</Text>
              <Text style={estilos.preco}>R$ {mostrarPreco(p.preco)}</Text>
            </View>
            <SeloStatus tipo={p.ativo ? 'ativo' : 'inativo'} />
          </View>
          <Campo
            rotulo="Nome"
            valor={rascunhos[p.id]?.nome ?? ''}
            onChangeText={(t) => setRascunhos({ ...rascunhos, [p.id]: { ...rascunhos[p.id], nome: t } })}
          />
          <Campo
            rotulo="Preço (R$)"
            valor={rascunhos[p.id]?.preco ?? ''}
            onChangeText={(t) => setRascunhos({ ...rascunhos, [p.id]: { ...rascunhos[p.id], preco: t } })}
            keyboardType="numeric"
          />
          <Botao titulo="Salvar alterações" variante="secundario" onPress={() => salvar(p)} />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={p.ativo ? 'Desativar' : 'Ativar'}
                variante={p.ativo ? 'perigo' : 'secundario'}
                onPress={() => alternarAtivo(p)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={confirmarExclusao === p.id ? 'Confirmar' : 'Excluir'}
                variante="perigo"
                onPress={() => excluir(p)}
              />
            </View>
          </View>
          {confirmarExclusao === p.id ? (
            <Text style={{ color: cores.erro, fontSize: 13 }}>
              Toque em Confirmar para excluir {p.nome}. Produtos já vendidos não podem ser excluídos, só desativados.
            </Text>
          ) : null}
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
  produtoWeb: { padding: 16, borderRadius: 14, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.branco, gap: 12 },
  produtoInativoWeb: { opacity: 0.72 },
  produtoCabecalhoWeb: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  precoWeb: { color: cores.cobalto, fontSize: 20, fontWeight: '800', marginTop: 3 },
  edicaoWeb: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  acoesProdutoWeb: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16 },
  botaoAcaoWeb: { height: 44, borderRadius: 9, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' },
  botaoAcaoPrimarioWeb: { backgroundColor: cores.cobalto },
  botaoAcaoPerigoWeb: { backgroundColor: cores.erro },
  botaoAcaoOkWeb: { backgroundColor: cores.ok },
  botaoAcaoTextoWeb: { color: cores.branco, fontSize: 13, fontWeight: '700' },
  vazioWeb: { padding: 26, alignItems: 'center', backgroundColor: cores.branco, borderRadius: 14, borderWidth: 1, borderColor: cores.borda, gap: 6 },
  secao: { fontSize: 20, fontWeight: '700', color: cores.marinho, marginTop: 4 },
  titulo: { fontSize: 17, fontWeight: '600', color: cores.texto },
  suave: { fontSize: 14, color: cores.textoSuave },
  preco: { fontSize: 22, fontWeight: '700', color: cores.cobalto, marginTop: 2 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
