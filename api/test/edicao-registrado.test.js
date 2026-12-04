const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const modulo = require.resolve('../src/supabase');
require.cache[modulo] = { id: modulo, filename: modulo, loaded: true, exports: {} };
const demo = require('../src/servicos/demo-parte3');
const { produtos } = require('../src/dados-teste');
const inicio = '2026-12-03T18:00:00-03:00', fim = '2026-12-04T00:30:00-03:00';
const req = (id, perfil = 'parceiro') => ({usuario: {id, perfil, estabelecimento_id: 'barbearia-de-teste'}});
const recepcao = req('recepcao', 'recepcao');
function venda(id, perfil = 'parceiro') {
  const r = req(id, perfil), a = demo.iniciar(r, inicio);
  return [r, demo.salvar(r, a.id, {cliente_id:'c3', servicos:['s1','s2'], produtos:[{produto_id:produtos[0].id, quantidade:1}], forma_pagamento:'dinheiro', valor_recebido:100, fim}, true)];
}
test('correção registrada recalcula total, troco e repasse, sem mudar dia, fim, status ou escote', () => {
  const [r,a] = venda('corrigir');
  const b = demo.salvar(r,a.id,{servicos:['s3'], produtos:[{produto_id:produtos[0].id,quantidade:2}],valor_recebido:150});
  assert.deepEqual([b.valor_servicos,b.valor_produtos,b.valor_total,b.valor_recebido,b.troco,b.valor_barbeiro,b.valor_barbearia],[40,60,100,150,50,40,60]);
  for(const k of ['inicio','fim','status','escote_percentual']) assert.equal(b[k],a[k]);
  assert.equal(demo.listar('2026-12-04',r,{porEncerramento:true})[0].id,a.id);
  assert.equal(demo.listar('2026-12-03',r,{porEncerramento:true}).length,0);
});
test('pagamento insuficiente ou combo inválido rejeita toda a correção', () => {
  const [r,a] = venda('rollback');
  for(const [body,codigo] of [[{produtos:[{produto_id:produtos[0].id,quantidade:3}],observacoes:'não gravar'},'valor_recebido_insuficiente'],[{servicos:['s3','s1']},'servicos_sobrepostos'],[{servicos:[]},'servicos_obrigatorios'],[{cliente_id:null},'cliente_obrigatorio'],[{forma_pagamento:null},'pagamento_obrigatorio']]) {
    assert.throws(()=>demo.salvar(r,a.id,body),e=>e.codigo===codigo);
    assert.deepEqual(demo.obter(r,a.id),a);
  }
});
test('observações preservam dinheiro; troca de forma limpa troco; voltar a dinheiro aceita valor explícito', () => {
  const [r,a] = venda('pagamento');
  const b=demo.salvar(r,a.id,{observacoes:'ok',produtos:null});
  assert.deepEqual([b.valor_recebido,b.troco,b.produtos],[100,20,a.produtos]);
  const c=demo.salvar(r,a.id,{forma_pagamento:'pix',produtos:[]});
  assert.deepEqual([c.valor_total,c.valor_recebido,c.troco],[50,null,null]);
  const d=demo.salvar(r,a.id,{forma_pagamento:'dinheiro',valor_recebido:50});
  assert.deepEqual([d.valor_recebido,d.troco],[50,0]);
});
test('não reencerra nem modifica horário de atendimento registrado; mantém rejeitados e validados bloqueados', () => {
  const [r,a]=venda('status');
  for(const [body,encerrar] of [[{},true],[{inicio},false],[{fim},false]]) assert.throws(()=>demo.salvar(r,a.id,body,encerrar),e=>e.codigo==='atendimento_fechado');
  demo.comprovante(r,a.id); demo.recepcaoEditar(recepcao,a.id,'validar',{});
  for(const status of ['validado_recepcao','validado_dono','rejeitado']) {
    demo.definirStatus(a.id,status);
    assert.throws(()=>demo.salvar(r,a.id,{observacoes:'x'}),e=>e.codigo==='atendimento_fechado');
    assert.throws(()=>demo.comprovante(r,a.id),e=>e.codigo==='atendimento_fechado');
  }
});
test('parceiro não corrige atendimento de outro; dono autorizado preserva o repasse do profissional',()=>{
  const [r,a]=venda('proprietario');
  assert.throws(()=>demo.salvar(req('outro'),a.id,{observacoes:'x'}),e=>e.status===404);
  const b=demo.salvar(req('dono','dono'),a.id,{produtos:[],valor_recebido:50});
  assert.equal(b.barbeiro.id,a.barbeiro.id);assert.equal(b.escote_percentual,40);assert.equal(b.valor_barbeiro,20);
});
test('SQL: mesma assinatura, bloqueio antes da leitura de status, validação de combo e proteção de comprovantes',()=>{
  const sql=fs.readFileSync(path.join(__dirname,'../sql/Fase 2/20261203_edicao_atendimento_registrado.sql'),'utf8');
  assert.match(sql,/p_produtos jsonb default null/);assert.match(sql,/p_valor_recebido numeric default null/);
  assert.match(sql,/where id = p_id and estabelecimento_id = p_estabelecimento and barbeiro_id = p_barbeiro\s+for update;[\s\S]*v_registrado :=/);
  assert.match(sql,/v_atendimento.status not in \('em_andamento', 'registrado'\)/);
  assert.match(sql,/v_registrado and \(p_encerrar or p_inicio is not null or p_fim is not null\)/);
  assert.match(sql,/if not public.bf_servicos_sem_sobreposicao\(p_servicos, p_estabelecimento\)/);
  assert.match(sql,/if p_encerrar or v_registrado then/);assert.match(sql,/fim = case when v_registrado then fim else/);
  assert.match(sql,/if v_registrado then v_escote := v_escote_anterior/);
  assert.match(sql,/v_recebido := coalesce\(p_valor_recebido, case when v_registrado then v_recebido_anterior end, v_total\)/);
  assert.match(sql,/where id = new.atendimento_id for update/);assert.match(sql,/before insert on public.comprovante/);
  assert.match(sql,/from public, anon, authenticated/);assert.match(sql,/to service_role/);
  const validacao=fs.readFileSync(path.join(__dirname,'../migrations/20261109_parte3_combo_recepcao.sql'),'utf8');
  assert.match(validacao,/create or replace function public.bf_recepcao_validar[\s\S]*?where id = p_id and estabelecimento_id = p_estabelecimento for update/);
});
test('HTTP: PATCH registrado corrige e POST encerrar novamente retorna 409; validação vence a edição posterior', async t=>{
  const app=express();app.use(express.json());app.use((request,res,next)=>{request.usuario=req('usuario-de-teste').usuario;next();});
  app.use('/atendimentos',require('../src/rotas/atendimentos'));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const url=`http://127.0.0.1:${server.address().port}/atendimentos`;
  async function enviar(p,method,body){const res=await fetch(url+p,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});return [res.status,await res.json()];}
  const [status,a]=await enviar('/iniciar','POST',{inicio});assert.equal(status,201);
  assert.equal((await enviar(`/${a.id}/encerrar`,'POST',{cliente_id:'c3',servicos:['s1'],forma_pagamento:'dinheiro',valor_recebido:100,fim}))[0],200);
  const [ok,b]=await enviar(`/${a.id}`,'PATCH',{servicos:['s3'],valor_recebido:100});assert.equal(ok,200);assert.equal(b.troco,60);assert.equal(b.fim,fim);
  assert.equal((await enviar(`/${a.id}/encerrar`,'POST',{}))[0],409);
  demo.comprovante(req('usuario-de-teste'),a.id);demo.recepcaoEditar(recepcao,a.id,'validar',{});
  const [conflito,erro]=await enviar(`/${a.id}`,'PATCH',{observacoes:'tarde'});assert.equal(conflito,409);assert.equal(erro.erro,'atendimento_fechado');
});
