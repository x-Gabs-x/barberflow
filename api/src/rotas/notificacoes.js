const express = require('express');
const { exigirPerfil } = require('../middlewares/autenticar');
const { idRota, validar, z } = require('../validar-dados');
const parte3 = require('../servicos/parte3');
const notificacoes = require('../servicos/notificacoes');

const router = express.Router();
const parametros = z.object({ id: idRota });
const consulta = z.object({
  deslocamento: z.coerce.number().int().min(0).default(0),
  lixeira: z.enum(['true', 'false']).default('false'),
}).strict();

router.use(exigirPerfil('dono', 'parceiro', 'recepcao'));

router.get('/', validar(consulta, 'query'), async (req, res) => {
  try {
    return res.json(await notificacoes.listar(req.usuario, req.validado.query.deslocamento, req.validado.query.lixeira === 'true'));
  } catch (erro) {
    return parte3.responderFalha(res, erro);
  }
});

router.patch('/lixeira', async (req, res) => {
  try {
    return res.json(await notificacoes.moverParaLixeira(req.usuario));
  } catch (erro) {
    return parte3.responderFalha(res, erro);
  }
});

router.patch('/:id/restaurar', validar(parametros, 'params'), async (req, res) => {
  try {
    return res.json(await notificacoes.restaurar(req.usuario, req.params.id));
  } catch (erro) {
    return parte3.responderFalha(res, erro);
  }
});

router.patch('/:id/lida', validar(parametros, 'params'), async (req, res) => {
  try {
    return res.json(await notificacoes.marcarLida(req.usuario, req.params.id));
  } catch (erro) {
    return parte3.responderFalha(res, erro);
  }
});

module.exports = router;
