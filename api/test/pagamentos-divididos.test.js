const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const chamadas=[];
const registro={id:'a1',barbeiro_id:'u1',status:'registrado',revisao:crypto.randomUUID(),servicos:[],produtos:[],comprovantes:[],valor_total:50};
const modulo=require.resolve('../src/supabase');
require.cache[modulo]={id:modulo,filename:modulo,loaded:true,exports:{from(){const q={select(){return q},eq(){return q},async maybeSingle(){return {data:registro,error:null}}};return q;},async rpc(nome,params){chamadas.push({nome,params});return {data:registro.id,error:null}}}};
const {conferirPagamentos}=require('../src/servicos/pagamentos');
const {pagamentosAtendimento}=require('../src/validar-dados');
const parte3=require('../src/servicos/parte3');
const validacao=require('../src/servicos/validacao');
const demo=require('../src/servicos/demo-parte3');
const fechamento=require('../src/servicos/demo-fechamento');
const r=(id,perfil='parceiro')=>({usuario:{id,perfil,estabelecimento_id:'barbearia-de-teste'}});
const recepcao=r('usuario-de-teste','recepcao');
const dinheiro={forma:'dinheiro',valor:20,valor_recebido:30};
const credito={forma:'credito',valor:30,parcelas:3,nsu:'1234'};
const mix=[dinheiro,credito];
const erro=c=>e=>e.codigo===c;
test('dinheiro + crédito em 3x: troco só sobre a parcela em espécie',()=>{
 const a=conferirPagamentos(mix,50);
 assert.equal(a.forma_pagamento,'misto');assert.equal(a.valor_recebido,30);assert.equal(a.troco,10);assert.equal(a.pagamentos[1].parcelas,3);assert.equal(a.nsu,null);
});
test('crédito à vista, parcelado e débito; valor único usa total oficial',()=>{
 for(const [forma,parcelas] of [['credito',1],['credito',12],['debito',null],['pix',null]]){
  const a=conferirPagamentos([{forma,valor:null,parcelas}],50.25);assert.equal(a.pagamentos[0].valor,50.25);assert.equal(a.valor_recebido,null);assert.equal(a.troco,null);
 }
 assert.equal(conferirPagamentos([{forma:'dinheiro',valor:null,valor_recebido:null}],50.25).troco,0);
});
test('divisão exata em centavos e múltiplos pagamentos da mesma modalidade',()=>{
 const a=conferirPagamentos([{forma:'credito',valor:0.1,parcelas:2},{forma:'credito',valor:0.2,parcelas:3}],0.3);
 assert.equal(a.pagamentos.length,2);assert.equal(a.forma_pagamento,'misto');assert.equal(a.troco,null);
});
test('recusa soma menor ou maior, dinheiro insuficiente, parcelas e formatos inválidos',()=>{
 assert.throws(()=>conferirPagamentos(mix,51),erro('pagamentos_total_divergente'));
 assert.throws(()=>conferirPagamentos(mix,49),erro('pagamentos_total_divergente'));
 assert.throws(()=>conferirPagamentos([{...dinheiro,valor_recebido:19.99},credito],50),erro('valor_recebido_insuficiente'));
 for(const itens of [[],[{...credito,parcelas:0}],[{...credito,parcelas:13}],[{forma:'debito',valor:50,parcelas:2}],[{forma:'pix',valor:50,valor_recebido:100}],[{forma:'dinheiro',valor:50,nsu:'A'}],[{forma:'pix',valor:50.001}],[{forma:'pix',valor:0},credito],[{forma:'pix',valor:null},credito],[{forma:'pix',valor:50,troco:5}],Array(11).fill(credito)]) assert.equal(pagamentosAtendimento.safeParse(itens).success,false);
});
test('API encaminha lista detalhada por RPC específica; preserva contrato legado',async()=>{
 const u={id:'u1',perfil:'parceiro',estabelecimento_id:'e1'};
 await parte3.salvar(u,'a1',{pagamentos:mix},true);
 assert.equal(chamadas.at(-1).nome,'bf_atendimento_salvar_pagamentos');assert.deepEqual(chamadas.at(-1).params.p_pagamentos,mix);assert.equal(chamadas.at(-1).params.p_definir_forma_pagamento,false);
 await parte3.salvar(u,'a1',{forma_pagamento:'pix'},true);assert.equal(chamadas.at(-1).nome,'bf_atendimento_salvar');assert.equal('p_pagamentos' in chamadas.at(-1).params,false);
 await validacao.executar({...u,perfil:'recepcao'},'a1','corrigir',{pagamentos:mix});assert.equal(chamadas.at(-1).nome,'bf_recepcao_corrigir_pagamentos');assert.deepEqual(chamadas.at(-1).params.p_pagamentos,mix);
 const a=await parte3.serializar({...registro,pagamentos:mix,forma_pagamento:'misto'});assert.deepEqual(a.pagamentos,mix);
});
test('demo: erro não grava; correção de parcelas invalida comprovante e validação bloqueia edição',()=>{
 const u=r('teste-mix'), a=demo.iniciar(u,'2026-12-12T14:00:00-03:00');
 const base={cliente_id:'c3',servicos:['s1','s2'],fim:'2026-12-12T15:00:00-03:00'};
 assert.throws(()=>demo.salvar(u,a.id,{...base,pagamentos:[dinheiro,{...credito,valor:29}]},true),erro('pagamentos_total_divergente'));
 assert.deepEqual(demo.obter(u,a.id),a);
 const b=demo.salvar(u,a.id,{...base,pagamentos:mix},true);assert.equal(b.valor_total,50);assert.equal(b.troco,10);
 const c=demo.comprovante(u,b.id,Buffer.from('%PDF-1.7'),b.revisao);
 assert.throws(()=>demo.salvar(u,b.id,{forma_pagamento:'pix'}),erro('pagamentos_invalidos'));
 assert.throws(()=>demo.recepcaoEditar(recepcao,b.id,'corrigir',{forma_pagamento:'pix'}),erro('pagamentos_invalidos'));
 const d=demo.recepcaoEditar(recepcao,b.id,'corrigir',{pagamentos:[dinheiro,{...credito,parcelas:4}]});assert.equal(d.comprovante_anexado,false);assert.equal(d.pagamentos[1].parcelas,4);
 assert.throws(()=>demo.recepcaoEditar(recepcao,b.id,'validar',{revisao:c.revisao}),erro('revisao_desatualizada'));
 const e=demo.comprovante(u,b.id,Buffer.from('%PDF-1.7'),d.revisao);demo.recepcaoEditar(recepcao,b.id,'validar',{revisao:e.revisao});
 assert.throws(()=>demo.salvar(u,b.id,{pagamentos:mix}),erro('atendimento_fechado'));
 const resumo=fechamento.resumo(r('usuario-de-teste','dono').usuario,'2026-12-12');assert.equal(resumo.total,50);assert.deepEqual(resumo.por_forma_pagamento,{dinheiro:20,pix:0,cartao:30,credito:30,debito:0,cartao_sem_tipo:0});assert.deepEqual(resumo.caixa,{dinheiro_recebido:30,troco:10,saldo_dinheiro:20});
});
test('HTTP Zod: não aceita misturar parâmetros legados e detalhados',async t=>{
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.usuario=r('real').usuario;next();});app.use('/atendimentos',require('../src/rotas/atendimentos'));
 const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));await new Promise(resolve=>server.once('listening',resolve));
 const url=`http://127.0.0.1:${server.address().port}/atendimentos/a1/encerrar`;
 async function enviar(body){return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});}
 assert.equal((await enviar({pagamentos:mix,forma_pagamento:'pix'})).status,400);assert.equal((await enviar({pagamentos:[{...credito,parcelas:20}]})).status,400);
 assert.equal((await enviar({pagamentos:mix})).status,200);
});
test('SQL estático: compatibilidade e integridade financeira',()=>{
 const s=fs.readFileSync(path.join(__dirname,'../sql/Fase 2/20261204_pagamentos_divididos.sql'),'utf8');
 assert.match(s,/add column if not exists pagamentos jsonb/);assert.match(s,/v_soma <> p_total/);assert.match(s,/v_especie-v_dinheiro/);assert.match(s,/new.pagamentos is distinct from old.pagamentos/);assert.match(s,/from dia where pagamentos is null/);assert.match(s,/where forma in \('cartao','credito','debito'\)/);assert.match(s,/for update/);assert.match(s,/notify pgrst, 'reload schema'/);
});

test('valor único: banco demonstrativo atribui saldo ao dinheiro e mantém valores não monetários',()=>{
 const a=conferirPagamentos([{forma:'dinheiro',valor:null,valor_recebido:15},{forma:'pix',valor:1},{forma:'credito',valor:9,parcelas:2}],20);
 assert.equal(a.troco,5);assert.equal(a.valor_recebido,15);assert.deepEqual(a.pagamentos.map(p=>p.valor),[10,1,9]);
 const b=conferirPagamentos([{forma:'dinheiro',valor:null,valor_recebido:15},{forma:'dinheiro',valor:null,valor_recebido:5},{forma:'pix',valor:10}],20);
 assert.equal(b.troco,10);assert.deepEqual(b.pagamentos.map(p=>p.valor),[9.99,.01,10]);
 assert.throws(()=>conferirPagamentos([{forma:'dinheiro',valor:null,valor_recebido:9},{forma:'pix',valor:10}],20),erro('valor_recebido_insuficiente'));
 assert.throws(()=>conferirPagamentos([{forma:'dinheiro',valor:null,valor_recebido:10},{forma:'pix',valor:20}],20),erro('pagamentos_total_divergente'));
 assert.equal(pagamentosAtendimento.safeParse([{forma:'dinheiro',valor:null},{forma:'pix',valor:10}]).success,false);
});
test('migration do campo único preserva assinatura e inclui autotestes',()=>{
 const s=fs.readFileSync(path.join(__dirname,'../sql/Fase 2/20261204_z_valor_recebido_unico.sql'),'utf8');
 assert.match(s,/create or replace function public.bf_conferir_pagamentos\(p_itens jsonb, p_total numeric\)/);
 assert.match(s,/v_auto_recebido < v_saldo/);assert.match(s,/v_soma <> p_total/);assert.match(s,/v_especie-v_dinheiro/);assert.match(s,/commit;/);
});

test('regressão BS 2.14: dinheiro 10 + Pix 2 + crédito 8 à vista, sem NSU', async()=>{
 const itens=[{forma:'dinheiro',valor:10,valor_recebido:10,parcelas:null,nsu:null},{forma:'pix',valor:2,valor_recebido:null,parcelas:null,nsu:null},{forma:'credito',valor:8,valor_recebido:null,parcelas:1,nsu:null}];
 assert.equal(pagamentosAtendimento.safeParse(itens).success,true);
 const a=conferirPagamentos(itens,20);
 assert.deepEqual(a.pagamentos,itens);assert.equal(a.troco,0);assert.equal(a.valor_recebido,10);assert.equal(a.forma_pagamento,'misto');
 const b=conferirPagamentos([{...itens[0],valor_recebido:15},...itens.slice(1)],20);assert.equal(b.troco,5);
 await parte3.salvar({id:'u1',perfil:'parceiro',estabelecimento_id:'e1'},'a1',{pagamentos:itens},true);
 assert.deepEqual(chamadas.at(-1).params.p_pagamentos,itens);
 assert.equal(chamadas.at(-1).params.p_definir_forma_pagamento,false);
});
