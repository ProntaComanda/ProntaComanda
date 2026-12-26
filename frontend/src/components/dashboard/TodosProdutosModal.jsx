import { useEffect, useState } from 'react';
import api from '../../api/axiosClient';
import { Modal } from '../ui';
import { moeda } from '../../utils/dinheiro';
import { inteiro } from '../../utils/numero';

/**
 * Botão "Ver todos" do card Top 5 Produtos: mesmo período selecionado no
 * resto do dashboard (`periodo`), sem limitar a lista aos 5 primeiros.
 */
export default function TodosProdutosModal({ periodo, periodoRotulo, onFechar }) {
  const [itens, setItens] = useState(null); // null = carregando
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    setItens(null);
    setErro('');
    api
      .get('/dashboard/top-produtos', { params: { periodo, todos: true } })
      .then((r) => ativo && setItens(r.data))
      .catch(() => ativo && setErro('Não foi possível carregar a lista completa.'));
    return () => {
      ativo = false;
    };
  }, [periodo]);

  return (
    <Modal
      open
      onClose={onFechar}
      title="Todos os produtos"
      description={`Vendas de ${periodoRotulo?.toLowerCase?.() ?? periodo}, por faturamento.`}
      size="md"
    >
      {itens === null && !erro && <p className="py-6 text-center text-sm text-ink-soft">Carregando...</p>}
      {erro && <p className="py-6 text-center text-sm text-danger-ink">{erro}</p>}
      {itens?.length === 0 && (
        <p className="py-6 text-center text-sm text-ink-faint">Nenhum produto vendido neste período.</p>
      )}
      {itens?.length > 0 && (
        <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
          {itens.map((p, i) => (
            <li key={p.nomeProduto} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-6 shrink-0 text-xs font-semibold text-ink-faint">{i + 1}º</span>
              <span className="min-w-0 flex-1 truncate" title={p.nomeProduto}>
                {p.nomeProduto}
              </span>
              <span className="shrink-0 text-xs text-ink-soft">{inteiro(p.quantidade)} un.</span>
              <span className="w-24 shrink-0 text-right font-semibold">{moeda(p.valorTotal)}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
