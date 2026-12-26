import { useEffect, useMemo, useState } from 'react';
import api from '../../api/axiosClient';
import {
  Badge,
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  IconSearch,
  Input,
  Modal,
  Spinner,
  Stepper,
  Textarea,
} from '../ui';
import { cn } from '../../lib/cn';
import { dinheiro } from '../../utils/dinheiro';
import { mensagemErro } from '../../utils/erroApi';

const QUANTIDADE_MAXIMA = 99;

// chave de agrupamento do carrinho: o mesmo produto com a mesma observação vira
// uma linha só (soma a quantidade); observações diferentes ficam em linhas
// separadas, porque uma delas pode valer só para uma unidade.
const chaveCarrinho = (produtoId, observacao) => `${produtoId}::${observacao ?? ''}`;

/**
 * Lançar itens numa comanda (RF07): lado esquerdo é o cardápio de sempre
 * (escolhe produto, quantidade e observação, com as mais usadas do produto
 * como atalho, RF21); cada "Adicionar ao carrinho" empilha uma linha no
 * carrinho à direita, e só então "Lançar itens" manda tudo de uma vez.
 * `onAdicionar({ itens: [...] })` devolve uma Promise; se falhar, a
 * mensagem aparece aqui dentro e o modal continua aberto (carrinho intacto).
 */
export default function AdicionarItemModal({ comanda, onAdicionar, onFechar }) {
  const [grupos, setGrupos] = useState(null); // null = carregando
  const [erroCarga, setErroCarga] = useState('');
  const [busca, setBusca] = useState('');
  const [produto, setProduto] = useState(null);
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState('');
  const [sugestoes, setSugestoes] = useState([]);
  const [carrinho, setCarrinho] = useState([]); // [{ chave, produtoId, nomeProduto, preco, quantidade, observacao, editandoObs }]
  const [removendoChave, setRemovendoChave] = useState(null); // linha aguardando confirmação (1 -> 0)
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let ativo = true;
    api
      .get('/cardapio')
      .then((r) => ativo && setGrupos(r.data))
      .catch((err) => ativo && setErroCarga(mensagemErro(err, 'Não foi possível carregar o cardápio.')));
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    setSugestoes([]);
    if (!produto) return undefined;
    let ativo = true;
    api
      .get(`/comandas/produtos/${produto._id}/sugestoes`)
      .then((r) => ativo && setSugestoes(r.data))
      .catch(() => {}); // sugestão é só atalho: se falhar, o campo de texto continua valendo
    return () => {
      ativo = false;
    };
  }, [produto]);

  const termo = busca.trim().toLowerCase();
  const visiveis = useMemo(
    () =>
      (grupos ?? [])
        .map((g) => ({
          ...g,
          produtos: termo ? g.produtos.filter((p) => p.nome.toLowerCase().includes(termo)) : g.produtos,
        }))
        .filter((g) => g.produtos.length > 0),
    [grupos, termo]
  );

  function escolher(p) {
    setProduto(p);
    setQuantidade(1);
    setObservacao('');
    setErro('');
  }

  // Empilha a seleção atual no carrinho (mesmo produto + mesma observação soma
  // na linha já existente) e limpa a seleção pra deixar escolher o próximo item.
  function adicionarAoCarrinho() {
    const obs = observacao.trim() || undefined;
    const chave = chaveCarrinho(produto._id, obs);
    setCarrinho((atual) => {
      const existente = atual.find((l) => l.chave === chave);
      if (existente) {
        return atual.map((l) =>
          l.chave === chave
            ? { ...l, quantidade: Math.min(QUANTIDADE_MAXIMA, l.quantidade + quantidade) }
            : l
        );
      }
      return [
        ...atual,
        {
          chave,
          produtoId: produto._id,
          nomeProduto: produto.nome,
          preco: produto.preco,
          quantidade,
          observacao: obs,
          editandoObs: false,
        },
      ];
    });
    setProduto(null);
    setObservacao('');
    setQuantidade(1);
  }

  function alterarQuantidadeCarrinho(chave, delta) {
    setCarrinho((atual) => {
      const linha = atual.find((l) => l.chave === chave);
      if (!linha) return atual;
      const nova = linha.quantidade + delta;
      if (nova <= 0) {
        setRemovendoChave(chave); // "0" não acontece: confirma a remoção da linha
        return atual;
      }
      return atual.map((l) => (l.chave === chave ? { ...l, quantidade: Math.min(QUANTIDADE_MAXIMA, nova) } : l));
    });
  }

  function confirmarRemocao() {
    setCarrinho((atual) => atual.filter((l) => l.chave !== removendoChave));
    setRemovendoChave(null);
  }

  function alterarObservacaoCarrinho(chave, texto) {
    setCarrinho((atual) => atual.map((l) => (l.chave === chave ? { ...l, observacao: texto } : l)));
  }

  function alternarEdicaoObs(chave) {
    setCarrinho((atual) => atual.map((l) => (l.chave === chave ? { ...l, editandoObs: !l.editandoObs } : l)));
  }

  const totalCarrinho = carrinho.reduce((soma, l) => soma + l.preco * l.quantidade, 0);
  const qtdCarrinho = carrinho.reduce((soma, l) => soma + l.quantidade, 0);

  async function lancar() {
    setErro('');
    setEnviando(true);
    try {
      await onAdicionar({
        itens: carrinho.map((l) => ({
          produtoId: l.produtoId,
          quantidade: l.quantidade,
          observacao: l.observacao?.trim() || undefined,
        })),
      });
    } catch (err) {
      setErro(mensagemErro(err, 'Não foi possível lançar os itens. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={enviando ? undefined : onFechar}
      title="Adicionar itens"
      description={`Comanda #${String(comanda.numero).padStart(3, '0')}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button onClick={lancar} loading={enviando} disabled={!carrinho.length}>
            {carrinho.length
              ? `Lançar ${qtdCarrinho} ${qtdCarrinho === 1 ? 'item' : 'itens'} · ${dinheiro(totalCarrinho)}`
              : 'Lançar itens'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* ---- esquerda: cardápio (igual a antes) ---- */}
        <div>
          <Input
            data-autofocus
            leftIcon={<IconSearch className="h-4 w-4" />}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar no cardápio"
            aria-label="Buscar no cardápio"
          />

          <div className="mt-3 max-h-64 overflow-y-auto rounded-md border border-line">
            {erroCarga ? (
              <p className="p-4 text-sm text-danger-ink">{erroCarga}</p>
            ) : grupos === null ? (
              <div className="flex justify-center p-6 text-ink-soft">
                <Spinner label="Carregando cardápio" />
              </div>
            ) : visiveis.length === 0 ? (
              <EmptyState
                className="py-8"
                title="Nenhum produto encontrado"
                description={termo ? 'Tente outro nome.' : 'Cadastre produtos no Cardápio para lançá-los aqui.'}
              />
            ) : (
              visiveis.map((grupo) => (
                <section key={grupo._id}>
                  <h3 className="sticky top-0 bg-surface px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                    {grupo.nome}
                  </h3>
                  <ul className="px-1 pb-1">
                    {grupo.produtos.map((p) => {
                      const escolhido = produto?._id === p._id;
                      return (
                        <li key={p._id}>
                          <button
                            type="button"
                            disabled={!p.disponivel}
                            onClick={() => escolher(p)}
                            aria-pressed={escolhido}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition',
                              'disabled:cursor-not-allowed disabled:opacity-50',
                              escolhido ? 'bg-muted ring-2 ring-primary' : 'hover:bg-muted'
                            )}
                          >
                            <span className="min-w-0 truncate font-medium">{p.nome}</span>
                            <span className="flex shrink-0 items-center gap-2">
                              {!p.disponivel && <Badge tone="danger">Indisponível</Badge>}
                              <span className="tabular-nums text-ink-soft">{dinheiro(p.preco)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
          </div>

          {produto && (
            <div className="mt-4 space-y-3 rounded-md border border-line p-3">
              <div className="flex items-center justify-between gap-4">
                <p className="min-w-0 truncate text-sm font-semibold">{produto.nome}</p>
                <Stepper
                  nome={produto.nome}
                  valor={quantidade}
                  onDecrement={() => setQuantidade((q) => Math.max(1, q - 1))}
                  onIncrement={() => setQuantidade((q) => Math.min(QUANTIDADE_MAXIMA, q + 1))}
                  decrementoDesabilitado={quantidade <= 1}
                  incrementoDesabilitado={quantidade >= QUANTIDADE_MAXIMA}
                />
              </div>

              <Textarea
                label="Observação (opcional)"
                rows={2}
                maxLength={120}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex.: Ao ponto, sem cebola"
              />

              {sugestoes.length > 0 && (
                <div className="flex flex-wrap gap-2" aria-label="Observações mais usadas">
                  {sugestoes.map((texto) => (
                    <Chip key={texto} active={observacao === texto} onClick={() => setObservacao(texto)}>
                      {texto}
                    </Chip>
                  ))}
                </div>
              )}

              <Button fullWidth onClick={adicionarAoCarrinho}>
                Adicionar ao carrinho · {dinheiro(produto.preco * quantidade)}
              </Button>
            </div>
          )}
        </div>

        {/* ---- direita: carrinho ---- */}
        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Carrinho {carrinho.length > 0 && <span className="text-ink-soft">({qtdCarrinho})</span>}
          </h3>

          {carrinho.length === 0 ? (
            <EmptyState
              className="rounded-md border border-dashed border-line py-8"
              title="Carrinho vazio"
              description="Escolha um item no cardápio à esquerda para começar."
            />
          ) : (
            <ul className="max-h-[22rem] space-y-2 overflow-y-auto rounded-md border border-line p-2">
              {carrinho.map((l) => (
                <li key={l.chave} className="rounded-md bg-muted p-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{l.nomeProduto}</p>
                      <p className="text-xs text-ink-soft">{dinheiro(l.preco * l.quantidade)}</p>
                    </div>
                    <Stepper
                      lixeira
                      nome={l.nomeProduto}
                      valor={l.quantidade}
                      onDecrement={() => alterarQuantidadeCarrinho(l.chave, -1)}
                      onIncrement={() => alterarQuantidadeCarrinho(l.chave, 1)}
                      incrementoDesabilitado={l.quantidade >= QUANTIDADE_MAXIMA}
                    />
                  </div>

                  {l.editandoObs ? (
                    <Textarea
                      className="mt-2"
                      rows={2}
                      maxLength={120}
                      autoFocus
                      value={l.observacao ?? ''}
                      onChange={(e) => alterarObservacaoCarrinho(l.chave, e.target.value)}
                      onBlur={() => alternarEdicaoObs(l.chave)}
                      placeholder="Ex.: Ao ponto, sem cebola"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => alternarEdicaoObs(l.chave)}
                      className="mt-1.5 text-xs text-ink-soft underline-offset-2 hover:underline"
                    >
                      {l.observacao ? l.observacao : '+ Adicionar observação'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {erro && (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {erro}
        </p>
      )}

      <ConfirmDialog
        open={removendoChave !== null}
        title="Remover item do carrinho?"
        message="Vai tirar o item inteiro desta linha do carrinho."
        confirmLabel="Remover item"
        onConfirm={confirmarRemocao}
        onCancel={() => setRemovendoChave(null)}
      />
    </Modal>
  );
}
