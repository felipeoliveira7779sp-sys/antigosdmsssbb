export type PedidoCozinhaMinimo = {
  created_at?: string | null;
  scheduled_date?: string | null;
};

/**
 * Encomendas futuras pertencem sempre à cozinha, mesmo quando foram criadas
 * antes do marco inicial. O marco só limita pedidos de hoje ou de dias passados.
 */
export function filtrarPedidosPorControleCozinha<T extends PedidoCozinhaMinimo>(
  pedidos: readonly T[],
  inicioControle: string | undefined,
  amanhaISO: string,
): T[] {
  const inicio = inicioControle ? Date.parse(inicioControle) : Number.NaN;

  return pedidos.filter((pedido) => {
    const dataAgendada = String(pedido.scheduled_date ?? "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataAgendada) && dataAgendada >= amanhaISO) {
      return true;
    }

    if (!Number.isFinite(inicio) || !pedido.created_at) return false;
    const criadoEm = Date.parse(pedido.created_at);
    return Number.isFinite(criadoEm) && criadoEm >= inicio;
  });
}
