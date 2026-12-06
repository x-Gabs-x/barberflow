const express = require('express');
const { exigirPerfil } = require('../middlewares/autenticar');
const parte5 = require('../servicos/parte5');
const { redefinirSenhaMembro } = require('../servicos/redefinir-senha');
const router = express.Router();
const { z, percentual, idRota, validar } = require('../validar-dados');

const parametroId = z.object({ id: idRota });

// O corpo é opcional: sem escote_percentual, vale o padrão do perfil (parceiro 40%, dono 100%).
const aprovacao = z.preprocess(
  (corpo) => corpo ?? {},
  z.object({ escote_percentual: percentual.optional() }).strict()
);

const novoEscote = z.object({ percentual }).strict();

router.use(exigirPerfil('dono'));

const { responder } = parte5;

router.get('/', responder((req) => parte5.listarEquipe(req.usuario, 'ativo')));
router.get('/pedidos', responder((req) => parte5.listarEquipe(req.usuario, 'aguardando')));
router.get('/historico-escote', responder((req) => parte5.listarHistoricoEscote(req.usuario)));
router.post('/pedidos/:id/aprovar', validar(parametroId, 'params'), validar(aprovacao), responder((req) =>
  parte5.aprovarPedido(req.usuario, req.params.id, req.body.escote_percentual)));
router.post('/pedidos/:id/recusar', validar(parametroId, 'params'), responder((req) => parte5.recusarPedido(req.usuario, req.params.id)));
router.patch('/:id/escote', validar(parametroId, 'params'), validar(novoEscote), responder((req) =>
  parte5.alterarEscote(req.usuario, req.params.id, req.body.percentual)));
router.get('/:id/escote/historico', validar(parametroId, 'params'), responder((req) =>
  parte5.historicoEscote(req.usuario, req.params.id)));
// Gera uma senha temporária (vale 24 h) e obriga a pessoa a criar uma nova no próximo acesso.
router.post('/:id/redefinir-senha', validar(parametroId, 'params'), responder((req) =>
  redefinirSenhaMembro(req.usuario, req.params.id)));
router.delete('/:id', validar(parametroId, 'params'), responder((req) =>
  parte5.removerMembro(req.usuario, req.params.id)));

module.exports = router;
