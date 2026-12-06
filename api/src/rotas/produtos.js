const express = require('express');
const { exigirPerfil } = require('../middlewares/autenticar');
const parte5 = require('../servicos/parte5');
const { responderFalha } = require('../servicos/parte3');
const { listarAtivos } = require('../servicos/produtos');
const { z, nomeCatalogo, precoProduto, idRota, validar } = require('../validar-dados');
const router = express.Router();

// Produtos vendidos na barbearia (pomada, óleo, shampoo...).
// Qualquer perfil lista (a tela de atendimento precisa); só o dono cria, edita e exclui.

const novoProduto = z.object({ nome: nomeCatalogo, preco: precoProduto }).strict();

const edicaoProduto = z
  .object({
    nome: nomeCatalogo.optional(),
    preco: precoProduto.optional(),
    ativo: z.boolean().optional(),
  })
  .strict()
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

const parametroId = z.object({ id: idRota });
const filtroLista = z.object({ ativos: z.enum(['true', 'false']).optional() }).strict();

const { responder } = parte5;

// Lista apenas o catalogo ativo da barbearia autenticada.
router.get('/', exigirPerfil('parceiro', 'dono'), validar(filtroLista, 'query'), async (req, res) => {
  try {
    const ativos = req.validado.query.ativos;
    const todosDoDono = req.usuario.perfil === 'dono' && ativos === 'false';
    return res.json(todosDoDono
      ? await parte5.listarProdutos(req.usuario, { apenasAtivos: ativos === 'true' })
      : await listarAtivos(req.usuario));
  }
  catch (erro) { return responderFalha(res, erro); }
});
router.post('/', exigirPerfil('dono'), validar(novoProduto),
  responder((req) => parte5.criarProduto(req.usuario, req.body), 201));
router.patch('/:id', exigirPerfil('dono'), validar(parametroId, 'params'), validar(edicaoProduto),
  responder((req) => parte5.editarProduto(req.usuario, req.params.id, req.body)));
router.delete('/:id', exigirPerfil('dono'), validar(parametroId, 'params'),
  responder((req) => parte5.excluirProduto(req.usuario, req.params.id)));

module.exports = router;
