const logger = require('./logger');
const { Insumo, MovimentacaoEstoque } = require('../models');
const { atualizarDisponibilidadeProdutosDoInsumo } = require('./disponibilidade');

const arredondar = (n) => Math.round(n * 1000) / 1000;

/**
 * Baixa automática de estoque: quando um item sai "pronto" da cozinha/bar,
 * desconta de cada insumo da ficha técnica (o snapshot `insumosNecessarios`
 * gravado no item no momento do lançamento — ver adicionarItem/adicionarItens
 * em comanda.controller.js) a quantidade usada × quantidade vendida do item.
 *
 * Nunca deixa saldo negativo (para em 0, como qualquer saída manual de
 * estoque) — se não tinha saldo suficiente, só registra um aviso no log do
 * servidor; não trava a cozinha nem impede o item de sair pronto.
 *
 * Idempotente pelo chamador: quem chama (comanda.controller.js) só invoca
 * isso uma vez por item, guardado por `item.baixaEstoqueFeita`.
 */
async function baixarEstoqueDoItem(item, { funcionarioId, io }) {
  if (!item.insumosNecessarios?.length) return;

  for (const { insumo: insumoId, quantidade: porUnidade } of item.insumosNecessarios) {
    if (!insumoId || !porUnidade) continue;

    const insumo = await Insumo.findById(insumoId);
    if (!insumo) continue; // insumo removido depois do lançamento: nada pra baixar

    const consumida = arredondar(porUnidade * item.quantidade);
    const saldoAnterior = insumo.saldoAtual;
    const novoSaldo = arredondar(Math.max(0, saldoAnterior - consumida));

    if (consumida > saldoAnterior) {
      logger.warn('Baixa automática de estoque excedeu o saldo (zerado em vez de ficar negativo)', {
        insumoId: insumo._id,
        insumoNome: insumo.nome,
        saldoAnterior,
        consumida,
      });
    }

    insumo.saldoAtual = novoSaldo;
    await insumo.save();

    await MovimentacaoEstoque.create({
      insumo: insumo._id,
      tipo: 'saida',
      quantidade: consumida,
      saldoAnterior,
      saldoPosterior: novoSaldo,
      motivo: `Baixa automática: "${item.nomeProduto}" marcado como pronto`,
      responsavel: funcionarioId,
    });

    if (saldoAnterior !== novoSaldo && (saldoAnterior === 0) !== (novoSaldo === 0)) {
      await atualizarDisponibilidadeProdutosDoInsumo(insumo._id, io);
    }
  }
}

module.exports = { baixarEstoqueDoItem };
