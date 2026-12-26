const { z } = require('zod');

// RF17 - o mesmo filtro (Hoje / Esta semana / Este mês) do topo do design
// vale pra visão geral, status dos pedidos e top produtos.
const periodoQuery = z.object({
  periodo: z
    .enum(['hoje', 'semana', 'mes'], {
      errorMap: () => ({ message: 'Período inválido. Use "hoje", "semana" ou "mes".' }),
    })
    .default('mes'),
});

// Mesmo filtro de período, mais o botão "Ver todos" do card de Top Produtos
// (sem isso, a lista fica sempre limitada ao top 5).
const topProdutosQuery = periodoQuery.extend({
  todos: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

module.exports = { periodoQuery, topProdutosQuery };
