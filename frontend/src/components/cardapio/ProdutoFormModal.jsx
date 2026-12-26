import { useEffect, useState } from 'react';
import api from '../../api/axiosClient';
import { Button, IconEdit, IconTrash, Input, Modal, Select, Textarea } from '../ui';
import { mensagemErro } from '../../utils/erroApi';
import InsumoProdutoModal from './InsumoProdutoModal';

// Aceita "25.90" e "25,90" (o jeito natural de digitar no Brasil).
const lerPreco = (texto) => Number(String(texto).trim().replace(',', '.'));
const lerQuantidade = (texto) => Number(String(texto).trim().replace(',', '.'));

// `produto.insumosNecessarios` vem populado do servidor ({ insumo: {_id, nome, ...}, quantidade }),
// mas no formulário só precisamos do id do insumo + a quantidade em texto editável.
const paraLinhas = (insumosNecessarios) =>
  (insumosNecessarios ?? []).map((i) => ({
    insumoId: String(i.insumo?._id ?? i.insumo),
    nome: i.insumo?.nome, // só pra mostrar algo de imediato antes de `insumos` carregar
    quantidade: String(i.quantidade).replace('.', ','),
  }));

// Mesmas regras do servidor (backend/src/schemas/produto.schema.js); o servidor continua sendo
// a palavra final, isto só evita idas e voltas por erro óbvio.
function validar(campos, linhasInsumos) {
  const erros = {};
  const nome = campos.nome.trim();
  if (nome.length < 2) erros.nome = 'O nome deve ter ao menos 2 caracteres.';
  else if (nome.length > 80) erros.nome = 'O nome deve ter no máximo 80 caracteres.';

  const preco = lerPreco(campos.preco);
  if (!campos.preco.trim() || Number.isNaN(preco)) erros.preco = 'Informe o preço. Ex.: 25,90';
  else if (preco <= 0) erros.preco = 'O preço deve ser maior que zero.';
  else if (preco > 99999.99) erros.preco = 'Preço muito alto.';
  else if (Math.abs(preco * 100 - Math.round(preco * 100)) > 1e-6) erros.preco = 'Use no máximo 2 casas decimais.';

  if (!campos.categoria) erros.categoria = 'Escolha uma categoria.';

  if (campos.tempo.trim()) {
    const t = Number(campos.tempo);
    if (!Number.isInteger(t) || t < 1 || t > 240) erros.tempo = 'Use um número inteiro de 1 a 240 minutos.';
  }

  if (campos.descricao.trim().length > 300) erros.descricao = 'Máximo de 300 caracteres.';

  if (linhasInsumos.length > 30) erros.insumos = 'Máximo de 30 insumos por produto.';
  else if (linhasInsumos.some((l) => !l.insumoId)) erros.insumos = 'Escolha um insumo em cada linha (ou remova a linha).';
  else if (linhasInsumos.some((l) => !l.quantidade.trim() || !(lerQuantidade(l.quantidade) > 0)))
    erros.insumos = 'Informe a quantidade consumida de cada insumo (maior que zero).';

  return erros;
}

/**
 * Criar/editar produto. Monte só quando for abrir (`{aberto && <ProdutoFormModal .../>}`):
 * assim o formulário começa limpo a cada abertura.
 * `onSalvar(dados)` devolve uma Promise; se falhar, a mensagem aparece no formulário.
 *
 * Os "ingredientes" do card não são mais texto livre: o produto só pode levar
 * insumos de verdade cadastrados no Estoque — é disso que a disponibilidade em
 * tempo real (RF22) depende, então padronizar os dois evita um produto parecer
 * disponível no cardápio enquanto o insumo que ele usa já zerou.
 */
export default function ProdutoFormModal({ produto, categorias, categoriaInicial, onSalvar, onFechar }) {
  const editando = Boolean(produto);
  const [campos, setCampos] = useState({
    nome: produto?.nome ?? '',
    preco: produto ? String(produto.preco).replace('.', ',') : '',
    categoria: produto ? String(produto.categoria?._id ?? produto.categoria ?? '') : (categoriaInicial ?? ''),
    setor: produto?.setor ?? 'cozinha',
    tempo: produto?.tempoPreparoMinutos ? String(produto.tempoPreparoMinutos) : '',
    descricao: produto?.descricao ?? '',
  });
  const [linhasInsumos, setLinhasInsumos] = useState(paraLinhas(produto?.insumosNecessarios));
  const [insumos, setInsumos] = useState(null); // null = carregando; [] = nenhum cadastrado
  const [erroInsumos, setErroInsumos] = useState('');
  const [modalInsumo, setModalInsumo] = useState(null); // null | { indiceEditando? }
  const [erros, setErros] = useState({});
  const [erroServidor, setErroServidor] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let ativo = true;
    api
      .get('/estoque', { params: { ativo: 'true' } })
      .then((r) => ativo && setInsumos(r.data))
      .catch(() => ativo && setErroInsumos('Não foi possível carregar os insumos cadastrados.'));
    return () => {
      ativo = false;
    };
  }, []);

  const definir = (campo) => (e) => setCampos((atual) => ({ ...atual, [campo]: e.target.value }));

  const idsEmUso = new Set(linhasInsumos.map((l) => l.insumoId));
  const disponiveisParaAdicionar = (insumos ?? []).filter((i) => !idsEmUso.has(i._id));

  // Modal confirma com { insumoId, quantidade }: cria linha nova (adicionar) ou
  // só troca a quantidade da linha em `modalInsumo.indiceEditando` (editar).
  function salvarInsumoDoModal({ insumoId, quantidade }) {
    setLinhasInsumos((atual) => {
      if (modalInsumo?.indiceEditando != null) {
        return atual.map((l, i) => (i === modalInsumo.indiceEditando ? { ...l, quantidade } : l));
      }
      return [...atual, { insumoId, quantidade }];
    });
    setModalInsumo(null);
  }
  function removerLinhaInsumo(indice) {
    setLinhasInsumos((atual) => atual.filter((_, i) => i !== indice));
  }

  async function aoEnviar(e) {
    e.preventDefault();
    const encontrados = validar(campos, linhasInsumos);
    setErros(encontrados);
    setErroServidor('');
    if (Object.keys(encontrados).length) return;

    const tempo = campos.tempo.trim() ? Number(campos.tempo) : null;
    const dados = {
      nome: campos.nome.trim(),
      preco: lerPreco(campos.preco),
      categoria: campos.categoria,
      setor: campos.setor,
      descricao: campos.descricao.trim(),
      insumosNecessarios: linhasInsumos.map((l) => ({
        insumo: l.insumoId,
        quantidade: lerQuantidade(l.quantidade),
      })),
      // Na edição, null limpa o campo no backend; na criação, simplesmente não envia.
      ...(editando ? { tempoPreparoMinutos: tempo } : tempo !== null && { tempoPreparoMinutos: tempo }),
    };

    setEnviando(true);
    try {
      await onSalvar(dados);
    } catch (err) {
      setErroServidor(mensagemErro(err, 'Não foi possível salvar o produto. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={enviando ? undefined : onFechar}
      closeOnOverlay={false}
      title={editando ? 'Editar produto' : 'Novo produto'}
      description={editando ? undefined : 'Preencha os dados que aparecem no cardápio.'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="form-produto" loading={enviando}>
            {editando ? 'Salvar alterações' : 'Adicionar produto'}
          </Button>
        </>
      }
    >
      <form id="form-produto" onSubmit={aoEnviar} noValidate className="space-y-4">
        <Input
          data-autofocus
          label="Nome"
          value={campos.nome}
          onChange={definir('nome')}
          maxLength={80}
          error={erros.nome}
          placeholder="Ex.: X-Bacon"
        />

        <div className="grid grid-cols-2 gap-4">
          <Input
            label="Preço (R$)"
            inputMode="decimal"
            value={campos.preco}
            onChange={definir('preco')}
            error={erros.preco}
            placeholder="25,90"
          />
          <Input
            label="Tempo de preparo (min)"
            inputMode="numeric"
            value={campos.tempo}
            onChange={definir('tempo')}
            error={erros.tempo}
            hint="Opcional"
            placeholder="15"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Select label="Categoria" value={campos.categoria} onChange={definir('categoria')} error={erros.categoria}>
            <option value="">Selecione...</option>
            {categorias.map((c) => (
              <option key={c._id} value={c._id}>
                {c.nome}
              </option>
            ))}
          </Select>
          <Select label="Setor de preparo" value={campos.setor} onChange={definir('setor')}>
            <option value="cozinha">Cozinha</option>
            <option value="bar">Bar</option>
          </Select>
        </div>

        <Textarea
          label="Descrição"
          value={campos.descricao}
          onChange={definir('descricao')}
          maxLength={300}
          error={erros.descricao}
          hint={`${campos.descricao.length}/300 · Opcional`}
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-sm font-medium">Insumos (ingredientes)</span>
            <button
              type="button"
              onClick={() => setModalInsumo({})}
              disabled={insumos === null || disponiveisParaAdicionar.length === 0}
              className="text-xs font-semibold text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Adicionar insumo
            </button>
          </div>
          <p className="mb-2 text-xs text-ink-faint">
            As tags do card vêm daqui. Se algum insumo zerar no estoque, o produto fica indisponível
            sozinho — sem isso, nada controla a disponibilidade dele.
          </p>

          {erroInsumos && <p className="text-sm text-danger-ink">{erroInsumos}</p>}
          {insumos?.length === 0 && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm text-ink-soft">
              Nenhum insumo ativo cadastrado ainda. Cadastre em Estoque antes de vincular aqui.
            </p>
          )}

          {linhasInsumos.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line">
              {linhasInsumos.map((linha, i) => {
                const insumo = insumos?.find((ins) => ins._id === linha.insumoId);
                const nome = insumo?.nome ?? linha.nome ?? 'Insumo removido';
                return (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{nome}</span>
                      <span className="text-ink-soft"> — {linha.quantidade} {insumo?.unidade ?? ''}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setModalInsumo({ indiceEditando: i })}
                        aria-label={`Editar quantidade de ${nome}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-soft transition hover:bg-muted hover:text-ink"
                      >
                        <IconEdit className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removerLinhaInsumo(i)}
                        aria-label={`Remover ${nome}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-soft transition hover:bg-muted hover:text-danger-ink"
                      >
                        <IconTrash className="h-4 w-4" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {erros.insumos && <p className="mt-1.5 text-sm text-danger-ink">{erros.insumos}</p>}
        </div>

        {erroServidor && (
          <p role="alert" className="text-sm text-danger-ink">
            {erroServidor}
          </p>
        )}
      </form>

      {modalInsumo && (
        <InsumoProdutoModal
          insumosDisponiveis={disponiveisParaAdicionar}
          linha={
            modalInsumo.indiceEditando != null
              ? {
                  insumoId: linhasInsumos[modalInsumo.indiceEditando].insumoId,
                  nome:
                    insumos?.find((ins) => ins._id === linhasInsumos[modalInsumo.indiceEditando].insumoId)
                      ?.nome ?? linhasInsumos[modalInsumo.indiceEditando].nome,
                  quantidade: linhasInsumos[modalInsumo.indiceEditando].quantidade,
                }
              : null
          }
          onSalvar={salvarInsumoDoModal}
          onFechar={() => setModalInsumo(null)}
        />
      )}
    </Modal>
  );
}
