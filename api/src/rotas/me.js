const express = require('express');
const { z, telefone, texto, senha, validar } = require('../validar-dados');
const supabase = require('../supabase');
const { criarTrocarSenha, limitarTrocaSenha } = require('../servicos/trocar-senha');
const { responderErro, falha } = require('../servicos/seguranca-sessao');
const router = express.Router();

const edicaoPerfil = z
  .object({
    telefone: telefone.optional(),
    foto_url: texto(500).optional(),
  })
  .strict()
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.usuario.id === 'usuario-de-teste') return res.json({ ...req.usuario,
    nome_completo: 'Usuário de demonstração', cpf: null, email: null, telefone: null, foto_url: null, trocar_senha: false });
  try {
    const { data, error } = await supabase.from('usuario')
      .select('id,nome_completo,cpf,email,telefone,foto_url,trocar_senha').eq('id', req.usuario.id).maybeSingle();
    if (error) throw error;
    if (!data) throw falha(401, 'usuario_invalido', 'Faça login novamente.');
    res.json({ ...data, perfil: req.usuario.perfil, estabelecimento_id: req.usuario.estabelecimento_id });
  } catch (erro) { responderErro(res, erro); }
});

const trocaSenha = z.object({ senha_atual: z.string().min(1, 'Informe a senha atual').max(72), nova_senha: senha }).strict();
router.patch('/senha', limitarTrocaSenha(supabase), validar(trocaSenha), criarTrocarSenha(supabase));

router.patch('/', validar(edicaoPerfil), (req, res) => {
  res.json({ ok: true, ...req.body });
});

module.exports = router;
