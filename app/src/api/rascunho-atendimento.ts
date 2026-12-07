import type { LinhaPagamento } from './pagamentos-detalhados';
import type { Atendimento, Pessoa, ProdutoAtendimento } from './parte3';

export type EscopoRascunho = { ambiente: string; usuario: string; barbearia: string; perfil: string };
export type CamposRascunho = {
  cliente?: Pick<Pessoa, 'id'> | null;
  servicos?: string[];
  produtos?: ProdutoAtendimento[];
  pagamento?: Atendimento['forma_pagamento'];
  linhasPagamento?: LinhaPagamento[];
  valorRecebido?: string;
  observacoes?: string;
  comprovantePendente?: true;
};
export type Rascunho = { versao: 1; id: string; inicio: string; campos: CamposRascunho };
export type FormularioRascunho = {
  cliente: Pessoa | null; servicos: string[]; produtos: ProdutoAtendimento[];
  linhasPagamento?: LinhaPagamento[]; linhasConfirmadas?: LinhaPagamento[];
  pagamento: Atendimento['forma_pagamento']; valorRecebido: string; observacoes: string; comprovantePendente: boolean;
};
// Chaves do SecureStore aceitam somente letras, números, pontos, hífens e underscores.
export function chaveRascunho(e: EscopoRascunho) {
  const codificar = (s: string) => Array.from(s).map(c => c.codePointAt(0)!.toString(16).padStart(6, '0')).join('');
  return 'barberflow.rascunho.v1.' + [e.ambiente, e.usuario, e.barbearia, e.perfil].map(codificar).join('.');
}
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ids = (a: string[]) => [...a].sort();
const produtosChave = (a: ProdutoAtendimento[]) => a.map(p => JSON.stringify([p.produto_id, p.quantidade, p.produto_id === null ? p.nome : null, p.produto_id === null ? p.preco_unitario : null])).sort();
export function pertenceAoEscopo(e: EscopoRascunho, a: Atendimento) {
  return a.barbeiro.id === e.usuario || (e.usuario === 'usuario-de-teste' && a.barbeiro.id === `${e.usuario}:${e.perfil}`);
}
export function corresponde(r: Rascunho, a: Pick<Atendimento, 'id' | 'inicio'>) {
  return r.id === a.id && r.inicio === a.inicio;
}
export function criarRascunho(a: Atendimento, f: FormularioRascunho): Rascunho | null {
  if (a.status !== 'em_andamento') return null;
  const campos: CamposRascunho = {};
  if ((f.cliente?.id ?? null) !== (a.cliente?.id ?? null)) campos.cliente = f.cliente ? { id: f.cliente.id } : null;
  if (!igual(ids(f.servicos), ids(a.servicos.map(s => s.id)))) campos.servicos = [...f.servicos];
  if (!igual(produtosChave(f.produtos), produtosChave(a.produtos))) campos.produtos = f.produtos.map(p => ({ produto_id: p.produto_id, nome: p.nome, quantidade: p.quantidade, preco_unitario: p.preco_unitario }));
  if (f.linhasPagamento !== undefined) {
    if (!igual(f.linhasPagamento, f.linhasConfirmadas ?? [])) campos.linhasPagamento = f.linhasPagamento;
  } else {
  if (f.pagamento !== a.forma_pagamento) campos.pagamento = f.pagamento;
  const valorServidor = a.forma_pagamento === 'dinheiro' && a.valor_recebido != null ? a.valor_recebido.toFixed(2).replace('.', ',') : '';
  if (f.pagamento === 'dinheiro' && f.valorRecebido !== valorServidor) campos.valorRecebido = f.valorRecebido.slice(0, 64);
  }
  if (f.observacoes !== (a.observacoes || '')) campos.observacoes = f.observacoes.slice(0, 500);
  if (f.comprovantePendente) campos.comprovantePendente = true;
  return Object.keys(campos).length ? { versao: 1, id: a.id, inicio: a.inicio, campos } : null;
}
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const identificador = (v: unknown): v is string => texto(v, 128) && v.length > 0;
export function interpretarRascunho(raw: string | null): Rascunho | null {
  if (!raw) return null;
  try {
    const r: unknown = JSON.parse(raw);
    if (!objeto(r) || r.versao !== 1 || !identificador(r.id) || !texto(r.inicio, 64) || !Number.isFinite(Date.parse(r.inicio)) || !objeto(r.campos)) return null;
    const c = r.campos;
    const campos: CamposRascunho = {};
    if ('cliente' in c) {
      if (c.cliente === null) campos.cliente = null;
      else if (objeto(c.cliente) && identificador(c.cliente.id)) campos.cliente = { id: c.cliente.id };
      else return null;
    }
    if ('servicos' in c) {
      if (!Array.isArray(c.servicos) || c.servicos.length > 20 || !c.servicos.every(identificador) || new Set(c.servicos).size !== c.servicos.length) return null;
      campos.servicos = c.servicos;
    }
    if ('produtos' in c) {
      if (!Array.isArray(c.produtos) || c.produtos.length > 20) return null;
      const lista: ProdutoAtendimento[] = [];
      const vistos = new Set<string>();
      for (const p of c.produtos) {
        if (!objeto(p) || !(p.produto_id === null || identificador(p.produto_id)) || !texto(p.nome, 250) || typeof p.quantidade !== 'number' || !Number.isInteger(p.quantidade) || p.quantidade < 1 || p.quantidade > 99 || typeof p.preco_unitario !== 'number' || !Number.isFinite(p.preco_unitario) || p.preco_unitario < 0) return null;
        if (p.produto_id !== null && vistos.has(p.produto_id)) return null;
        if (p.produto_id !== null) vistos.add(p.produto_id);
        lista.push({ produto_id: p.produto_id, nome: p.nome, quantidade: p.quantidade, preco_unitario: p.preco_unitario });
      }
      campos.produtos = lista;
    }
    if ('linhasPagamento' in c) {
      if (!Array.isArray(c.linhasPagamento) || c.linhasPagamento.length > 10) return null;
      const linhas: LinhaPagamento[] = [];
      for (const l of c.linhasPagamento) {
        if (!objeto(l) || (l.forma !== 'dinheiro' && l.forma !== 'pix' && l.forma !== 'credito' && l.forma !== 'debito' && l.forma !== 'cartao') || !texto(l.valor,64) || !texto(l.recebido,64) || !texto(l.nsu,30) || typeof l.exato !== 'boolean' || typeof l.parcelas !== 'number' || !Number.isInteger(l.parcelas) || l.parcelas<1 || l.parcelas>12) return null;
        linhas.push({forma:l.forma,valor:l.valor,recebido:l.recebido,exato:l.exato,parcelas:l.parcelas,nsu:l.nsu});
      }
      campos.linhasPagamento = linhas;
    }
    if ('pagamento' in c) {
      if (c.pagamento !== null && c.pagamento !== 'dinheiro' && c.pagamento !== 'pix' && c.pagamento !== 'cartao') return null;
      campos.pagamento = c.pagamento;
    }
    if ('valorRecebido' in c) { if (!texto(c.valorRecebido, 64)) return null; campos.valorRecebido = c.valorRecebido; }
    if ('observacoes' in c) { if (!texto(c.observacoes, 500)) return null; campos.observacoes = c.observacoes; }
    if (c.comprovantePendente === true) campos.comprovantePendente = true;
    return Object.keys(campos).length ? { versao: 1, id: r.id, inicio: r.inicio, campos } : null;
  } catch { return null; }
}

export interface ArmazenamentoRascunho { ler(chave: string): Promise<string | null>; escrever(chave: string, valor: string): Promise<void>; apagar(chave: string): Promise<void> }
// Serializa gravações/remoções no mesmo escopo, inclusive entre telas montadas.
export function criarRepositorio(armazenamento: ArmazenamentoRascunho) {
  const filas = new Map<string, Promise<unknown>>();
  function enfileirar<T>(e: EscopoRascunho, acao: (chave: string) => Promise<T>): Promise<T> {
    const chave = chaveRascunho(e);
    const p = (filas.get(chave) ?? Promise.resolve()).catch(() => undefined).then(() => acao(chave));
    filas.set(chave, p);
    const limpar = () => { if (filas.get(chave) === p) filas.delete(chave); };
    void p.then(limpar, limpar);
    return p;
  }
  return {
    ler: (e: EscopoRascunho) => enfileirar(e, async k => {
      const raw = await armazenamento.ler(k);
      const r = interpretarRascunho(raw);
      // Migra rascunhos antigos: nunca conserva a cópia do nome do cliente.
      if (r && raw !== JSON.stringify(r)) await armazenamento.escrever(k, JSON.stringify(r));
      return r;
    }),
    salvar: (e: EscopoRascunho, r: Rascunho) => enfileirar(e, async k => {
      const valor = JSON.stringify(r);
      if (!interpretarRascunho(valor)) throw new Error('Rascunho inválido.');
      if (await armazenamento.ler(k) !== valor) await armazenamento.escrever(k, valor);
    }),
    remover: (e: EscopoRascunho, a: Pick<Atendimento, 'id' | 'inicio'>) => enfileirar(e, async k => {
      const r = interpretarRascunho(await armazenamento.ler(k));
      if (r && corresponde(r, a)) await armazenamento.apagar(k);
    }),
  };
}

// Adaptador segmentado para armazenamento seguro com limite por valor.
// A versão anterior só é descartada após o manifesto novo ser publicado.
export function criarArmazenamentoSegmentado(seguro: ArmazenamentoRascunho): ArmazenamentoRascunho {
  type Manifesto = { slot: 0 | 1; partes: number };
  const valido = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 128;
  async function manifesto(chave: string): Promise<Manifesto | null> {
    const raw = await seguro.ler(chave);
    if (!raw) return null;
    try {
      const m = JSON.parse(raw);
      if ((m.slot === 0 || m.slot === 1) && valido(m.partes)) return m;
    } catch { /* manifesto inválido */ }
    return null;
  }
  const parte = (chave: string, slot: number, i: number) => `${chave}.${slot}.${i}`;
  const contador = (chave: string, slot: number) => `${chave}.${slot}.partes`;
  async function limpar(chave: string, slot: number, minimo = 0) {
    const n = Number(await seguro.ler(contador(chave, slot)));
    const qtd = Math.max(valido(n) ? n : 0, minimo);
    for (let i = 0; i < qtd; i++) await seguro.apagar(parte(chave, slot, i));
    await seguro.apagar(contador(chave, slot));
  }
  return {
    async ler(chave) {
      const m = await manifesto(chave);
      if (!m) return null;
      const partes = await Promise.all(Array.from({ length: m.partes }, (_, i) => seguro.ler(parte(chave, m.slot, i))));
      if (partes.some(p => p === null)) return null;
      return partes.join('');
    },
    async escrever(chave, valor) {
      const anterior = await manifesto(chave);
      const slot = anterior?.slot === 0 ? 1 : 0;
      const caracteres = Array.from(valor);
      const partes = Array.from({ length: Math.ceil(caracteres.length / 300) }, (_, i) => caracteres.slice(i * 300, (i + 1) * 300).join(''));
      if (!valido(partes.length)) throw new Error('Rascunho excede o tamanho permitido.');
      // Limpar restos de tentativa interrompida antes de reutilizar o slot.
      await limpar(chave, slot);
      await seguro.escrever(contador(chave, slot), String(partes.length));
      // Sequencial: uma falha não deixa outras escritas em trânsito.
      for (let i = 0; i < partes.length; i++) await seguro.escrever(parte(chave, slot, i), partes[i]);
      await seguro.escrever(chave, JSON.stringify({ slot, partes: partes.length }));
      if (anterior) await limpar(chave, anterior.slot, anterior.partes).catch(() => undefined);
    },
    async apagar(chave) {
      const anterior = await manifesto(chave);
      await seguro.apagar(chave);
      await limpar(chave, 0, anterior?.slot === 0 ? anterior.partes : 0);
      await limpar(chave, 1, anterior?.slot === 1 ? anterior.partes : 0);
    },
  };
}
