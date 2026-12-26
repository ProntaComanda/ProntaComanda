// Moldura de cada bloco do Dashboard (gráficos e listas): título em caixa alta + conteúdo.
// `acao` é um slot opcional (ex.: botão "Ver todos") ao lado do título.
export default function PainelDashboard({ titulo, acao, children, className = '' }) {
  return (
    <section className={`rounded-lg border border-line bg-surface p-5 shadow-sm ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xs font-bold uppercase tracking-wide">{titulo}</h2>
        {acao}
      </div>
      {children}
    </section>
  );
}
