import { useState } from 'react';
import { Button, Input, Modal, Select } from '../ui';

const lerQuantidade = (texto) => Number(String(texto).trim().replace(',', '.'));

/**
 * Modal de "Adicionar insumo" (ou editar a quantidade de um já vinculado) do
 * produto. Dois modos, mesmo visual:
 *  - adicionar: `insumosDisponiveis` é a lista de insumos ainda não usados
 *    neste produto (escolhe um deles + quantidade consumida por unidade).
 *  - editar: `linha` é a linha já vinculada; só a quantidade é editável, o
 *    insumo em si não muda (pra trocar de insumo, remove e adiciona outro).
 */
export default function InsumoProdutoModal({ insumosDisponiveis, linha, onSalvar, onFechar }) {
  const editando = Boolean(linha);
  const [insumoId, setInsumoId] = useState(linha?.insumoId ?? insumosDisponiveis[0]?._id ?? '');
  const [quantidade, setQuantidade] = useState(linha?.quantidade ?? '1');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(e) {
    e.preventDefault();
    if (!insumoId) return setErro('Escolha um insumo.');
    const valor = lerQuantidade(quantidade);
    if (!quantidade.trim() || Number.isNaN(valor) || valor <= 0) {
      return setErro('Informe uma quantidade maior que zero.');
    }

    setErro('');
    setEnviando(true);
    try {
      await onSalvar({ insumoId, quantidade: String(valor).replace('.', ',') });
    } catch {
      setErro('Não foi possível salvar. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={enviando ? undefined : onFechar}
      title={editando ? 'Editar quantidade do insumo' : 'Adicionar insumo'}
      description={
        editando
          ? undefined
          : 'Escolha um insumo já cadastrado no Estoque e a quantidade consumida por unidade vendida.'
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="form-insumo-produto" loading={enviando}>
            {editando ? 'Salvar' : 'Adicionar'}
          </Button>
        </>
      }
    >
      <form id="form-insumo-produto" onSubmit={aoEnviar} noValidate className="space-y-4">
        {editando ? (
          <p className="text-sm font-semibold">{linha.nome}</p>
        ) : insumosDisponiveis.length === 0 ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-ink-soft">
            Todos os insumos ativos já estão vinculados a este produto.
          </p>
        ) : (
          <Select
            data-autofocus
            label="Insumo"
            value={insumoId}
            onChange={(e) => setInsumoId(e.target.value)}
          >
            {insumosDisponiveis.map((i) => (
              <option key={i._id} value={i._id}>
                {i.nome}
              </option>
            ))}
          </Select>
        )}

        <Input
          data-autofocus={editando || undefined}
          label="Quantidade consumida por unidade vendida"
          inputMode="decimal"
          value={quantidade}
          onChange={(e) => setQuantidade(e.target.value)}
          error={erro}
          placeholder="Ex.: 1 ou 0,15"
        />
      </form>
    </Modal>
  );
}
