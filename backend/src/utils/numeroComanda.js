const { Comanda } = require('../models');

/**
 * Menor número de comanda ainda livre entre as comandas ABERTAS da mesa
 * (1, 2, 3...). Antes era `total de comandas já criadas + 1`: o número só
 * crescia (nunca voltava a 1 quando a mesa esvaziava) e podia colidir com um
 * número escolhido à mão numa comanda aberta da mesma mesa.
 */
async function proximoNumeroLivre(mesaId) {
  const abertas = await Comanda.find({ mesa: mesaId, status: 'aberta' }).select('numero').lean();
  const usados = new Set(abertas.map((c) => c.numero));
  let numero = 1;
  while (usados.has(numero)) numero += 1;
  return numero;
}

module.exports = { proximoNumeroLivre };
