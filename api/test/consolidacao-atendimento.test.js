const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const chamadas = [], limpezas = [], assinaturas = [];
const revisaoReal = crypto.randomUUID();
const registro = { id: 'real-venda', barbeiro_id: 'real-barbeiro', revisao: revisaoReal, status: 'registrado', servicos: [], produtos: [], comprovantes: [] };
let erroRpc = null, erroRegistro = null, inseridos = [{ id: 'recibo' }];
const modulo = require.resolve('../src/supabase');
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, exports: {
  from(tabela) {
    return {
      select() { const q = { eq(){ return q; }, async maybeSingle(){ return {data: registro, error: null}; } }; return q; },
      insert(body) { chamadas.push(['insert', tabela, body]); return { async select(){return {data: inseridos, error: erroRegistro};} }; }
    };
  },
  async rpc(nome, p) { chamadas.push([nome,p]); return {data: registro.id,error: erroRpc}; },
  storage: { from(){ return {
    async upload(caminho){ chamadas.push(['upload',caminho]); return {error:null}; },
    async remove(caminhos){ limpezas.push(...caminhos); return {error:null}; },
    async createSignedUrl(caminho){ assinaturas.push(caminho); return {data:{signedUrl:'https://example.invalid/'+caminho},error:null}; }
  }; } }
} };
const demo = require('../src/servicos/demo-parte3');
const parte3 = require('../src/servicos/parte3');
const validacao = require('../src/servicos/validacao');
const { produtos } = require('../src/dados-teste');
const req = (id, perfil='parceiro') => ({usuario:{id,perfil,estabelecimento_id:'barbearia-de-teste'}});
const recepcao = req('usuario-de-teste','recepcao');
const arquivo = Buffer.from('%PDF-1.7 teste');
function venda(r){
  const a=demo.iniciar(r,'2026-12-03T18:00:00-03:00');
  return demo.salvar(r,a.id,{cliente_id:'c3',servicos:['s1','s2'],produtos:[{produto_id:produtos[0].id,quantidade:1}],forma_pagamento:'dinheiro',valor_recebido:150,fim:'2026-12-04T00:30:00-03:00'},true);
}
test('recepção não valida revisão antiga; correção sem alterar total conserva comprovante',()=>{
  const r=req('revisao-demo'), a=venda(r), b=demo.comprovante(r,a.id,arquivo);
  const c=demo.salvar(r,a.id,{observacoes:'Conferência atualizada'});
  assert.notEqual(b.revisao,c.revisao); assert.equal(c.comprovante_anexado,true);
  assert.throws(()=>demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:b.revisao}),e=>e.codigo==='revisao_desatualizada');
  assert.equal(demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:c.revisao}).status,'validado_recepcao');
});

test('modo de teste: dono corrige e valida diretamente sem nova validacao da recepcao',()=>{
  const dono=req('dono-correcao','dono'), a=venda(dono);
  const comprovado=demo.comprovante(dono,a.id,arquivo);
  const validado=demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:comprovado.revisao});
  const corrigido=demo.recepcaoEditar(dono,a.id,'corrigir',{observacoes:'Revisar pagamento'});
  assert.equal(corrigido.status,'registrado');
  assert.equal(corrigido.observacoes,'Revisar pagamento');
  assert.equal(corrigido.comprovante_anexado,true);
  assert.notEqual(corrigido.revisao,validado.revisao);
  assert.equal(demo.recepcaoEditar(dono,a.id,'validar',{revisao:corrigido.revisao}).status,'validado_dono');
});

test('mudar total invalida comprovante anterior, exige anexar de novo; falha não altera revisão',()=>{
  const r=req('total-demo'), a=venda(r), b=demo.comprovante(r,a.id,arquivo);
  assert.throws(()=>demo.salvar(r,a.id,{valor_recebido:1}),e=>e.codigo==='valor_recebido_insuficiente');
  assert.deepEqual(demo.obter(r,a.id),b);
  const c=demo.salvar(r,a.id,{produtos:[],valor_recebido:100});
  assert.equal(c.comprovante_anexado,false);
  assert.throws(()=>demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:c.revisao}),e=>e.codigo==='comprovante_obrigatorio');
  const d=demo.comprovante(r,a.id,arquivo,c.revisao);
  assert.equal(d.comprovante_anexado,true); assert.equal(demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:d.revisao}).status,'validado_recepcao');
});
test('anexo repetido não muda revisão; substituição muda; anexar com revisão antiga é recusado',()=>{
  const r=req('anexo-demo'), a=venda(r), b=demo.comprovante(r,a.id,arquivo,a.revisao);
  assert.deepEqual(demo.comprovante(r,a.id,arquivo,b.revisao),b);
  assert.throws(()=>demo.comprovante(r,a.id,Buffer.from('outro'),a.revisao),e=>e.codigo==='revisao_desatualizada');
  const c=demo.comprovante(r,a.id,Buffer.from('outro'),b.revisao);
  assert.notEqual(c.revisao,b.revisao);
  assert.throws(()=>demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:b.revisao}),e=>e.codigo==='revisao_desatualizada');
});
test('API não assina comprovante histórico/inativo, inclusive se for o mais recente',async()=>{
  const c={...registro,comprovantes:[{caminho:'historico',criado_em:'2026-12-04',ativo:false},{caminho:'vigente',criado_em:'2026-12-03',ativo:true}]};
  const a=await parte3.serializar(c); assert.equal(a.revisao,revisaoReal); assert.equal(a.comprovante_url,'https://example.invalid/vigente');
  assert.equal(assinaturas.at(-1),'vigente');
  assert.equal((await parte3.serializar({...c,comprovantes:[c.comprovantes[0]]})).comprovante_anexado,false);
});
test('API real encaminha revisão para a RPC e mapeia conflito 409',async()=>{
  const u={id:'real-recepcao',perfil:'recepcao',estabelecimento_id:'real-estabelecimento'};
  await validacao.executar(u,registro.id,'validar',{revisao:revisaoReal});
  assert.deepEqual(chamadas.at(-1),['bf_recepcao_validar_revisao',{p_id:registro.id,p_estabelecimento:u.estabelecimento_id,p_usuario:u.id,p_revisao:revisaoReal}]);
  erroRpc={code:'P0001',message:'BF_REVISAO_DESATUALIZADA'};
  try { await assert.rejects(validacao.executar(u,registro.id,'validar',{revisao:revisaoReal}),e=>e.status===409&&e.codigo==='revisao_desatualizada'); }
  finally {erroRpc=null;}
});
test('HTTP API real encaminha rejeição para a RPC e devolve pagamento_invalido em forma vazia',async t=>{
  const u={id:'real-recepcao-rejeicao',perfil:'recepcao',estabelecimento_id:'real-estabelecimento'};
  const app=express();app.use(express.json());app.use((req,res,next)=>{req.usuario=u;next();});app.use('/atendimentos',require('../src/rotas/validacao'));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));await new Promise(resolve=>server.once('listening',resolve));
  const url=`http://127.0.0.1:${server.address().port}/atendimentos/${registro.id}`;
  async function enviar(sufixo,method,body){const res=await fetch(url+sufixo,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});return [res.status,await res.json()];}
  erroRpc=null;
  const [status,retorno]=await enviar('/rejeitar','POST',{justificativa:'Pagamento divergente'});
  assert.equal(status,200);assert.equal(retorno.id,registro.id);
  assert.deepEqual(chamadas.at(-1),['bf_recepcao_rejeitar',{p_id:registro.id,p_estabelecimento:u.estabelecimento_id,p_usuario:u.id,p_justificativa:'Pagamento divergente'}]);
  erroRpc={code:'P0001',message:'BF_PAGAMENTO_INVALIDO'};
  const [statusErro,retornoErro]=await enviar('/corrigir','PATCH',{forma_pagamento:''});
  assert.equal(statusErro,400);assert.equal(retornoErro.erro,'pagamento_invalido');
  erroRpc=null;
});
test('API real: upload inclui hash e revisão, limpa duplicado e rejeição definida, preserva objeto em falha incerta',async()=>{
  const u={id:'real-barbeiro',perfil:'parceiro',estabelecimento_id:'real-estabelecimento'};
  await assert.rejects(parte3.comprovante(u,registro.id,arquivo,'application/pdf',crypto.randomUUID()),e=>e.codigo==='revisao_desatualizada');
  await parte3.comprovante(u,registro.id,arquivo,'application/pdf',revisaoReal);
  const insert=chamadas.at(-1);assert.equal(insert[0],'insert');assert.equal(insert[2].revisao_atendimento,revisaoReal);assert.equal(insert[2].hash_conteudo,crypto.createHash('sha256').update(arquivo).digest('hex'));
  const n=limpezas.length;
  inseridos=[];await parte3.comprovante(u,registro.id,arquivo,'application/pdf',revisaoReal);assert.equal(limpezas.length,n+1);
  inseridos=null;erroRegistro={code:'P0001',message:'BF_REVISAO_DESATUALIZADA'};
  await assert.rejects(parte3.comprovante(u,registro.id,arquivo,'application/pdf',revisaoReal),e=>e.codigo==='revisao_desatualizada');assert.equal(limpezas.length,n+2);
  erroRegistro={code:'',message:'rede interrompida'};
  await assert.rejects(parte3.comprovante(u,registro.id,arquivo,'application/pdf',revisaoReal),e=>e.status===500);assert.equal(limpezas.length,n+2);
  erroRegistro=null;inseridos=[{id:'recibo'}];
});
test('HTTP demo: validação exige revisão, recusa versão antiga e aprova versão atual',async t=>{
  const r=req('http-demo'), a=venda(r), b=demo.comprovante(r,a.id,arquivo);
  const c=demo.salvar(r,a.id,{observacoes:'nova conferência'});
  const app=express();app.use(express.json());app.use((req,res,next)=>{req.usuario=recepcao.usuario;next();});app.use('/atendimentos',require('../src/rotas/validacao'));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));await new Promise(resolve=>server.once('listening',resolve));
  const url=`http://127.0.0.1:${server.address().port}/atendimentos/${a.id}/validar`;
  async function enviar(body){ const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return [res.status,await res.json()]; }
  assert.equal((await enviar({}))[0],400); assert.equal((await enviar({revisao:b.revisao}))[1].erro,'revisao_desatualizada');
  const [status,retorno]=await enviar({revisao:c.revisao});assert.equal(status,200);assert.equal(retorno.status,'validado_recepcao');
});
test('SQL estático: revisão, comprovante vigente, índice único, bloqueio e revogação da RPC antiga',()=>{
  const sql=fs.readFileSync(path.join(__dirname,'../sql/Fase 2/20261203_z_consolidacao_atendimento.sql'),'utf8');
  assert.match(sql,/create unique index[\s\S]*?on public\.comprovante \(atendimento_id\) where ativo/);
  assert.match(sql,/where id = new\.atendimento_id for update/);assert.match(sql,/new\.revisao_atendimento is distinct from v_revisao/);
  assert.match(sql,/hash_conteudo = new\.hash_conteudo[\s\S]*?return null/);
  assert.match(sql,/where id = p_id and estabelecimento_id = p_estabelecimento for update/);
  assert.match(sql,/p_revisao is distinct from v_revisao/);assert.match(sql,/where atendimento_id = p_id and ativo/);
  assert.match(sql,/revoke execute on function public\.bf_recepcao_validar\(uuid, uuid, uuid\)/);
  assert.match(sql,/begin;[\s\S]*commit;/);
});
test('fechamento demo soma apenas vendas validadas na competência original e inclui serviços, produtos, caixa e troco',()=>{
  // Dia distinto dos demais testes para que a soma seja isolada.
  const r=req('fechamento-demo'), a=demo.iniciar(r,'2026-12-10T18:00:00-03:00');
  const b=demo.salvar(r,a.id,{cliente_id:'c3',servicos:['s1','s2'],produtos:[{produto_id:produtos[0].id,quantidade:2}],forma_pagamento:'dinheiro',valor_recebido:150,fim:'2026-12-11T00:30:00-03:00'},true);
  const dono=req('usuario-de-teste','dono').usuario, fechamento=require('../src/servicos/demo-fechamento');
  assert.equal(fechamento.resumo(dono,'2026-12-10').total,0);
  const c=demo.comprovante(r,a.id,arquivo,b.revisao);demo.recepcaoEditar(recepcao,a.id,'validar',{revisao:c.revisao});
  const resumo=fechamento.resumo(dono,'2026-12-10');
  assert.deepEqual([resumo.total,resumo.total_servicos,resumo.total_produtos,resumo.total_barbearia],[110,50,60,66]);
  assert.deepEqual(resumo.caixa,{dinheiro_recebido:150,troco:40,saldo_dinheiro:110});
  assert.equal(fechamento.resumo(dono,'2026-12-11').total,0);
});

test('SQL da devolucao e correcao do dono devolve para pendentes e limpa comprovantes alterados',()=>{
  const sql=fs.readFileSync(path.join(__dirname,'../sql/Fase 2/20261206_z_devolucao_correcao_dono.sql'),'utf8');
  assert.match(sql,/perfil in \('recepcao', 'dono'\)/);
  assert.match(sql,/v_status not in \('registrado', 'validado_recepcao', 'validado_dono'\)/);
  assert.match(sql,/status = case when v_perfil = 'dono' then 'registrado'/);
  assert.match(sql,/status in \('validado_recepcao', 'validado_dono'\)/);
  assert.match(sql,/status = 'registrado', validado_recepcao_por = null/);
});
