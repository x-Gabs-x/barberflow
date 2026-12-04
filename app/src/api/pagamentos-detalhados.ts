import type { Atendimento, PagamentoDetalhado, FormaDetalhada } from './parte3';

export const formasDetalhadas: {id: FormaDetalhada; nome: string}[] = [
  {id:'dinheiro',nome:'Dinheiro'}, {id:'pix',nome:'Pix'}, {id:'credito',nome:'Cartão de crédito'}, {id:'debito',nome:'Cartão de débito'}, {id:'cartao',nome:'Cartão (sem tipo)'}
];
export type LinhaPagamento = { forma: FormaDetalhada; valor: string; recebido: string; exato: boolean; parcelas: number; nsu: string };
export function linhaPagamento(forma: FormaDetalhada): LinhaPagamento { return { forma, valor:'', recebido:'', exato:false, parcelas:1, nsu:'' }; }
export const textoMonetario = (v: number | null | undefined) => v == null ? '' : v.toFixed(2).replace('.',',');
export function lerMoeda(texto: string): number {
  if (!/^\d{1,8}(?:[,.]\d{1,2})?$/.test(texto.trim())) throw new Error('Informe um valor válido com até duas casas decimais.');
  return Number(texto.trim().replace(',','.'));
}
const centavos = (v: number) => Math.round(v*100);
export function linhasDoAtendimento(a: Atendimento): LinhaPagamento[] {
  if (a.pagamentos?.length) return a.pagamentos.map(p => ({...linhaPagamento(p.forma), valor:textoMonetario(p.valor), recebido:textoMonetario(p.valor_recebido), parcelas:p.parcelas??1, nsu:p.nsu??''}));
  if (!a.forma_pagamento || a.forma_pagamento==='misto') return [];
  return [{...linhaPagamento(a.forma_pagamento), valor:a.status==='em_andamento'?'':textoMonetario(a.valor_total), recebido:textoMonetario(a.valor_recebido), exato:a.forma_pagamento==='dinheiro' && a.status!=='em_andamento' && a.valor_recebido==null, nsu:a.nsu??''}];
}
export function montarPagamentos(linhas: LinhaPagamento[], total: number | null): PagamentoDetalhado[] {
  if (!linhas.length || linhas.length>10) throw new Error('Selecione de 1 a 10 pagamentos.');
  let soma=0;
  const itens = linhas.map((l, i) => {
    const lerCampo = (texto: string, campo: string) => {
      try { return lerMoeda(texto); }
      catch { throw new Error(`Pagamento ${i+1}: informe ${campo} válido (ex.: 9, 9,5 ou 9,50).`); }
    };
    const valor = linhas.length===1 ? total : lerCampo(l.valor, 'um valor');
    if (linhas.length>1 && valor!==null && valor<=0) throw new Error('Informe um valor maior que zero para cada pagamento.');
    const valorAplicado=valor??total;
    if (valor!==null) soma+=centavos(valor);
    // Sem valor recebido informado, o banco considera o valor exato desta linha.
    // Não confundir campo vazio com zero explicitamente digitado.
    const recebido = l.forma==='dinheiro' && !l.exato && l.recebido.trim() !== '' ? lerCampo(l.recebido, 'um valor recebido') : null;
    if (recebido!==null && valorAplicado!==null && centavos(recebido)<centavos(valorAplicado)) throw new Error('O valor recebido é menor que o total.');
    if (l.forma==='credito' && (!Number.isInteger(l.parcelas)||l.parcelas<1||l.parcelas>12)) throw new Error('Informe de 1 a 12 parcelas.');
    const nsu = l.forma==='dinheiro'?null:l.nsu.trim()||null;
    if (nsu && !/^[A-Za-z0-9]{1,30}$/.test(nsu)) throw new Error('Informe um NSU válido (até 30 letras ou números).');
    return {forma:l.forma,valor,valor_recebido:recebido,parcelas:l.forma==='credito'?l.parcelas:null,nsu};
  });
  if(linhas.length>1 && total!==null && soma!==centavos(total)) throw new Error('A soma dos pagamentos deve ser igual ao total do atendimento.');
  return itens;
}
export function nomeForma(forma: string | null) {return forma==='misto'?'Pagamento dividido':formasDetalhadas.find(f=>f.id===forma)?.nome??'Não informado';}
export function detalhesPagamento(a: Atendimento): string[] {
  if(!a.pagamentos?.length) return [nomeForma(a.forma_pagamento)+(a.nsu?` · NSU: ${a.nsu}`:'')];
  return a.pagamentos.map(p=>`${nomeForma(p.forma)} · R$ ${textoMonetario(p.valor)}${p.parcelas?` · ${p.parcelas}x`:''}${p.nsu?` · NSU: ${p.nsu}`:''}`);
}

// O editor tem um único valor por linha. Mantém leitura de rascunhos anteriores,
// que guardavam separadamente a parcela aplicada e o dinheiro entregue.
export function textoRecebidoLinha(l: LinhaPagamento): string {
  return l.forma === 'dinheiro' && !l.exato && l.recebido.trim() !== '' ? l.recebido : l.valor;
}

export function montarPagamentosRecebidos(linhas: LinhaPagamento[], total: number | null): PagamentoDetalhado[] {
  if (!linhas.length || linhas.length > 10) throw new Error('Selecione de 1 a 10 pagamentos.');
  let especie = 0, outros = 0, nDinheiro = 0;
  const itens: PagamentoDetalhado[] = linhas.map((l, i) => {
    let valor: number;
    try { valor = lerMoeda(textoRecebidoLinha(l)); }
    catch { throw new Error(`Pagamento ${i+1}: informe o valor recebido (ex.: 9 ou 9,50).`); }
    if (valor === 0 && linhas.length > 1) throw new Error(`Pagamento ${i+1}: informe um valor maior que zero.`);
    if (l.forma === 'credito' && (!Number.isInteger(l.parcelas) || l.parcelas < 1 || l.parcelas > 12)) throw new Error('Informe de 1 a 12 parcelas.');
    const nsu = l.forma === 'dinheiro' ? null : l.nsu.trim() || null;
    if (nsu && !/^[A-Za-z0-9]{1,30}$/.test(nsu)) throw new Error('Informe um NSU válido (até 30 letras ou números).');
    if (l.forma === 'dinheiro') { especie += centavos(valor); nDinheiro++; }
    else outros += centavos(valor);
    // A parcela em dinheiro pode ser automática quando o total ainda não
    // for conhecido (correção de serviços/produtos).
    return { forma:l.forma, valor:l.forma === 'dinheiro' ? null : valor,
      valor_recebido:l.forma === 'dinheiro' ? valor : null, parcelas:l.forma === 'credito' ? l.parcelas : null, nsu };
  });
  if (total !== null) {
    const falta = centavos(total) - outros;
    if (nDinheiro && (falta < 0 || (linhas.length > 1 && falta < nDinheiro))) throw new Error('Os pagamentos sem dinheiro devem deixar saldo para o pagamento em dinheiro.');
    if (nDinheiro && especie < falta) throw new Error('O valor recebido é menor que o total.');
    if (!nDinheiro && falta !== 0) throw new Error('A soma dos pagamentos deve ser igual ao total do atendimento.');
    // Quando o total oficial já foi confirmado, enviar a parcela aplicada em
    // dinheiro explicitamente. Isso também é aceito pela RPC anterior ao BS 2.13.
    // O valor entregue permanece separado no contrato (não na interface), e
    // o banco continua validando a soma e calculando o troco.
    let saldo = falta;
    let restantes = nDinheiro;
    for (const item of itens) {
      if (item.forma !== 'dinheiro') continue;
      const recebido = centavos(item.valor_recebido!);
      const aplicado = Math.min(recebido, saldo - (restantes - 1));
      item.valor = aplicado / 100;
      saldo -= aplicado;
      restantes--;
    }
  }
  // Somente correções com total ainda desconhecido exigem a RPC do BS 2.13.
  return itens;
}
