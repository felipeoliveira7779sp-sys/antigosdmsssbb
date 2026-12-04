import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getOrdersHistory } from "@/lib/menu.functions";

export const Route = createFileRoute("/historico")({
  head: () => ({ meta: [
    { title: "Meus pedidos | Bella Salgadinhos" },
    { name: "description", content: "Consulte seus pedidos anteriores na Bella Salgadinhos." },
  ] }),
  component: HistoricoPedidos,
});

const pagina: React.CSSProperties = { minHeight: "100vh", background: "#faf8f5", color: "#332b25", padding: "28px 16px 112px", fontFamily: "Inter, Nunito, sans-serif" };
const card: React.CSSProperties = { background: "#fff", border: "1px solid #eee5dc", borderRadius: 18, padding: 17, boxShadow: "0 5px 20px rgba(60,40,20,.045)" };
const dinheiro = (v: unknown) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = (v: string) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Rio_Branco", dateStyle: "short", timeStyle: "short" });
const nomeStatus = (s: string) => ({ novo: "Recebido", em_preparo: "Em preparo", pronto: "Pronto", em_entrega: "Saiu para entrega", entregue: "Concluído", cancelado: "Cancelado", sem_baixa: "Andamento não confirmado" } as Record<string,string>)[s] || "Em andamento";

function HistoricoPedidos() {
  const [tokens, setTokens] = useState<string[]>([]);
  const [cliente, setCliente] = useState<{nome?: string; telefone?: string} | null>(null);
  const [pronto, setPronto] = useState(false);
  const buscar = useServerFn(getOrdersHistory);

  useEffect(() => {
    try {
      const lista = JSON.parse(localStorage.getItem("bella_pedidos_tokens") || "[]");
      setTokens(Array.isArray(lista) ? [...new Set(lista.filter((t) => typeof t === "string" && /^[a-f0-9]{64}$/i.test(t)))].slice(0,50) : []);
      const perfil = JSON.parse(localStorage.getItem("bella_cliente") || "null");
      if (perfil && typeof perfil === "object") setCliente(perfil);
    } catch { setTokens([]); }
    setPronto(true);
  }, []);

  const { data: pedidos, isLoading, isError } = useQuery({
    queryKey: ["bella-historico", tokens],
    queryFn: () => buscar({ data: { tokens } }),
    enabled: pronto && tokens.length > 0,
    staleTime: 15000,
    retry: 1,
  });

  function pedirNovamente(pedido: any) {
    const itens = Array.isArray(pedido.items) ? pedido.items : [];
    if (!itens.length) { alert("Este pedido não possui itens disponíveis para repetir."); return; }
    try {
      localStorage.setItem("bella_repetir_pedido", JSON.stringify(itens));
      window.location.assign("/");
    } catch { alert("Não foi possível preparar este pedido novamente neste aparelho."); }
  }

  return <main style={pagina}>
    <div style={{ maxWidth: 620, margin: "0 auto", display: "grid", gap: 15 }}>
      <header style={{ textAlign: "center", padding: "10px 0 4px" }}>
        <div style={{ fontSize: 30 }}>🥟</div>
        <div style={{ color: "#a96f52", letterSpacing: 2, fontWeight: 900, fontSize: 11 }}>BELLA SALGADINHOS</div>
        <h1 style={{ fontSize: 25, margin: "7px 0 4px" }}>Meus pedidos</h1>
        <p style={{ color: "#82766b", fontSize: 13, margin: 0 }}>{cliente?.nome ? `Olá, ${cliente.nome}!` : "Pedidos salvos neste aparelho"}</p>
      </header>

      {isLoading && tokens.length ? <section style={{...card,textAlign:"center",color:"#82766b"}}>Carregando seu histórico...</section> : null}
      {isError ? <section style={{...card,color:"#9b3329"}}>Não foi possível carregar o histórico agora. Verifique sua conexão e tente novamente.</section> : null}
      {pronto && tokens.length === 0 ? <section style={{...card,textAlign:"center",padding:26}}>
        <div style={{fontSize:34}}>🧾</div><h2 style={{fontSize:18,margin:"8px 0"}}>Seu histórico começa aqui</h2>
        <p style={{color:"#82766b",fontSize:13,lineHeight:1.6}}>Depois que você fizer seu primeiro pedido neste aparelho, ele aparecerá automaticamente nesta página.</p>
        <a href="/" style={{display:"inline-block",marginTop:8,padding:"11px 18px",borderRadius:12,background:"#a96f52",color:"#fff",fontWeight:800,textDecoration:"none"}}>Ir para o cardápio</a>
      </section> : null}

      {(pedidos || []).map((pedido: any) => {
        const status = String(pedido.status || "novo");
        const resumo = (Array.isArray(pedido.items) ? pedido.items : []).map((item: any) => `${item.qty}x ${item.name}`).join(" • ");
        const agendamento = pedido.order_mode === "agendado" && pedido.scheduled_date
          ? `Agendado: ${new Date(pedido.scheduled_date + "T12:00:00").toLocaleDateString("pt-BR")} às ${pedido.scheduled_time || ""}`
          : "Pedido assim que possível";
        return <article key={pedido.id} style={card}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}>
            <b>Pedido #{String(pedido.id).slice(0,8).toUpperCase()}</b>
            <span style={{fontSize:11,fontWeight:850,padding:"5px 9px",borderRadius:20,background:status==="entregue"?"#e8f5eb":status==="cancelado"?"#fcebea":"#f5eee7",color:status==="entregue"?"#287344":status==="cancelado"?"#a33c32":"#8b6349"}}>{nomeStatus(status)}</span>
          </div>
          <div style={{fontSize:12,color:"#82766b",marginTop:7}}>{dataHora(pedido.created_at)} • {pedido.order_type === "retirada" ? "Retirada" : "Entrega"}</div>
          <p style={{fontSize:13,lineHeight:1.55,margin:"12px 0 6px"}}>{resumo || "Itens não disponíveis"}</p>
          <div style={{fontSize:12,color:"#82766b"}}>{agendamento}</div>
          <div style={{borderTop:"1px solid #f0e9e2",marginTop:12,paddingTop:12,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <span style={{fontSize:12,color:"#82766b"}}>{pedido.payment_method || "Pagamento"}</span>
            <b style={{fontSize:17}}>{dinheiro(pedido.total)}</b>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:12}}>
            {pedido.trackingToken ? <a href={"/acompanhar/" + pedido.trackingToken} style={{textAlign:"center",padding:10,borderRadius:11,border:"1px solid #e9ddd2",color:"#795b47",textDecoration:"none",fontWeight:750,fontSize:12}}>Acompanhar pedido</a> : <span style={{display:"grid",placeItems:"center",fontSize:11,color:"#9b8c7b"}}>Sem link de acompanhamento</span>}
            <button onClick={() => pedirNovamente(pedido)} style={{border:0,borderRadius:11,background:"#a96f52",color:"#fff",fontWeight:800,fontSize:12,cursor:"pointer"}}>↻ Pedir novamente</button>
          </div>
        </article>;
      })}
      {pronto && tokens.length > 0 && !isLoading && !isError && (pedidos || []).length === 0 ? <section style={{...card,textAlign:"center"}}>Ainda não encontramos pedidos vinculados a este aparelho.</section> : null}
    </div>
    <nav aria-label="Navegação do cliente" style={{position:"fixed",left:0,right:0,bottom:0,zIndex:80,display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:4,padding:"8px 12px calc(8px + env(safe-area-inset-bottom))",background:"rgba(255,255,255,.97)",borderTop:"1px solid #eadfd3",boxShadow:"0 -6px 24px rgba(58,39,20,.08)",backdropFilter:"blur(12px)"}}>
      <a href="/" style={{display:"grid",justifyItems:"center",gap:3,padding:"5px 2px",color:"#66594d",textDecoration:"none",fontSize:11,fontWeight:750}}><span style={{fontSize:20}}>🛍️</span>Cardápio</a>
      <a href={tokens.length ? "/acompanhar/" + tokens[0] : "/historico"} style={{display:"grid",justifyItems:"center",gap:3,padding:"5px 2px",color:"#66594d",textDecoration:"none",fontSize:11,fontWeight:750}}><span style={{fontSize:20}}>📦</span>Acompanhar</a>
      <a href="/historico" aria-current="page" style={{display:"grid",justifyItems:"center",gap:3,padding:"5px 2px",color:"#a96f52",textDecoration:"none",fontSize:11,fontWeight:850}}><span style={{fontSize:20}}>🕘</span>Histórico</a>
    </nav>
  </main>;
}
