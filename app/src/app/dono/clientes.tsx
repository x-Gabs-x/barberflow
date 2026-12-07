import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import Campo from '../../components/Campo';
import Botao from '../../components/Botao';
import Card from '../../components/Card';
import { clientesApi, criarFluxoAnonimizacao, EstadoAnonimizacao } from '../../api/clientes';
import { Cliente } from '../../api/parte3';
import { ErroApi } from '../../api/cliente';
import { useSessao, rotaDoPerfil } from '../../context/SessaoContext';
import { formatarCpf, formatarTelefone } from '../../utils/formatacao';
import { cores } from '../../theme';

export default function Clientes() {
  const sessao = useSessao();
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Cliente[]>([]);
  const [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [estado, setEstado] = useState<EstadoAnonimizacao>({ cliente: null, enviando: false, erro: '', concluido: false });
  const [fluxo] = useState(() => criarFluxoAnonimizacao(clientesApi.anonimizar, setEstado));
  useEffect(() => {
    let ativo = true;
    setLista([]); setErro('');
    if (busca.trim().length < 2 || estado.cliente || sessao.perfil !== 'dono') { setBuscando(false); return; }
    setBuscando(true);
    const timer = setTimeout(() => {
      clientesApi.buscar(busca.trim()).then(dados => { if (ativo) setLista(dados); })
        .catch(e => { if (ativo) setErro(e instanceof ErroApi ? e.message : 'Não foi possível conectar. Tente novamente.'); })
        .finally(() => { if (ativo) setBuscando(false); });
    }, 300);
    return () => { ativo = false; clearTimeout(timer); };
  }, [busca, estado.cliente, estado.concluido, sessao.perfil]);
  if (!sessao.perfil) return <Redirect href="/acesso/login" />;
  if (sessao.perfil !== 'dono') return <Redirect href={rotaDoPerfil(sessao.perfil)} />;

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>
    <Text style={{ fontSize: 24, fontWeight: '700', color: cores.marinho }}>Clientes</Text>
    <Text>Busque o cliente pelo nome ou CPF para anonimizar seus dados pessoais.</Text>
    {estado.concluido ? <Text accessibilityRole="alert" style={{ color: cores.ok }}>Cliente anonimizado. Os atendimentos e valores foram preservados.</Text> : null}
    {estado.cliente ? <Card>
      <View style={{ gap: 14 }}>
        <Text style={{ fontWeight: '700' }}>Anonimizar {estado.cliente.nome_completo}?</Text>
        <Text>Não dá para desfazer. Nome, CPF, telefone e demais dados pessoais do cadastro serão removidos. Os atendimentos e valores financeiros continuarão no histórico como “Cliente removido”.</Text>
        {estado.erro ? <Text accessibilityRole="alert" style={{ color: cores.erro }}>{estado.erro}</Text> : null}
        <Botao titulo={estado.enviando ? 'Anonimizando…' : 'Confirmar anonimização'} variante="perigo" onPress={() => { void fluxo.confirmar(); }} desabilitado={estado.enviando} />
        <Botao titulo="Cancelar" variante="secundario" onPress={fluxo.cancelar} desabilitado={estado.enviando} />
      </View>
    </Card> : <>
      <Campo rotulo="Buscar cliente" valor={busca} onChangeText={setBusca} placeholder="Nome ou CPF" />
      {buscando ? <Text>Buscando…</Text> : null}
      {erro ? <Text accessibilityRole="alert" style={{ color: cores.erro }}>{erro}</Text> : null}
      {!buscando && busca.trim().length >= 2 && !lista.length && !erro ? <Text>Nenhum cliente encontrado.</Text> : null}
      {lista.map(c => <Card key={c.id}><View style={{ gap: 10 }}>
        <Text style={{ fontWeight: '700' }}>{c.nome_completo}</Text>
        <Text>CPF: {formatarCpf(c.cpf) || 'Não informado'} · Telefone: {formatarTelefone(c.telefone) || 'Não informado'}</Text>
        <Botao titulo="Anonimizar cliente" variante="perigo" onPress={() => fluxo.selecionar(c)} />
      </View></Card>)}
    </>}
  </ScrollView>;
}
