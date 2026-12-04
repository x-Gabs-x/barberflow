import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cores, raio } from '../theme';
import Botao from './Botao';
import Campo from './Campo';
import { formasDetalhadas, linhaPagamento, LinhaPagamento, lerMoeda, textoMonetario, textoRecebidoLinha } from '../api/pagamentos-detalhados';
import type { FormaDetalhada } from '../api/parte3';

export default function PagamentoEditor({ linhas, onChange, total, desabilitado=false, erro }: {linhas:LinhaPagamento[]; onChange:(v:LinhaPagamento[])=>void; total:number|null; desabilitado?:boolean; erro?:string}) {
  const editar = (i:number,p:Partial<LinhaPagamento>)=>onChange(linhas.map((l,j)=>i===j?{...l,...p}:l));
  const formas = formasDetalhadas.filter(f=>f.id!=='cartao');
  const adicionar = (forma:FormaDetalhada)=>{
    let valor = '';
    if (total !== null) {
      try {
        const jaInformado = linhas.reduce((s,l)=>s+Math.round(lerMoeda(textoRecebidoLinha(l))*100),0);
        const falta = Math.round(total*100)-jaInformado;
        if (falta>0 || !linhas.length) valor=textoMonetario(Math.max(0,falta)/100);
      } catch { /* o usuário ainda está preenchendo */ }
    }
    onChange([...linhas,{...linhaPagamento(forma),valor}]);
  };
  let soma:number|null=null;
  try { if(linhas.length) soma=linhas.reduce((s,l)=>s+Math.round(lerMoeda(textoRecebidoLinha(l))*100),0)/100; } catch { /* formulário incompleto */ }
  return <View style={estilos.grupo}>
    <Text style={estilos.suave}>Selecione uma forma ou divida o total entre vários pagamentos. O valor final e o troco são confirmados pelo banco.</Text>
    {!linhas.length ? <View style={estilos.formas}>{formas.map(f=><Pressable key={f.id} disabled={desabilitado} onPress={()=>adicionar(f.id)} style={estilos.forma}><Text style={estilos.nome}>{f.nome}</Text></Pressable>)}</View>:null}
    {linhas.map((l,i)=><View key={i} style={estilos.item}>
      <View style={estilos.linha}><Text style={estilos.nome}>Pagamento {i+1}</Text><Pressable disabled={desabilitado} onPress={()=>onChange(linhas.filter((_,j)=>j!==i))}><Text style={estilos.link}>Remover</Text></Pressable></View>
      <View style={estilos.formas}>{formasDetalhadas.filter(f=>f.id!=='cartao'||l.forma==='cartao').map(f=><Pressable key={f.id} disabled={desabilitado} onPress={()=>{if(f.id!==l.forma) editar(i,{...linhaPagamento(f.id),valor:textoRecebidoLinha(l)});}} style={[estilos.forma,l.forma===f.id&&estilos.ativo]}><Text style={[estilos.nome,l.forma===f.id&&estilos.textoAtivo]}>{f.nome}</Text></Pressable>)}</View>
      <Campo rotulo="Valor recebido (R$)" valor={textoRecebidoLinha(l)} onChangeText={v=>editar(i,{valor:v,recebido:'',exato:false})} keyboardType="decimal-pad" maxLength={64} editavel={!desabilitado} placeholder="Ex.: 9 ou 9,50"/>
      {l.forma!=='dinheiro'?<Campo rotulo="NSU / ID da transação (opcional)" valor={l.nsu} onChangeText={v=>editar(i,{nsu:v})} maxLength={30} editavel={!desabilitado} />:null}
      {l.forma==='credito'? <View style={estilos.grupo}><Text style={estilos.nome}>Parcelas</Text><View style={estilos.formas}>{Array.from({length:12},(_,n)=>n+1).map(n=><Pressable key={n} disabled={desabilitado} onPress={()=>editar(i,{parcelas:n})} style={[estilos.parcela,l.parcelas===n&&estilos.ativo]}><Text style={[estilos.nome,l.parcelas===n&&estilos.textoAtivo]}>{n===1?'1x à vista':`${n}x`}</Text></Pressable>)}</View></View>:null}
    </View>)}
    {linhas.length>0&&linhas.length<10?<Botao titulo="+ Adicionar pagamento" variante="secundario" desabilitado={desabilitado} onPress={()=>adicionar(formas.find(f=>!linhas.some(l=>l.forma===f.id))?.id??'pix')}/>:null}
    {soma!==null&&total!==null?<Text style={estilos.suave}>Recebido: R$ {textoMonetario(soma)} · Total: R$ {textoMonetario(total)}{soma<total?' · Falta completar o pagamento.':soma>total?(linhas.some(l=>l.forma==='dinheiro')?' · Confira o excedente em dinheiro.':' · Valor excedente; ajuste os pagamentos.'):' · Valor completo.'}</Text>:null}
    {erro?<Text accessibilityRole="alert" style={estilos.erro}>{erro}</Text>:null}
  </View>;
}
const estilos=StyleSheet.create({grupo:{gap:10},item:{borderWidth:1,borderColor:cores.borda,borderRadius:raio.campo,padding:12,gap:10},linha:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},formas:{flexDirection:'row',flexWrap:'wrap',gap:8},forma:{flexGrow:1,minWidth:120,padding:12,borderWidth:1,borderColor:cores.borda,borderRadius:raio.campo,alignItems:'center'},parcela:{padding:10,borderWidth:1,borderColor:cores.borda,borderRadius:raio.campo},ativo:{backgroundColor:cores.cobalto,borderColor:cores.cobalto},textoAtivo:{color:cores.branco},nome:{fontSize:14,fontWeight:'600',color:cores.texto},suave:{fontSize:13,color:cores.textoSuave,lineHeight:19},link:{fontWeight:'700',color:cores.cobalto},erro:{color:cores.erro,fontSize:14}});
