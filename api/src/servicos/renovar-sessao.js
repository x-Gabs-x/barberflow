const { criarClienteAuthIsolado } = require('../supabase-auth');

function criarRenovarSessao(criarAuth = criarClienteAuthIsolado) {
  return async (req, res) => {
    try {
      const { data, error } = await criarAuth().auth.refreshSession({
        refresh_token: req.body.refresh_token,
      });
      if (error) {
        if ([400, 401].includes(error.status)) {
          return res.status(401).json({ erro: 'sessao_expirada', mensagem: 'Sua sessão expirou. Entre novamente.' });
        }
        return res.status(503).json({ erro: 'falha_renovacao', mensagem: 'Não foi possível renovar a sessão. Tente novamente.' });
      }

      const token = data?.session?.access_token;
      const refreshToken = data?.session?.refresh_token;
      if (!data?.user?.id || typeof token !== 'string' || !token ||
        typeof refreshToken !== 'string' || !refreshToken) {
        return res.status(401).json({ erro: 'sessao_expirada', mensagem: 'Sua sessão expirou. Entre novamente.' });
      }
      return res.json({ token, refresh_token: refreshToken });
    } catch {
      return res.status(503).json({ erro: 'falha_renovacao', mensagem: 'Não foi possível renovar a sessão. Tente novamente.' });
    }
  };
}

module.exports = { criarRenovarSessao };
