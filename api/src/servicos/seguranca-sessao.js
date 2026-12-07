const { randomUUID } = require('node:crypto');

const MENSAGEM_EXPIRADA = 'Senha temporária expirada, peça uma nova ao dono';
const falha = (status, codigo, mensagem) => Object.assign(new Error(mensagem), { status, codigo });

// Só extrair claims DEPOIS de validar o JWT com o Auth, ou de recebê-lo do Auth.
// A decodificação não é uma verificação de assinatura.
function idSessao(token) {
  try {
    const id = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id;
    return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
  } catch { return null; }
}

async function rpcSegura(banco, nome, parametros) {
  const { data, error } = await banco.rpc(nome, parametros);
  if (error) {
    if (String(error.message).includes('BF_SENHA_EM_ANDAMENTO')) {
      throw falha(409, 'senha_em_andamento', 'Já existe uma alteração de senha em andamento. Aguarde.');
    }
    throw falha(503, 'seguranca_indisponivel', 'Não foi possível concluir a operação de segurança. Tente novamente.');
  }
  return data;
}

async function bloquearSenha(banco, usuarioId) {
  const operacao = randomUUID();
  await rpcSegura(banco, 'bf_senha_bloquear', { p_usuario: usuarioId, p_operacao: operacao });
  return operacao;
}

async function liberarSenha(banco, usuarioId, operacao) {
  await rpcSegura(banco, 'bf_senha_liberar', { p_usuario: usuarioId, p_operacao: operacao });
}

function responderErro(res, erro) {
  return res.status(erro.status || 503).json({
    erro: erro.codigo || 'servico_indisponivel',
    mensagem: erro.codigo ? erro.message : 'Não foi possível concluir a operação. Tente novamente.',
  });
}

module.exports = { MENSAGEM_EXPIRADA, falha, idSessao, rpcSegura, bloquearSenha, liberarSenha, responderErro };
