export type PedidoCozinhaMinimo = {
  created_at?: string | null;
  scheduled_date?: string | null;
};

/**
 * Pedidos de hoje e encomendas futuras pertencem sempre à cozinha,
 * independentemente de quando foram criados. O marco compartilhado
 * continua limitando somente pedidos de dias anteriores.
 */
export function filtrarPedidosPorControleCozinha<T extends PedidoCozinhaMinimo>(
  pedidos: readonly T[],
  inicioControle: string | undefined,
  amanhaISO: string,
  hojeISO: string,
): T[] {
  const inicio = inicioControle ? Date.parse(inicioControle) : Number.NaN;

  return pedidos.filter((pedido) => {
    const dataAgendada = String(pedido.scheduled_date ?? "");

    // Nunca ocultar pedidos agendados para hoje por causa do marco de controle.
    if (dataAgendada === hojeISO) return true;

    // Encomendas futuras sempre ficam visíveis em todos os aparelhos.
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(dataAgendada) && dataAgendada >= amanhaISO) {
      return true;
    }

    // O marco compartilhado continua protegendo a fila contra pedidos antigos.
    if (!Number.isFinite(inicio) || !pedido.created_at) return false;
    const criadoEm = Date.parse(pedido.created_at);
    return Number.isFinite(criadoEm) && criadoEm >= inicio;
  });
}
