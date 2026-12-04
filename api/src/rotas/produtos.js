const express = require('express');
const { exigirPerfil } = require('../middlewares/autenticar');
const { responderFalha } = require('../servicos/parte3');
const { listarAtivos } = require('../servicos/produtos');
const { z, validar } = require('../validar-dados');
const router = express.Router();

// O estabelecimento vem exclusivamente do vínculo verificado pelo middleware.
router.get('/', exigirPerfil('parceiro', 'dono'), validar(z.object({}).strict(), 'query'), async (req, res) => {
  try { return res.json(await listarAtivos(req.usuario)); }
  catch (erro) { return responderFalha(res, erro); }
});

module.exports = router;
