const supabase = require('../supabase');
const parte3 = require('./parte3');

function conferirMigracaoLixeira(error) {
  if (['PGRST204', 'PGRST205', '42703', '42P01'].includes(error.code)) {
    console.error('Notificações / migração pendente:', error);
    throw parte3.falha(503, 'migracao_notificacoes_pendente', 'A atualização da lixeira de notificações ainda não foi aplicada no Supabase.');
  }
}

async function executar(consulta) {
  const resposta = await consulta;
  const { error } = resposta;
  if (error) {
    conferirMigracaoLixeira(error);
    parte3.conferirBanco(error);
  }
  return resposta;
}

async function listar(usuario, deslocamento = 0, lixeira = false) {
  const filtrarUsuario = (consulta) => consulta
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .eq('usuario_id', usuario.id);
  const consultaLista = filtrarUsuario(supabase.from('notificacao_atendimento')
        .select('id,atendimento_id,titulo,mensagem,criado_em,lida_em,atendimento:atendimento!notificacao_atendimento_atendimento_id_fkey(inicio)'))
        .order('criado_em', { ascending: false })
        .order('id', { ascending: false })
        .range(deslocamento, deslocamento + 30);
  const resultado = lixeira
    ? await executar(consultaLista.not('excluida_em', 'is', null))
    : await executar(consultaLista.is('excluida_em', null));
  const { data } = resultado;
  const { count } = lixeira ? { count: 0 } : await executar(
    filtrarUsuario(supabase.from('notificacao_atendimento')
      .select('id', { count: 'exact', head: true }))
      .is('excluida_em', null)
      .is('lida_em', null)
  );
  const lista = data || [];
  return { notificacoes: lista.slice(0, 30), nao_lidas: count || 0, tem_mais: lista.length > 30 };
}

async function moverParaLixeira(usuario) {
  const { data, error } = await supabase.from('notificacao_atendimento')
    .update({ excluida_em: new Date().toISOString() })
    .eq('estabelecimento_id', usuario.estabelecimento_id)
    .eq('usuario_id', usuario.id)
    .is('excluida_em', null)
    .select('id');
  if (error) {
    conferirMigracaoLixeira(error);
    parte3.conferirBanco(error);
  }
  return { movidas: data?.length || 0 };
}

async function restaurar(usuario, id) {
  const { data } = await executar(
    supabase.from('notificacao_atendimento')
      .update({ excluida_em: null })
      .eq('id', id)
      .eq('estabelecimento_id', usuario.estabelecimento_id)
      .eq('usuario_id', usuario.id)
      .not('excluida_em', 'is', null)
      .select('id')
      .maybeSingle()
  );
  if (!data) throw parte3.falha(404, 'notificacao_nao_encontrada', 'Notificação excluída não encontrada.');
  return data;
}

async function marcarLida(usuario, id) {
  const { data } = await executar(
    supabase.from('notificacao_atendimento')
      .update({ lida_em: new Date().toISOString() })
      .eq('id', id)
      .eq('estabelecimento_id', usuario.estabelecimento_id)
      .eq('usuario_id', usuario.id)
      .is('excluida_em', null)
      .is('lida_em', null)
      .select('id,lida_em')
      .maybeSingle()
  );
  if (!data) throw parte3.falha(404, 'notificacao_nao_encontrada', 'Notificação não encontrada.');
  return data;
}

module.exports = { listar, moverParaLixeira, restaurar, marcarLida };
