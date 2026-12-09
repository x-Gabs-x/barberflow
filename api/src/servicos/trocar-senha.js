const { criarClienteAuthIsolado } = require('../supabase-auth');
const { situacaoSenhaTemporaria } = require('./senha-temporaria');
const { MENSAGEM_EXPIRADA, falha, idSessao, rpcSegura, bloquearSenha, liberarSenha, responderErro } = require('./seguranca-sessao');

function limitarTrocaSenha(banco) {
  return async (req, res, next) => {
    try {
      // Esta operação nunca aceita a identidade fictícia do modo demonstrativo.
      if (!req.token) return res.status(401).json({ erro: 'sem_login', mensagem: 'Faça login para continuar.' });
      const limite = await rpcSegura(banco, 'bf_senha_tentativa', { p_usuario: req.usuario.id });
      if (!limite?.permitido) {
        res.set('Retry-After', String(limite?.aguardar_segundos || 900));
        return res.status(429).json({ erro: 'muitas_tentativas', mensagem: 'Muitas tentativas. Aguarde e tente novamente.' });
      }
      next();
    } catch (erro) { responderErro(res, erro); }
  };
}

function criarTrocarSenha(banco, criarAuth = criarClienteAuthIsolado) {
  return async (req, res) => {
    let operacao;
    let tokenNovo;
    let confirmado = false;
    try {
      const { data: usuario, error } = await banco.from('usuario')
        .select('id,email,trocar_senha,senha_temporaria_expira_em').eq('id', req.usuario.id).maybeSingle();
      if (error || !usuario) throw falha(503, 'usuario_indisponivel', 'Não foi possível consultar sua conta.');
      if (situacaoSenhaTemporaria(usuario) === 'expirada') throw falha(401, 'senha_temporaria_expirada', MENSAGEM_EXPIRADA);

      const atual = await criarAuth().auth.signInWithPassword({ email: usuario.email, password: req.body.senha_atual });
      if (atual.error) {
        if (atual.error.status === 429) throw falha(429, 'muitas_tentativas', 'Muitas tentativas. Aguarde e tente novamente.');
        if ([400, 401].includes(atual.error.status)) throw falha(400, 'senha_atual_incorreta', 'A senha atual está incorreta.');
        throw falha(503, 'auth_indisponivel', 'Não foi possível confirmar a senha atual.');
      }
      if (atual.data?.user?.id !== usuario.id || !atual.data?.session?.access_token) {
        throw falha(503, 'auth_indisponivel', 'Não foi possível confirmar a senha atual.');
      }
      // A sessão criada apenas para conferir a senha não deve permanecer ativa.
      const limpeza = await banco.auth.admin.signOut(atual.data.session.access_token, 'local');
      if (limpeza.error) throw falha(503, 'revogacao_indisponivel', 'Não foi possível concluir a verificação de segurança.');

      operacao = await bloquearSenha(banco, usuario.id);
      const alteracao = await banco.auth.admin.updateUserById(usuario.id, { password: req.body.nova_senha });
      if (alteracao.error || alteracao.data?.user?.id !== usuario.id) throw new Error('auth_update_failed');

      const nova = await criarAuth().auth.signInWithPassword({ email: usuario.email, password: req.body.nova_senha });
      tokenNovo = nova.data?.session?.access_token;
      const refreshTokenNovo = nova.data?.session?.refresh_token;
      const sessaoId = idSessao(tokenNovo);
      if (nova.error || nova.data?.user?.id !== usuario.id || !refreshTokenNovo || !sessaoId) throw new Error('auth_session_failed');

      // Mantém exatamente a sessão que será devolvida. Não confundir logout local com revogação.
      const revogacao = await banco.auth.admin.signOut(tokenNovo, 'others');
      if (revogacao.error) throw new Error('auth_revoke_failed');

      // Uma transação limpa as flags e instala o corte que também rejeita JWTs antigos na API.
      await rpcSegura(banco, 'bf_senha_concluir', {
        p_usuario: usuario.id, p_operacao: operacao, p_sessao: sessaoId,
      });
      confirmado = true;
      return res.json({ token: tokenNovo, refresh_token: refreshTokenNovo, trocar_senha: false, perfil: req.usuario.perfil,
        estabelecimento_id: req.usuario.estabelecimento_id });
    } catch (erro) {
      if (operacao) {
        // Não tentar restaurar senha: a resposta do Auth pode ter sido perdida após o commit.
        return res.status(503).json({ erro: 'troca_incompleta', mensagem:
          'Não foi possível concluir a troca. Saia e entre novamente com a nova senha; se ela não funcionar, use a anterior. A troca continuará obrigatória enquanto não for concluída.' });
      }
      return responderErro(res, erro);
    } finally {
      if (!confirmado && tokenNovo) {
        try { await banco.auth.admin.signOut(tokenNovo, 'local'); } catch { /* não expor credenciais */ }
      }
      if (!confirmado && operacao) {
        try { await liberarSenha(banco, req.usuario.id, operacao); }
        catch { console.error('Troca de senha: recuperação administrativa necessária para uma operação pendente.'); }
      }
    }
  };
}

module.exports = { criarTrocarSenha, limitarTrocaSenha };
