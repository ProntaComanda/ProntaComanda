const { Router } = require('express');
const autenticar = require('../middlewares/auth.middleware');
const permitir = require('../middlewares/rbac.middleware');
const validate = require('../middlewares/validate.middleware');
const { validarId } = validate;
const ctrl = require('../controllers/comanda.controller');
const {
  abrirComandaSchema,
  itemSchema,
  adicionarItensSchema,
  statusItemSchema,
  estornoSchema,
  descontoSchema,
  transferirSchema,
  statusPorSetorQuery,
} = require('../schemas/comanda.schema');

const router = Router();

router.use(autenticar);

router.get('/mesa/:mesaId', validarId('mesaId'), ctrl.listarPorMesa);
router.post(
  '/abrir',
  permitir('garcom', 'caixa', 'administrador'),
  validate(abrirComandaSchema),
  ctrl.abrirComanda
);
router.get('/produtos/:produtoId/sugestoes', validarId('produtoId'), ctrl.sugerirObservacoes); // RF21

// RF05 - tela da Cozinha/Bar
router.get(
  '/kds',
  permitir('cozinha', 'bar', 'administrador'),
  validate(statusPorSetorQuery, 'query'),
  ctrl.listarKDS
);
router.patch(
  '/:comandaId/avancar-status',
  permitir('cozinha', 'bar', 'administrador'),
  validarId('comandaId'),
  validate(statusPorSetorQuery, 'query'),
  ctrl.avancarStatusPedido
);

router.post(
  '/:comandaId/itens',
  permitir('garcom', 'caixa', 'administrador'),
  validarId('comandaId'),
  validate(itemSchema),
  ctrl.adicionarItem
);

// modal de carrinho: lança vários itens de uma vez só
router.post(
  '/:comandaId/itens/lote',
  permitir('garcom', 'caixa', 'administrador'),
  validarId('comandaId'),
  validate(adicionarItensSchema),
  ctrl.adicionarItens
);

router.patch(
  '/:comandaId/itens/:itemId/status',
  permitir('cozinha', 'bar', 'administrador'),
  validarId('comandaId'),
  validarId('itemId'),
  validate(statusItemSchema),
  ctrl.atualizarStatusItem
);

// RF07/RF08 - estorno é ação sensível, restrita a quem fecha caixa/administra
router.patch(
  '/:comandaId/itens/:itemId/estornar',
  permitir('caixa', 'administrador'),
  validarId('comandaId'),
  validarId('itemId'),
  validate(estornoSchema),
  ctrl.estornarItem
);

// RF09 - concessões financeiras restritas ao Administrador
router.patch(
  '/:comandaId/desconto',
  permitir('administrador'),
  validarId('comandaId'),
  validate(descontoSchema),
  ctrl.aplicarDesconto
);

// RF25
router.post(
  '/:comandaId/transferir',
  permitir('garcom', 'caixa', 'administrador'),
  validarId('comandaId'),
  validate(transferirSchema),
  ctrl.transferirItens
);

module.exports = router;
