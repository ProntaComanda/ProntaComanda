const { z } = require('zod');

/**
 * Validação das rotas de comanda (antes elas confiavam no que o cliente
 * mandasse: quantidade fracionada/enorme, desconto de 500%, status inventado).
 */
const mongoId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Identificador inválido.');

const vazioParaUndefined = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const observacao = z.preprocess(
  vazioParaUndefined,
  z.string().trim().max(120, 'Observação: máximo de 120 caracteres.').optional()
);

const quantidade = z
  .number({ invalid_type_error: 'Quantidade deve ser um número.' })
  .int('Quantidade deve ser um número inteiro.')
  .min(1, 'Quantidade mínima é 1.')
  .max(99, 'Quantidade máxima é 99.');

const abrirComandaSchema = z.object({
  mesaId: mongoId,
  numero: z.number().int().min(1).max(999).optional(),
});

const itemSchema = z.object({
  produtoId: mongoId,
  quantidade: quantidade.default(1),
  observacao,
});

const adicionarItensSchema = z.object({
  itens: z.array(itemSchema).min(1, 'Informe ao menos um item.').max(50, 'Máximo de 50 itens por vez.'),
});

const statusItemSchema = z.object({
  status: z.enum(['em_preparo', 'pronto', 'entregue'], {
    errorMap: () => ({ message: 'Status inválido.' }),
  }),
});

const estornoSchema = z.object({
  motivo: z
    .string({ required_error: 'O motivo do estorno é obrigatório.' })
    .trim()
    .min(3, 'Descreva o motivo do estorno (mínimo 3 caracteres).')
    .max(200, 'Motivo: máximo de 200 caracteres.'),
});

// valor 0 = remover o desconto (é o que a tela manda no botão "remover")
const descontoSchema = z
  .object({
    tipo: z.enum(['percentual', 'valor'], { errorMap: () => ({ message: 'Tipo de desconto inválido.' }) }),
    valor: z
      .number({ invalid_type_error: 'Valor do desconto deve ser um número.' })
      .min(0, 'O desconto não pode ser negativo.')
      .max(99999.99, 'Valor do desconto muito alto.'),
    observacao,
  })
  .refine((d) => d.tipo !== 'percentual' || d.valor <= 100, {
    message: 'O desconto não pode passar de 100%.',
    path: ['valor'],
  });

const transferirSchema = z.object({
  itemIds: z.array(mongoId).min(1, 'Informe ao menos um item para transferir.').max(100),
  comandaDestinoId: mongoId,
});

const statusPorSetorQuery = z.object({
  setor: z.enum(['cozinha', 'bar']).default('cozinha'),
});

module.exports = {
  abrirComandaSchema,
  adicionarItensSchema,
  itemSchema,
  statusItemSchema,
  estornoSchema,
  descontoSchema,
  transferirSchema,
  statusPorSetorQuery,
};
