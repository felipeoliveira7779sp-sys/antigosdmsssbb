import { describe, expect, it } from "vitest";

import { filtrarPedidosPorControleCozinha } from "@/lib/cozinha";

const inicio = "2026-12-03T23:00:00.000Z";
const amanha = "2026-12-04";

describe("controle compartilhado da cozinha", () => {
  it("mostra encomendas de amanhã criadas antes do marco inicial", () => {
    const pedidos = [{ id: "amanha", created_at: "2026-12-02T12:00:00.000Z", scheduled_date: "2026-12-04" }];

    expect(filtrarPedidosPorControleCozinha(pedidos, inicio, amanha, "2026-12-03")).toHaveLength(1);
  });

  it("mostra encomendas dos próximos dias mesmo antes da sincronização do marco", () => {
    const pedidos = [{ id: "futuro", created_at: "2026-12-01T12:00:00.000Z", scheduled_date: "2026-12-05" }];

    expect(filtrarPedidosPorControleCozinha(pedidos, undefined, amanha, "2026-12-03")).toHaveLength(1);
  });

  it("mantém fora da fila um pedido de hoje criado antes do marco inicial", () => {
    const pedidos = [{ id: "antigo", created_at: "2026-12-03T22:59:59.000Z", scheduled_date: "2026-12-03" }];

    expect(filtrarPedidosPorControleCozinha(pedidos, inicio, amanha, "2026-12-03")).toHaveLength(0);
  });

  it("mostra um pedido de hoje criado no marco inicial ou depois dele", () => {
    const pedidos = [
      { id: "no-marco", created_at: inicio, scheduled_date: "2026-12-03" },
      { id: "depois", created_at: "2026-12-03T23:00:01.000Z", scheduled_date: "2026-12-03" },
    ];

    expect(filtrarPedidosPorControleCozinha(pedidos, inicio, amanha, "2026-12-03").map((pedido) => pedido.id)).toEqual(["no-marco", "depois"]);
  });

  it("não cria uma data local para exibir pedidos de hoje quando a sincronização falha", () => {
    const pedidos = [{ id: "hoje", created_at: "2026-12-03T23:30:00.000Z", scheduled_date: "2026-12-03" }];

    expect(filtrarPedidosPorControleCozinha(pedidos, undefined, amanha, "2026-12-03")).toHaveLength(0);
  });
});
