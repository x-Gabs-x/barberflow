import { ComponentRef, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Botao from '../../components/Botao';
import Campo from '../../components/Campo';
import Card from '../../components/Card';
import SeloStatus from '../../components/SeloStatus';
import { ErroApi } from '../../api/cliente';
import { AlteracaoEscote, equipeApi, ESCOTE_PADRAO, Membro, SenhaRedefinida } from '../../api/equipe';
import { cores } from '../../theme';

type Aviso = { texto: string; erro: boolean } | null;

const nomesPerfil = { dono: 'Dono', parceiro: 'Parceiro', recepcao: 'Recepção' };

function iniciais(nome: string) {
  const partes = nome.trim().split(' ');
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

// Escote: número inteiro de 0 a 100 (vírgula ou ponto não são aceitos).
function lerEscote(texto: string) {
  const limpo = texto.trim().replace('%', '');
  const n = Number(limpo);
  return limpo !== '' && Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

function dataHora(iso: string | null) {
  if (!iso) return 'data não informada';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'data não informada';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Cabecalho({ membro, status }: { membro: Membro; status: 'ativo' | 'aguardando' }) {
  return (
    <View style={estilos.linha}>
      <View style={estilos.avatar}>
        <Text style={estilos.avatarTexto}>{iniciais(membro.usuario.nome_completo)}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={estilos.nome}>{membro.usuario.nome_completo}</Text>
        <Text style={estilos.suave}>{nomesPerfil[membro.perfil]}</Text>
      </View>
      <SeloStatus tipo={status} />
    </View>
  );
}

function Historico({ itens }: { itens: AlteracaoEscote[] | 'carregando' }) {
  if (itens === 'carregando') return <Text style={estilos.suave}>Carregando histórico…</Text>;
  if (!itens.length) return <Text style={estilos.suave}>Nenhuma alteração registrada.</Text>;
  return (
    <View style={estilos.historico}>
      {itens.map((h) => (
        <View key={h.id} style={estilos.itemHistorico}>
          <Text style={estilos.textoHistorico}>
            {h.percentual_anterior === null
              ? `Entrou com ${h.percentual_novo}%`
              : `${h.percentual_anterior}% → ${h.percentual_novo}%`}
          </Text>
          <Text style={estilos.detalheHistorico}>
            {dataHora(h.alterado_em)}
            {h.alterado_por?.nome_completo ? ` · por ${h.alterado_por.nome_completo}` : ''}
          </Text>
        </View>
      ))}
    </View>
  );
}

export default function Equipe() {
  const [equipe, setEquipe] = useState<Membro[]>([]);
  const [pedidos, setPedidos] = useState<Membro[]>([]);
  const [escotes, setEscotes] = useState<Record<string, string>>({});
  const [historicos, setHistoricos] = useState<Record<string, AlteracaoEscote[] | 'carregando'>>({});
  const [aviso, setAviso] = useState<Aviso>(null);
  const [confirmarRemocao, setConfirmarRemocao] = useState<string | null>(null);
  const [confirmarSenha, setConfirmarSenha] = useState<string | null>(null);
  const [senhaGerada, setSenhaGerada] = useState<SenhaRedefinida | null>(null);
  const rolagem = useRef<ComponentRef<typeof ScrollView>>(null);

  function avisar(texto: string, erro = false) {
    setAviso({ texto, erro });
    rolagem.current?.scrollTo({ y: 0, animated: true });
  }

  function mostrarErro(e: unknown) {
    avisar(e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', true);
  }

  function preencher(ativos: Membro[], aguardando: Membro[]) {
    setEquipe(ativos);
    setPedidos(aguardando);
    const valores: Record<string, string> = {};
    [...ativos, ...aguardando].forEach((m) => {
      const escote = m.escote_percentual ?? ESCOTE_PADRAO[m.perfil];
      valores[m.id] = escote === null ? '' : String(escote);
    });
    setEscotes(valores);
  }

  useEffect(() => {
    Promise.all([equipeApi.ativos(), equipeApi.pedidos()])
      .then(([ativos, aguardando]) => preencher(ativos, aguardando))
      .catch((e) => setAviso({ texto: e instanceof ErroApi ? e.message : 'Não consegui falar com a API.', erro: true }));
  }, []);

  async function carregarHistorico(membroId: string) {
    setHistoricos((h) => ({ ...h, [membroId]: 'carregando' }));
    try {
      const itens = await equipeApi.historicoEscote(membroId);
      setHistoricos((h) => ({ ...h, [membroId]: itens }));
    } catch (e) {
      setHistoricos((h) => {
        const { [membroId]: _, ...resto } = h;
        return resto;
      });
      mostrarErro(e);
    }
  }

  function alternarHistorico(membroId: string) {
    if (historicos[membroId]) {
      const { [membroId]: _, ...resto } = historicos;
      return setHistoricos(resto);
    }
    void carregarHistorico(membroId);
  }

  async function aprovar(pedido: Membro) {
    let escote: number | undefined;
    if (pedido.perfil !== 'recepcao') {
      const lido = lerEscote(escotes[pedido.id] ?? '');
      if (lido === null) return avisar('O escote deve ser um número inteiro de 0 a 100.', true);
      escote = lido;
    }
    try {
      const r = await equipeApi.aprovar(pedido.id, escote);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      setEquipe([...equipe, { ...pedido, status: 'ativo', escote_percentual: r.escote_percentual }]);
      avisar(`${pedido.usuario.nome_completo} entrou na equipe.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function recusar(pedido: Membro) {
    try {
      await equipeApi.recusar(pedido.id);
      setPedidos(pedidos.filter((p) => p.id !== pedido.id));
      avisar(`Pedido de ${pedido.usuario.nome_completo} recusado.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function salvarEscote(membro: Membro) {
    const percentual = lerEscote(escotes[membro.id] ?? '');
    if (percentual === null) return avisar('O escote deve ser um número inteiro de 0 a 100.', true);
    try {
      const r = await equipeApi.alterarEscote(membro.id, percentual);
      if (!r.alterado) return avisar(`O escote de ${membro.usuario.nome_completo} já é ${percentual}%.`);
      setEquipe(equipe.map((m) => (m.id === membro.id ? { ...m, escote_percentual: percentual } : m)));
      if (historicos[membro.id]) void carregarHistorico(membro.id);
      avisar(`Escote de ${membro.usuario.nome_completo}: ${r.percentual_anterior ?? '-'}% → ${percentual}%. Vale para os próximos atendimentos.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function redefinirSenha(membro: Membro) {
    if (confirmarSenha !== membro.id) return setConfirmarSenha(membro.id);
    setConfirmarSenha(null);
    try {
      setSenhaGerada(await equipeApi.redefinirSenha(membro.id));
      setAviso(null);
      rolagem.current?.scrollTo({ y: 0, animated: true });
    } catch (e) {
      mostrarErro(e);
    }
  }

  async function remover(membro: Membro) {
    if (confirmarRemocao !== membro.id) {
      return setConfirmarRemocao(membro.id);
    }
    setConfirmarRemocao(null);
    try {
      await equipeApi.remover(membro.id);
      setEquipe(equipe.filter((m) => m.id !== membro.id));
      avisar(`${membro.usuario.nome_completo} foi removido da equipe.`);
    } catch (e) {
      mostrarErro(e);
    }
  }

  return (
    <ScrollView ref={rolagem} style={{ backgroundColor: cores.fundo }} contentContainerStyle={{ padding: 20, gap: 16 }}>
      {aviso ? (
        <View style={[estilos.aviso, aviso.erro ? estilos.avisoErro : estilos.avisoOk]}>
          <Text style={{ color: aviso.erro ? cores.erro : cores.ok, fontWeight: '500' }}>{aviso.texto}</Text>
        </View>
      ) : null}

      {senhaGerada ? (
        <Card style={estilos.cartaoSenha}>
          <Text style={estilos.nome}>Senha temporária de {senhaGerada.usuario.nome_completo}</Text>
          <Text selectable style={estilos.senha}>{senhaGerada.senha_temporaria}</Text>
          <Text style={estilos.suave}>
            Passe esta senha pessoalmente. Ela vale até {dataHora(senhaGerada.expira_em)} e, no primeiro
            acesso, a pessoa vai precisar criar uma senha nova. Ela não aparece de novo depois que você fechar.
          </Text>
          {senhaGerada.demonstracao ? (
            <Text style={estilos.suave}>Modo de demonstração: nenhuma senha foi alterada de verdade.</Text>
          ) : null}
          <Botao titulo="Já anotei, fechar" variante="secundario" onPress={() => setSenhaGerada(null)} />
        </Card>
      ) : null}

      <Text style={estilos.secao}>Pedidos de entrada ({pedidos.length})</Text>
      {pedidos.length === 0 ? (
        <Card>
          <Text style={estilos.suave}>Nenhum pedido aguardando.</Text>
        </Card>
      ) : null}
      {pedidos.map((p) => (
        <Card key={p.id}>
          <Cabecalho membro={p} status="aguardando" />
          {p.perfil !== 'recepcao' ? (
            <Campo
              rotulo={`Escote (%) · padrão ${ESCOTE_PADRAO[p.perfil]}%`}
              valor={escotes[p.id] ?? ''}
              onChangeText={(t) => setEscotes({ ...escotes, [p.id]: t })}
              keyboardType="numeric"
              placeholder={String(ESCOTE_PADRAO[p.perfil])}
            />
          ) : null}
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao titulo="Recusar" variante="perigo" onPress={() => recusar(p)} />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Aprovar" onPress={() => aprovar(p)} />
            </View>
          </View>
        </Card>
      ))}

      <Text style={estilos.secao}>Equipe ({equipe.length})</Text>
      {equipe.map((m) => (
        <Card key={m.id}>
          <Cabecalho membro={m} status="ativo" />
          {m.perfil !== 'recepcao' && m.escote_percentual !== null ? (
            <Text style={estilos.suave}>
              Fica com {m.escote_percentual}% · Barbearia {100 - m.escote_percentual}%
            </Text>
          ) : null}
          {m.perfil !== 'recepcao' ? (
            <>
              <Campo
                rotulo="Escote (%)"
                valor={escotes[m.id] ?? ''}
                onChangeText={(t) => setEscotes({ ...escotes, [m.id]: t })}
                keyboardType="numeric"
              />
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <Botao
                    titulo={historicos[m.id] ? 'Ocultar histórico' : 'Ver histórico'}
                    variante="secundario"
                    onPress={() => alternarHistorico(m.id)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Salvar escote" onPress={() => salvarEscote(m)} />
                </View>
              </View>
              {historicos[m.id] ? <Historico itens={historicos[m.id]} /> : null}
            </>
          ) : null}
          {m.perfil !== 'dono' ? (
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Botao
                  titulo={confirmarSenha === m.id ? 'Confirmar' : 'Redefinir senha'}
                  variante="secundario"
                  onPress={() => redefinirSenha(m)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Botao
                  titulo={confirmarRemocao === m.id ? 'Confirmar remoção' : 'Remover'}
                  variante="perigo"
                  onPress={() => remover(m)}
                />
              </View>
            </View>
          ) : null}
          {confirmarSenha === m.id ? (
            <Text style={estilos.suave}>
              Toque em Confirmar para gerar uma senha temporária para {m.usuario.nome_completo}. A senha atual deixa de funcionar.
            </Text>
          ) : null}
          {confirmarRemocao === m.id ? (
            <Text style={{ color: cores.erro, fontSize: 13 }}>
              Toque em Confirmar para remover {m.usuario.nome_completo} da equipe.
            </Text>
          ) : null}
        </Card>
      ))}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  secao: { fontSize: 20, fontWeight: '700', color: cores.marinho, marginTop: 4 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: cores.marinho,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarTexto: { color: cores.dourado, fontWeight: '700', fontSize: 16 },
  nome: { fontSize: 17, fontWeight: '600', color: cores.texto },
  suave: { fontSize: 14, color: cores.textoSuave },
  historico: { gap: 8, borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 10 },
  itemHistorico: { gap: 2 },
  textoHistorico: { fontSize: 15, fontWeight: '600', color: cores.texto },
  detalheHistorico: { fontSize: 13, color: cores.textoSuave },
  cartaoSenha: { borderColor: cores.dourado, borderWidth: 1 },
  senha: { fontSize: 28, fontWeight: '700', letterSpacing: 2, color: cores.marinho },
  aviso: { padding: 12, borderRadius: 12 },
  avisoOk: { backgroundColor: cores.okFundo },
  avisoErro: { backgroundColor: cores.erroFundo },
});
