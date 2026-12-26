const { Insumo, Produto } = require('../models');

/**
 * RF22 - um produto só está disponível se TODOS os insumos que ele usa
 * tiverem saldo > 0. Produto sem nenhum insumo vinculado é tratado como
 * sempre disponível (nada de estoque pra travar a venda dele).
 * `insumosNecessarios` é a lista do próprio produto: [{ insumo: ObjectId, quantidade }].
 */
async function calcularDisponibilidade(insumosNecessarios) {
  if (!insumosNecessarios?.length) return true;

  const ids = insumosNecessarios.map((i) => i.insumo);
  const insumos = await Insumo.find({ _id: { $in: ids } }).select('saldoAtual');
  const saldoPorId = new Map(insumos.map((i) => [String(i._id), i.saldoAtual]));

  return insumosNecessarios.every((i) => (saldoPorId.get(String(i.insumo)) ?? 0) > 0);
}

/**
 * Reavalia (e, se mudou, atualiza + avisa por socket) a disponibilidade de
 * todos os produtos ativos que usam `insumoId`. Chamado sempre que o saldo
 * desse insumo muda — tanto por uma movimentação manual (Estoque) quanto
 * pela baixa automática quando um item sai pronto da cozinha/bar. Um produto
 * só fica disponível se TODOS os insumos que ele usa tiverem saldo > 0 (não
 * olha só o insumo que acabou de mexer).
 */
async function atualizarDisponibilidadeProdutosDoInsumo(insumoId, io) {
  const produtosAfetados = await Produto.find({
    'insumosNecessarios.insumo': insumoId,
    ativo: true,
  }).populate('insumosNecessarios.insumo', 'saldoAtual');

  const atualizacoes = produtosAfetados
    .map((p) => ({
      produto: p,
      disponivel: p.insumosNecessarios.every((i) => !i.insumo || i.insumo.saldoAtual > 0),
    }))
    .filter(({ produto, disponivel }) => produto.disponivel !== disponivel);

  if (!atualizacoes.length) return;

  await Produto.bulkWrite(
    atualizacoes.map(({ produto, disponivel }) => ({
      updateOne: { filter: { _id: produto._id }, update: { disponivel } },
    }))
  );
  atualizacoes.forEach(({ produto, disponivel }) =>
    io?.emit('produto:atualizado', { ...produto.toObject(), disponivel })
  );
}

module.exports = { calcularDisponibilidade, atualizarDisponibilidadeProdutosDoInsumo };
