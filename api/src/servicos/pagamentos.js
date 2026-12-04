const { pagamentosAtendimento } = require('../validar-dados');
const { falha } = require('./parte3');
const centavos = n => Math.round(n*100);
function conferirPagamentos(itens,total) {
  const parsed = pagamentosAtendimento.safeParse(itens);
  const invalido = () => falha(400,'pagamentos_invalidos','Confira as formas, valores e parcelas do pagamento.');
  if (!parsed.success) throw invalido();
  let soma=0, dinheiro=0, recebido=0, temDinheiro=false;
  const automaticos=parsed.data.length>1?parsed.data.filter(p=>p.valor===null):[];
  let restantes=automaticos.length;
  let saldo=centavos(total)-parsed.data.reduce((s,p)=>s+(p.valor===null?0:centavos(p.valor)),0);
  if (restantes) {
    if (saldo<restantes) throw falha(400,'pagamentos_total_divergente','A soma dos pagamentos deve ser igual ao total do atendimento.');
    if (automaticos.reduce((s,p)=>s+centavos(p.valor_recebido),0)<saldo) throw falha(400,'valor_recebido_insuficiente','O valor recebido é menor que o total.');
  }
  const pagamentos = parsed.data.map(p => {
    let valor=centavos(p.valor ?? total);
    if (p.valor===null && parsed.data.length>1) {
      valor=Math.min(centavos(p.valor_recebido),saldo-(restantes-1));
      saldo-=valor; restantes--;
    }
    if (valor===0 && (parsed.data.length>1 || total!==0)) throw invalido();
    soma+=valor;
    let especie=null;
    if (p.forma==='dinheiro') {
      temDinheiro=true; especie=centavos(p.valor_recebido ?? valor/100);
      if(especie<valor) throw falha(400,'valor_recebido_insuficiente','O valor recebido é menor que o total.');
      dinheiro+=valor; recebido+=especie;
    }
    return {forma:p.forma,valor:valor/100,valor_recebido:especie===null?null:especie/100,parcelas:p.parcelas??null,nsu:p.nsu??null};
  });
  if(soma!==centavos(total)) throw falha(400,'pagamentos_total_divergente','A soma dos pagamentos deve ser igual ao total do atendimento.');
  if(recebido>9999999999) throw invalido();
  const p=pagamentos[0];
  return {pagamentos,forma_pagamento:pagamentos.length>1?'misto':['credito','debito'].includes(p.forma)?'cartao':p.forma,nsu:pagamentos.length===1?p.nsu:null,valor_recebido:temDinheiro?recebido/100:null,troco:temDinheiro?(recebido-dinheiro)/100:null};
}
module.exports={conferirPagamentos};
