import { useState } from 'react';
import { Button, Input, Modal } from '../ui';
import { mensagemErro } from '../../utils/erroApi';

/**
 * Botão "Nova comanda" numa mesa já ocupada: em vez de só incrementar
 * (+1) sozinho, quem lança escolhe o número. Só precisa ser único entre as
 * comandas ABERTAS da mesa — pode repetir o número de uma já fechada.
 * `numeroSugerido` é só um ponto de partida (maior número já usado + 1).
 */
export default function NovaComandaModal({ numeroSugerido, onSalvar, onFechar }) {
  const [numero, setNumero] = useState(String(numeroSugerido));
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(e) {
    e.preventDefault();
    const valor = Number(numero);
    if (!Number.isInteger(valor) || valor <= 0) return setErro('Informe um número inteiro maior que zero.');
    if (valor > 999) return setErro('O número da comanda pode ir até 999.');

    setErro('');
    setEnviando(true);
    try {
      await onSalvar(valor);
    } catch (err) {
      setErro(mensagemErro(err, 'Não foi possível abrir a comanda. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      open
      onClose={enviando ? undefined : onFechar}
      title="Nova comanda"
      description="Escolha o número desta comanda nesta mesa."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" form="form-nova-comanda" loading={enviando}>
            Abrir comanda
          </Button>
        </>
      }
    >
      <form id="form-nova-comanda" onSubmit={aoEnviar} noValidate>
        <Input
          data-autofocus
          label="Número da comanda"
          inputMode="numeric"
          maxLength={3}
          value={numero}
          onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
          error={erro}
        />
      </form>
    </Modal>
  );
}
