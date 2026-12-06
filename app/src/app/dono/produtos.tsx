import { ComponentRef, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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

  useEffect(() => {
    produtosApi.listar().then(preencher)
      .catch((e) => setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }));
  }, []);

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
  secao: { fontSize: 20, fontWeight: '700', color: cores.marinho, marginTop: 4 },
  titulo: { fontSize: 17, fontWeight: '600', color: cores.texto },
  suave: { fontSize: 14, color: cores.textoSuave },
  preco: { fontSize: 22, fontWeight: '700', color: cores.dourado, marginTop: 2 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
