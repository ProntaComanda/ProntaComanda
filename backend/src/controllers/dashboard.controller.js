const asyncHandler = require('../utils/asyncHandler');
const { Comanda, Pagamento, ResumoMensal, STATUS_ITEM_KDS } = require('../models');
const { dayjs, TIMEZONE, limitesDoPeriodo } = require('../utils/periodo');

/**
 * RF17 - Dashboard de Gestão (BI)
 * Indicadores do design: Ganhos Totais, Total de Pedidos, Ticket Médio,
 * Pedidos Cancelados, Taxa de Conversão, Faturamento por Mês, Status dos
 * Pedidos e Top 5 Produtos.
 *
 * "Pedido" aqui é cada ITEM lançado numa comanda (não a comanda inteira,
 * nem só os pagos) — inclui os que depois foram estornados, que é
 * justamente o que os cartões de cancelamento/conversão medem.
 *
 * O Ticket Médio, por outro lado, é por CONTA paga (ganho total / contas
 * pagas): é a leitura usual de ticket médio em restaurante.
 */
const arredondar = (valor) => Math.round((valor + Number.EPSILON) * 100) / 100;

/** Soma ganho (Pagamento) e conta pedidos/cancelados (itens) num intervalo. */
async function totaisDoPeriodo(inicio, fim) {
  const [pagamentos, [agg]] = await Promise.all([
    Pagamento.find({ createdAt: { $gte: inicio, $lte: fim }, estornado: false }).lean(),
    Comanda.aggregate([
      { $match: { 'itens.lancadoEm': { $gte: inicio, $lte: fim } } }, // pré-filtro: só desenrola comandas do período
      { $unwind: '$itens' },
      { $match: { 'itens.lancadoEm': { $gte: inicio, $lte: fim } } },
      {
        $group: {
          _id: null,
          totalPedidos: { $sum: 1 },
          pedidosCancelados: { $sum: { $cond: ['$itens.estornado', 1, 0] } },
        },
      },
    ]),
  ]);

  return {
    ganhoTotal: arredondar(pagamentos.reduce((soma, p) => soma + p.valorTotal, 0)),
    contasPagas: pagamentos.reduce((soma, p) => soma + (p.comandas?.length ?? 0), 0),
    totalPedidos: agg?.totalPedidos ?? 0,
    pedidosCancelados: agg?.pedidosCancelados ?? 0,
  };
}

/**
 * Totais do período ANTERIOR de "mes": se o mês já foi expurgado (RF15), os
 * dados individuais não existem mais — lê do resumo consolidado em vez de
 * tentar uma consulta que sempre voltaria zerada.
 */
async function totaisMesAnterior(inicioAnterior, fimAnterior) {
  const resumo = await ResumoMensal.findOne({
    ano: inicioAnterior.year(),
    mes: inicioAnterior.month() + 1,
  });

  if (resumo?.expurgado) {
    // resumo criado antes do campo totalItens existir: sem como comparar pedidos
    if (resumo.totalItens == null) return null;
    // só existe o total do mês inteiro (não dá para recortar até o mesmo dia):
    // `mesCompleto` avisa o frontend para dizer isso na comparação
    return {
      ganhoTotal: resumo.faturamentoTotal,
      contasPagas: resumo.totalPedidos, // nº de comandas fechadas do mês (rollup)
      totalPedidos: resumo.totalItens,
      pedidosCancelados: resumo.totalCancelamentos,
      mesCompleto: true,
    };
  }

  return totaisDoPeriodo(inicioAnterior.toDate(), fimAnterior.toDate());
}

/**
 * Para "hoje"/"semana", só confia numa consulta ao vivo se a janela inteira
 * cair dentro do mês corrente — antes disso, o expurgo pode já ter apagado
 * os registros individuais (e não existe resumo diário/semanal pra buscar).
 */
function totaisAnterior(periodo, inicioAnterior, fimAnterior, agora) {
  if (periodo === 'mes') return totaisMesAnterior(inicioAnterior, fimAnterior);

  const inicioMesAtual = agora.startOf('month');
  if (fimAnterior.isBefore(inicioMesAtual)) return null; // sem dado confiável

  return totaisDoPeriodo(inicioAnterior.toDate(), fimAnterior.toDate());
}

// null quando não dá pra comparar (sem período anterior, ou base zerada)
function variacaoPercentual(atual, anterior) {
  if (anterior === null || anterior === undefined || anterior === 0) return null;
  return arredondar(((atual - anterior) / anterior) * 100);
}

// GET /dashboard/visao-geral?periodo=hoje|semana|mes
const visaoGeral = asyncHandler(async (req, res) => {
  const agora = dayjs().tz(TIMEZONE);
  const { periodo } = req.query;
  const { inicio, fim, inicioAnterior, fimAnterior } = limitesDoPeriodo(periodo, agora);

  const [atual, anterior] = await Promise.all([
    totaisDoPeriodo(inicio.toDate(), fim.toDate()),
    totaisAnterior(periodo, inicioAnterior, fimAnterior, agora),
  ]);

  const pedidosValidos = atual.totalPedidos - atual.pedidosCancelados;
  const ticketMedio = atual.contasPagas > 0 ? arredondar(atual.ganhoTotal / atual.contasPagas) : 0;
  const taxaConversao = atual.totalPedidos
    ? Number(((pedidosValidos / atual.totalPedidos) * 100).toFixed(1))
    : 0;

  const anteriorTicketMedio =
    anterior && anterior.contasPagas > 0 ? anterior.ganhoTotal / anterior.contasPagas : null;

  res.json({
    periodo,
    // 'mesmo-intervalo' (padrão), 'mes-completo' (mês anterior já expurgado) ou null (sem base)
    baseComparacao: anterior ? (anterior.mesCompleto ? 'mes-completo' : 'mesmo-intervalo') : null,
    ganhoTotal: {
      valor: atual.ganhoTotal,
      variacao: variacaoPercentual(atual.ganhoTotal, anterior?.ganhoTotal),
    },
    totalPedidos: {
      valor: atual.totalPedidos,
      variacao: variacaoPercentual(atual.totalPedidos, anterior?.totalPedidos),
    },
    ticketMedio: {
      valor: ticketMedio,
      variacao: variacaoPercentual(ticketMedio, anteriorTicketMedio),
    },
    pedidosCancelados: {
      valor: atual.pedidosCancelados,
      variacao: variacaoPercentual(atual.pedidosCancelados, anterior?.pedidosCancelados),
    },
    taxaConversao: { valor: taxaConversao, variacao: null }, // percentual de percentual confunde mais do que ajuda
  });
});

// GET /dashboard/faturamento-mensal — últimos 12 meses, mês atual incluso.
// É o gráfico de barras; não usa o filtro Hoje/Semana/Mês (é sempre anual).
const faturamentoMensal = asyncHandler(async (req, res) => {
  const agora = dayjs().tz(TIMEZONE);
  const inicioMesAtual = agora.startOf('month');

  const meses = Array.from({ length: 12 }, (_, i) => inicioMesAtual.subtract(11 - i, 'month'));

  const [resumos, pagamentosMesAtual] = await Promise.all([
    ResumoMensal.find({
      $or: meses.slice(0, -1).map((m) => ({ ano: m.year(), mes: m.month() + 1 })),
    }).lean(),
    Pagamento.find({ createdAt: { $gte: inicioMesAtual.toDate() }, estornado: false }).lean(),
  ]);

  const porMes = new Map(resumos.map((r) => [`${r.ano}-${r.mes}`, r.faturamentoTotal]));
  porMes.set(
    `${inicioMesAtual.year()}-${inicioMesAtual.month() + 1}`,
    arredondar(pagamentosMesAtual.reduce((soma, p) => soma + p.valorTotal, 0))
  );

  res.json(
    meses.map((m) => ({
      ano: m.year(),
      mes: m.month() + 1,
      rotulo: m.format('MMM'),
      faturamento: porMes.get(`${m.year()}-${m.month() + 1}`) ?? 0,
      mesAtual: m.isSame(inicioMesAtual, 'month'),
    }))
  );
});

// GET /dashboard/status-pedidos?periodo=
// Os 4 estágios do KDS + "cancelado" (item estornado, independente de onde
// estava na esteira quando foi estornado).
const statusPedidos = asyncHandler(async (req, res) => {
  const agora = dayjs().tz(TIMEZONE);
  const { periodo } = req.query;
  const { inicio, fim } = limitesDoPeriodo(periodo, agora);

  const contagem = await Comanda.aggregate([
    { $match: { 'itens.lancadoEm': { $gte: inicio.toDate(), $lte: fim.toDate() } } }, // pré-filtro: só desenrola comandas do período
    { $unwind: '$itens' },
    { $match: { 'itens.lancadoEm': { $gte: inicio.toDate(), $lte: fim.toDate() } } },
    {
      $group: {
        _id: { $cond: ['$itens.estornado', 'cancelado', '$itens.statusKDS'] },
        quantidade: { $sum: 1 },
      },
    },
  ]);

  const porStatus = Object.fromEntries(contagem.map((c) => [c._id, c.quantidade]));
  const total = contagem.reduce((soma, c) => soma + c.quantidade, 0);
  const status = [...STATUS_ITEM_KDS, 'cancelado'];

  res.json(
    status.map((s) => {
      const quantidade = porStatus[s] ?? 0;
      return {
        status: s,
        quantidade,
        percentual: total ? Number(((quantidade / total) * 100).toFixed(1)) : 0,
      };
    })
  );
});

// GET /dashboard/top-produtos?periodo=&todos= — ordenado por faturamento (design
// mostra o valor em R$ de cada produto, não só a quantidade). `todos=true` é o
// botão "Ver todos" do card: mesmo período, sem limitar ao top 5.
const topProdutos = asyncHandler(async (req, res) => {
  const agora = dayjs().tz(TIMEZONE);
  const { periodo, todos } = req.query;
  const { inicio, fim } = limitesDoPeriodo(periodo, agora);

  const pipeline = [
    { $match: { 'itens.lancadoEm': { $gte: inicio.toDate(), $lte: fim.toDate() } } }, // pré-filtro: só desenrola comandas do período
    { $unwind: '$itens' },
    {
      $match: {
        'itens.lancadoEm': { $gte: inicio.toDate(), $lte: fim.toDate() },
        'itens.estornado': false,
      },
    },
    {
      $group: {
        _id: '$itens.nomeProduto',
        quantidade: { $sum: '$itens.quantidade' },
        valorTotal: { $sum: { $multiply: ['$itens.precoUnitario', '$itens.quantidade'] } },
      },
    },
    { $addFields: { valorTotal: { $round: ['$valorTotal', 2] } } },
    { $sort: { valorTotal: -1 } },
  ];
  if (!todos) pipeline.push({ $limit: 5 });

  const ranking = await Comanda.aggregate(pipeline);

  res.json(
    ranking.map((r) => ({ nomeProduto: r._id, quantidade: r.quantidade, valorTotal: r.valorTotal }))
  );
});

module.exports = { visaoGeral, faturamentoMensal, statusPedidos, topProdutos };
