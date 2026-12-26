const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { baixarEstoqueDoItem } = require('../utils/baixaEstoque');
const { proximoNumeroLivre } = require('../utils/numeroComanda');
const { Comanda, Produto, ObservacaoFrequente, Mesa, LogAuditoria } = require('../models'); // Mesa adicionado

async function auditarComanda(req, tipo, comanda, detalhes = {}) {
  try {
    // `comanda.mesa` pode já vir populado (objeto com `numero`) ou ser só o
    // ObjectId: busca o número só quando ainda não veio, pra frase da
    // auditoria sempre poder mostrar "Mesa X", e não só o nº da comanda.
    const mesaNumero =
      comanda.mesa && typeof comanda.mesa === 'object' && 'numero' in comanda.mesa
        ? comanda.mesa.numero
        : (await Mesa.findById(comanda.mesa).select('numero').lean())?.numero;

    // nunca deveria acontecer (numero é required no model), mas se acontecer
    // é melhor um log de erro visível no servidor do que um "#undefined"
    // silencioso na tela de auditoria.
    if (comanda.numero == null) {
      logger.error('Auditoria de comanda sem número de comanda', { comandaId: comanda._id, tipo });
    }

    await LogAuditoria.create({
      tipo,
      funcionario: req.funcionario._id,
      entidade: 'Comanda',
      entidadeId: comanda._id,
      detalhes: { numero: comanda.numero ?? null, mesaNumero: mesaNumero ?? null, ...detalhes },
    });
  } catch (err) {
    logger.error('Falha ao gravar auditoria de comanda', { error: err.message });
  }
}

// NOVO - abre uma comanda numa mesa. Funciona tanto para a primeira comanda
// (mesa livre -> vira ocupada) quanto para comandas adicionais (mesa já
// ocupada, permite múltiplas comandas simultâneas na mesma mesa).
//
// `numero` é opcional: quando informado (botão "Nova comanda" numa mesa já
// ocupada), quem lança escolhe o número em vez de receber sempre um +1 —
// só precisa ser único entre as comandas ABERTAS daquela mesa (pode repetir
// o número de uma comanda já fechada). Sem `numero`, mantém o comportamento
// antigo (conta as comandas já existentes + 1), usado na abertura rápida.
const abrirComanda = asyncHandler(async (req, res) => {
  const { mesaId, numero } = req.body;

  const mesa = await Mesa.findById(mesaId);
  if (!mesa) {
    return res.status(404).json({ erro: 'Mesa não encontrada.' });
  }
  if (mesa.status === 'aguardando_fechamento') {
    return res
      .status(409)
      .json({ erro: 'Mesa aguardando fechamento. Não é possível abrir nova comanda.' });
  }

  let numeroComanda;
  if (numero !== undefined && numero !== null) {
    numeroComanda = Number(numero);
    if (!Number.isInteger(numeroComanda) || numeroComanda <= 0 || numeroComanda > 999) {
      return res.status(400).json({ erro: 'Informe um número de comanda inteiro entre 1 e 999.' });
    }
    const jaAberta = await Comanda.exists({ mesa: mesa._id, status: 'aberta', numero: numeroComanda });
    if (jaAberta) {
      return res.status(409).json({
        erro: `Já existe uma comanda aberta #${String(numeroComanda).padStart(3, '0')} nesta mesa.`,
      });
    }
  } else {
    numeroComanda = await proximoNumeroLivre(mesa._id);
  }

  const comanda = await Comanda.create({
    mesa: mesa._id,
    numero: numeroComanda,
    abertaPor: req.funcionario._id,
  });

  if (mesa.status === 'livre') {
    mesa.status = 'ocupada';
    mesa.abertaEm = new Date();
    mesa.abertaPor = req.funcionario._id;
    await mesa.save();
    req.io?.to('mapa-mesas').emit('mesa:atualizada', mesa);
  }

  res.status(201).json({ mesa, comanda });
});

// Espelho de Consumo & KDS (mobile) / painel "MESA 00" (admin)
// Por padrão só as comandas ABERTAS: é o que as telas usam, e a mesa acumula
// centenas de comandas fechadas com o tempo (carregar todas deixava o painel
// da mesa mais lento a cada dia de uso). `?status=todas` traz o histórico.
const listarPorMesa = asyncHandler(async (req, res) => {
  const filtro = { mesa: req.params.mesaId };
  if (req.query.status !== 'todas') filtro.status = 'aberta';

  const comandas = await Comanda.find(filtro).populate('itens.produto', 'nome').lean();
  res.json(comandas);
});

// Seleção e lançamento de item (Mobile, touch-friendly)
const adicionarItem = asyncHandler(async (req, res) => {
  const { produtoId, quantidade = 1, observacao } = req.body;

  const produto = await Produto.findById(produtoId);
  if (!produto || !produto.disponivel) {
    return res.status(409).json({ erro: 'Produto indisponível.' });
  }

  const comanda = await Comanda.findById(req.params.comandaId);
  if (!comanda || comanda.status !== 'aberta') {
    return res.status(409).json({ erro: 'Comanda não está aberta.' });
  }

  // o setor (cozinha/bar) vem do CADASTRO do produto; o que o app
  // enviar no body é ignorado, para uma bebida nunca cair na tela errada.
  const setorPreparo = produto.setor ?? 'cozinha';

  comanda.itens.push({
    produto: produto._id,
    nomeProduto: produto.nome, // snapshot
    precoUnitario: produto.preco, // snapshot
    tempoPreparoMinutos: produto.tempoPreparoMinutos ?? null, // snapshot (RF06)
    insumosNecessarios: produto.insumosNecessarios.map((i) => ({
      insumo: i.insumo,
      quantidade: i.quantidade,
    })), // snapshot — é o que a baixa automática usa quando o item sai pronto
    quantidade,
    observacao,
    setorPreparo,
    lancadoPor: req.funcionario._id,
  });
  await comanda.save();

  // alimenta as observações frequentes para sugestão futura
  if (observacao?.trim()) {
    await ObservacaoFrequente.findOneAndUpdate(
      { produto: produto._id, texto: observacao.trim() },
      { $inc: { contagem: 1 } },
      { upsert: true }
    );
  }

  // notifica a tela da cozinha/bar em tempo real
  req.io?.to(setorPreparo).emit('kds:novo-item', {
    comandaId: comanda._id,
    item: comanda.itens[comanda.itens.length - 1],
  });

  res.status(201).json(comanda);
});

// NOVO - lança vários itens de uma vez (modal de carrinho: aba de itens à
// esquerda + carrinho à direita, confirma tudo junto em 1 request). Mesmas
// regras do lançamento de 1 item só, aplicadas a cada linha do carrinho;
// se qualquer item for inválido, a comanda inteira não é alterada.
const adicionarItens = asyncHandler(async (req, res) => {
  const { itens } = req.body;
  if (!Array.isArray(itens) || itens.length === 0) {
    return res.status(400).json({ erro: 'Informe ao menos um item.' });
  }

  const comanda = await Comanda.findById(req.params.comandaId);
  if (!comanda || comanda.status !== 'aberta') {
    return res.status(409).json({ erro: 'Comanda não está aberta.' });
  }

  const produtoIds = [...new Set(itens.map((i) => i.produtoId))];
  const produtos = await Produto.find({ _id: { $in: produtoIds } });
  const porId = new Map(produtos.map((p) => [String(p._id), p]));

  for (const item of itens) {
    const produto = porId.get(String(item.produtoId));
    if (!produto || !produto.disponivel) {
      return res.status(409).json({ erro: `Produto indisponível: ${produto?.nome ?? item.produtoId}.` });
    }
    if (!Number.isInteger(item.quantidade) || item.quantidade <= 0) {
      return res.status(400).json({ erro: `Quantidade inválida para ${produto.nome}.` });
    }
  }

  const novos = itens.map((item) => {
    const produto = porId.get(String(item.produtoId));
    return {
      produto: produto._id,
      nomeProduto: produto.nome,
      precoUnitario: produto.preco,
      tempoPreparoMinutos: produto.tempoPreparoMinutos ?? null,
      insumosNecessarios: produto.insumosNecessarios.map((i) => ({
        insumo: i.insumo,
        quantidade: i.quantidade,
      })),
      quantidade: item.quantidade,
      observacao: item.observacao,
      setorPreparo: produto.setor ?? 'cozinha',
      lancadoPor: req.funcionario._id,
    };
  });

  comanda.itens.push(...novos);
  await comanda.save();

  await Promise.all(
    itens
      .filter((i) => i.observacao?.trim())
      .map((i) =>
        ObservacaoFrequente.findOneAndUpdate(
          { produto: i.produtoId, texto: i.observacao.trim() },
          { $inc: { contagem: 1 } },
          { upsert: true }
        )
      )
  );

  // os itens recém-criados são os últimos N da comanda (mesma ordem de `novos`)
  const itensCriados = comanda.itens.slice(-novos.length);
  itensCriados.forEach((item) => {
    req.io?.to(item.setorPreparo).emit('kds:novo-item', { comandaId: comanda._id, item });
  });

  res.status(201).json(comanda);
});

// sugestões de observação mais frequentes para um produto
const sugerirObservacoes = asyncHandler(async (req, res) => {
  const sugestoes = await ObservacaoFrequente.find({ produto: req.params.produtoId })
    .sort({ contagem: -1 })
    .limit(5);
  res.json(sugestoes.map((s) => s.texto));
});

// Fluxo Operacional KDS (pendente -> em_preparo -> pronto -> entregue)
const atualizarStatusItem = asyncHandler(async (req, res) => {
  const { status } = req.body; // 'em_preparo' | 'pronto' | 'entregue'

  const comanda = await Comanda.findOne({
    _id: req.params.comandaId,
    'itens._id': req.params.itemId,
  });
  if (!comanda) throw new AppError('Comanda ou item não encontrado.', 404);

  if (comanda.status !== 'aberta') {
    throw new AppError('Esta comanda já foi fechada.', 409);
  }

  const item = comanda.itens.id(req.params.itemId);
  if (item.estornado) throw new AppError('Este item foi estornado.', 409);
  if (ORDEM_STATUS_KDS.indexOf(status) <= ORDEM_STATUS_KDS.indexOf(item.statusKDS)) {
    throw new AppError('O status do item só pode avançar (não dá pra voltar uma etapa).', 409);
  }
  item.statusKDS = status;
  if (status === 'em_preparo') item.emPreparoEm = new Date();
  if (status === 'pronto') {
    item.prontoEm = new Date();
    item.prontoPor = req.funcionario._id;
  }
  if (status === 'entregue') {
    item.entregueEm = new Date();
    item.entreguePor = req.funcionario._id;
  }

  // Baixa automática de estoque (RF06/RF22): só na primeira vez que o item
  // chega a "pronto" (a trava evita descontar de novo se o status for setado
  // de novo por engano, ou reenviado em paralelo).
  if (status === 'pronto' && !item.baixaEstoqueFeita) {
    await baixarEstoqueDoItem(item, { funcionarioId: req.funcionario._id, io: req.io });
    item.baixaEstoqueFeita = true;
  }

  await comanda.save();

  req.io?.emit('kds:status-atualizado', {
    comandaId: comanda._id,
    itemId: req.params.itemId,
    status,
  });
  res.json(comanda);
});

// Fluxo Operacional KDS: lista os pedidos pendentes/em preparo/prontos
// de um setor (cozinha ou bar), agrupados por comanda — é o que alimenta os
// cards "#1042 Mesa 08" do design, com todos os itens daquele lançamento.
const listarKDS = asyncHandler(async (req, res) => {
  const { setor = 'cozinha' } = req.query;

  const comandas = await Comanda.find({
    status: 'aberta',
    itens: {
      $elemMatch: { setorPreparo: setor, estornado: false, statusKDS: { $ne: 'entregue' } },
    },
  })
    .populate('mesa', 'numero')
    .lean(); // só leitura: não precisa hidratar documentos Mongoose a cada atualização do KDS

  const pedidos = comandas.map((comanda) => {
    const itens = comanda.itens.filter(
      (i) => i.setorPreparo === setor && !i.estornado && i.statusKDS !== 'entregue'
    );

    // semáforo: o frontend usa `lancadoEm` (o item mais antigo do
    // pedido) para calcular o tempo decorrido e decidir a cor do card.
    const lancadoEm = itens.reduce(
      (maisAntigo, i) => (i.lancadoEm < maisAntigo ? i.lancadoEm : maisAntigo),
      itens[0].lancadoEm
    );

    const statusGeral = itens.some((i) => i.statusKDS === 'pendente')
      ? 'pendente'
      : itens.some((i) => i.statusKDS === 'em_preparo')
        ? 'em_preparo'
        : 'pronto';

    // o semáforo usa o maior tempo de preparo entre os itens do
    // pedido (o card só fica "no prazo" até o item mais demorado vencer);
    // null quando nenhum item do pedido tem tempo configurado — o frontend
    // cai no limite padrão nesse caso.
    const temposConfigurados = itens.map((i) => i.tempoPreparoMinutos).filter((t) => t != null);
    const tempoPreparoMinutos = temposConfigurados.length ? Math.max(...temposConfigurados) : null;

    return {
      comandaId: comanda._id,
      numeroComanda: comanda.numero,
      mesa: comanda.mesa,
      statusGeral,
      lancadoEm,
      tempoPreparoMinutos,
      itens: itens.map((i) => ({
        itemId: i._id,
        nomeProduto: i.nomeProduto,
        quantidade: i.quantidade,
        observacao: i.observacao,
        statusKDS: i.statusKDS,
      })),
    };
  });

  res.json(pedidos);
});

const ORDEM_STATUS_KDS = ['pendente', 'em_preparo', 'pronto', 'entregue'];

// avança TODOS os itens do pedido (naquele setor) que estão no
// estágio mais atrasado para o próximo estágio de uma vez — é o que o botão
// único "Marcar como pronto" do card do design faz.
const avancarStatusPedido = asyncHandler(async (req, res) => {
  const { setor = 'cozinha' } = req.query;

  const comanda = await Comanda.findById(req.params.comandaId);
  if (!comanda) {
    return res.status(404).json({ erro: 'Comanda não encontrada.' });
  }

  const itensDoSetor = comanda.itens.filter(
    (i) => i.setorPreparo === setor && !i.estornado && i.statusKDS !== 'entregue'
  );
  if (!itensDoSetor.length) {
    return res.status(409).json({ erro: 'Nenhum item pendente para este setor nesta comanda.' });
  }

  const estagioAtual = Math.min(...itensDoSetor.map((i) => ORDEM_STATUS_KDS.indexOf(i.statusKDS)));
  const proximoStatus = ORDEM_STATUS_KDS[estagioAtual + 1];
  const agora = new Date();

  const itensQueAvancam = itensDoSetor.filter(
    (i) => ORDEM_STATUS_KDS.indexOf(i.statusKDS) === estagioAtual
  );
  for (const item of itensQueAvancam) {
    item.statusKDS = proximoStatus;
    if (proximoStatus === 'em_preparo') item.emPreparoEm = agora;
    if (proximoStatus === 'pronto') {
      item.prontoEm = agora;
      item.prontoPor = req.funcionario._id;
    }
    if (proximoStatus === 'entregue') {
      item.entregueEm = agora;
      item.entreguePor = req.funcionario._id;
    }

    // Baixa automática de estoque: mesma regra do avanço item a item (RF06/RF22).
    if (proximoStatus === 'pronto' && !item.baixaEstoqueFeita) {
      await baixarEstoqueDoItem(item, { funcionarioId: req.funcionario._id, io: req.io });
      item.baixaEstoqueFeita = true;
    }
  }

  await comanda.save();

  req.io?.emit('kds:status-atualizado', { comandaId: comanda._id, setor, status: proximoStatus });
  res.json(comanda);
});

// Estorno detalhado de item + justificativa obrigatória
const estornarItem = asyncHandler(async (req, res) => {
  const { motivo } = req.body; // já validado/aparado pelo schema (3 a 200 caracteres)

  // O filtro garante: comanda ainda aberta e item ainda NÃO estornado. Antes,
  // dava pra estornar duas vezes o mesmo item (duas linhas de auditoria) e
  // mexer em comanda já paga.
  const comanda = await Comanda.findOneAndUpdate(
    {
      _id: req.params.comandaId,
      status: 'aberta',
      itens: { $elemMatch: { _id: req.params.itemId, estornado: false } },
    },
    {
      $set: {
        'itens.$.estornado': true,
        'itens.$.motivoEstorno': motivo,
        'itens.$.estornadoPor': req.funcionario._id,
        'itens.$.estornadoEm': new Date(),
      },
    },
    { new: true }
  );
  if (!comanda) {
    throw new AppError(
      'Não foi possível estornar: o item não existe, já foi estornado ou a comanda já foi fechada.',
      409
    );
  }

  // "alimentar métricas de perdas" exige rastro, não só o motivo
  // guardado no próprio item: aqui vira uma linha de auditoria consultável.
  const item = comanda.itens.id(req.params.itemId);
  await auditarComanda(req, 'estorno_item', comanda, {
    item: item?.nomeProduto,
    valor: item ? item.precoUnitario * item.quantidade : undefined,
    motivo,
  });

  res.json(comanda);
});

// Concessões Financeiras (restrito ao Administrador na rota)
const aplicarDesconto = asyncHandler(async (req, res) => {
  const { tipo, valor, observacao } = req.body; // faixa de valores já validada pelo schema

  const atual = await Comanda.findById(req.params.comandaId).select('status itens');
  if (!atual) throw new AppError('Comanda não encontrada.', 404);
  if (atual.status !== 'aberta') {
    throw new AppError('Não dá pra alterar o desconto de uma comanda já fechada.', 409);
  }

  const subtotal = atual.itens
    .filter((i) => !i.estornado)
    .reduce((soma, i) => soma + i.precoUnitario * i.quantidade, 0);
  if (tipo === 'valor' && valor > Math.round(subtotal * 100) / 100) {
    throw new AppError('O desconto não pode ser maior que o subtotal da comanda.', 409);
  }

  const comanda = await Comanda.findByIdAndUpdate(
    req.params.comandaId,
    { desconto: { tipo, valor, observacao, aplicadoPor: req.funcionario._id } },
    { new: true }
  );

  await auditarComanda(req, 'desconto_aplicado', comanda, { tipo, valor, observacao });

  res.json(comanda);
});

// Transferência/Junção de itens entre mesas ou comandas
const transferirItens = asyncHandler(async (req, res) => {
  const { itemIds, comandaDestinoId } = req.body;

  if (String(comandaDestinoId) === String(req.params.comandaId)) {
    throw new AppError('A comanda de destino precisa ser diferente da de origem.', 400);
  }

  const origem = await Comanda.findById(req.params.comandaId);
  if (!origem) throw new AppError('Comanda de origem não encontrada.', 404);
  if (origem.status !== 'aberta') {
    throw new AppError('A comanda de origem precisa estar aberta.', 409);
  }

  const destino = await Comanda.findById(comandaDestinoId);
  if (!destino) throw new AppError('Comanda de destino não encontrada.', 404);

  if (destino.status !== 'aberta') {
    throw new AppError('A comanda de destino precisa estar aberta.', 409);
  }

  // item estornado não é consumo de ninguém: não faz sentido mudar de comanda
  const itensTransferidos = origem.itens.filter(
    (i) => itemIds.includes(String(i._id)) && !i.estornado
  );
  if (!itensTransferidos.length) {
    throw new AppError('Nenhum dos itens informados pode ser transferido desta comanda.', 400);
  }
  destino.itens.push(...itensTransferidos);
  origem.itens = origem.itens.filter((i) => !itensTransferidos.some((t) => t._id.equals(i._id)));

  destino.origemTransferencia = { comanda: origem._id, mesa: origem.mesa };

  // Em sequência (destino primeiro): se algo falhar no meio, o pior caso é o item
  // aparecer nas duas comandas (visível e corrigível), nunca sumir de ambas —
  // com Promise.all os dois saves corriam em paralelo e um podia falhar sozinho.
  await destino.save();
  await origem.save();
  res.json({ origem, destino });
});

module.exports = {
  listarPorMesa,
  abrirComanda,
  adicionarItem,
  adicionarItens,
  sugerirObservacoes,
  listarKDS,
  avancarStatusPedido,
  atualizarStatusItem,
  estornarItem,
  aplicarDesconto,
  transferirItens,
};
