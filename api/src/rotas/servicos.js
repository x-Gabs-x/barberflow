const express = require('express');
const { exigirPerfil } = require('../middlewares/autenticar');
const parte5 = require('../servicos/parte5');
const { z, nomeCatalogo, preco, idRota, validar } = require('../validar-dados');
const router = express.Router();

const novoServico = z.object({ nome: nomeCatalogo, preco }).strict();

const edicaoServico = z
  .object({
    nome: nomeCatalogo.optional(),
    preco: preco.optional(),
    ativo: z.boolean().optional(),
  })
  .strict()
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

const parametroId = z.object({ id: idRota });
const filtroLista = z.object({ ativos: z.enum(['true', 'false']).optional() });

const { responder } = parte5;

// ?ativos=true devolve só o que pode entrar num atendimento.
router.get('/', validar(filtroLista, 'query'), responder((req) =>
  parte5.listarServicos(req.usuario, { apenasAtivos: req.validado.query.ativos === 'true' })));
router.post('/', exigirPerfil('dono'), validar(novoServico),
  responder((req) => parte5.criarServico(req.usuario, req.body), 201));
router.patch('/:id', exigirPerfil('dono'), validar(parametroId, 'params'), validar(edicaoServico),
  responder((req) => parte5.editarServico(req.usuario, req.params.id, req.body)));

module.exports = router;
