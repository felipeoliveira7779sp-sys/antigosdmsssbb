import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getOrderTracking } from "@/lib/menu.functions";

export const Route = createFileRoute("/acompanhar/$token")({
  head: () => ({
    meta: [
      { title: "Acompanhe seu pedido | Bella Salgadinhos" },
      { name: "description", content: "Veja o andamento do seu pedido na Bella Salgadinhos." },
    ],
  }),
  component: AcompanharPedido,
});

function dataHora(valor: string | null | undefined) {
  if (!valor) return "";
  return new Date(valor).toLocaleString("pt-BR", {
    timeZone: "America/Rio_Branco",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AcompanharPedido() {
  const { token } = Route.useParams();
  const buscarAcompanhamento = useServerFn(getOrderTracking);
  const { data: pedido, isLoading, isError } = useQuery({
    queryKey: ["order-tracking", token],
    queryFn: () => buscarAcompanhamento({ data: { token } }),
    enabled: /^[a-f0-9]{64}$/i.test(token),
    refetchInterval: 8000,
    refetchIntervalInBackground: true,
    retry: 1,
  });

  const pagina: React.CSSProperties = {
    minHeight: "100vh",
    background: "linear-gradient(180deg, #fff8ec 0%, #fffdf9 42%, #f7f4ef 100%)",
    color: "#332719",
    padding: "28px 16px 112px",
    fontFamily: "Inter, Nunito, sans-serif",
  };
  const cartao: React.CSSProperties = {
    background: "#fff",
    border: "1px solid #eee4d5",
    borderRadius: 20,
    padding: 22,
    boxShadow: "0 12px 35px rgba(74, 48, 18, .07)",
  };
  const etapasEntrega = [
    { status: "novo", titulo: "Pedido recebido", descricao: "A Bella recebeu seu pedido." },
    { status: "em_preparo", titulo: "Em preparo", descricao: "A cozinha está preparando seu pedido." },
    { status: "pronto", titulo: "Preparação concluída", descricao: "Seu pedido está pronto." },
    { status: "em_entrega", titulo: "Saiu para entrega", descricao: "Seu pedido está a caminho." },
    { status: "entregue", titulo: "Entregue", descricao: "Entrega confirmada. Obrigado por escolher a Bella!" },
  ];
  const etapasRetirada = [
    { status: "novo", titulo: "Pedido recebido", descricao: "A Bella recebeu seu pedido." },
    { status: "em_preparo", titulo: "Em preparo", descricao: "A cozinha está preparando seu pedido." },
    { status: "pronto", titulo: "Pronto para retirada", descricao: "Seu pedido está pronto para você buscar." },
    { status: "entregue", titulo: "Retirado", descricao: "Retirada confirmada. Obrigado por escolher a Bella!" },
  ];

  if (isLoading) {
    return <main style={pagina}><div style={{ maxWidth: 560, margin: "8vh auto", ...cartao, textAlign: "center" }}><div style={{ fontSize: 34 }}>🥟</div><h1 style={{ fontSize: 22 }}>Bella Salgadinhos</h1><p style={{ color: "#786b5b" }}>Carregando o acompanhamento do seu pedido...</p></div></main>;
  }
  if (isError || !pedido) {
    return <main style={pagina}><div style={{ maxWidth: 560, margin: "8vh auto", ...cartao, textAlign: "center" }}><div style={{ fontSize: 34 }}>🔎</div><h1 style={{ fontSize: 22 }}>Não encontramos este pedido</h1><p style={{ color: "#786b5b", lineHeight: 1.6 }}>Confira se o link está completo. Se precisar, fale com a Bella pelo WhatsApp.</p><a href="/" style={{ display: "inline-block", marginTop: 10, color: "#9a5b13", fontWeight: 800 }}>Voltar ao cardápio</a></div></main>;
  }

  const status = String(pedido.status || "novo").toLowerCase();
  const cancelado = status === "cancelado";
  const semBaixa = status === "sem_baixa";
  const retirada = pedido.order_type === "retirada";
  const etapas = retirada ? etapasRetirada : etapasEntrega;
  const indice = etapas.findIndex((etapa) => etapa.status === status);
  const etapaAtual = etapas[Math.max(0, indice)];
  const horarioAgendado = String(pedido.scheduled_time || "").slice(0, 5);
  const dataAgendada = pedido.scheduled_date ? new Date(`${pedido.scheduled_date}T${horarioAgendado}:00-05:00`) : null;
  const antecedenciaSaida = retirada ? 0 : 15;
  const liberarEm = dataAgendada && Number.isFinite(dataAgendada.getTime()) ? dataAgendada.getTime() - antecedenciaSaida * 60 * 1000 : null;
  const aguardandoHorario = status === "pronto" && pedido.order_mode === "agendado" && liberarEm !== null && Date.now() < liberarEm;
  const horaLiberacao = liberarEm !== null ? new Date(liberarEm).toLocaleTimeString("pt-BR", { timeZone: "America/Rio_Branco", hour: "2-digit", minute: "2-digit" }) : "";
  const horarioPedido = pedido.order_mode === "agendado" ? horarioAgendado : "O quanto antes";

  return (
    <main style={pagina}>
      <div style={{ maxWidth: 600, margin: "0 auto", display: "grid", gap: 16 }}>
        <header style={{ textAlign: "center", padding: "10px 0 4px" }}>
          <div style={{ width: 58, height: 58, borderRadius: 18, background: "#f5e4c7", display: "grid", placeItems: "center", margin: "0 auto 10px", fontSize: 30 }}>🥟</div>
          <div style={{ fontSize: 11, letterSpacing: 2, fontWeight: 900, color: "#a56b25" }}>BELLA SALGADINHOS</div>
          <h1 style={{ fontSize: 25, margin: "7px 0 0", fontWeight: 900 }}>Acompanhe seu pedido</h1>
        </header>

        <section style={cartao}>
          <div style={{ fontSize: 12, color: "#8c7d6a", fontWeight: 800, letterSpacing: 1 }}>STATUS DO PEDIDO</div>
          {cancelado ? (
            <><h2 style={{ color: "#b42318", fontSize: 24, margin: "12px 0 6px" }}>Pedido cancelado</h2><p style={{ color: "#786b5b", margin: 0 }}>Este pedido foi marcado como cancelado. Em caso de dúvida, fale com a Bella.</p></>
          ) : semBaixa ? (
            <><h2 style={{ color: "#9a6700", fontSize: 23, margin: "12px 0 6px" }}>Precisamos confirmar o andamento</h2><p style={{ color: "#786b5b", margin: 0 }}>A Bella ainda não confirmou a conclusão deste pedido. Entre em contato com a loja para verificar.</p></>
          ) : (
            <>
              <h2 style={{ color: status === "entregue" ? "#15803d" : "#9a5b13", fontSize: 24, margin: "12px 0 6px" }}>{(status === "pronto" && pedido.order_mode === "agendado") ? "Seu pedido está prontinho! 🎉" : etapaAtual?.titulo || "Pedido recebido"}</h2>
              <p style={{ color: "#786b5b", lineHeight: 1.6, margin: 0 }}>{aguardandoHorario ? "A preparação terminou antecipadamente. Seu pedido ficará aguardando o horário combinado." : (status === "pronto" && pedido.order_mode === "agendado") ? (retirada ? "Seu pedido está pronto. Você já pode se organizar para retirá-lo no horário combinado." : "Seu pedido está pronto. A equipe está organizando a saída e atualizará esta página quando ele realmente sair.") : etapaAtual?.descricao}</p>
            </>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 20 }}>
            <div style={{ background: "#fbf6ed", borderRadius: 12, padding: 13 }}>
              <div style={{ color: "#8c7d6a", fontSize: 10, fontWeight: 900 }}>TIPO</div>
              <div style={{ fontWeight: 800, marginTop: 5 }}>{retirada ? "Retirada" : "Entrega"}</div>
            </div>
            <div style={{ background: "#fbf6ed", borderRadius: 12, padding: 13 }}>
              <div style={{ color: "#8c7d6a", fontSize: 10, fontWeight: 900 }}>HORÁRIO COMBINADO</div>
              <div style={{ fontWeight: 800, marginTop: 5 }}>{horarioPedido}</div>
              {pedido.order_mode === "agendado" ? <div style={{ fontSize: 11, color: "#8c7d6a", marginTop: 3 }}>{new Date(`${pedido.scheduled_date}T12:00:00-05:00`).toLocaleDateString("pt-BR", { timeZone: "America/Rio_Branco" })}</div> : null}
            </div>
          </div>
          {aguardandoHorario ? <div style={{ marginTop: 14, borderRadius: 12, background: "#fff5df", border: "1px solid #f2d59e", padding: 13, color: "#87520c", fontSize: 13, lineHeight: 1.5 }}><b>⏰ Aguardando horário</b><br />{retirada ? "A retirada será liberada" : "A saída para entrega será liberada"} a partir de {horaLiberacao}. O pedido não será enviado antes desse horário.</div> : null}
        </section>

        {!cancelado && !semBaixa ? (
          <section style={cartao}>
            <h2 style={{ margin: "0 0 18px", fontSize: 17 }}>Etapas do pedido</h2>
            <div style={{ display: "grid", gap: 0 }}>
              {etapas.map((etapa, i) => {
                const concluida = indice >= i;
                const atual = indice === i;
                const momento = etapa.status === "novo" ? pedido.created_at : etapa.status === "em_preparo" ? null : etapa.status === "pronto" ? pedido.ready_at : etapa.status === "em_entrega" ? pedido.dispatched_at : pedido.completed_at;
                return <div key={etapa.status} style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: 12, minHeight: i === etapas.length - 1 ? 32 : 68 }}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div style={{ width: 25, height: 25, borderRadius: 50, display: "grid", placeItems: "center", background: concluida ? "#21834b" : "#eee8df", color: concluida ? "#fff" : "#9b8c7b", fontSize: 12, fontWeight: 900 }}>{concluida ? "✓" : i + 1}</div>
                    {i !== etapas.length - 1 ? <div style={{ width: 2, flex: 1, minHeight: 38, background: indice > i ? "#21834b" : "#eee8df" }} /> : null}
                  </div>
                  <div style={{ paddingBottom: 17 }}>
                    <div style={{ fontWeight: atual ? 900 : 750, color: concluida ? "#3d3022" : "#9b8c7b", fontSize: 14 }}>{etapa.titulo}</div>
                    {atual ? <div style={{ color: "#786b5b", fontSize: 12, marginTop: 3 }}>{aguardandoHorario ? "Preparado e aguardando a liberação do horário" : (status === "pronto" && pedido.order_mode === "agendado") ? "Aguardando a confirmação da retirada/saída" : etapa.descricao}</div> : null}
                    {momento && concluida ? <div style={{ color: "#8c7d6a", fontSize: 11, marginTop: 3 }}>{dataHora(momento)}</div> : null}
                  </div>
                </div>;
              })}
            </div>
          </section>
        ) : null}

        <footer style={{ textAlign: "center", color: "#8c7d6a", fontSize: 12, lineHeight: 1.6 }}>
          As informações são atualizadas automaticamente enquanto esta página estiver aberta.
        </footer>
        <nav aria-label="Navegação do cliente" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 80, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 4, padding: "8px 12px calc(8px + env(safe-area-inset-bottom))", background: "rgba(255,255,255,.97)", borderTop: "1px solid #eadfd3", boxShadow: "0 -6px 24px rgba(58,39,20,.08)", backdropFilter: "blur(12px)" }}>
          <a href="/" style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#66594d", textDecoration: "none", fontSize: 11, fontWeight: 750 }}><span style={{ fontSize: 20 }}>🛍️</span>Cardápio</a>
          <span aria-current="page" style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#a96f52", fontSize: 11, fontWeight: 850 }}><span style={{ fontSize: 20 }}>📦</span>Acompanhar</span>
          <a href="/historico" style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#66594d", textDecoration: "none", fontSize: 11, fontWeight: 750 }}><span style={{ fontSize: 20 }}>🕘</span>Histórico</a>
        </nav>
      </div>
    </main>
  );
}
