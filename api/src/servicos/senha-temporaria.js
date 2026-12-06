// Regras da senha temporária, sem acesso ao banco (usadas no login e na redefinição).

// 'nenhuma' | 'valida' | 'expirada'
function situacaoSenhaTemporaria(usuario, agora = new Date()) {
  if (!usuario?.trocar_senha) return 'nenhuma';
  const expira = usuario.senha_temporaria_expira_em ? new Date(usuario.senha_temporaria_expira_em) : null;
  if (expira && !Number.isNaN(expira.getTime()) && expira <= agora) return 'expirada';
  return 'valida';
}

module.exports = { situacaoSenhaTemporaria };
