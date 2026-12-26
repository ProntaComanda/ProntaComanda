const { Schema, model } = require('mongoose');

/**
 * RF03 - Gestão de Cardápio (CRUD)
 * RF22 - Alerta de Ruptura em Tempo Real
 *
 * Reflete o card de produto visto no cardápio digital: nome, descrição,
 * preço e foto. As "tags" mostradas no card (Pão, Carne, Queijo...) vêm
 * direto de `insumosNecessarios` (populado) — não existe mais um campo de
 * ingredientes em texto livre separado do estoque, pra não ter como cadastrar
 * um produto com "ingrediente" que não é um insumo de verdade do sistema.
 */
const produtoSchema = new Schema(
  {
    nome: { type: String, required: true, trim: true },
    descricao: { type: String, trim: true }, // ex: "Hambúrguer Simples"
    preco: { type: Number, required: true, min: 0 },
    imagemUrl: { type: String, trim: true },

    categoria: { type: Schema.Types.ObjectId, ref: 'Categoria', required: true },

    // RF05 - para qual tela o item vai ao ser lançado. É o cadastro do produto
    // (e não o app do garçom) que decide isso. Produtos antigos, sem o campo, são "cozinha".
    setor: { type: String, enum: ['cozinha', 'bar'], default: 'cozinha' },

    // RF06 - tempo esperado de preparo, base do semáforo do KDS (opcional).
    tempoPreparoMinutos: { type: Number, min: 1, max: 240 },

    // RF22 - controla se o item some/desativa nos botões em tempo real
    // quando o insumo vinculado zera (ver Insumo.js / MovimentacaoEstoque.js).
    // Também é a fonte das tags exibidas no card (nome de cada insumo).
    disponivel: { type: Boolean, default: true },
    insumosNecessarios: [
      {
        insumo: { type: Schema.Types.ObjectId, ref: 'Insumo', required: true },
        quantidade: { type: Number, required: true, min: 0.001 }, // consumo do insumo por unidade vendida
      },
    ],

    ativo: { type: Boolean, default: true }, // soft delete (RNF11) - produto "inativado"
  },
  { timestamps: true }
);

produtoSchema.index({ categoria: 1, ativo: 1 });
produtoSchema.index({ nome: 'text' }); // suporta a busca (ícone de lupa no cardápio)

module.exports = { Produto: model('Produto', produtoSchema) };
