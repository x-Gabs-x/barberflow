import type { Atendimento, EditarAtendimento, Produto, ProdutoAtendimento } from './parte3';

export type SelecaoAtendimento = {
  servicos: string[];
  produtos: ProdutoAtendimento[];
};

export function selecaoConfirmada(a: Atendimento): SelecaoAtendimento {
  return { servicos: a.servicos.map((s) => s.id), produtos: a.produtos.map((p) => ({ ...p })) };
}

function chavesProdutos(produtos: ProdutoAtendimento[]) {
  return produtos.map((p) => JSON.stringify(p.produto_id === null
    ? [null, p.nome, p.preco_unitario, p.quantidade]
    : [p.produto_id, p.quantidade])).sort();
}

function iguais(a: string[], b: string[]) {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

export function alteracoesSelecao(a: Atendimento, selecao: SelecaoAtendimento) {
  const original = selecaoConfirmada(a);
  return {
    servicos: !iguais([...original.servicos].sort(), [...selecao.servicos].sort()),
    produtos: !iguais(chavesProdutos(original.produtos), chavesProdutos(selecao.produtos)),
  };
}

// Enviar somente categorias alteradas: null/ausente preserva snapshots e [] limpa.
export function dadosSelecao(a: Atendimento, selecao: SelecaoAtendimento, incertos = { servicos: false, produtos: false }): EditarAtendimento {
  const alteracoes = alteracoesSelecao(a, selecao);
  const dados: EditarAtendimento = {};
  if (alteracoes.servicos || incertos.servicos) dados.servicos = selecao.servicos;
  if (alteracoes.produtos || incertos.produtos) {
    if (selecao.produtos.some((p) => !p.produto_id)) {
      throw new Error('Remova os produtos sem cadastro antes de alterar a seleção de produtos.');
    }
    dados.produtos = selecao.produtos.map((p) => ({ produto_id: p.produto_id!, quantidade: p.quantidade }));
  }
  return dados;
}

export function alterarQuantidade(produtos: ProdutoAtendimento[], produto: Produto, delta: 1 | -1) {
  const atual = produtos.find((p) => p.produto_id === produto.id);
  const quantidade = (atual?.quantidade ?? 0) + delta;
  if (quantidade < 0 || quantidade > 99 || (!atual && produtos.length >= 20)) return produtos;
  if (quantidade === 0) return produtos.filter((p) => p.produto_id !== produto.id);
  if (atual) return produtos.map((p) => p.produto_id === produto.id ? { ...p, quantidade } : p);
  return [...produtos, { produto_id: produto.id, nome: produto.nome, quantidade, preco_unitario: produto.preco }];
}
