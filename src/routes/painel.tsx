import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";

import {
  fetchMenu,
  lojaEstaAberta,
  money,
  type Category,
  type OpenStatus,
  type Product,
  type Size,
  type Store,
} from "@/lib/menu-data";
import {
  deleteCategory,
  deleteProduct,
  fetchOrdersReport,
  fetchKitchenOrders,
  getClosedOrderSlots,
  setClosedOrderSlot,
  loginOwnerPanel,
  getKitchenControlStart,
  cancelOrderFromReport,
  cancelOrderFromKitchen,
  deleteOrderFromKitchen,
  closeDailySales,
  updateOrderStatus,
  updateOrderPayment,
  updateOrderDetails,
  archiveUnconfirmedOrders,
  loginAdmin,
  saveCategory,
  saveProduct,
  saveStore,
  uploadImage,
} from "@/lib/menu.functions";
import { buscarCep, limparCep, resolverCoordenadas } from "@/lib/frete";
import { filtrarPedidosPorControleCozinha } from "@/lib/cozinha";

export const Route = createFileRoute("/painel")({
  head: () => ({
    meta: [
      { title: "Painel de Gestão | Bella Salgadinhos" },
      { name: "description", content: "Área restrita para gerenciar o cardápio da Bella Salgadinhos." },
      { property: "og:title", content: "Painel do dono | Bella Salgadinhos" },
      { property: "og:description", content: "Área restrita para gerenciar o cardápio." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Painel,
});

// ---------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------
const card: React.CSSProperties = {
  background: "var(--bs-card)",
  border: "1px solid var(--bs-line)",
  borderRadius: 18,
  padding: 20,
  marginBottom: 16,
};
const secao: React.CSSProperties = { ...card, padding: 0, overflow: "hidden" };
const secaoTitulo: React.CSSProperties = {
  padding: "18px 20px",
  color: "var(--bs-ink)",
  fontWeight: 800,
  fontSize: "0.98rem",
  cursor: "pointer",
};
const secaoCorpo: React.CSSProperties = { padding: "4px 20px 20px" };
const input: React.CSSProperties = {
  width: "100%",
  border: "1px solid var(--bs-line)",
  borderRadius: 11,
  padding: 11,
  background: "var(--bs-surface-soft)",
  color: "var(--bs-ink)",
  fontSize: "0.9rem",
  marginBottom: 8,
};
const btn: React.CSSProperties = {
  background: "var(--bs-brand)",
  color: "var(--bs-on-brand)",
  border: "1px solid var(--bs-brand)",
  borderRadius: 11,
  padding: "10px 16px",
  fontWeight: 800,
  cursor: "pointer",
};
const btnGhost: React.CSSProperties = {
  background: "var(--bs-surface)",
  color: "var(--bs-ink)",
  border: "1px solid var(--bs-line)",
  borderRadius: 10,
  padding: "8px 12px",
  cursor: "pointer",
  fontSize: "0.8rem",
};
const dica: React.CSSProperties = { fontSize: "0.75rem", color: "var(--bs-muted)", marginBottom: 8 };
const subtitulo: React.CSSProperties = { fontWeight: 800, fontSize: "0.85rem", margin: "18px 0 8px", color: "var(--bs-ink)" };

function hojeISO() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Rio_Branco", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "";
  return `${valor("year")}-${valor("month")}-${valor("day")}`;
}
function deslocarDiaISO(base: string, dias: number) {
  const [ano = 0, mes = 1, dia = 1] = base.split("-").map(Number);
  const data = new Date(ano, mes - 1, dia + dias);
  return `${data.getFullYear()}-${String(data.getMonth()+1).padStart(2,"0")}-${String(data.getDate()).padStart(2,"0")}`;
}
function textoPagamento(valor: unknown) {
  const v = String(valor ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (v.includes("pix")) return "Pix";
  if (v.includes("cart")) return "Cartão";
  if (v.includes("din")) return "Dinheiro";
  return String(valor || "Não informado");
}
function csvCelula(valor: unknown) {
  return `"${String(valor ?? "").replace(/"/g, '""')}"`;
}
function resumoItensPedido(items: unknown) {
  if (!Array.isArray(items)) return "";
  return items.map((item: any) => {
    const sabores = Array.isArray(item.flavors) ? item.flavors.join(", ") : String(item.flavors ?? "");
    const saborUnico = item.singleFlavor ? String(item.singleFlavor) : "";
    const extras = [item.sizeLabel, sabores, saborUnico, item.obs].filter(Boolean).join(" / ");
    return `${item.qty}x ${item.name}${extras ? ` (${extras})` : ""}`;
  }).join("; ");
}

function unidadesPorPacoteDoItem(item: any) {
  const texto = [item.sizeLabel, item.size_label, item.name].filter(Boolean).join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // O nome do combo prevalece sobre unitsPerPackage antigo, que pode ter sido salvo errado.
  const partesCombo = /\+/.test(texto)
    ? [...texto.matchAll(/\b(\d{1,3})\s*(?:unidades?|un|salgados?|pastel(?:es)?|mistos?|coxinhas?|quibes?)\b/g)]
        .map((match) => Number(match[1]))
        .filter((n) => n > 0 && n <= 100)
    : [];
  if (partesCombo.length >= 2) return partesCombo.reduce((total, n) => total + n, 0);
  const informadas = Number(item.unitsPerPackage ?? item.units_per_package) || 0;
  if (informadas > 0) return informadas;
  if (/meio\s*cento|1\s*\/\s*2\s*cento|\b50\b/.test(texto)) return 50;
  if (/\bcento\b|\b100\b/.test(texto)) return 100;
  return 0;
}

function calcularResumoCentos(pedidos: any[]) {
  let totalUnidades = 0;
  let pacotes = 0;
  let pacotesNaoIdentificados = 0;
  for (const pedido of pedidos) {
    for (const item of Array.isArray(pedido.items) ? pedido.items : []) {
      const quantidade = Math.max(0, Math.floor(Number(item.qty) || 0));
      if (!quantidade) continue;
      pacotes += quantidade;
      const unidadesPorPacote = unidadesPorPacoteDoItem(item);
      if (!unidadesPorPacote) pacotesNaoIdentificados += quantidade;
      else totalUnidades += unidadesPorPacote * quantidade;
    }
  }
  return { totalUnidades, totalCentos: Number((totalUnidades / 100).toFixed(2)), pacotes, pacotesNaoIdentificados };
}



// ---------------------------------------------------------------------
// Mensagens de erro em português, com a causa provável
// ---------------------------------------------------------------------
function explicarErro(e: unknown): string {
  const bruto = e instanceof Error ? e.message : String(e ?? "Erro desconhecido");
  if (/row-level security|violates row level security|rls policy/i.test(bruto)) {
    return (
      "O Supabase está recusando o envio da imagem porque o servidor não está usando uma chave administrativa válida. " +
      "Confira BELLA_SERVICE_ROLE_KEY nas variáveis de ambiente do projeto Lovable: use a chave secreta/ service_role do projeto Supabase, nunca a chave publicável. " +
      "Depois, publique novamente o site. Não desative a proteção RLS do banco."
    );
  }
  if (/BELLA_SERVICE_ROLE_KEY não configurada/i.test(bruto)) {
    return "Falta configurar BELLA_SERVICE_ROLE_KEY no ambiente do servidor do projeto Lovable com a chave secreta do Supabase. Depois, publique novamente o site.";
  }
  if (/jws|jwt|invalid api key|apikey|service[_ ]role/i.test(bruto)) {
    return (
      "A chave de serviço do banco (BELLA_SERVICE_ROLE_KEY) está errada ou vazia, por isso nada grava " +
      "(categoria, produto, loja, imagem). Troque pela chave \"secret\" do Supabase (Settings > API Keys). " +
      "Detalhe técnico: " +
      bruto
    );
  }
  if (/column .* does not exist|schema cache|could not find the/i.test(bruto)) {
    return "O banco ainda não tem uma coluna nova. Rode o schema.sql atualizado. Detalhe técnico: " + bruto;
  }
  if (/ADMIN_PASSWORD.*não está configurada/i.test(bruto)) {
    return "O painel ainda não está configurado no servidor. É necessário definir ADMIN_PASSWORD nas variáveis de ambiente do projeto e publicar novamente.";
  }
  if (/senha incorreta/i.test(bruto)) return "Senha incorreta.";
  if (/failed to fetch|networkerror|load failed/i.test(bruto)) {
    return "Sem conexão com o servidor. Confira a internet e tente de novo.";
  }
  return bruto;
}

// ---------------------------------------------------------------------
// Imagem: reduz antes de enviar (fotos de celular são grandes demais)
// ---------------------------------------------------------------------
function blobParaBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? "");
      resolve(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => reject(new Error("Não consegui ler a imagem."));
    r.readAsDataURL(blob);
  });
}

async function prepararImagem(
  file: File,
): Promise<{ base64: string; contentType: string; fileName: string }> {
  const LIMITE_PX = 1600;
  const manterPng = file.type === "image/png";
  try {
    const bmp = await createImageBitmap(file);
    const escala = Math.min(1, LIMITE_PX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * escala));
    const h = Math.max(1, Math.round(bmp.height * escala));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas indisponível");
    if (!manterPng) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const tipo = manterPng ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, tipo, 0.85));
    if (!blob) throw new Error("não gerou a imagem");
    return {
      base64: await blobParaBase64(blob),
      contentType: tipo,
      fileName: file.name.replace(/\.[^.]+$/, "") + (manterPng ? ".png" : ".jpg"),
    };
  } catch {
    if (file.size > 3 * 1024 * 1024) {
      throw new Error("Não consegui reduzir essa imagem. Use uma foto JPG ou PNG de até 3 MB.");
    }
    return {
      base64: await blobParaBase64(file),
      contentType: file.type || "image/jpeg",
      fileName: file.name,
    };
  }
}

// ---------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------
function escaparHtmlNota(valor: unknown) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[caractere] || caractere);
}
function imprimirNotaPedido(pedido: any) {
  const formato = window.prompt("Formato da comanda térmica:\nDigite 80 para 80 mm ou 58 para 58 mm.", "80");
  if (formato === null) return;
  const mm = formato.trim() === "58" ? 58 : formato.trim() === "80" ? 80 : null;
  if (!mm) { window.alert("Formato inválido. Escolha 58 ou 80 mm."); return; }
  const janela = window.open("", "_blank", "width=420,height=720");
  if (!janela) { window.alert("O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente novamente."); return; }
  const entrega = pedido.order_type === "entrega";
  const dataHora = pedido.created_at ? new Date(pedido.created_at).toLocaleString("pt-BR", { timeZone: "America/Rio_Branco" }) : "Não informado";
  const agendamento = pedido.order_mode === "agendado" ? `${pedido.scheduled_date ? new Date(`${pedido.scheduled_date}T12:00:00`).toLocaleDateString("pt-BR") : "Data não informada"} às ${pedido.scheduled_time || "Horário não informado"}` : "Imediato";
  const itens = Array.isArray(pedido.items) ? pedido.items : [];
  const linhas = itens.map((item: any) => {
    const opcoes = [
      ...(Array.isArray(item.flavors) ? item.flavors : item.flavors ? [item.flavors] : []),
      ...(item.singleFlavor ? [item.singleFlavor] : []),
      ...(item.choices && typeof item.choices === "object" ? Object.entries(item.choices).map(([grupo, valor]) => `${grupo}: ${Array.isArray(valor) ? valor.join(", ") : valor}`) : []),
      ...(Array.isArray(item.checklist) ? item.checklist : []),
    ].filter(Boolean).map(String);
    const observacao = item.obs ?? item.observation ?? item.observations ?? item.notes ?? item.note ?? item.observacao ?? item.observacoes ?? "";
    const detalhes = [item.sizeLabel, opcoes.length ? `Sabores/opções: ${opcoes.join(", ")}` : "", observacao ? `OBSERVAÇÃO: ${observacao}` : ""].filter(Boolean);
    const qtd = Math.max(0, Number(item.qty) || 0);
    const preco = Number(item.unitPrice ?? item.unit_price ?? 0);
    return `<div class="item"><div class="linha"><b>${qtd}x ${escaparHtmlNota(item.name || "Produto")}</b>${preco > 0 ? `<b>${escaparHtmlNota(money(preco*qtd))}</b>` : ""}</div>${detalhes.map((d: string) => `<div class="detalhe">${escaparHtmlNota(d)}</div>`).join("")}</div>`;
  }).join("");
  const endereco = [pedido.address, pedido.neighborhood || pedido.bairro, pedido.address_number || pedido.numero, pedido.address_complement || pedido.complement, pedido.cep ? `CEP ${pedido.cep}` : ""].filter(Boolean).join(", ");
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comanda ${escaparHtmlNota(String(pedido.id).slice(0,8).toUpperCase())}</title><style>
  @page{size:${mm}mm auto;margin:3mm}*{box-sizing:border-box}body{width:${mm-6}mm;margin:0 auto;color:#000;font:12px/1.35 Arial,sans-serif}
  h1{text-align:center;font-size:18px;margin:0 0 3px}.centro{text-align:center}.pequeno{font-size:10px}.linha{display:flex;justify-content:space-between;gap:6px}
  .traco{border:0;border-top:1px dashed #000;margin:8px 0}.secao{font-weight:bold;margin-bottom:4px;text-transform:uppercase}
  .item{padding:5px 0;border-bottom:1px dotted #777}.detalhe{font-size:11px;margin:2px 0 0 8px;overflow-wrap:anywhere}
  .total{font-size:16px;font-weight:bold}.quebra{overflow-wrap:anywhere}@media screen{body{padding:5mm 0}}
  </style></head><body>
  <h1>BELLA SALGADINHOS</h1><div class="centro pequeno">COMANDA DE PEDIDO</div><hr class="traco">
  <div class="centro"><b>PEDIDO #${escaparHtmlNota(String(pedido.id).slice(0,8).toUpperCase())}</b></div><div class="centro pequeno">Recebido: ${escaparHtmlNota(dataHora)}</div>
  <hr class="traco"><div class="secao">Cliente</div><b>${escaparHtmlNota(pedido.customer_name || "Não informado")}</b><div>${escaparHtmlNota(pedido.customer_phone || "Telefone não informado")}</div>
  <div class="linha"><span>Tipo</span><b>${entrega ? "ENTREGA" : "RETIRADA"}</b></div><div class="linha"><span>Agendamento</span><b>${escaparHtmlNota(agendamento)}</b></div>
  ${entrega ? `<div class="quebra">${escaparHtmlNota(endereco || "Endereço não informado")}</div>${pedido.distance_km != null ? `<div>Distância: ~${escaparHtmlNota(Number(pedido.distance_km).toLocaleString("pt-BR"))} km</div>` : ""}` : ""}
  <hr class="traco"><div class="secao">Itens do pedido</div>${linhas || "Itens não informados"}
  ${(pedido.observation || pedido.observations || pedido.notes || pedido.order_notes || pedido.observacao || pedido.observacoes) ? `<hr class="traco"><div class="secao">Observação geral do pedido</div><div class="quebra">${escaparHtmlNota(pedido.observation || pedido.observations || pedido.notes || pedido.order_notes || pedido.observacao || pedido.observacoes)}</div>` : ""}
  <hr class="traco"><div class="secao">Pagamento</div><div class="linha"><span>Forma</span><b>${escaparHtmlNota(textoPagamento(pedido.payment_method))}</b></div>
  <div class="linha"><span>Recebimento</span><b>${pedido.payment_confirmed ? "PAGO / CONFIRMADO" : "PENDENTE DE CONFIRMAÇÃO"}</b></div>
  ${pedido.change_for ? `<div class="linha"><span>Troco para</span><b>${escaparHtmlNota(pedido.change_for)}</b></div>` : ""}
  <div class="linha"><span>Subtotal</span><b>${escaparHtmlNota(money(Number(pedido.subtotal || 0)))}</b></div>
  ${entrega ? `<div class="linha"><span>Taxa de entrega</span><b>${escaparHtmlNota(money(Number(pedido.delivery_fee || 0)))}</b></div>` : ""}
  ${Number(pedido.surcharge || 0)>0 ? `<div class="linha"><span>Taxa adicional</span><b>${escaparHtmlNota(money(Number(pedido.surcharge)))}</b></div>` : ""}
  <hr class="traco"><div class="linha total"><span>TOTAL</span><span>${escaparHtmlNota(money(Number(pedido.total || 0)))}</span></div>
  <hr class="traco"><div class="centro pequeno">Conferir itens e observações antes de preparar.</div>
  <script>window.onload=()=>{window.focus();window.print();};<\/script></body></html>`;
  janela.document.open(); janela.document.write(html); janela.document.close();
}

function Painel() {
  const [password, setPassword] = useState("");
  const [authed, setAuthed] = useState(false);
  const [erro, setErro] = useState("");
  const login = useServerFn(loginAdmin);

  useEffect(() => {
    const saved = sessionStorage.getItem("bs_admin_pw");
    if (saved) {
      setPassword(saved);
      login({ data: { password: saved } })
        .then(() => setAuthed(true))
        .catch(() => sessionStorage.removeItem("bs_admin_pw"));
    }
  }, [login]);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    try {
      await login({ data: { password } });
      sessionStorage.setItem("bs_admin_pw", password);
      setAuthed(true);
    } catch (e) {
      setErro(explicarErro(e));
    }
  }

  if (!authed) {
    return (
      <div className="bella st-body admin-page admin-login">
        <div className="app-container admin-login-container">
          <div className="admin-login-mark" aria-hidden="true">BS</div>
          <p className="admin-eyebrow">Bella Salgadinhos</p>
          <h1 className="admin-login-title">Painel de Gestão</h1>
          <p className="admin-login-desc">Acesse para gerenciar pedidos, cozinha, produtos e configurações da loja.</p>
          <form onSubmit={entrar} style={card} className="admin-login-card">
            <label className="admin-field-label" htmlFor="admin-password">Senha de acesso</label>
            <input
              id="admin-password"
              type="password"
              style={input}
              placeholder="Digite sua senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {erro ? <p className="admin-error">{erro}</p> : null}
            <button type="submit" style={btn} className="admin-login-button">
              Entrar no painel
            </button>
          </form>
          <a href="/" className="owner-link">
            Voltar ao cardápio
          </a>
        </div>
      </div>
    );
  }

  return <PainelConteudo password={password} />;
}

// ---------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------
function PainelConteudo({ password }: { password: string }) {
  const { data, refetch } = useQuery({ queryKey: ["menu"], queryFn: fetchMenu });
  const doSaveStore = useServerFn(saveStore);
  const doSaveCategory = useServerFn(saveCategory);
  const doDeleteCategory = useServerFn(deleteCategory);
  const doSaveProduct = useServerFn(saveProduct);
  const doDeleteProduct = useServerFn(deleteProduct);
  const doUpload = useServerFn(uploadImage);
  const doFetchOrdersReport = useServerFn(fetchOrdersReport);
  const doCloseDailySales = useServerFn(closeDailySales);
  const doFetchKitchenOrders = useServerFn(fetchKitchenOrders);
  const doGetClosedOrderSlots = useServerFn(getClosedOrderSlots);
  const doSetClosedOrderSlot = useServerFn(setClosedOrderSlot);
  const doLoginOwnerPanel = useServerFn(loginOwnerPanel);
  const doCancelOrderFromReport = useServerFn(cancelOrderFromReport);
  const doCancelOrderFromKitchen = useServerFn(cancelOrderFromKitchen);
  const doDeleteOrderFromKitchen = useServerFn(deleteOrderFromKitchen);

  const [telaPainelDono, setTelaPainelDono] = useState(false);
  const [senhaDono, setSenhaDono] = useState("");
  const [senhaDonoErro, setSenhaDonoErro] = useState("");
  const [senhaDonoCarregando, setSenhaDonoCarregando] = useState(false);
  const [senhaDonoValidada, setSenhaDonoValidada] = useState("");
  const [fechandoDia, setFechandoDia] = useState(false);
  const [tipoFiltroData, setTipoFiltroData] = useState<"pedido" | "agendada">("pedido");
  const [ordemAgendamento, setOrdemAgendamento] = useState<"asc" | "desc">("asc");
  const [periodoInicio, setPeriodoInicio] = useState(() => hojeISO());
  const [periodoFim, setPeriodoFim] = useState(() => hojeISO());
  const [agendadaInicio, setAgendadaInicio] = useState(() => hojeISO());
  const [agendadaFim, setAgendadaFim] = useState(() => hojeISO());
  const dataInicioAtiva = tipoFiltroData === "pedido" ? periodoInicio : agendadaInicio;
  const dataFimAtiva = tipoFiltroData === "pedido" ? periodoFim : agendadaFim;
  const { data: relatorio, isLoading: carregandoRelatorio, error: erroRelatorio, refetch: atualizarRelatorio } = useQuery({
    queryKey: ["orders-report-owner", senhaDonoValidada, tipoFiltroData, dataInicioAtiva, dataFimAtiva],
    queryFn: () => doFetchOrdersReport({ data: { ownerPassword: senhaDonoValidada, startDate: dataInicioAtiva, endDate: dataFimAtiva, dateField: tipoFiltroData } }),
    enabled: Boolean(telaPainelDono && senhaDonoValidada && dataInicioAtiva && dataFimAtiva && dataFimAtiva >= dataInicioAtiva),
  });

  const [telaCozinha, setTelaCozinha] = useState(false);
  const [telaBellaInteligencia, setTelaBellaInteligencia] = useState(false);
  const [temaPainel, setTemaPainel] = useState<"escuro" | "claro">("escuro");
  const [temaCarregado, setTemaCarregado] = useState(false);
  useEffect(() => {
    const salvo = window.localStorage.getItem("bella_painel_tema");
    if (salvo === "claro" || salvo === "escuro") setTemaPainel(salvo);
    setTemaCarregado(true);
  }, []);
  useEffect(() => {
    if (temaCarregado) window.localStorage.setItem("bella_painel_tema", temaPainel);
  }, [temaPainel, temaCarregado]);
  const [cozinhaAberta, setCozinhaAberta] = useState(true);
  const [colunasCozinhaAbertas, setColunasCozinhaAbertas] = useState<Record<string, boolean>>({ novo: true, em_preparo: true, pronto: true, em_entrega: true, entregue: true });
  const [somCozinhaAtivo, setSomCozinhaAtivo] = useState(false);
  const [erroSomCozinha, setErroSomCozinha] = useState("");
  // O banco é a única fonte do marco inicial. O navegador guarda somente uma
  // cópia para leitura e nunca envia uma data própria que possa alterá-lo.
  const doGetKitchenControlStart = useServerFn(getKitchenControlStart);
  const {
    data: inicioControleCozinha,
    isError: erroSincronizacaoCozinha,
    error: detalheErroSincronizacaoCozinha,
    refetch: sincronizarInicioCozinha,
  } = useQuery({
    queryKey: ["kitchen-control-start", password],
    queryFn: async () => {
      const resultado = await doGetKitchenControlStart({ data: { password, candidateStart: null } });
      if (resultado?.startedAt) window.localStorage.setItem("bella_cozinha_inicio_controle_v1", resultado.startedAt);
      return resultado.startedAt;
    },
    enabled: Boolean(password),
    refetchInterval: 10000,
  });
  const idsPedidosCozinhaRef = useRef<Set<string> | null>(null);
  const marcoMonitoramentoSomRef = useRef<string | null>(null);
  const marcoArquivamentoCozinhaRef = useRef<string | null>(null);
  const audioCozinhaRef = useRef<AudioContext | null>(null);
  const doUpdateOrderStatus = useServerFn(updateOrderStatus);
  const doUpdateOrderPayment = useServerFn(updateOrderPayment);
  const doUpdateOrderDetails = useServerFn(updateOrderDetails);
  const [pedidoEmEdicao, setPedidoEmEdicao] = useState<any>(null);
  const [edicaoModo, setEdicaoModo] = useState<"agora" | "agendado">("agendado");
  const [edicaoData, setEdicaoData] = useState(hojeISO());
  const [edicaoHora, setEdicaoHora] = useState("08:00");
  const [edicaoPagamento, setEdicaoPagamento] = useState("Pix");
  const [edicaoQuantidades, setEdicaoQuantidades] = useState<number[]>([]);
  const [edicaoItensNovos, setEdicaoItensNovos] = useState<any[]>([]);
  const [edicaoNovoProdutoId, setEdicaoNovoProdutoId] = useState("");
  const [edicaoNovoProdutoQtd, setEdicaoNovoProdutoQtd] = useState(1);
  const [edicaoNovoProdutoTamanho, setEdicaoNovoProdutoTamanho] = useState("0");
  const [edicaoNovoProdutoSabor, setEdicaoNovoProdutoSabor] = useState("");
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const doArchiveUnconfirmedOrders = useServerFn(archiveUnconfirmedOrders);
  const [abaCozinha, setAbaCozinha] = useState<"hoje" | "amanha" | "proximos">("hoje");
  const { data: pedidosCozinhaData, isLoading: carregandoCozinha, isError: erroCarregamentoCozinha, error: detalheErroCozinha, refetch: atualizarCozinha } = useQuery({
    queryKey: ["kitchen-orders", password, hojeISO()],
    queryFn: () => doFetchKitchenOrders({ data: { password, startDate: "2000-01-01", endDate: "2099-12-31" } }),
    enabled: Boolean(password),
    refetchInterval: 10000,
    refetchIntervalInBackground: true,
  });
  const { data: horariosFechados = [], refetch: atualizarHorariosFechados } = useQuery({
    queryKey: ["closed-order-slots-panel", hojeISO()],
    queryFn: () => doGetClosedOrderSlots({ data: { startDate: hojeISO() } }),
    enabled: Boolean(password),
    refetchInterval: 10000,
  });
  const todosPedidosCozinha = pedidosCozinhaData?.orders ?? [];
  const agoraCozinha = (() => {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Rio_Branco", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "";
    return { data: `${valor("year")}-${valor("month")}-${valor("day")}`, hora: `${valor("hour")}:${valor("minute")}` };
  })();
  const amanhaCozinha = deslocarDiaISO(agoraCozinha.data, 1);
  // O marco limita hoje e dias passados. Encomendas futuras sempre ficam visíveis.
  const pedidosDoNovoControle = filtrarPedidosPorControleCozinha(
    todosPedidosCozinha,
    inicioControleCozinha,
    amanhaCozinha,
    agoraCozinha.data,
  );
  const pedidosArquivoSemBaixa = pedidosDoNovoControle.filter((p: any) => String(p.status ?? "").toLowerCase() === "sem_baixa");
  const pedidosParaArquivar = pedidosDoNovoControle.filter((p: any) =>
    String(p.scheduled_date ?? "") < agoraCozinha.data &&
    !["entregue", "cancelado", "sem_baixa"].includes(String(p.status ?? "").toLowerCase()),
  );
  const pedidosFinalizadosHoje = pedidosDoNovoControle.filter((p: any) =>
    String(p.status ?? "").toLowerCase() === "entregue" && p.scheduled_date === agoraCozinha.data,
  ).sort((a: any, b: any) => String(a.scheduled_time || "").localeCompare(String(b.scheduled_time || "")));
  const pedidosCozinha = pedidosDoNovoControle.filter((p: any) => {
    const status = String(p.status ?? "novo").toLowerCase();
    return status !== "cancelado" && status !== "entregue" && status !== "sem_baixa";
  });
  const pedidosHojeCozinha = pedidosCozinha.filter((p: any) => p.scheduled_date === agoraCozinha.data);
  const pedidosAmanhaCozinha = pedidosCozinha.filter((p: any) => p.scheduled_date === amanhaCozinha);
  const pedidosProximosCozinha = pedidosCozinha.filter((p: any) => String(p.scheduled_date ?? "") > amanhaCozinha).sort((a: any, b: any) => `${a.scheduled_date}T${a.scheduled_time || "23:59"}`.localeCompare(`${b.scheduled_date}T${b.scheduled_time || "23:59"}`));
  const pedidosAbaCozinha = abaCozinha === "hoje" ? pedidosHojeCozinha : abaCozinha === "amanha" ? pedidosAmanhaCozinha : pedidosProximosCozinha;
  const pedidosFinalizadosAba = pedidosDoNovoControle.filter((p: any) => {
    if (String(p.status ?? "").toLowerCase() !== "entregue") return false;
    return abaCozinha === "hoje"
      ? p.scheduled_date === agoraCozinha.data
      : abaCozinha === "amanha"
        ? p.scheduled_date === amanhaCozinha
        : String(p.scheduled_date ?? "") > amanhaCozinha;
  }).sort((a: any, b: any) => `${a.scheduled_date || "9999-12-31"}T${a.scheduled_time || "23:59"}`.localeCompare(`${b.scheduled_date || "9999-12-31"}T${b.scheduled_time || "23:59"}`));
  function minutosAtrasoAgendado(p: any) {
    if (p.order_mode !== "agendado" || p.scheduled_date !== agoraCozinha.data || !p.scheduled_time) return 0;
    const [h = 0, m = 0] = String(p.scheduled_time).slice(0, 5).split(":").map(Number);
    const [ah = 0, am = 0] = agoraCozinha.hora.split(":").map(Number);
    return Math.max(0, (ah * 60 + am) - (h * 60 + m));
  }
  const pedidosAnterioresHoje = pedidosDoNovoControle.filter((p: any) =>
    p.scheduled_date === agoraCozinha.data &&
    minutosAtrasoAgendado(p) >= 120 &&
    !["entregue", "cancelado"].includes(String(p.status ?? "").toLowerCase()),
  );
  const pedidosFilaAba = pedidosAbaCozinha.filter((p: any) => abaCozinha !== "hoje" || minutosAtrasoAgendado(p) < 120);
  function resumoProducaoCozinha(pedidos: any[]) {
    const mapa = new Map<string, number>();
    pedidos.forEach((pedido) => (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
      const nome = [item.name, item.sizeLabel].filter(Boolean).join(" — ");
      mapa.set(nome, (mapa.get(nome) ?? 0) + Number(item.qty ?? 0));
    }));
    return [...mapa.entries()].sort((a, b) => b[1] - a[1]);
  }
  const resumoAbaCozinha = resumoProducaoCozinha(pedidosAbaCozinha);
  // Consolida somente pedidos agendados por faixa de hora, para ajudar a
  // visualizar a carga de produção/entrega sem misturar pedidos imediatos.
  const resumoQuantidadePorHora = (() => {
    const mapa = new Map<string, { pedidos: number; pacotes: number; centos: number }>();
    pedidosAbaCozinha
      .filter((pedido: any) => pedido.order_mode === "agendado" && pedido.scheduled_time)
      .forEach((pedido: any) => {
        const hora = String(pedido.scheduled_time).slice(0, 2).padStart(2, "0") + ":00";
        const chave = String(pedido.scheduled_date ?? "") + "|" + hora;
        const atual = mapa.get(chave) ?? { pedidos: 0, pacotes: 0, centos: 0 };
        atual.pedidos += 1;
        (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
          const quantidade = Math.max(0, Number(item.qty) || 0);
          atual.pacotes += quantidade;
          const tamanho = String(item.sizeLabel ?? item.size_label ?? item.size ?? item.name ?? "").toLowerCase();
          if (/meio.?cento|50\s*(unidades|unid)?/.test(tamanho)) atual.centos += quantidade * 0.5;
          else if (/cento|100\s*(unidades|unid)?/.test(tamanho)) atual.centos += quantidade;
        });
        mapa.set(chave, atual);
      });
    // Mantém horários fechados visíveis mesmo quando todos os pedidos daquele
    // horário já foram finalizados, para que o dono consiga reabri-los.
    horariosFechados.forEach((slot: any) => {
      const dataSlot = String(slot.scheduled_date ?? "");
      const pertenceAba = abaCozinha === "hoje"
        ? dataSlot === agoraCozinha.data
        : abaCozinha === "amanha"
          ? dataSlot === amanhaCozinha
          : dataSlot > amanhaCozinha;
      if (!pertenceAba) return;
      const chave = dataSlot + "|" + String(slot.scheduled_hour ?? "");
      if (!mapa.has(chave)) mapa.set(chave, { pedidos: 0, pacotes: 0, centos: 0 });
    });
    return [...mapa.entries()].sort(([chaveA], [chaveB]) => chaveA.localeCompare(chaveB));
  })();
  function prioridadeCozinha(p: any) {
    const imediato = p.order_mode !== "agendado";
    const horario = String(p.scheduled_time || "").slice(0, 5);
    const criado = p.created_at ? new Date(p.created_at).getTime() : 0;
    const minutosAberto = criado ? Math.max(0, Math.floor((Date.now() - criado) / 60000)) : 0;
    if (imediato) return { nivel: 0, texto: minutosAberto >= 15 ? "Aguardando há mais de 15 min" : "Preparar agora", urgente: minutosAberto >= 15, minutosAberto };
    const atraso = minutosAtrasoAgendado(p);
    if (atraso > 0) return { nivel: atraso >= 15 ? 0 : 1, texto: atraso >= 120 ? "Horário passou há mais de 2 horas" : atraso >= 15 ? `Atrasado há ${atraso} min` : "Horário chegou", urgente: atraso >= 15, minutosAberto };
    if (!horario) return { nivel: 2, texto: "Agendado", urgente: false, minutosAberto };
    const [h = 0, m = 0] = horario.split(":").map(Number);
    const [ah = 0, am = 0] = agoraCozinha.hora.split(":").map(Number);
    const falta = (h * 60 + m) - (ah * 60 + am);
    return { nivel: falta <= 30 ? 1 : 2, texto: falta <= 30 ? `Agendado • em ${falta} min` : `Agendado • ${horario}`, urgente: false, minutosAberto };
  }
  async function tocarAlertaSonoroCozinha() {
    const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error("Áudio não suportado");
    if (!audioCozinhaRef.current || audioCozinhaRef.current.state === "closed") {
      audioCozinhaRef.current = new AudioCtx();
    }
    const audio = audioCozinhaRef.current;
    // A permissão de áudio precisa terminar antes de agendar os bipes. Agendar
    // enquanto o contexto está suspenso fazia o botão indicar sucesso sem som.
    if (audio.state !== "running") await audio.resume();
    if (audio.state !== "running") throw new Error("O navegador manteve o áudio bloqueado");

    [0, 0.24, 0.48].forEach((atraso, indice) => {
      const oscilador = audio.createOscillator();
      const volume = audio.createGain();
      const inicio = audio.currentTime + 0.03 + atraso;
      oscilador.type = "triangle";
      oscilador.frequency.value = indice === 1 ? 1320 : 1040;
      volume.gain.setValueAtTime(0.0001, inicio);
      volume.gain.exponentialRampToValueAtTime(0.4, inicio + 0.02);
      volume.gain.setValueAtTime(0.4, inicio + 0.14);
      volume.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.21);
      oscilador.connect(volume);
      volume.connect(audio.destination);
      oscilador.onended = () => {
        oscilador.disconnect();
        volume.disconnect();
      };
      oscilador.start(inicio);
      oscilador.stop(inicio + 0.22);
    });
  }
  useEffect(() => {
    const marcoMonitoramento = inicioControleCozinha ?? (erroSincronizacaoCozinha ? "indisponivel" : null);
    if (!pedidosCozinhaData || !marcoMonitoramento) return;
    const atuais = new Set(
      pedidosCozinha
        .filter((p: any) => String(p.status ?? "novo").toLowerCase() === "novo")
        .map((p: any) => String(p.id)),
    );
    // A primeira carga e cada mudança do marco só estabelecem a referência:
    // pedidos que já existiam não disparam uma sequência de alertas antigos.
    if (idsPedidosCozinhaRef.current === null || marcoMonitoramentoSomRef.current !== marcoMonitoramento) {
      idsPedidosCozinhaRef.current = atuais;
      marcoMonitoramentoSomRef.current = marcoMonitoramento;
      return;
    }
    const chegaram = [...atuais].filter((id) => !idsPedidosCozinhaRef.current?.has(id));
    idsPedidosCozinhaRef.current = atuais;
    if (!somCozinhaAtivo || chegaram.length === 0) return;
    void tocarAlertaSonoroCozinha().catch(() => {
      setSomCozinhaAtivo(false);
      setErroSomCozinha("O navegador bloqueou o alerta. Toque em “Ativar alerta sonoro” para liberar o áudio novamente.");
    });
  }, [pedidosCozinhaData, somCozinhaAtivo, inicioControleCozinha, erroSincronizacaoCozinha]);

  // Na virada do dia, arquiva somente pedidos antigos pertencentes ao marco
  // de controle atual. Pedidos concluídos/cancelados nunca são alterados.
  useEffect(() => {
    if (!password || !pedidosCozinhaData || !inicioControleCozinha) return;
    const chave = `${agoraCozinha.data}:${inicioControleCozinha}`;
    if (marcoArquivamentoCozinhaRef.current === chave) return;
    const ids = pedidosParaArquivar.map((p: any) => String(p.id));
    if (!ids.length) {
      marcoArquivamentoCozinhaRef.current = chave;
      return;
    }
    marcoArquivamentoCozinhaRef.current = chave;
    void doArchiveUnconfirmedOrders({ data: { password, orderIds: ids } })
      .then(async (resultado) => {
        if (resultado.archived > 0) {
          await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
          flash(`${resultado.archived} pedido(s) arquivado(s) como “Sem baixa — destino não confirmado”.`);
        }
      })
      .catch((e) => {
        marcoArquivamentoCozinhaRef.current = null;
        flash(explicarErro(e), true);
      });
  }, [password, pedidosCozinhaData, inicioControleCozinha, agoraCozinha.data, pedidosParaArquivar.length]);

  async function ativarSomCozinha() {
    try {
      await tocarAlertaSonoroCozinha();
      setErroSomCozinha("");
      setSomCozinhaAtivo(true);
      flash("Alerta sonoro ativado para novos pedidos.");
    } catch {
      setSomCozinhaAtivo(false);
      setErroSomCozinha("Não foi possível liberar o áudio. Verifique o volume e a permissão de som do navegador.");
    }
  }
  async function testarSomCozinha() {
    try {
      await tocarAlertaSonoroCozinha();
      setErroSomCozinha("");
      flash("Teste de som reproduzido.");
    } catch {
      setErroSomCozinha("Não foi possível reproduzir o som. Verifique o volume e a permissão de som do navegador.");
    }
  }
  async function alterarPagamentoPedido(pedido: any) {
    const novoEstado = !Boolean(pedido.payment_confirmed);
    const acao = novoEstado ? "confirmar que o pagamento foi recebido" : "retirar a confirmação de pagamento";
    if (!confirm(`Deseja ${acao} do pedido #${String(pedido.id).slice(0, 8).toUpperCase()} via ${textoPagamento(pedido.payment_method)}?`)) return;
    try {
      await doUpdateOrderPayment({
        data: { password, orderId: String(pedido.id), paymentConfirmed: novoEstado },
      });
      await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
      flash(novoEstado ? "Pagamento confirmado e salvo no pedido." : "Confirmação de pagamento removida.");
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  function abrirEdicaoPedido(pedido: any) {
    setPedidoEmEdicao(pedido);
    setEdicaoModo(pedido.order_mode === "agora" ? "agora" : "agendado");
    setEdicaoData(/^\d{4}-\d{2}-\d{2}$/.test(String(pedido.scheduled_date ?? "")) ? pedido.scheduled_date : hojeISO());
    setEdicaoHora(/^([01]\d|2[0-3]):[0-5]\d$/.test(String(pedido.scheduled_time ?? "")) ? pedido.scheduled_time : "08:00");
    setEdicaoPagamento(textoPagamento(pedido.payment_method));
    setEdicaoQuantidades((Array.isArray(pedido.items) ? pedido.items : []).map((item: any) => Math.max(0, Number(item.qty) || 0)));
    setEdicaoItensNovos([]);
    setEdicaoNovoProdutoId("");
    setEdicaoNovoProdutoQtd(1);
    setEdicaoNovoProdutoTamanho("0");
    setEdicaoNovoProdutoSabor("");
  }
  async function salvarEdicaoPedido() {
    if (!pedidoEmEdicao || salvandoEdicao) return;
    if (!edicaoData || !edicaoHora) { alert("Informe a data e o horário do pedido."); return; }
    setSalvandoEdicao(true);
    try {
      await doUpdateOrderDetails({ data: {
        password,
        orderId: String(pedidoEmEdicao.id),
        orderMode: edicaoModo,
        scheduledDate: edicaoData,
        scheduledTime: edicaoHora,
        paymentMethod: edicaoPagamento as "Pix" | "Dinheiro" | "Cartão",
        itemQuantities: edicaoQuantidades,
        items: (Array.isArray(pedidoEmEdicao.items) ? pedidoEmEdicao.items : []).map((item: any, index: number) => ({ ...item, qty: edicaoQuantidades[index] ?? 0 })).filter((item: any) => item.qty > 0).concat(edicaoItensNovos),
      } });
      setPedidoEmEdicao(null);
      await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
      flash("Pedido atualizado. Produtos, quantidades, horário, pagamento e valores foram recalculados.");
    } catch (e) {
      alert(explicarErro(e));
    } finally {
      setSalvandoEdicao(false);
    }
  }

  async function mudarStatusPedido(pedido: any, status: "novo" | "em_preparo" | "pronto" | "em_entrega" | "entregue") {
    try {
      await doUpdateOrderStatus({ data: { password, orderId: String(pedido.id), status } });
      await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
      flash(status === "em_preparo" ? "Pedido enviado para preparo." : status === "pronto" ? "Preparação concluída. Pedido pronto." : status === "em_entrega" ? "Saída para entrega confirmada." : status === "entregue" ? "Entrega/retirada confirmada e pedido finalizado." : "Pedido voltou para novos.");
    } catch (e) { flash(explicarErro(e), true); }
  }
  function enviarPedidoMotoboyWhatsApp(pedido: any) {
    const identificacao = String(pedido.id).slice(0, 8).toUpperCase();
    const dataAgendada = pedido.scheduled_date
      ? pedido.scheduled_date.split("-").reverse().join("/")
      : "";
    const horario = pedido.scheduled_time || "";
    const agendamento = pedido.order_mode === "agendado" && dataAgendada
      ? `🗓️ *Agendado para:* ${dataAgendada} às ${horario || "horário não informado"}`
      : "⏱️ *Entrega:* assim que possível";
    const tipoEntrega = pedido.order_type === "entrega";
    const enderecoBase = String(pedido.address || "").trim();
    const bairro = String(pedido.neighborhood || pedido.bairro || "").trim();
    const cep = String(pedido.cep || "").trim();
    const enderecoCompleto = [enderecoBase, bairro && !enderecoBase.toLowerCase().includes(bairro.toLowerCase()) ? bairro : ""]
      .filter(Boolean).join(" — ");
    const enderecoComCep = [enderecoCompleto, cep ? `CEP: ${cep}` : ""].filter(Boolean).join(" | ");
    const localizacao = tipoEntrega && enderecoCompleto
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(enderecoCompleto + (cep ? ", " + cep : "") + ", Rio Branco - AC")}`
      : "";
    const itens = (Array.isArray(pedido.items) ? pedido.items : [])
      .map((item: any) => {
        const sabores = Array.isArray(item.flavors) ? item.flavors.join(", ") : String(item.flavors || "");
        const saborUnico = item.singleFlavor ? String(item.singleFlavor) : "";
        const escolhas = item.choices && typeof item.choices === "object"
          ? Object.entries(item.choices).map(([titulo, valor]) => `${titulo}: ${String(valor)}`).join(", ")
          : "";
        const detalhes = [sabores, saborUnico, escolhas].filter(Boolean).join(", ");
        return `• ${item.qty}x ${item.name}${item.sizeLabel ? ` — ${item.sizeLabel}` : ""}${detalhes ? ` (${detalhes})` : ""}${item.obs ? `\n   📝 Obs.: ${item.obs}` : ""}`;
      })
      .join("\n");
    const subtotal = Number(pedido.subtotal || 0);
    const frete = Number(pedido.delivery_fee || 0);
    const adicional = Number(pedido.surcharge || 0);
    const total = Number(pedido.total || 0);
    const pagamento = textoPagamento(pedido.payment_method);
    const mensagem = [
      "🚚 *ENTREGA — BELLA SALGADINHOS*",
      `🧾 *Pedido:* #${identificacao}`,
      "",
      "👤 *DADOS DO CLIENTE*",
      `• *Nome:* ${pedido.customer_name || "Não informado"}`,
      `• *Telefone:* ${pedido.customer_phone || "Não informado"}`,
      "",
      "📍 *ENDEREÇO DE ENTREGA*",
      `• ${enderecoComCep || "Endereço não informado"}`,
      localizacao ? `🗺️ *Abrir rota no Google Maps:* ${localizacao}` : "🗺️ Localização não informada no pedido.",
      tipoEntrega && pedido.distance_km != null
        ? `📏 *Distância da loja:* aproximadamente ${Number(pedido.distance_km).toLocaleString("pt-BR")} km${pedido.distance_estimated ? " (estimada)" : ""}`
        : "",
      "",
      "🗓️ *HORÁRIO*",
      agendamento,
      "",
      "🛍️ *ITENS DO PEDIDO*",
      itens || "• Itens não informados",
      "",
      "💳 *PAGAMENTO E VALORES*",
      `• *Forma de pagamento:* ${pagamento}`,
      pedido.change_for ? `• *Troco para:* ${pedido.change_for}` : "",
      `• *Subtotal:* ${money(subtotal)}`,
      tipoEntrega ? `• *Taxa de entrega:* ${money(frete)}` : "",
      adicional > 0 ? `• *Taxa adicional:* ${money(adicional)}` : "",
      `💰 *TOTAL DO PEDIDO: ${money(total)}*`,
      "",
      "🙏 Obrigado por realizar a entrega! Em caso de dúvida sobre o endereço ou cliente, entre em contato com a loja.",
    ].filter(Boolean).join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(mensagem)}`, "_blank", "noopener,noreferrer");
  }
  async function resolverPedidoArquivado(pedido: any, destino: "novo" | "em_preparo" | "entregue" | "excluir") {
    const identificacao = String(pedido.id).slice(0, 8).toUpperCase();
    const acoes = {
      novo: { pergunta: "Deseja devolver este pedido para a fila de Novos?", sucesso: "Pedido devolvido para a fila de novos." },
      em_preparo: { pergunta: "Deseja colocar este pedido diretamente em Em preparo?", sucesso: "Pedido enviado para Em preparo." },
      entregue: { pergunta: "Confirma que este pedido foi realmente entregue ou retirado?", sucesso: "Pedido registrado como entregue/retirado." },
      excluir: { pergunta: "Tem certeza que deseja EXCLUIR permanentemente este pedido? Essa ação não poderá ser desfeita.", sucesso: "Pedido excluído permanentemente." },
    } as const;
    if (!confirm(`Pedido #${identificacao}: ${acoes[destino].pergunta}`)) return;
    try {
      if (destino === "excluir") {
        await doDeleteOrderFromKitchen({ data: { password, orderId: String(pedido.id) } });
      } else {
        await doUpdateOrderStatus({ data: { password, orderId: String(pedido.id), status: destino } });
      }
      await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
      flash(acoes[destino].sucesso);
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }
  async function cancelarPedidoCozinha(pedido: any) {
    const identificacao = String(pedido.id).slice(0, 8).toUpperCase();
    if (!confirm(`Cancelar o pedido #${identificacao} de ${pedido.customer_name || "cliente"}? Ele será retirado da cozinha, mas continuará salvo no histórico do Supabase.`)) return;
    try {
      await doCancelOrderFromKitchen({ data: { password, orderId: String(pedido.id) } });
      await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
      flash("Pedido cancelado e retirado da cozinha. O registro foi preservado no histórico.");
    } catch (e) { flash(explicarErro(e), true); }
  }
  async function concluirGrupoCozinha(pedidos: any[], descricao: string) {
    if (!pedidos.length) return;
    if (!confirm(`Dar baixa em ${pedidos.length} pedido(s) de ${descricao} como concluídos? Essa ação retira os pedidos da fila.`)) return;
    const resultados = await Promise.allSettled(pedidos.map((p) =>
      doUpdateOrderStatus({ data: { password, orderId: String(p.id), status: "entregue" } })
    ));
    const concluidos = resultados.filter((r) => r.status === "fulfilled").length;
    await Promise.all([atualizarCozinha(), atualizarRelatorio()]);
    flash(`${concluidos} de ${pedidos.length} pedido(s) receberam baixa.`, concluidos !== pedidos.length);
  }
  const ordenarPorDataAgendada = (a: any, b: any) => `${a.scheduled_date || "9999-12-31"}T${a.scheduled_time || "23:59"}`.localeCompare(`${b.scheduled_date || "9999-12-31"}T${b.scheduled_time || "23:59"}`);
  const colunasCozinha = [
    { status: "novo" as const, titulo: "Novos pedidos", cor: "#d97706", pedidos: pedidosFilaAba.filter((p: any) => String(p.status ?? "novo").toLowerCase() === "novo").sort((a: any, b: any) => (abaCozinha === "proximos" ? ordenarPorDataAgendada(a, b) : prioridadeCozinha(a).nivel - prioridadeCozinha(b).nivel || String(a.scheduled_time || "").localeCompare(String(b.scheduled_time || ""))) || String(a.created_at || "").localeCompare(String(b.created_at || ""))) },
    { status: "em_preparo" as const, titulo: "Em preparo", cor: "#2563eb", pedidos: pedidosFilaAba.filter((p: any) => String(p.status).toLowerCase() === "em_preparo").sort((a: any,b: any) => (abaCozinha === "proximos" ? ordenarPorDataAgendada(a, b) : 0) || String(a.created_at || "").localeCompare(String(b.created_at || ""))) },
    { status: "pronto" as const, titulo: "Prontos / aguardando horário", cor: "#16a34a", pedidos: pedidosFilaAba.filter((p: any) => String(p.status).toLowerCase() === "pronto").sort((a: any,b: any) => (abaCozinha === "proximos" ? ordenarPorDataAgendada(a, b) : 0) || String(a.created_at || "").localeCompare(String(b.created_at || ""))) },
    { status: "em_entrega" as const, titulo: "Em entrega", cor: "#0d9488", pedidos: pedidosFilaAba.filter((p: any) => String(p.status).toLowerCase() === "em_entrega").sort((a: any,b: any) => String(a.dispatched_at || "").localeCompare(String(b.dispatched_at || ""))) },
    { status: "entregue" as const, titulo: "Finalizados", cor: "#15803d", pedidos: pedidosFinalizadosAba },
  ];

  const resumoUnidadesBella = (() => {
    const porSabor = new Map<string, number>();
    let unidadesIdentificadas = 0;
    let unidadesSemSaborDefinido = 0;
    let unidadesEmSortidos = 0;
    let pacotesSemTamanhoIdentificado = 0;
    let pacotesAnalisados = 0;

    function inferirUnidades(item: any): number {
      const informado = Number(item.unitsPerPackage);
      if (Number.isFinite(informado) && informado > 0) return Math.floor(informado);
      const texto = [item.sizeLabel, item.name].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/meio\s*cento|1\s*\/\s*2\s*cento|50\s*(unidades?|un|salgados?)|\b50\b/.test(texto)) return 50;
      if (/\bcento\b|100\s*(unidades?|un|salgados?)|\b100\b/.test(texto)) return 100;
      return 0;
    }

    pedidosAbaCozinha.forEach((pedido: any) => {
      (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
        const quantidade = Math.max(0, Number(item.qty) || 0);
        const unidadesPorPacote = inferirUnidades(item);
        pacotesAnalisados += quantidade;
        if (!unidadesPorPacote) {
          pacotesSemTamanhoIdentificado += quantidade;
          return;
        }
        const unidades = unidadesPorPacote * quantidade;
        unidadesIdentificadas += unidades;
        const saborUnico = String(item.singleFlavor || "").trim();
        const saboresSelecionados = [
          ...(Array.isArray(item.flavors) ? item.flavors : typeof item.flavors === "string" ? [item.flavors] : []),
        ].map((s: any) => String(s).trim()).filter(Boolean);
        if (saborUnico) {
          porSabor.set(saborUnico, (porSabor.get(saborUnico) ?? 0) + unidades);
        } else if (saboresSelecionados.length === 1 && saboresSelecionados[0]?.toLowerCase() !== "sortidos" && saboresSelecionados[0]) {
          const sabor = saboresSelecionados[0];
          porSabor.set(sabor, (porSabor.get(sabor) ?? 0) + unidades);
        } else if (saboresSelecionados.some((s) => s.toLowerCase() === "sortidos")) {
          unidadesEmSortidos += unidades;
        } else if (saboresSelecionados.length > 1) {
          unidadesEmSortidos += unidades;
        } else {
          unidadesSemSaborDefinido += unidades;
        }
      });
    });
    return {
      porSabor: [...porSabor.entries()].sort((a, b) => b[1] - a[1]),
      unidadesIdentificadas,
      unidadesSemSaborDefinido,
      unidadesEmSortidos,
      pacotesSemTamanhoIdentificado,
      pacotesAnalisados,
    };
  })();

  const resumoBellaInteligencia = (() => {
    const mapa = new Map<string, { nome: string; total: number; novos: number; preparando: number; prontos: number }>();
    pedidosAbaCozinha.forEach((pedido: any) => {
      const status = String(pedido.status ?? "novo").toLowerCase();
      (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
        const nome = [item.name || "Produto", item.sizeLabel].filter(Boolean).join(" — ");
        const atual = mapa.get(nome) ?? { nome, total: 0, novos: 0, preparando: 0, prontos: 0 };
        const quantidade = Math.max(0, Number(item.qty) || 0);
        atual.total += quantidade;
        if (status === "em_preparo") atual.preparando += quantidade;
        else if (status === "pronto" || status === "em_entrega") atual.prontos += quantidade;
        else atual.novos += quantidade;
        mapa.set(nome, atual);
      });
    });
    return [...mapa.values()].sort((a, b) => b.total - a.total);
  })();
  const pedidosPrioritariosBella = [...pedidosAbaCozinha]
    .filter((p: any) => String(p.status ?? "novo").toLowerCase() === "novo")
    .sort((a: any, b: any) => prioridadeCozinha(a).nivel - prioridadeCozinha(b).nivel ||
      prioridadeCozinha(b).minutosAberto - prioridadeCozinha(a).minutosAberto)
    .slice(0, 4);
  const totalPedidosBella = pedidosAbaCozinha.length;
  const pedidosIniciadosBella = pedidosAbaCozinha.filter((p: any) => ["em_preparo", "pronto", "em_entrega"].includes(String(p.status ?? "").toLowerCase())).length;
  const pedidosProntosBella = pedidosAbaCozinha.filter((p: any) => String(p.status ?? "").toLowerCase() === "pronto").length;
  const progressoPedidosBella = totalPedidosBella ? Math.round((pedidosIniciadosBella / totalPedidosBella) * 100) : 0;
  function montarResumoProducaoBella() {
    const periodo = abaCozinha === "hoje" ? "HOJE" : abaCozinha === "amanha" ? "AMANHÃ" : "PRÓXIMOS DIAS";
    const linhas = resumoBellaInteligencia.map((item) => `• ${item.nome}: ${item.total} pacote(s)/item(ns)`);
    const linhasSabores = resumoUnidadesBella.porSabor.map(([sabor, unidades]) => `• ${sabor}: ${unidades} unidade(s)`);
    const totalItens = resumoBellaInteligencia.reduce((soma, item) => soma + item.total, 0);
    const pedidosPorStatus = {
      novos: pedidosAbaCozinha.filter((p: any) => String(p.status ?? "novo").toLowerCase() === "novo").length,
      preparo: pedidosAbaCozinha.filter((p: any) => String(p.status ?? "").toLowerCase() === "em_preparo").length,
      prontos: pedidosAbaCozinha.filter((p: any) => ["pronto", "em_entrega"].includes(String(p.status ?? "").toLowerCase())).length,
    };
    return [
      "🧠 *BELLA INTELIGÊNCIA — RESUMO DE PRODUÇÃO*",
      `📅 *Período:* ${periodo}`,
      `📦 *Pedidos ativos:* ${totalPedidosBella}`,
      `🧾 *Itens/pacotes registrados:* ${totalItens}`,
      `🟠 *Novos:* ${pedidosPorStatus.novos}  |  🔵 *Em preparo:* ${pedidosPorStatus.preparo}  |  🟢 *Prontos:* ${pedidosPorStatus.prontos}`,
      "",
      "*PRODUÇÃO POR PRODUTO*",
      ...(linhas.length ? linhas : ["Nenhum item nos pedidos ativos deste período."]),
      "",
      `*UNIDADES IDENTIFICADAS:* ${resumoUnidadesBella.unidadesIdentificadas}`,
      "*CONTAGEM POR SABOR (somente quando o sabor é individual e identificável)*",
      ...(linhasSabores.length ? linhasSabores : ["Nenhum sabor individual identificado neste período."]),
      `• Sortidos/múltiplos sabores sem divisão individual: ${resumoUnidadesBella.unidadesEmSortidos} unidade(s)`,
      `• Sem sabor informado: ${resumoUnidadesBella.unidadesSemSaborDefinido} unidade(s)`,
      `• Pacotes sem tamanho identificável: ${resumoUnidadesBella.pacotesSemTamanhoIdentificado}`,
      "",
      "_Pedidos antigos sem quantidade de unidades salva são estimados apenas quando o tamanho aparece claramente como 50 ou 100. Não há divisão fictícia de sortidos entre sabores._",
    ].join("\\n");
  }

  async function copiarResumoProducaoBella() {
    const texto = montarResumoProducaoBella();
    try {
      await navigator.clipboard.writeText(texto);
      flash("Resumo de produção copiado. Agora é só colar no WhatsApp.");
    } catch {
      flash("Não foi possível copiar automaticamente. Verifique a permissão de área de transferência do navegador.", true);
    }
  }

  const todosPedidosRelatorio = relatorio?.orders ?? [];
  const pedidosCancelados = todosPedidosRelatorio.filter((p: any) => String(p.status ?? "").toLowerCase() === "cancelado");
  const pedidosRelatorio = todosPedidosRelatorio.filter((p: any) => String(p.status ?? "").toLowerCase() !== "cancelado");
  const pedidosRelatorioOrdenados = [...pedidosRelatorio].sort((a: any, b: any) => {
    const aAgendado = a.order_mode === "agendado" && (a.scheduled_date || a.scheduled_time);
    const bAgendado = b.order_mode === "agendado" && (b.scheduled_date || b.scheduled_time);
    // "Assim que possível" fica no início como prioridade; os agendados seguem em ordem cronológica.
    if (!aAgendado && bAgendado) return -1;
    if (aAgendado && !bAgendado) return 1;
    const chave = (p: any) => `${p.scheduled_date || "9999-12-31"}T${p.scheduled_time || "23:59"}`;
    const comparacao = chave(a).localeCompare(chave(b));
    return (ordemAgendamento === "asc" ? comparacao : -comparacao) ||
      String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });
  const faturamentoRelatorio = pedidosRelatorio.reduce((s: number, p: any) => s + Number(p.total ?? 0), 0);
  const freteRelatorio = pedidosRelatorio.reduce((s: number, p: any) => s + Number(p.delivery_fee ?? 0), 0);
  const ticketMedio = pedidosRelatorio.length ? faturamentoRelatorio / pedidosRelatorio.length : 0;
  async function cancelarPedidoRelatorio(pedido: any) {
    if (!confirm(`Marcar o pedido de ${pedido.customer_name || "cliente"} como cancelado? Ele deixará de contar nos totais e nas exportações.`)) return;
    try {
      await doCancelOrderFromReport({ data: { ownerPassword: senhaDonoValidada, orderId: String(pedido.id) } });
      flash("Pedido cancelado e retirado dos totais do relatório.");
      await atualizarRelatorio();
    } catch (e) { flash(explicarErro(e), true); }
  }
  async function fecharDiaRelatorio() {
    if (tipoFiltroData !== "pedido" || dataInicioAtiva !== dataFimAtiva || relatorio?.dailyClosure || fechandoDia) return;
    if (!confirm(`Fechar o dia ${dataInicioAtiva.split("-").reverse().join("/")} e salvar o total de salgadinhos dos pedidos marcados como entregues? Esse fechamento ficará fixo e não será recalculado se pedidos forem editados depois.`)) return;
    setFechandoDia(true);
    try {
      const resultado = await doCloseDailySales({ data: { ownerPassword: senhaDonoValidada, businessDate: dataInicioAtiva } });
      await atualizarRelatorio();
      flash(resultado.alreadyClosed ? "Este dia já estava fechado. O total salvo foi preservado." : "Fechamento diário salvo. O total de centos não mudará com futuras edições de pedidos.");
    } catch (e) { flash(explicarErro(e), true); }
    finally { setFechandoDia(false); }
  }
  const pedidosFinalizadosFechamento = pedidosRelatorio.filter((p: any) => String(p.status ?? "").toLowerCase() === "entregue");
  const resumoCentosPrevia = calcularResumoCentos(pedidosFinalizadosFechamento);
  const pagamentos = ["Pix", "Cartão", "Dinheiro"].map((forma) => ({
    forma,
    total: pedidosRelatorio.filter((p: any) => textoPagamento(p.payment_method) === forma).reduce((s: number, p: any) => s + Number(p.total ?? 0), 0),
    quantidade: pedidosRelatorio.filter((p: any) => textoPagamento(p.payment_method) === forma).length,
  }));
  const entregas = pedidosRelatorio.filter((p: any) => p.order_type === "entrega").length;
  const retiradas = pedidosRelatorio.filter((p: any) => p.order_type === "retirada").length;
  // O ranking usa os mesmos pedidos entregues e a mesma conversão em unidades
  // do fechamento diário. Meio cento equivale a 0,5 cento; combos somam suas partes.
  const rankingProdutos = (() => {
    const mapa = new Map<string, { unidades: number; pacotesNaoIdentificados: number; pacotes: number }>();
    pedidosFinalizadosFechamento.forEach((pedido: any) => (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
      const nome = String(item.name ?? "Produto");
      const quantidade = Math.max(0, Math.floor(Number(item.qty) || 0));
      if (!quantidade) return;
      const atual = mapa.get(nome) ?? { unidades: 0, pacotesNaoIdentificados: 0, pacotes: 0 };
      const unidades = unidadesPorPacoteDoItem(item);
      atual.pacotes += quantidade;
      if (unidades > 0) atual.unidades += unidades * quantidade;
      else atual.pacotesNaoIdentificados += quantidade;
      mapa.set(nome, atual);
    }));
    return [...mapa.entries()]
      .sort((a, b) => b[1].unidades - a[1].unidades || b[1].pacotes - a[1].pacotes)
      .slice(0, 5);
  })();
  const rankingSabores = (() => {
    const mapa = new Map<string, number>();
    pedidosRelatorio.forEach((pedido: any) => (Array.isArray(pedido.items) ? pedido.items : []).forEach((item: any) => {
      const sabores = [
        ...(Array.isArray(item.flavors) ? item.flavors : typeof item.flavors === "string" ? [item.flavors] : []),
        ...(item.singleFlavor ? [String(item.singleFlavor)] : []),
        ...(item.choices && typeof item.choices === "object" ? Object.values(item.choices) : []),
      ];
      sabores.filter(Boolean).forEach((sabor) => mapa.set(String(sabor), (mapa.get(String(sabor)) ?? 0) + Number(item.qty ?? 0)));
    }));
    return [...mapa.entries()].sort((a,b) => b[1]-a[1]).slice(0,5);
  })();

  function aplicarPeriodo(tipo: "hoje" | "7dias" | "mes") {
    const fim = hojeISO();
    const setInicio = tipoFiltroData === "pedido" ? setPeriodoInicio : setAgendadaInicio;
    const setFim = tipoFiltroData === "pedido" ? setPeriodoFim : setAgendadaFim;
    if (tipo === "hoje") { setInicio(fim); setFim(fim); return; }
    if (tipo === "7dias") { setInicio(deslocarDiaISO(fim, -6)); setFim(fim); return; }
    setInicio(`${fim.slice(0,7)}-01`);
    setFim(fim);
  }
  function reenviarPedidoWhatsApp(p: any) {
    const entrega = p.order_type === "entrega";
    const agendamento = p.order_mode === "agendado"
      ? `${p.scheduled_date ? new Date(`${p.scheduled_date}T12:00:00`).toLocaleDateString("pt-BR") : "Data não informada"} às ${p.scheduled_time || "a combinar"}`
      : "Assim que possível";
    const endereco = String(p.address || "").trim();
    const mapa = entrega && endereco
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([endereco, p.cep || "", "Rio Branco AC"].filter(Boolean).join(", "))}`
      : "";
    const mensagem = [
      "🚚 *PEDIDO — Bella Salgadinhos*",
      `🧾 *Pedido:* ${p.id}`,
      `👤 *Cliente:* ${p.customer_name || "Não informado"}`,
      `📱 *Telefone:* ${p.customer_phone || "Não informado"}`,
      `📅 *Agendamento:* ${agendamento}`,
      `📦 *Tipo:* ${entrega ? "Entrega" : "Retirada"}`,
      entrega ? `📍 *Endereço:* ${endereco || "Não informado"}` : "",
      entrega && p.cep ? `📮 *CEP:* ${p.cep}` : "",
      mapa ? `🗺️ *Abrir localização no Google Maps:* ${mapa}` : "",
      entrega && p.distance_km != null ? `📏 *Distância:* ~${Number(p.distance_km).toLocaleString("pt-BR")} km${p.distance_estimated ? " (estimada)" : ""}` : "",
      `🛍️ *Itens:* ${resumoItensPedido(p.items) || "Não informado"}`,
      `💳 *Pagamento:* ${textoPagamento(p.payment_method)}`,
      p.change_for ? `💵 *Troco para:* ${p.change_for}` : "",
      entrega ? `🛵 *Taxa de entrega:* ${money(Number(p.delivery_fee || 0))}` : "",
      Number(p.surcharge || 0) > 0 ? `➕ *Taxa adicional:* ${money(Number(p.surcharge))}` : "",
      `💰 *Total:* ${money(Number(p.total || 0))}`,
    ].filter(Boolean).join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(mensagem)}`, "_blank", "noopener,noreferrer");
  }
  function exportarRelatorioCSV() {
    const cabecalho = ["ID","Data/hora do registro","Cliente","Telefone","Tipo","Agendamento","Pagamento","Itens","Subtotal","Frete","Taxa adicional","Total","Status"];
    const linhas = pedidosRelatorio.map((p: any) => [
      p.id, new Date(p.created_at).toLocaleString("pt-BR", { timeZone: "America/Rio_Branco" }), p.customer_name, p.customer_phone,
      p.order_type, p.order_mode === "agendado" ? `${p.scheduled_date} ${p.scheduled_time}` : "Assim que possível",
      textoPagamento(p.payment_method), resumoItensPedido(p.items), p.subtotal, p.delivery_fee, p.surcharge, p.total, p.status,
    ]);
    const csv = [cabecalho, ...linhas].map((linha) => linha.map(csvCelula).join(";")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `bella-relatorio-${dataInicioAtiva}-a-${dataFimAtiva}.csv`;
    link.click(); URL.revokeObjectURL(url);
  }

  const [msg, setMsg] = useState<{ texto: string; erro: boolean } | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const [newCat, setNewCat] = useState("");
  const [filtroCategoriaProduto, setFiltroCategoriaProduto] = useState("todas");

  // Localizar a loja no mapa
  const [cepLoja, setCepLoja] = useState("");
  const [numeroLoja, setNumeroLoja] = useState("");
  const [localizando, setLocalizando] = useState(false);
  const [achado, setAchado] = useState("");

  useEffect(() => {
    if (data?.store) setStore({ ...data.store, whatsapp: "556892505137" });
    else if (data)
      setStore({
        id: "",
        name: "Bella Salgadinhos",
        description: "Salgadinhos e refrigerantes para a sua festa",
        logo_url: null,
        cover_url: null,
        whatsapp: "556892505137",
        hours_text: "Seg-Sáb: 8h-18h",
        address: "",
        store_lat: null,
        store_lon: null,
        surcharge_active: false,
        surcharge_amount: 2,
        surcharge_label: "Dia de chuva, feriado ou alta demanda",
        open_status: "auto",
      });
  }, [data]);

  function flash(texto: string, erro = false) {
    setMsg({ texto, erro });
    setTimeout(() => setMsg(null), erro ? 15000 : 3500);
  }

  // ----- Imagem -----
  async function pickImage(onDone: (url: string) => void) {
    const el = document.createElement("input");
    el.type = "file";
    el.accept = "image/*";
    el.onchange = async () => {
      const file = el.files?.[0];
      if (!file) return;
      flash("Preparando e enviando a imagem...");
      try {
        const img = await prepararImagem(file);
        const res = await doUpload({
          data: {
            password,
            fileName: img.fileName,
            contentType: img.contentType,
            base64: img.base64,
          },
        });
        onDone(res.url);
        flash("Imagem enviada! Clique em Salvar para guardar.");
      } catch (e) {
        flash(explicarErro(e), true);
      }
    };
    el.click();
  }

  // ----- Loja -----
  async function salvarLoja(dados: Store | null = store, mostrarMsg = true): Promise<boolean> {
    if (!dados) return false;
    try {
      await doSaveStore({
        data: {
          password,
          name: dados.name,
          description: dados.description,
          logo_url: dados.logo_url,
          cover_url: dados.cover_url,
          whatsapp: dados.whatsapp,
          hours_text: dados.hours_text,
          address: dados.address,
          store_lat: dados.store_lat,
          store_lon: dados.store_lon,
          surcharge_active: dados.surcharge_active,
          surcharge_amount: dados.surcharge_amount,
          surcharge_label: dados.surcharge_label,
          open_status: dados.open_status,
        },
      });
      if (mostrarMsg) flash("Dados da loja salvos!");
      refetch();
      return true;
    } catch (e) {
      flash(explicarErro(e), true);
      return false;
    }
  }

  async function alternarSobretaxa(ativo: boolean) {
    if (!store) return;
    const novo = { ...store, surcharge_active: ativo };
    setStore(novo);
    const ok = await salvarLoja(novo, false);
    if (ok) flash(ativo ? "Taxa adicional LIGADA" : "Taxa adicional desligada");
  }

  async function mudarAbertura(status: OpenStatus) {
    if (!store) return;
    const novo = { ...store, open_status: status };
    setStore(novo);
    const ok = await salvarLoja(novo, false);
    if (ok) flash("Status da loja atualizado");
  }

  async function localizarLoja() {
    if (limparCep(cepLoja).length !== 8) {
      flash("Digite o CEP da loja com 8 números.", true);
      return;
    }
    setLocalizando(true);
    setAchado("");
    try {
      const end = await buscarCep(cepLoja);
      const coords = await resolverCoordenadas({
        rua: end.rua,
        numero: numeroLoja,
        bairro: end.bairro,
        cidade: end.cidade,
        uf: end.uf,
        coords: end.lat !== null && end.lon !== null ? { lat: end.lat, lon: end.lon } : null,
      });
      const texto = `${end.rua}${numeroLoja ? `, ${numeroLoja}` : ""} - ${end.bairro}, ${end.cidade}/${end.uf}`;
      // Mantém exatamente a leitura legada de coordenadas; esta etapa é apenas visual.
      const pontoLegado = coords as unknown as { lat: number | null; lon: number | null } | null;
      setStore((s) =>
        s
          ? {
              ...s,
              address: texto,
              store_lat: pontoLegado?.lat ?? s.store_lat,
              store_lon: pontoLegado?.lon ?? s.store_lon,
            }
          : s,
      );
      setAchado(
        coords
          ? `Encontrado: ${texto}. Confira no mapa e clique em "Salvar loja".`
          : `Achei o endereço (${texto}), mas não o ponto no mapa. Digite a latitude e a longitude abaixo.`,
      );
    } catch (e) {
      flash(explicarErro(e), true);
    } finally {
      setLocalizando(false);
    }
  }

  // ----- Categorias -----
  async function adicionarCategoria() {
    const titulo = newCat.trim();
    if (!titulo) return;
    try {
      await doSaveCategory({
        data: { password, id: null, title: titulo, position: categories.length },
      });
      setNewCat("");
      flash("Categoria criada");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  async function moverCategoria(index: number, direction: -1 | 1) {
    const ordenadas = [...categories].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const atual = ordenadas[index];
    const vizinha = ordenadas[index + direction];
    if (!atual || !vizinha) return;
    try {
      await doSaveCategory({ data: { password, id: atual.id, title: atual.title, position: vizinha.position } });
      await doSaveCategory({ data: { password, id: vizinha.id, title: vizinha.title, position: atual.position } });
      flash("Ordem das categorias atualizada!");
      refetch();
    } catch (e) { flash(explicarErro(e), true); }
  }

  async function renomearCategoria(c: Category, titulo: string) {
    const novo = titulo.trim();
    if (!novo || novo === c.title) return;
    try {
      await doSaveCategory({ data: { password, id: c.id, title: novo, position: c.position } });
      flash("Categoria atualizada");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  async function removerCategoria(c: Category) {
    if (!confirm(`Remover a categoria "${c.title}" e seus produtos?`)) return;
    try {
      await doDeleteCategory({ data: { password, id: c.id } });
      flash("Categoria removida");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  // ----- Produtos -----
  async function salvarProduto() {
    if (!editing?.name || !editing.category_id) {
      flash("Informe o nome e a categoria.", true);
      return;
    }
    try {
      await doSaveProduct({
        data: {
          password,
          id: editing.id ?? null,
          category_id: editing.category_id,
          name: editing.name,
          description: editing.description ?? "",
          price: editing.price ?? null,
          image_url: editing.image_url ?? null,
          sizes: editing.sizes ?? [],
          flavors: editing.flavors ?? [],
          single_flavors: editing.single_flavors ?? [],
          units_base: editing.units_base ?? null,
          units_per_flavor: editing.units_per_flavor ?? 25,
          allow_assorted: editing.allow_assorted ?? false,
          choice_groups: editing.choice_groups ?? [],
          active: editing.active ?? true,
          is_promotion: editing.is_promotion ?? false,
          position: editing.position ?? 0,
        },
      });
      setEditing(null);
      flash("Produto salvo!");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  async function removerProduto(p: Product) {
    if (!confirm(`Remover "${p.name}"?`)) return;
    try {
      await doDeleteProduct({ data: { password, id: p.id } });
      flash("Produto removido");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  const categories: Category[] = data?.categories ?? [];
  const products: Product[] = data?.products ?? [];

  // Troca a posição com o vizinho dentro da mesma categoria
  async function moverProduto(categoryId: string, index: number, direction: -1 | 1) {
    const doCategoria = products
      .filter((p) => p.category_id === categoryId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    const atual = doCategoria[index];
    const vizinho = doCategoria[index + direction];
    if (!atual || !vizinho) return;

    function payload(p: Product, novaPosicao: number) {
      return {
        password,
        id: p.id,
        category_id: p.category_id ?? "",
        name: p.name,
        description: p.description ?? "",
        price: p.price ?? null,
        image_url: p.image_url ?? null,
        sizes: p.sizes ?? [],
        flavors: p.flavors ?? [],
        single_flavors: p.single_flavors ?? [],
        units_base: p.units_base ?? null,
        units_per_flavor: p.units_per_flavor ?? 25,
        allow_assorted: p.allow_assorted ?? false,
        choice_groups: p.choice_groups ?? [],
        active: p.active ?? true,
        position: novaPosicao,
      };
    }

    try {
      await doSaveProduct({ data: payload(atual, vizinho.position ?? 0) });
      await doSaveProduct({ data: payload(vizinho, atual.position ?? 0) });
      flash("Ordem atualizada!");
      refetch();
    } catch (e) {
      flash(explicarErro(e), true);
    }
  }

  async function entrarPainelDono(e: React.FormEvent) {
    e.preventDefault();
    setSenhaDonoErro("");
    setSenhaDonoCarregando(true);
    try {
      await doLoginOwnerPanel({ data: { password: senhaDono } });
      setSenhaDonoValidada(senhaDono);
      setTelaPainelDono(true);
      setSenhaDono("");
    } catch (error) {
      setSenhaDonoErro(explicarErro(error));
    } finally {
      setSenhaDonoCarregando(false);
    }
  }

  function sairPainelDono() {
    setTelaPainelDono(false);
    setSenhaDonoValidada("");
    setSenhaDono("");
    setSenhaDonoErro("");
  }

  const semPonto = store !== null && (store.store_lat === null || store.store_lon === null);

  return (
    <div className={`bella st-body admin-page ${temaPainel === "claro" ? "admin-theme-light" : "admin-theme-dark"} ${telaPainelDono ? "owner-report-mode" : ""}`}>
      <div className="app-container admin-container">
        <header className="admin-header admin-header-with-theme">
          <div>
            <p className="admin-eyebrow">Bella Salgadinhos</p>
            <h1 className="admin-title">{telaPainelDono ? "Painel do Dono" : "Painel de Gestão"}</h1>
            <p className="admin-description">
              Ajustes do dia a dia ficam no topo. O resto está nas seções abaixo (toque para abrir).
            </p>
          </div>
          <button type="button" className="admin-theme-toggle" onClick={() => setTemaPainel((atual) => atual === "escuro" ? "claro" : "escuro")} aria-label={temaPainel === "escuro" ? "Ativar tema claro" : "Ativar tema escuro"} title={temaPainel === "escuro" ? "Ativar tema claro" : "Ativar tema escuro"}>
            <span aria-hidden="true">{temaPainel === "escuro" ? "☀️" : "🌙"}</span>
            <span>{temaPainel === "escuro" ? "Modo claro" : "Modo escuro"}</span>
          </button>
        </header>

        {msg ? (
          <div className={`admin-message ${msg.erro ? "is-error" : "is-success"}`} role="status">
            {msg.texto}
          </div>
        ) : null}

        {telaBellaInteligencia ? (
          <div className="bella-intelligence" data-theme={temaPainel} role="dialog" aria-modal="true" aria-label="Bella Inteligência" style={{ position: "fixed", inset: 0, zIndex: 10000, overflowY: "auto", background: temaPainel === "escuro" ? "#171717" : "#faf7f4", backgroundColor: temaPainel === "escuro" ? "#171717" : "#faf7f4", backgroundImage: "none", color: temaPainel === "escuro" ? "#f5f5f4" : "#403229", minHeight: "100vh", padding: "clamp(14px, 3vw, 30px)" }}>
            <div style={{ maxWidth: 1240, margin: "0 auto" }}>
            <style>{`
              .bella-intelligence[data-theme="escuro"] { background: #171717 !important; color: #f5f5f4 !important; }
              .bella-intelligence[data-theme="escuro"] {
                background-color: #171717 !important;
                background-image: none !important;
                color: #f5f5f4 !important;
                min-height: 100vh !important;
                isolation: isolate;
              }
              .bella-intelligence[data-theme="escuro"]::before {
                content: "";
                position: fixed;
                inset: 0;
                z-index: -1;
                background: #171717 !important;
                pointer-events: none;
              }
              .bella-intelligence[data-theme="escuro"] h1,
              .bella-intelligence[data-theme="escuro"] h2,
              .bella-intelligence[data-theme="escuro"] h3,
              .bella-intelligence[data-theme="escuro"] b,
              .bella-intelligence[data-theme="escuro"] strong,
              .bella-intelligence[data-theme="escuro"] article > div > div,
              .bella-intelligence[data-theme="escuro"] section > div > div { color: #f5f5f4 !important; }
              .bella-intelligence[data-theme="escuro"] p,
              .bella-intelligence[data-theme="escuro"] small,
              .bella-intelligence[data-theme="escuro"] section span,
              .bella-intelligence[data-theme="escuro"] article span { color: #d6d3d1 !important; }
              .bella-intelligence[data-theme="escuro"] article,
              .bella-intelligence[data-theme="escuro"] section,
              .bella-intelligence[data-theme="escuro"] .bella-dark-card { background: #262626 !important; border-color: #404040 !important; box-shadow: 0 5px 18px #00000030 !important; }
              .bella-intelligence[data-theme="escuro"] button { border-color: #525252 !important; }
              .bella-intelligence[data-theme="escuro"] button:not([aria-label]) { color: #f5f5f4; }
              .bella-intelligence[data-theme="escuro"] [style*="background: white"],
              .bella-intelligence[data-theme="escuro"] [style*="background: \"white\""] { background: #333333 !important; }
              .bella-intelligence[data-theme="escuro"] [style*="#eee"],
              .bella-intelligence[data-theme="escuro"] [style*="#f1"],
              .bella-intelligence[data-theme="escuro"] [style*="#f3"],
              .bella-intelligence[data-theme="escuro"] [style*="#e9"],
              .bella-intelligence[data-theme="escuro"] [style*="#e5"] { border-color: #404040 !important; }
              /* Corrige também cartões e blocos internos com cores claras definidas inline. */
              .bella-intelligence[data-theme="escuro"] article,
              .bella-intelligence[data-theme="escuro"] section,
              .bella-intelligence[data-theme="escuro"] div[style*="background: white"],
              .bella-intelligence[data-theme="escuro"] div[style*="background:white"],
              .bella-intelligence[data-theme="escuro"] div[style*="background: rgb(255"],
              .bella-intelligence[data-theme="escuro"] div[style*="background: #f"],
              .bella-intelligence[data-theme="escuro"] span[style*="background: white"],
              .bella-intelligence[data-theme="escuro"] span[style*="background: rgb(255"],
              .bella-intelligence[data-theme="escuro"] button[style*="background: white"] {
                background-color: #303030 !important;
                border-color: #484848 !important;
              }
              .bella-intelligence[data-theme="escuro"] [style*="color: #403"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #493"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #665"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #786"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #8b7"] {
                color: #e5e5e5 !important;
              }
              .bella-intelligence[data-theme="escuro"] button[style*="background: white"],
              .bella-intelligence[data-theme="escuro"] button[style*="background: #f"] {
                color: #f5f5f4 !important;
              }
              /* Contraste consistente para textos e superfícies que usam estilos inline. */
              .bella-intelligence[data-theme="escuro"] [style*="color: #403"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #493"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #665"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #786"],
              .bella-intelligence[data-theme="escuro"] [style*="color: #8b7"],
              .bella-intelligence[data-theme="escuro"] [style*="color: rgb(64"],
              .bella-intelligence[data-theme="escuro"] [style*="color: rgb(73"] { color: #e5e5e5 !important; }
              .bella-intelligence[data-theme="escuro"] [style*="background: white"],
              .bella-intelligence[data-theme="escuro"] [style*="background:white"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #faf"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #f6"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #f1"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #eee"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #ecf"],
              .bella-intelligence[data-theme="escuro"] [style*="background: #e9"] {
                background: #303030 !important;
                border-color: #484848 !important;
              }
              .bella-intelligence[data-theme="escuro"] header button[style*="background: white"] {
                background: #303030 !important;
                color: #f5f5f4 !important;
              }
              .bella-intelligence[data-theme="escuro"] h1,
              .bella-intelligence[data-theme="escuro"] h2,
              .bella-intelligence[data-theme="escuro"] h3,
              .bella-intelligence[data-theme="escuro"] p,
              .bella-intelligence[data-theme="escuro"] span,
              .bella-intelligence[data-theme="escuro"] b,
              .bella-intelligence[data-theme="escuro"] strong { text-shadow: none; }
            `}</style>
              <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
                  <div style={{ width: 48, height: 48, borderRadius: 15, display: "grid", placeItems: "center", background: "linear-gradient(135deg,#bd8768,#a96f52)", color: "white", fontSize: 23, boxShadow: "0 8px 22px #bd876838" }}>✦</div>
                  <div>
                    <div style={{ fontSize: 11, letterSpacing: 2, fontWeight: 900, color: "#a96f52" }}>BELLA • CENTRAL INTELIGENTE</div>
                    <h1 style={{ fontSize: "clamp(1.45rem, 4vw, 2rem)", lineHeight: 1.1, margin: "4px 0", fontWeight: 900, color: "#403229" }}>Bella Inteligência</h1>
                    <p style={{ margin: 0, color: "#78685d", fontSize: 13 }}>Sua operação em um só lugar. Dados atualizados automaticamente.</p>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => setTemaPainel((atual) => atual === "escuro" ? "claro" : "escuro")} aria-label={temaPainel === "escuro" ? "Ativar tema claro" : "Ativar tema escuro"} title={temaPainel === "escuro" ? "Ativar tema claro" : "Ativar tema escuro"} style={{ border: "1px solid #dbe2ec", borderRadius: 12, background: temaPainel === "escuro" ? "#fff7ed" : "#292524", color: temaPainel === "escuro" ? "#9a3412" : "#fef3c7", padding: "11px 14px", fontWeight: 800, cursor: "pointer" }}>
                    {temaPainel === "escuro" ? "☀️ Modo claro" : "🌙 Modo escuro"}
                  </button>
                  <button type="button" onClick={() => setTelaBellaInteligencia(false)} style={{ border: "1px solid #dbe2ec", borderRadius: 12, background: "white", color: "#66564b", padding: "11px 16px", fontWeight: 800, cursor: "pointer" }}>← Voltar ao painel</button>
                </div>
              </header>

              <section style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
                <div>
                  <div style={{ color: "#78685d", fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>VISÃO DA PRODUÇÃO</div>
                  <div style={{ fontSize: 15, fontWeight: 800, marginTop: 4 }}>Escolha o período que deseja acompanhar</div>
                </div>
                <div style={{ display: "flex", gap: 6, padding: 5, borderRadius: 13, background: "#eee6df" }}>
                  {([["hoje", "Hoje"], ["amanha", "Amanhã"], ["proximos", "Próximos dias"]] as const).map(([valor, titulo]) =>
                    <button key={valor} type="button" onClick={() => setAbaCozinha(valor)} style={{ border: 0, borderRadius: 9, padding: "9px 13px", background: abaCozinha === valor ? "white" : "transparent", color: abaCozinha === valor ? "#403229" : "#78685d", boxShadow: abaCozinha === valor ? "0 2px 8px #40322912" : "none", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>{titulo}</button>
                  )}
                </div>
              </section>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12, marginBottom: 16 }}>
                {[
                  { label: "Pedidos no período", value: totalPedidosBella, note: "Pedidos ativos", icon: "▤", color: "#a96f52", bg: "#f7eee8" },
                  { label: "Aguardando início", value: pedidosAbaCozinha.filter((p: any) => String(p.status ?? "novo").toLowerCase() === "novo").length, note: "Precisam entrar na produção", icon: "◷", color: "#d97706", bg: "#f6f1ec" },
                  { label: "Em produção / prontos", value: pedidosIniciadosBella, note: pedidosProntosBella + " já estão prontos", icon: "✓", color: "#059669", bg: "#ecfdf5" },
                ].map((kpi) => <article key={kpi.label} style={{ background: "white", border: "1px solid #e9dfd7", borderRadius: 18, padding: 18, boxShadow: "0 5px 18px #40322908" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 12, color: "#78685d", fontWeight: 800 }}>{kpi.label}</span>
                    <span style={{ width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: 11, background: kpi.bg, color: kpi.color, fontSize: 18 }}>{kpi.icon}</span>
                  </div>
                  <div style={{ fontSize: 34, lineHeight: 1.2, fontWeight: 900, color: "#403229", marginTop: 9 }}>{kpi.value}</div>
                  <div style={{ fontSize: 11, color: "#8b7b70", marginTop: 4 }}>{kpi.note}</div>
                </article>)}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", gap: 14, alignItems: "start" }}>
                <section style={{ background: "white", border: "1px solid #e9dfd7", borderRadius: 18, padding: "clamp(15px,2.5vw,22px)", boxShadow: "0 5px 18px #40322908" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 10 }}>
                    <div><div style={{ fontSize: 11, letterSpacing: 1, color: "#a96f52", fontWeight: 900 }}>PLANEJAMENTO</div><h2 style={{ fontSize: 18, margin: "5px 0", color: "#403229" }}>Lista inteligente de produção</h2><p style={{ fontSize: 12, color: "#78685d", margin: 0 }}>Quantidades agrupadas a partir dos pedidos reais.</p></div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", justifyContent: "end" }}>
                      <span style={{ borderRadius: 20, padding: "6px 9px", background: "#f6f1ec", color: "#95634b", fontSize: 11, fontWeight: 900 }}>{resumoBellaInteligencia.length} produtos</span>
                      <button type="button" onClick={copiarResumoProducaoBella} style={{ border: "1px solid #e7d9cf", borderRadius: 9, background: "#f6f1ec", color: "#95634b", padding: "7px 10px", fontSize: 11, fontWeight: 900, cursor: "pointer" }}>Copiar resumo ↗</button>
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto auto", gap: 8, padding: "13px 0 8px", borderBottom: "1px solid #eee7e1", color: "#8b7b70", fontSize: 10, fontWeight: 900, textTransform: "uppercase" }}>
                    <span>Produto / tamanho</span><span style={{ textAlign: "right" }}>Total</span><span style={{ textAlign: "right" }}>Novos</span><span style={{ textAlign: "right" }}>Em andamento</span>
                  </div>
                  {resumoBellaInteligencia.length ? resumoBellaInteligencia.map((item) => <div key={item.nome} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto auto", gap: 8, alignItems: "center", padding: "13px 0", borderBottom: "1px solid #f3ece6" }}>
                    <div style={{ minWidth: 0 }}><div style={{ color: "#49382e", fontWeight: 800, fontSize: 13 }}>{item.nome}</div><div style={{ height: 5, background: "#eee7e1", borderRadius: 8, marginTop: 7, overflow: "hidden" }}><div style={{ width: (item.total ? Math.round(((item.preparando + item.prontos) / item.total) * 100) : 0) + "%", height: "100%", background: "#10b981", borderRadius: 8 }} /></div></div>
                    <b style={{ fontSize: 14, color: "#403229", textAlign: "right" }}>{item.total}</b>
                    <span style={{ fontSize: 13, color: "#d97706", textAlign: "right" }}>{item.novos}</span>
                    <span style={{ fontSize: 13, color: "#059669", textAlign: "right" }}>{item.preparando + item.prontos}</span>
                  </div>) : <div style={{ textAlign: "center", padding: 30, color: "#8b7b70", fontSize: 13 }}>Nenhum pedido ativo neste período.</div>}
                  <div style={{ marginTop: 16, padding: 14, borderRadius: 13, background: "#faf7f4", border: "1px solid #eee6df" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <div><div style={{ color: "#78685d", fontSize: 10, fontWeight: 900, letterSpacing: 1 }}>UNIDADES DE SALGADINHOS IDENTIFICADAS</div><div style={{ color: "#403229", fontSize: 27, fontWeight: 900, marginTop: 3 }}>{resumoUnidadesBella.unidadesIdentificadas.toLocaleString("pt-BR")} <span style={{ fontSize: 12, color: "#78685d" }}>unidades</span></div></div>
                      <span style={{ fontSize: 11, color: "#78685d" }}>{resumoUnidadesBella.pacotesSemTamanhoIdentificado} pacote(s) sem tamanho identificado</span>
                    </div>
                    <div style={{ marginTop: 13, fontSize: 12, fontWeight: 900, color: "#66564b" }}>Contagem por sabor identificável</div>
                    {resumoUnidadesBella.porSabor.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 7, marginTop: 8 }}>
                      {resumoUnidadesBella.porSabor.map(([sabor, unidades]) => <div key={sabor} style={{ background: "white", border: "1px solid #e9dfd7", borderRadius: 9, padding: "9px 10px", display: "flex", justifyContent: "space-between", gap: 8 }}><span style={{ color: "#66564b", fontSize: 11 }}>{sabor}</span><b style={{ color: "#403229", fontSize: 12 }}>{unidades.toLocaleString("pt-BR")}</b></div>)}
                    </div> : <p style={{ color: "#8b7b70", fontSize: 11, margin: "7px 0 0" }}>Nenhum sabor individual foi identificado neste período.</p>}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, fontSize: 10, color: "#78685d" }}>
                      <span>Sortidos/múltiplos sabores sem divisão: <b>{resumoUnidadesBella.unidadesEmSortidos}</b></span>
                      <span>•</span><span>Sem sabor informado: <b>{resumoUnidadesBella.unidadesSemSaborDefinido}</b></span>
                    </div>
                    <p style={{ color: "#8b7b70", fontSize: 10, margin: "10px 0 0" }}>A divisão por sabor só é exibida quando o pedido informa um sabor único. Sortidos não são distribuídos igualmente por estimativa.</p>
                  </div>
                </section>

                <div style={{ display: "grid", gap: 14 }}>
                  <section style={{ background: "linear-gradient(145deg,#403229,#49382e)", borderRadius: 18, padding: 20, color: "white", boxShadow: "0 8px 24px #40322920" }}>
                    <div style={{ color: "#fdba74", fontSize: 11, letterSpacing: 1, fontWeight: 900 }}>RITMO DA OPERAÇÃO</div>
                    <h2 style={{ fontSize: 18, margin: "7px 0 3px", color: "white" }}>Pedidos iniciados</h2>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 6, margin: "13px 0 8px" }}><strong style={{ fontSize: 40, lineHeight: 1 }}>{progressoPedidosBella}%</strong><span style={{ color: "#cbd5e1", fontSize: 12 }}>do total ativo</span></div>
                    <div style={{ height: 9, background: "#ffffff25", borderRadius: 9, overflow: "hidden" }}><div style={{ width: progressoPedidosBella + "%", height: "100%", background: "linear-gradient(90deg,#fb923c,#fbbf24)", borderRadius: 9, transition: "width .3s" }} /></div>
                    <p style={{ color: "#cbd5e1", fontSize: 11, margin: "10px 0 0" }}>Percentual de pedidos que já saíram da fila de novos. Não representa contagem física de salgados preparados.</p>
                  </section>

                  <section style={{ background: "white", border: "1px solid #e9dfd7", borderRadius: 18, padding: 18, boxShadow: "0 5px 18px #40322908" }}>
                    <div style={{ color: "#a96f52", fontSize: 11, letterSpacing: 1, fontWeight: 900 }}>ATENÇÃO DA COZINHA</div>
                    <h2 style={{ fontSize: 17, margin: "5px 0 12px", color: "#403229" }}>Próximos da prioridade</h2>
                    {pedidosPrioritariosBella.length ? pedidosPrioritariosBella.map((p: any) => {
                      const prioridade = prioridadeCozinha(p);
                      return <div key={p.id} style={{ padding: "10px 0", borderTop: "1px solid #eee7e1" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ color: "#49382e", fontSize: 12 }}>{p.customer_name || "Cliente"} • #{String(p.id).slice(0,6).toUpperCase()}</b><span style={{ color: prioridade.urgente ? "#dc2626" : "#d97706", fontSize: 10, fontWeight: 900 }}>{prioridade.urgente ? "URGENTE" : "NA FILA"}</span></div>
                        <div style={{ color: "#78685d", fontSize: 11, marginTop: 4 }}>{prioridade.texto} {p.scheduled_time ? "• " + p.scheduled_time : ""}</div>
                      </div>;
                    }) : <p style={{ color: "#8b7b70", fontSize: 12, margin: 0 }}>Nenhum pedido novo aguardando início.</p>}
                    <button type="button" onClick={() => { setTelaBellaInteligencia(false); setCozinhaAberta(true); }} style={{ width: "100%", marginTop: 12, border: 0, borderRadius: 11, background: "#f1e9e3", color: "#95634b", padding: 11, fontWeight: 900, cursor: "pointer" }}>Abrir painel da cozinha →</button>
                  </section>
                </div>
              </div>
              <p style={{ color: "#8b7b70", fontSize: 11, textAlign: "center", margin: "18px 0 4px" }}>Sincronizado com os pedidos do Bella • atualização automática a cada 10 segundos</p>
            </div>
          </div>
        ) : null}

        <div style={{ marginBottom: 16, borderRadius: 18, padding: "18px 20px", background: "linear-gradient(110deg,#f6f1ec,#fff 68%)", border: "1px solid #e7d9cf", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 13, display: "grid", placeItems: "center", background: "#bd8768", color: "white", fontSize: 20 }}>✦</div>
            <div><div style={{ fontSize: 11, color: "#95634b", letterSpacing: 1.4, fontWeight: 900 }}>NOVA CENTRAL</div><div style={{ fontSize: 17, fontWeight: 900, color: "#172033" }}>Bella Inteligência</div><div style={{ fontSize: 12, color: "#64748b" }}>Produção, prioridades e visão geral em tempo real.</div></div>
          </div>
          <button type="button" onClick={() => setTelaBellaInteligencia(true)} style={{ ...btn, background: "#a96f52", borderColor: "#a96f52", padding: "12px 18px" }}>Abrir Bella Inteligência ↗</button>
        </div>

        {/* ---------- Ajustes rápidos ---------- */}
        {store ? (
          <div style={card} className="admin-quick-card">
            <h2 className="admin-section-heading">⚡ Ajustes rápidos</h2>

            <p style={{ ...subtitulo, marginTop: 0 }}>Loja</p>
            <p style={dica}>
              O cardápio mostra agora:{" "}
              <b>{lojaEstaAberta(store.open_status, new Date(), store.hours_text) ? "ABERTA" : "FECHADA"}</b>
              {store.open_status === "auto" ? " (seguindo o horário)" : " (forçado por você)"}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(
                [
                  ["auto", "Automático"],
                  ["open", "Forçar aberta"],
                  ["closed", "Forçar fechada"],
                ] as [OpenStatus, string][]
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  style={store.open_status === v ? btn : btnGhost}
                  onClick={() => void mudarAbertura(v)}
                >
                  {label}
                </button>
              ))}
            </div>

            <p style={subtitulo}>Taxa adicional (chuva, feriado, alta demanda)</p>
            <label
              style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10, cursor: "pointer" }}
            >
              <input
                type="checkbox"
                checked={store.surcharge_active}
                onChange={(e) => void alternarSobretaxa(e.target.checked)}
                className="admin-checkbox"
              />
              <b className={store.surcharge_active ? "admin-accent-text" : ""}>
                {store.surcharge_active ? "LIGADA — somando na entrega" : "Desligada"}
              </b>
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                key={`amt-${store.surcharge_amount}`}
                style={{ ...input, flex: 1 }}
                inputMode="decimal"
                placeholder="Valor (R$)"
                defaultValue={String(store.surcharge_amount).replace(".", ",")}
                onBlur={(e) => {
                  const n = parseFloat(e.target.value.replace(",", "."));
                  setStore({ ...store, surcharge_amount: Number.isFinite(n) && n >= 0 ? n : 0 });
                }}
              />
              <input
                style={{ ...input, flex: 3 }}
                placeholder="Texto mostrado ao cliente"
                value={store.surcharge_label}
                onChange={(e) => setStore({ ...store, surcharge_label: e.target.value })}
              />
            </div>
            <button style={btnGhost} onClick={() => void salvarLoja()}>
              Salvar valor e texto
            </button>
          </div>
        ) : null}


        {/* ---------- Painel da cozinha ---------- */}
        <section style={telaCozinha ? { ...secao, position: "fixed", inset: 0, zIndex: 9999, overflowY: "auto", borderRadius: 0, padding: 16, margin: 0, background: "var(--bs-card)" } : secao}>
          <button type="button" onClick={() => setCozinhaAberta((v) => !v)} aria-expanded={cozinhaAberta}
            style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "16px 20px", border: 0, background: "transparent", color: "var(--bs-ink)", cursor: "pointer", textAlign: "left" }}>
            <span>
              <span className="admin-eyebrow" style={{ display: "block", marginBottom: 5 }}>OPERAÇÃO DA LOJA</span>
              <strong className="admin-section-heading" style={{ padding: 0 }}>👩‍🍳 Painel da cozinha</strong>
              <span style={{ display: "block", ...dica, marginTop: 6, marginBottom: 0 }}>Fila organizada por horário • atualização automática a cada 10 segundos</span>
            </span>
            <span aria-hidden="true" style={{ color: "var(--bs-brand)", fontSize: "1.5rem", flexShrink: 0 }}>{cozinhaAberta ? "⌃" : "⌄"}</span>
          </button>
          {cozinhaAberta ? <div style={{ padding: telaCozinha ? "0 4px 8px" : "0 16px 16px" }}>
            {erroSincronizacaoCozinha ? <div role="alert" style={{ border: "1px solid var(--bs-line)", background: "var(--bs-surface-soft)", borderRadius: 10, padding: 12, marginBottom: 12, fontSize: "0.85rem" }}>
              <b>A fila de hoje está aguardando a sincronização entre os aparelhos.</b>
              <div style={{ marginTop: 4 }}>As encomendas futuras continuam visíveis. Nenhum horário local foi criado.</div>
              <div style={{ marginTop: 4, color: "var(--bs-muted)" }}>{detalheErroSincronizacaoCozinha instanceof Error ? detalheErroSincronizacaoCozinha.message : "Verifique a conexão e tente novamente."}</div>
              <button type="button" style={{ ...btnGhost, marginTop: 8 }} onClick={() => void sincronizarInicioCozinha()}>Sincronizar novamente</button>
            </div> : null}
            {erroCarregamentoCozinha ? <div role="alert" style={{ border: "1px solid #dc2626", background: "#fef2f2", color: "#991b1b", borderRadius: 10, padding: 12, marginBottom: 12, fontSize: "0.85rem" }}>
              <b>Não foi possível carregar os pedidos da cozinha.</b>
              <div style={{ marginTop: 4 }}>{detalheErroCozinha instanceof Error ? detalheErroCozinha.message : "Verifique a conexão e a senha do painel e tente atualizar."}</div>
              <button type="button" style={{ ...btnGhost, marginTop: 8 }} onClick={() => void atualizarCozinha()}>Tentar novamente</button>
            </div> : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
              <button type="button" style={btnGhost} onClick={() => void atualizarCozinha()} disabled={carregandoCozinha}>↻ Atualizar</button>
              <button type="button" style={somCozinhaAtivo ? { ...btn, padding: "8px 12px" } : { ...btnGhost, padding: "8px 12px" }} onClick={() => { if (somCozinhaAtivo) { setSomCozinhaAtivo(false); setErroSomCozinha(""); } else { void ativarSomCozinha(); } }}>{somCozinhaAtivo ? "🔔 Som ativado" : "🔕 Ativar alerta sonoro"}</button>
              <button type="button" style={btnGhost} onClick={() => void testarSomCozinha()}>🔊 Testar som</button>
              <button type="button" style={btn} onClick={() => setTelaCozinha((v) => !v)}>{telaCozinha ? "Voltar ao painel" : "Tela cheia"}</button>
              <span style={{ ...dica, margin: 0 }}>O som avisa quando um pedido novo entrar.</span>
            </div>
            {erroSomCozinha ? <p role="alert" style={{ ...dica, color: "var(--bs-brand)", marginTop: -4 }}>{erroSomCozinha}</p> : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <button type="button" style={abaCozinha === "hoje" ? btn : btnGhost} onClick={() => setAbaCozinha("hoje")}>Hoje ({pedidosHojeCozinha.length})</button>
              <button type="button" style={abaCozinha === "amanha" ? btn : btnGhost} onClick={() => setAbaCozinha("amanha")}>Amanhã ({pedidosAmanhaCozinha.length})</button>
              <button type="button" style={abaCozinha === "proximos" ? btn : btnGhost} onClick={() => setAbaCozinha("proximos")}>Próximos dias ({pedidosProximosCozinha.length})</button>
            </div>
            <section style={{ background: "var(--bs-surface-soft)", border: "1px solid var(--bs-line)", borderRadius: 12, padding: 12, marginBottom: 12 }}>
              <b style={{ fontSize: "0.85rem" }}>📦 Resumo de produção — {abaCozinha === "hoje" ? "Hoje" : abaCozinha === "amanha" ? "Amanhã" : "Próximos dias"}</b>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: 8, marginTop: 9 }}>
                <div style={{ background: "var(--bs-card)", border: "1px solid var(--bs-line)", borderRadius: 9, padding: 10 }}>
                  <strong style={{ display: "block", fontSize: "1.25rem", color: "var(--bs-ink)" }}>{pedidosAbaCozinha.length}</strong>
                  <span style={{ fontSize: "0.7rem", color: "var(--bs-muted)" }}>Pedidos agendados</span>
                </div>
                <div style={{ background: "var(--bs-card)", border: "1px solid var(--bs-line)", borderRadius: 9, padding: 10 }}>
                  <strong style={{ display: "block", fontSize: "1.25rem", color: "var(--bs-ink)" }}>{pedidosAbaCozinha.reduce((total: number, pedido: any) => total + (Array.isArray(pedido.items) ? pedido.items.reduce((soma: number, item: any) => soma + Math.max(0, Number(item.qty) || 0), 0) : 0), 0)}</strong>
                  <span style={{ fontSize: "0.7rem", color: "var(--bs-muted)" }}>Pacotes / itens pedidos</span>
                </div>
              </div>
              <p style={{ ...dica, margin: "10px 0 6px" }}>Quantidade agrupada por produto e tamanho:</p>
              {resumoAbaCozinha.length ? <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {resumoAbaCozinha.map(([nome, qtd]) => <span key={nome} style={{ background: "var(--bs-card)", border: "1px solid var(--bs-line)", borderRadius: 8, padding: "6px 9px", fontSize: "0.76rem" }}><b>{qtd}x</b> {nome}</span>)}
              </div> : <p style={{ ...dica, margin: "7px 0 0" }}>Nenhum item programado nesta data.</p>}
              <p style={{ ...dica, margin: "9px 0 0" }}>A contagem representa os pacotes/itens cadastrados nos pedidos, não a quantidade de salgadinhos individuais.</p>
            </section>
            <section aria-label="Quantidade de pedidos por hora" style={{ background: "var(--bs-surface-soft)", border: "1px solid var(--bs-line)", borderRadius: 12, padding: 12, marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <b style={{ fontSize: "0.9rem" }}>🕒 Quantidade agendada por hora</b>
                <span style={{ color: "var(--bs-muted)", fontSize: "0.72rem" }}>{abaCozinha === "hoje" ? "Hoje" : abaCozinha === "amanha" ? "Amanhã" : "Próximos dias"}</span>
              </div>
              <p style={{ ...dica, margin: "5px 0 10px" }}>Volume de pedidos previstos em cada horário. Centos equivalentes consideram cento = 1 e meio cento = 0,5.</p>
              {resumoQuantidadePorHora.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))", gap: 8 }}>
                {resumoQuantidadePorHora.map(([chave, resumo]) => {
                  const partesChave = chave.split("|");
                  const dataAgendada = partesChave[0] ?? "";
                  const hora = partesChave[1] ?? "";
                  if (!dataAgendada || !hora) return null;
                  const fechado = horariosFechados.some((slot: any) => slot.scheduled_date === dataAgendada && slot.scheduled_hour === hora);
                  return <div key={chave} style={{ background: "var(--bs-card)", border: fechado ? "1px solid #dc6868" : "1px solid var(--bs-line)", borderRadius: 10, padding: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div><strong style={{ fontSize: "1.1rem", color: "var(--bs-ink)" }}>{hora}</strong>{abaCozinha === "proximos" ? <div style={{ color: "var(--bs-muted)", fontSize: "0.68rem", marginTop: 2 }}>{dataAgendada.split("-").reverse().join("/")}</div> : null}{fechado ? <div style={{ color: "#dc6868", fontSize: "0.68rem", fontWeight: 800, marginTop: 3 }}>HORÁRIO INDISPONÍVEL PARA NOVOS PEDIDOS</div> : null}</div>
                    <span style={{ fontSize: "0.7rem", color: "var(--bs-muted)" }}>{resumo.pedidos} {resumo.pedidos === 1 ? "pedido" : "pedidos"}</span>
                  </div>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
                    <span style={{ fontSize: "0.78rem", color: "var(--bs-ink)" }}><b>{resumo.pacotes}</b> pacotes</span>
                    <span style={{ fontSize: "0.78rem", color: "var(--bs-brand)" }}><b>{Number.isInteger(resumo.centos) ? resumo.centos : resumo.centos.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</b> centos equiv.</span>
                  </div>
                  <button type="button" style={{ ...btnGhost, width: "100%", marginTop: 10, borderColor: fechado ? "#dc6868" : "var(--bs-line)", color: fechado ? "#dc6868" : "var(--bs-ink)", fontWeight: 800 }} onClick={async () => {
                    const acaoFechar = !fechado;
                    if (acaoFechar && !window.confirm("Fechar " + hora + " do dia " + dataAgendada.split("-").reverse().join("/") + " para novos pedidos agendados? Os pedidos já registrados serão mantidos.")) return;
                    try {
                      await doSetClosedOrderSlot({ data: { password, scheduledDate: dataAgendada, scheduledHour: hora, closed: acaoFechar } });
                      await atualizarHorariosFechados();
                    } catch (erro) {
                      alert(erro instanceof Error ? erro.message : "Não foi possível alterar a disponibilidade desse horário.");
                    }
                  }}>{fechado ? "↩ Reabrir horário" : "⛔ Marcar indisponível"}</button>
                </div>;
                })}
              </div> : <p style={{ ...dica, margin: 0 }}>Não há pedidos agendados com horário definido neste período.</p>}
            </section>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 285px), 1fr))", gap: 12, alignItems: "start", paddingBottom: 8 }}>
              {colunasCozinha.map((coluna) => (
                <details key={coluna.status} open={colunasCozinhaAbertas[coluna.status]} onToggle={(e) => { const aberto = e.currentTarget.open; setColunasCozinhaAbertas((atual) => ({ ...atual, [coluna.status]: aberto })); }} style={{ minWidth: 0, background: "var(--bs-surface-soft)", border: "1px solid var(--bs-line)", borderRadius: 12, padding: 9 }}>
                  <summary style={{ display: "flex", listStyle: "none", cursor: "pointer", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "5px 3px", fontWeight: 800, color: coluna.cor }}>
                    <span>{coluna.titulo}</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span style={{ borderRadius: 20, padding: "2px 8px", background: "var(--bs-card)", color: "var(--bs-ink)", fontWeight: 800, fontSize: "0.76rem" }}>{coluna.pedidos.length}</span>
                      <span aria-hidden="true" style={{ color: "var(--bs-muted)" }}>⌄</span>
                    </span>
                  </summary>
                  <div style={{ display: "grid", gap: 8, maxHeight: telaCozinha ? "calc(100vh - 190px)" : 520, overflowY: "auto", padding: "9px 2px 2px" }}>
                    {coluna.pedidos.map((p: any) => {
                      const criado = p.created_at ? new Date(p.created_at).getTime() : 0;
                      const prioridade = prioridadeCozinha(p);
                      const minutos = criado ? Math.max(0, Math.floor((Date.now() - criado) / 60000)) : null;
                      const urgente = coluna.status === "novo" && prioridade.urgente;
                      const itens = Array.isArray(p.items) ? p.items : [];
                      return <article key={p.id} style={{ background: "var(--bs-card)", border: urgente ? "1px solid #dc2626" : "1px solid var(--bs-line)", borderLeft: urgente ? "4px solid #dc2626" : "3px solid " + coluna.cor, borderRadius: 10, padding: 10 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                          <b style={{ fontSize: "0.8rem" }}>{"#" + String(p.id).slice(0, 8).toUpperCase()}</b>
                          <span style={{ fontSize: "0.7rem", fontWeight: 800, color: urgente ? "#dc2626" : coluna.cor, textAlign: "right" }}>{urgente ? "⚠ " : ""}{coluna.status === "novo" ? prioridade.texto : (p.order_mode === "agendado" ? (p.scheduled_time || "Agendado") : "Imediato")}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "baseline", marginTop: 5 }}>
                          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                            <b style={{ fontSize: "0.86rem" }}>{p.customer_name || "Cliente"}</b>
                            <span style={{ fontSize: "0.7rem", color: "var(--bs-muted)" }}>📞 {p.customer_phone || "Telefone não informado"}</span>
                          </div>
                          {minutos !== null ? <span style={{ fontSize: "0.68rem", color: urgente ? "#dc2626" : "var(--bs-muted)", whiteSpace: "nowrap" }}>há {minutos} min</span> : null}
                        </div>
                        <p style={{ fontSize: "0.7rem", color: "var(--bs-muted)", margin: "3px 0 7px" }}>{abaCozinha === "proximos" && p.scheduled_date ? `📅 ${new Date(`${p.scheduled_date}T12:00:00`).toLocaleDateString("pt-BR")} • ` : ""}{p.order_type === "entrega" ? "🚚 Entrega" : "🛍️ Retirada"}{p.order_type === "entrega" && p.address ? " • " + p.address : ""}</p>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, margin: "0 0 7px", padding: "6px 8px", borderRadius: 7, background: "var(--bs-surface-soft)" }}>
                          <span style={{ fontSize: "0.7rem", fontWeight: 700 }}>💳 {textoPagamento(p.payment_method)} · {p.payment_confirmed ? "Pago" : "Pendente"}</span>
                          <button type="button" aria-pressed={Boolean(p.payment_confirmed)} style={{ ...btnGhost, padding: "5px 8px", fontSize: "0.68rem", borderColor: p.payment_confirmed ? "#16a34a" : "var(--bs-line)", color: p.payment_confirmed ? "#15803d" : "var(--bs-ink)", fontWeight: 800 }} onClick={() => void alterarPagamentoPedido(p)}>{p.payment_confirmed ? "✓ Pago" : "Marcar como pago"}</button>
                        </div>
                         {coluna.status === "pronto" && p.order_mode === "agendado" ? <p style={{ margin: "0 0 7px", fontSize: "0.68rem", fontWeight: 800, color: "#15803d" }}>✓ Preparação concluída • aguardando confirmação da equipe</p> : null}
                         {coluna.status === "em_entrega" && p.dispatched_at ? <p style={{ margin: "0 0 7px", fontSize: "0.68rem", fontWeight: 800, color: "#0d9488" }}>Saiu às {new Date(p.dispatched_at).toLocaleTimeString("pt-BR", { timeZone: "America/Rio_Branco", hour: "2-digit", minute: "2-digit" })}</p> : null}
                        <div style={{ display: "grid", gap: 5 }}>
                          {itens.map((item: any, idx: number) => {
                            const sabores = [...(Array.isArray(item.flavors) ? item.flavors : typeof item.flavors === "string" ? [item.flavors] : []), ...(item.singleFlavor ? [String(item.singleFlavor)] : []), ...(item.choices && typeof item.choices === "object" ? Object.values(item.choices).flatMap((v: any) => Array.isArray(v) ? v : [v]) : [])].filter(Boolean).map(String);
                            return <div key={idx} style={{ borderTop: "1px solid var(--bs-line)", paddingTop: 5 }}>
                              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                                <span style={{ background: "var(--bs-surface-soft)", borderRadius: 6, padding: "2px 7px", fontWeight: 900, fontSize: "0.76rem", whiteSpace: "nowrap" }}>{item.qty}x</span>
                                <b style={{ fontSize: "0.76rem" }}>{item.name}</b>
                              </div>
                              {item.sizeLabel ? <div style={{ fontSize: "0.69rem", color: "var(--bs-muted)", margin: "3px 0 0 34px" }}>{item.sizeLabel}</div> : null}
                              {sabores.length ? <div style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "4px 0 0 34px" }}>{sabores.map((sabor, si) => <span key={si} style={{ fontSize: "0.67rem", background: "var(--bs-surface-soft)", borderRadius: 5, padding: "2px 5px" }}>{sabor}</span>)}</div> : null}
                              {item.obs ? <p style={{ margin: "3px 0 0 34px", fontSize: "0.68rem", color: "#b45309" }}>Obs.: {item.obs}</p> : null}
                            </div>;
                          })}
                          {!itens.length ? <span style={{ fontSize: "0.72rem", color: "var(--bs-muted)" }}>Itens não informados</span> : null}
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 9 }}>
                          { !["entregue", "cancelado", "sem_baixa"].includes(String(p.status ?? "")) ? <button type="button" style={{ ...btnGhost, width: "100%", borderColor: "var(--bs-brand)", fontWeight: 800 }} onClick={() => abrirEdicaoPedido(p)}>✏️ Editar pedido</button> : null}
                          <button type="button" style={{ ...btnGhost, width: "100%", borderColor: "var(--bs-brand)", fontWeight: 800 }} onClick={() => imprimirNotaPedido(p)}>🖨️ Imprimir nota</button>
                          {coluna.status === "novo" ? <button type="button" style={{ ...btn, flex: 1, padding: "7px 8px", fontSize: "0.72rem" }} onClick={() => void mudarStatusPedido(p, "em_preparo")}>Iniciar preparo</button> : null}
                          {coluna.status === "em_preparo" ? <><button type="button" style={{ ...btnGhost, flex: 1, padding: "7px 8px", fontSize: "0.7rem" }} onClick={() => void mudarStatusPedido(p, "novo")}>← Voltar para novos</button><button type="button" style={{ ...btn, flex: 1, padding: "7px 8px", fontSize: "0.72rem" }} onClick={() => void mudarStatusPedido(p, "pronto")}>Marcar pronto</button></> : null}
                          {coluna.status === "pronto" ? <><button type="button" style={{ ...btnGhost, flex: 1, padding: "7px 8px", fontSize: "0.7rem" }} onClick={() => void mudarStatusPedido(p, "em_preparo")}>← Voltar para preparo</button>{p.order_type === "entrega" ? <button type="button" style={{ ...btnGhost, flex: 1, padding: "7px 8px", fontSize: "0.7rem", borderColor: "#16a34a", color: "#15803d" }} onClick={() => enviarPedidoMotoboyWhatsApp(p)}>Enviar ao motoboy pelo WhatsApp</button> : null}<button type="button" style={{ ...btn, flex: 1, padding: "7px 8px", fontSize: "0.7rem" }} onClick={() => void mudarStatusPedido(p, p.order_type === "entrega" ? "em_entrega" : "entregue")}>{p.order_type === "entrega" ? "✓ Confirmar saída para entrega" : "✓ Confirmar retirada"}</button></> : null}
                          {coluna.status === "em_entrega" ? <><button type="button" style={{ ...btnGhost, flex: 1, padding: "7px 8px", fontSize: "0.7rem" }} onClick={() => { if (confirm("O pedido ainda não saiu? Voltar para Prontos?")) void mudarStatusPedido(p, "pronto"); }}>← Ainda não saiu</button><button type="button" style={{ ...btn, flex: 1, padding: "7px 8px", fontSize: "0.7rem" }} onClick={() => { if (confirm("Confirma que o cliente recebeu o pedido?")) void mudarStatusPedido(p, "entregue"); }}>✓ Confirmar entrega</button></> : null}
                          {coluna.status === "entregue" ? <button type="button" style={{ ...btnGhost, flex: 1, padding: "7px 8px", fontSize: "0.7rem", borderColor: "#d97706", color: "#b45309" }} onClick={() => { if (confirm("Reabrir este pedido e devolvê-lo para Prontos para sair?")) void mudarStatusPedido(p, "pronto"); }}>↶ Reabrir pedido — voltar para prontos</button> : null}
                          {coluna.status !== "entregue" ? <button type="button" style={{ ...btnGhost, borderColor: "#dc2626", color: "#dc2626", padding: "7px 9px", fontSize: "0.7rem" }} onClick={() => void cancelarPedidoCozinha(p)}>✕ Cancelar</button> : <span style={{ color: "#15803d", fontWeight: 800, fontSize: "0.72rem" }}>✓ Finalizado</span>}
                        </div>
                        {pedidoEmEdicao?.id === p.id ? <div role="dialog" aria-modal="true" aria-label="Editar pedido" style={{ position: "fixed", inset: 0, zIndex: 30000, background: "rgba(0,0,0,.68)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "16px 12px", boxSizing: "border-box" }}>
                          <div style={{ width: "min(100%, 430px)", maxHeight: "calc(100dvh - 32px)", overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", flexShrink: 0, margin: "auto 0", background: "var(--bs-card)", color: "var(--bs-ink)", border: "1px solid var(--bs-line)", borderRadius: 16, padding: 18, boxShadow: "0 20px 60px rgba(0,0,0,.35)", boxSizing: "border-box" }}>
                            <h3 style={{ margin: "0 0 5px", fontSize: "1.05rem" }}>Editar pedido #{String(p.id).slice(0,8).toUpperCase()}</h3>
                            <p style={{ ...dica, marginBottom: 14 }}>Altere quantidades, inclua produtos, ajuste o agendamento e o pagamento. O sistema recalcula os valores e atualiza o relatório.</p>
                            <div style={{ maxHeight: 210, overflowY: "auto", border: "1px solid var(--bs-line)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
                              <strong style={{ display: "block", fontSize: ".8rem", marginBottom: 8 }}>Produtos do pedido</strong>
                              {(Array.isArray(p.items) ? p.items : []).map((item: any, index: number) => <div key={index} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 86px", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: index === p.items.length - 1 ? 0 : "1px solid var(--bs-line)" }}>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: ".8rem", fontWeight: 800, overflowWrap: "anywhere" }}>{item.name}</div>
                                  <div style={{ fontSize: ".7rem", color: "var(--bs-muted)" }}>{item.sizeLabel || "Item"} · {money(Number(item.unitPrice ?? item.unit_price) || 0)} cada</div>
                                </div>
                                <input aria-label={"Quantidade de " + item.name} type="number" min="0" max="999" step="1" value={edicaoQuantidades[index] ?? 0} onChange={e => setEdicaoQuantidades(prev => prev.map((q, i) => i === index ? Math.max(0, Math.min(999, Number(e.target.value) || 0)) : q))} style={{ ...input, margin: 0, padding: 8, textAlign: "center" }}/>
                              </div>)}
                              <p style={{ ...dica, margin: "8px 0 0" }}>Use 0 para remover um item. Sabores e observações dos itens existentes são preservados.</p>
                            </div>
                            <div style={{ border: "1px solid var(--bs-line)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
                              <strong style={{ display: "block", fontSize: ".8rem", marginBottom: 8 }}>＋ Adicionar produto ao pedido</strong>
                              <select value={edicaoNovoProdutoId} onChange={e => { const escolhido = (data?.products ?? []).find((item: Product) => item.id === e.target.value); setEdicaoNovoProdutoId(e.target.value); setEdicaoNovoProdutoTamanho("0"); setEdicaoNovoProdutoSabor(escolhido?.flavors?.length ? (escolhido.allow_assorted ? "Sortidos" : (escolhido.flavors[0] ?? "")) : ""); }} style={input}>
                                <option value="">Selecione um produto do cardápio</option>
                                {(data?.products ?? []).filter((produto: Product) => produto.active).map((produto: Product) => <option key={produto.id} value={produto.id}>{produto.name}</option>)}
                              </select>
                              {(() => {
                                const produto = (data?.products ?? []).find((item: Product) => item.id === edicaoNovoProdutoId);
                                if (!produto) return null;
                                const tamanhos = Array.isArray(produto.sizes) ? produto.sizes : [];
                                const indice = Math.max(0, Math.min(Math.max(0, tamanhos.length - 1), Number(edicaoNovoProdutoTamanho) || 0));
                                const tamanho = tamanhos[indice];
                                const preco = tamanho ? Number(tamanho.price) || 0 : Number(produto.price ?? 0);
                                const referencia = (tamanho?.label || produto.name).toLowerCase();
                                const unidades = Number(produto.units_base) > 0 ? Number(produto.units_base) : (/meio.?cento|50\s*(unidades|unid)?/i.test(referencia) ? 50 : /cento|100\s*(unidades|unid)?/i.test(referencia) ? 100 : 0);
                                return <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 92px", gap: 8, alignItems: "end" }}>
                                  {produto.flavors?.length ? <label style={{ gridColumn: "1 / -1", fontSize: ".72rem", fontWeight: 700 }}>Sabor
                                    <select value={edicaoNovoProdutoSabor} onChange={e => setEdicaoNovoProdutoSabor(e.target.value)} style={input}>{produto.allow_assorted ? <option value="Sortidos">Sortidos</option> : null}{produto.flavors.map((sabor: string) => <option key={sabor} value={sabor}>{sabor}</option>)}</select>
                                  </label> : null}
                                  {tamanhos.length > 0 ? <label style={{ fontSize: ".72rem", fontWeight: 700 }}>Tamanho
                                    <select value={edicaoNovoProdutoTamanho} onChange={e => setEdicaoNovoProdutoTamanho(e.target.value)} style={input}>{tamanhos.map((size: Size, index: number) => <option key={index} value={String(index)}>{size.label} — {money(Number(size.price) || 0)}</option>)}</select>
                                  </label> : <div style={{ fontSize: ".75rem", color: "var(--bs-muted)", paddingBottom: 12 }}>Preço: {money(preco)}</div>}
                                  <label style={{ fontSize: ".72rem", fontWeight: 700 }}>Quantidade
                                    <input type="number" min="1" max="999" step="1" value={edicaoNovoProdutoQtd} onChange={e => setEdicaoNovoProdutoQtd(Math.max(1, Math.min(999, Number(e.target.value) || 1)))} style={input}/>
                                  </label>
                                  <button type="button" style={{ ...btn, gridColumn: "1 / -1" }} onClick={() => {
                                    const itemNovo = {
                                      name: produto.name, qty: edicaoNovoProdutoQtd, unitPrice: preco,
                                      sizeLabel: tamanho?.label || produto.description || "",
                                      unitsPerPackage: unidades,
                                      flavors: produto.flavors?.length ? [edicaoNovoProdutoSabor || (produto.allow_assorted ? "Sortidos" : produto.flavors[0])] : [],
                                      singleFlavor: produto.single_flavors?.[0] ?? "",
                                      choices: Object.fromEntries((produto.choice_groups ?? []).map((grupo: any) => [grupo.title, grupo.options?.[0] ?? ""])),
                                      checklist: [], obs: "",
                                    };
                                    setEdicaoItensNovos(prev => [...prev, itemNovo]);
                                    setEdicaoNovoProdutoId("");
                                    setEdicaoNovoProdutoQtd(1);
                                    setEdicaoNovoProdutoTamanho("0");
                                    setEdicaoNovoProdutoSabor("");
                                  }}>＋ Incluir no pedido — {money(preco * edicaoNovoProdutoQtd)}</button>
                                </div>;
                              })()}
                              {edicaoItensNovos.length > 0 ? <div style={{ marginTop: 9, fontSize: ".72rem", color: "var(--bs-muted)" }}>
                                <b>Itens novos:</b>
                                {edicaoItensNovos.map((item: any, index: number) => <div key={index} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0" }}>
                                  <span>{item.qty}x {item.name}{item.sizeLabel ? " (" + item.sizeLabel + ")" : ""} — {money(item.unitPrice * item.qty)}</span>
                                  <button type="button" style={{ ...btnGhost, padding: "3px 7px" }} onClick={() => setEdicaoItensNovos(prev => prev.filter((_, i) => i !== index))}>Remover</button>
                                </div>)}
                              </div> : null}
                            </div>
                            <label style={{ display: "block", fontSize: ".78rem", fontWeight: 800, marginBottom: 5 }}>Tipo de pedido</label>
                            <select value={edicaoModo} onChange={e => setEdicaoModo(e.target.value as "agora" | "agendado")} style={input}>
                              <option value="agendado">Agendado</option><option value="agora">Imediato</option>
                            </select>
                            <label style={{ display: "block", fontSize: ".78rem", fontWeight: 800, marginBottom: 5 }}>Data</label>
                            <input type="date" value={edicaoData} onChange={e => setEdicaoData(e.target.value)} style={input}/>
                            <label style={{ display: "block", fontSize: ".78rem", fontWeight: 800, marginBottom: 5 }}>Horário</label>
                            <input type="time" value={edicaoHora} onChange={e => setEdicaoHora(e.target.value)} style={input}/>
                            <label style={{ display: "block", fontSize: ".78rem", fontWeight: 800, marginBottom: 5 }}>Forma de pagamento</label>
                            <select value={edicaoPagamento} onChange={e => setEdicaoPagamento(e.target.value)} style={input}>
                              <option value="Pix">Pix</option><option value="Dinheiro">Dinheiro</option><option value="Cartão">Cartão</option>
                            </select>
                            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                              <button type="button" disabled={salvandoEdicao} style={{ ...btnGhost, flex: 1 }} onClick={() => setPedidoEmEdicao(null)}>Cancelar</button>
                              <button type="button" disabled={salvandoEdicao} style={{ ...btn, flex: 1, opacity: salvandoEdicao ? .65 : 1 }} onClick={() => void salvarEdicaoPedido()}>{salvandoEdicao ? "Salvando..." : "Salvar alterações"}</button>
                            </div>
                          </div>
                        </div> : null}
                      </article>;
                    })}
                    {!coluna.pedidos.length ? <p style={{ ...dica, textAlign: "center", padding: "14px 4px", margin: 0 }}>Nenhum pedido nesta etapa.</p> : null}
                  </div>
                </details>
              ))}
            </div>
            {abaCozinha === "hoje" ? <details style={{ marginTop: 10, border: "1px solid var(--bs-line)", borderRadius: 12, padding: 10, background: "var(--bs-surface-soft)" }}>
              <summary style={{ cursor: "pointer", fontWeight: 800, color: "var(--bs-muted)" }}>Arquivados — passaram de 2 horas ({pedidosAnterioresHoje.length})</summary>
              <p style={{ ...dica, marginTop: 8 }}>Esses pedidos ficam arquivados até você decidir o destino. Escolha uma ação para cada um; nenhum será marcado como entregue automaticamente.</p>
              <div style={{ display: "grid", gap: 8 }}>{pedidosAnterioresHoje.map((p: any) => <div key={p.id} style={{ background: "var(--bs-card)", border: "1px solid var(--bs-line)", borderRadius: 9, padding: 10 }}>
                <b>#{String(p.id).slice(0,8).toUpperCase()} — {p.customer_name}</b>
                <small style={{ display: "block", color: "var(--bs-muted)", marginTop: 3 }}>📞 {p.customer_phone || "Telefone não informado"}</small>
                <small style={{ display: "block", color: "var(--bs-muted)", marginTop: 3 }}>{p.scheduled_time} • {p.order_type === "entrega" ? "Entrega" : "Retirada"} • {resumoItensPedido(p.items)}</small>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, margin: "7px 0", padding: "6px 8px", borderRadius: 7, background: "var(--bs-surface-soft)" }}>
                  <span style={{ fontSize: "0.7rem", fontWeight: 700 }}>💳 {textoPagamento(p.payment_method)} · {p.payment_confirmed ? "Pago" : "Pendente"}</span>
                  <button type="button" aria-pressed={Boolean(p.payment_confirmed)} style={{ ...btnGhost, padding: "5px 8px", fontSize: "0.68rem", borderColor: p.payment_confirmed ? "#16a34a" : "var(--bs-line)", color: p.payment_confirmed ? "#15803d" : "var(--bs-ink)", fontWeight: 800 }} onClick={() => void alterarPagamentoPedido(p)}>{p.payment_confirmed ? "✓ Pago" : "Marcar como pago"}</button>
                </div>
                <small style={{ display: "block", color: "#b45309", margin: "4px 0 8px" }}>Arquivado — destino ainda não confirmado</small>
                <button type="button" style={{ ...btnGhost, width: "100%", marginBottom: 7 }} onClick={() => imprimirNotaPedido(p)}>🖨️ Imprimir nota</button>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" style={btnGhost} onClick={() => void resolverPedidoArquivado(p, "novo")}>↩ Voltar para fila</button>
                  <button type="button" style={{ ...btnGhost, borderColor: "#d97706", color: "#b45309" }} onClick={() => void resolverPedidoArquivado(p, "em_preparo")}>Preparar agora</button>
                  <button type="button" style={{ ...btnGhost, borderColor: "#16a34a", color: "#15803d" }} onClick={() => void resolverPedidoArquivado(p, "entregue")}>✓ Marcar entregue</button>
                  <button type="button" style={{ ...btnGhost, borderColor: "#dc2626", color: "#dc2626" }} onClick={() => void resolverPedidoArquivado(p, "excluir")}>✕ Excluir pedido</button>
                </div>
              </div>)}</div>
            </details> : null}
            
            {carregandoCozinha ? <p style={{ ...dica, marginTop: 8 }}>Carregando pedidos...</p> : null}
          </div> : null}
        </section>

        {/* ---------- Relatórios & vendas ---------- */}
        {telaPainelDono && senhaDonoValidada ? <section className="admin-reports owner-report-panel" style={{ ...secao, padding: 20 }}>
          <div style={{ padding: "0 0 14px" }}>
            <p className="admin-eyebrow" style={{ marginBottom: 5 }}>VISÃO DO NEGÓCIO</p>
            <h2 className="admin-section-heading" style={{ padding: 0, cursor: "default" }}>📊 Relatórios &amp; vendas</h2>
            <p style={{ ...dica, marginTop: 8, marginBottom: 0 }}>Resumo dos pedidos registrados no cardápio no período selecionado.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <button type="button" style={btnGhost} onClick={() => aplicarPeriodo("hoje")}>Hoje</button>
            <button type="button" style={btnGhost} onClick={() => aplicarPeriodo("7dias")}>Últimos 7 dias</button>
            <button type="button" style={btnGhost} onClick={() => aplicarPeriodo("mes")}>Este mês</button>
          </div>
          <label style={{ ...dica, display: "block" }}>Filtrar relatório por
            <select value={tipoFiltroData} onChange={(e) => setTipoFiltroData(e.target.value as "pedido" | "agendada")} style={{ ...input, display: "block", marginTop: 5, maxWidth: 340 }}>
              <option value="pedido">Data em que o pedido foi realizado</option>
              <option value="agendada">Data agendada para entrega/retirada</option>
            </select>
          </label>
          <div className="admin-report-dates">
            <label style={{ ...dica, display: "block" }}>Data inicial
              <input aria-label="Data inicial do relatório" type="date" style={{ ...input, display: "block", marginTop: 5 }} value={dataInicioAtiva} max={dataFimAtiva || undefined} onChange={(e) => tipoFiltroData === "pedido" ? setPeriodoInicio(e.target.value) : setAgendadaInicio(e.target.value)} />
            </label>
            <label style={{ ...dica, display: "block" }}>Data final
              <input aria-label="Data final do relatório" type="date" style={{ ...input, display: "block", marginTop: 5 }} value={dataFimAtiva} min={dataInicioAtiva || undefined} onChange={(e) => tipoFiltroData === "pedido" ? setPeriodoFim(e.target.value) : setAgendadaFim(e.target.value)} />
            </label>
            <button type="button" style={btnGhost} onClick={() => void atualizarRelatorio()} disabled={carregandoRelatorio}>Atualizar</button>
          </div>
          {carregandoRelatorio ? <p style={dica}>Carregando os pedidos...</p> : null}
          {erroRelatorio ? <p className="admin-error">Não foi possível carregar os relatórios. Confira a conexão e tente atualizar.</p> : null}
          {relatorio ? (
            <>
              {tipoFiltroData === "pedido" && dataInicioAtiva === dataFimAtiva ? (
                <div className="admin-report-panel" style={{ marginBottom: 14, border: "1px solid var(--bs-line)" }}>
                  <h3>Fechamento diário — centos de salgadinhos</h3>
                  {relatorio.dailyClosure ? (
                    <>
                      <div className="admin-report-kpi" style={{ margin: "8px 0" }}>
                        <span>Total fechado (centos equivalentes)</span>
                        <strong>{Number(relatorio.dailyClosure.total_centos).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} centos</strong>
                      </div>
                      <div className="admin-report-line"><span>Pacotes físicos vendidos</span><b>{Number(relatorio.dailyClosure.packages_count).toLocaleString("pt-BR")}</b></div>
                      <div className="admin-report-line"><span>Unidades de salgadinhos identificadas</span><b>{Number(relatorio.dailyClosure.total_units).toLocaleString("pt-BR")}</b></div>
                      <div className="admin-report-line"><span>Centos equivalentes</span><b>{Number(relatorio.dailyClosure.total_centos).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</b></div>
                      <div className="admin-report-line"><span>Pedidos finalizados</span><b>{Number(relatorio.dailyClosure.orders_count).toLocaleString("pt-BR")}</b></div>
                      {Number(relatorio.dailyClosure.unidentified_packages) > 0 ? <p style={dica}>Atenção: {relatorio.dailyClosure.unidentified_packages} pacote(s) não tinham tamanho identificável e ficaram fora do cálculo de centos.</p> : null}
                      <p style={dica}>Fechado em {new Date(relatorio.dailyClosure.closed_at).toLocaleString("pt-BR", { timeZone: "America/Rio_Branco" })}. Este total é um registro fixo e não muda quando pedidos são editados depois.</p>
                    </>
                  ) : (
                    <>
                      <div className="admin-report-line"><span>Pacotes físicos vendidos</span><b>{resumoCentosPrevia.pacotes.toLocaleString("pt-BR")}</b></div>
                      <div className="admin-report-line"><span>Unidades de salgadinhos identificadas</span><b>{resumoCentosPrevia.totalUnidades.toLocaleString("pt-BR")}</b></div>
                      <div className="admin-report-line"><span>Centos equivalentes</span><b>{resumoCentosPrevia.totalCentos.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}</b></div>
                      <div className="admin-report-line"><span>Pacotes sem tamanho identificado</span><b>{resumoCentosPrevia.pacotesNaoIdentificados}</b></div>
                      <p style={dica}>A prévia considera somente pedidos com status entregue. Pacotes físicos incluem bebidas e meios centos; centos equivalentes consideram apenas as unidades de salgadinhos identificadas.</p>
                      <button type="button" style={btn} onClick={() => void fecharDiaRelatorio()} disabled={fechandoDia || carregandoRelatorio}>
                        {fechandoDia ? "Salvando fechamento..." : "Fechar dia e salvar total"}
                      </button>
                    </>
                  )}
                </div>
              ) : null}
              <div className="admin-report-kpis">
                {[
                  ["Faturamento registrado", money(faturamentoRelatorio)],
                  ["Pedidos registrados", String(pedidosRelatorio.length)],
                  ["Ticket médio", money(ticketMedio)],
                  ["Frete registrado", money(freteRelatorio)],
                ].map(([label, value]) => (
                  <div className="admin-report-kpi" key={label}><span>{label}</span><strong>{value}</strong></div>
                ))}
              </div>
              {relatorio.truncated ? <p style={dica}>Este período tem mais de 5.000 pedidos; a lista e os totais exibidos consideram os 5.000 mais recentes. Reduza o período para conferir todos.</p> : null}
              <details className="admin-report-details">
                <summary style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 16px", border: "1px solid var(--bs-line)", borderRadius: 12, background: "var(--bs-surface-soft)", color: "var(--bs-ink)", fontWeight: 800, cursor: "pointer", listStyle: "none" }}>
                  <span>Ver detalhes completos do relatório</span>
                  <span aria-hidden="true" style={{ color: "var(--bs-brand)", fontSize: "1.2rem" }}>⌄</span>
                </summary>
                <div style={{ paddingTop: 14 }}>
              <div className="admin-report-columns">
                <div className="admin-report-panel">
                  <h3>Vendas por pagamento</h3>
                  {pagamentos.map((p) => <div className="admin-report-line" key={p.forma}><span>{p.forma} <small>({p.quantidade})</small></span><b>{money(p.total)}</b></div>)}
                </div>
                <div className="admin-report-panel">
                  <h3>Entrega x retirada</h3>
                  <div className="admin-report-line"><span>Entrega</span><b>{entregas} ({pedidosRelatorio.length ? Math.round(entregas/pedidosRelatorio.length*100) : 0}%)</b></div>
                  <div className="admin-report-line"><span>Retirada</span><b>{retiradas} ({pedidosRelatorio.length ? Math.round(retiradas/pedidosRelatorio.length*100) : 0}%)</b></div>
                </div>
                <div className="admin-report-panel">
                  <h3>Produtos mais vendidos</h3>
                  <p style={{ ...dica, marginTop: -4 }}>Contagem baseada somente em pedidos com status entregue.</p>
                  {rankingProdutos.length ? rankingProdutos.map(([nome, resumo]) => <div className="admin-report-line" key={nome}><span>{nome}</span><b>{resumo.unidades > 0 ? `${(resumo.unidades / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} cento(s)` : ""}{resumo.pacotesNaoIdentificados > 0 ? `${resumo.unidades > 0 ? " + " : ""}${resumo.pacotesNaoIdentificados} pacote(s) sem tamanho` : ""}</b></div>) : <p style={dica}>Sem itens entregues no período.</p>}
                </div>
                <div className="admin-report-panel">
                  <h3>Sabores mais escolhidos</h3>
                  {rankingSabores.length ? rankingSabores.map(([nome, qtd]) => <div className="admin-report-line" key={nome}><span>{nome}</span><b>{qtd}</b></div>) : <p style={dica}>Não há sabores detalhados nesses pedidos.</p>}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }} className="admin-report-actions">
                <button type="button" style={btn} onClick={exportarRelatorioCSV}>Exportar planilha CSV</button>
                <button type="button" style={btnGhost} onClick={() => window.print()}>Imprimir fechamento</button>
              </div>
              <h3 className="admin-report-list-title">Pedidos válidos — {tipoFiltroData === "pedido" ? "data do pedido" : "data agendada"} ({pedidosRelatorio.length})</h3>
              <div className="admin-report-table-wrap">
                <table className="admin-report-table">
                  <thead><tr><th>Data do pedido</th><th>Cliente / endereço</th><th><button type="button" onClick={() => setOrdemAgendamento((atual) => atual === "asc" ? "desc" : "asc")} aria-label="Alternar ordem dos agendamentos" title="Alternar ordem dos horários" style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: 800, cursor: "pointer", padding: 0, whiteSpace: "nowrap" }}>Agendamento {ordemAgendamento === "asc" ? "↑" : "↓"}</button></th><th>Itens</th><th>Pagamento</th><th>Tipo</th><th>Total</th><th>Ações</th></tr></thead>
                  <tbody>
                    {pedidosRelatorioOrdenados.map((p: any) => (
                      <tr key={p.id}>
                        <td>{new Date(p.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Rio_Branco" })}</td>
                        <td><b>{p.customer_name}</b><small>{p.customer_phone}</small>{p.order_type === "entrega" ? <small>{p.address || "Endereço não informado"}{p.cep ? ` — CEP ${p.cep}` : ""}</small> : null}</td>
                        <td>{p.order_mode === "agendado" ? <b>{p.scheduled_date ? new Date(`${p.scheduled_date}T12:00:00`).toLocaleDateString("pt-BR") : "Data não informada"}<small>{p.scheduled_time || "Horário não informado"}</small></b> : "Assim que possível"}</td>
                        <td>{resumoItensPedido(p.items)}</td>
                        <td>{textoPagamento(p.payment_method)}<small>{p.payment_confirmed ? "✓ Pago confirmado" : "Pendente"}</small></td>
                        <td>{p.order_type === "entrega" ? "Entrega" : "Retirada"}</td>
                        <td><b>{money(Number(p.total ?? 0))}</b></td>
                        <td><div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 112 }}><button type="button" style={btnGhost} onClick={() => reenviarPedidoWhatsApp(p)}>Reenviar WhatsApp</button><button type="button" style={btnGhost} onClick={() => void cancelarPedidoRelatorio(p)}>Cancelar</button></div></td>
                      </tr>
                    ))}
                    {!pedidosRelatorio.length ? <tr><td colSpan={8}>Nenhum pedido ativo neste período.</td></tr> : null}
                  </tbody>
                </table>
              </div>
              <p style={{ ...dica, marginTop: 12, marginBottom: 0 }}>Atenção: o sistema registra o pedido antes de abrir o WhatsApp. Marque como cancelado quando o cliente desistir; esses pedidos ficam fora dos indicadores e da exportação. Valores não significam pagamento confirmado. {pedidosCancelados.length ? `${pedidosCancelados.length} pedido(s) cancelado(s) neste período.` : ""}</p>
                </div>
              </details>
            </>
          ) : null}
        </section> : null}

        {/* ---------- Dados da loja ---------- */}
        {store ? (
          <details style={secao}>
            <summary style={secaoTitulo}>🏪 Dados da loja</summary>
            <div style={secaoCorpo}>
              <p style={dica}>Nome</p>
              <input
                style={input}
                value={store.name}
                onChange={(e) => setStore({ ...store, name: e.target.value })}
              />
              <p style={dica}>Descrição</p>
              <input
                style={input}
                value={store.description}
                onChange={(e) => setStore({ ...store, description: e.target.value })}
              />
              <p style={dica}>WhatsApp com DDI e DDD, só números (ex: 5511999999999)</p>
              <input
                style={input}
                inputMode="numeric"
                value={store.whatsapp}
                onChange={(e) => setStore({ ...store, whatsapp: e.target.value })}
              />
              <p style={dica}>Horário exibido no cardápio</p>
              <input
                style={input}
                value={store.hours_text}
                onChange={(e) => setStore({ ...store, hours_text: e.target.value })}
              />
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
                {store.logo_url ? (
                  <img src={store.logo_url} alt="logo" style={{ width: 48, height: 48, borderRadius: 24 }} />
                ) : null}
                <button style={btnGhost} onClick={() => void pickImage((url) => setStore({ ...store, logo_url: url }))}>
                  Trocar logo
                </button>
                {store.cover_url ? (
                  <img src={store.cover_url} alt="capa" style={{ width: 64, height: 40, borderRadius: 6 }} />
                ) : null}
                <button style={btnGhost} onClick={() => void pickImage((url) => setStore({ ...store, cover_url: url }))}>
                  Trocar capa
                </button>
              </div>
              <button style={btn} onClick={() => void salvarLoja()}>
                Salvar loja
              </button>
            </div>
          </details>
        ) : null}

        {/* ---------- Entrega ---------- */}
        {store ? (
          <details style={secao} open={semPonto}>
            <summary style={secaoTitulo}>
              📍 Entrega: endereço da loja {semPonto ? "⚠️ falta localizar" : "✅"}
            </summary>
            <div style={secaoCorpo}>
              {semPonto ? (
                <div
                  style={{
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#991b1b",
                    borderRadius: 8,
                    padding: 10,
                    fontSize: "0.8rem",
                    marginBottom: 10,
                  }}
                >
                  A loja ainda não foi localizada no mapa. Sem isso o site não calcula a taxa de entrega
                  pelo CEP do cliente.
                </div>
              ) : null}
              <p style={dica}>1) Digite o CEP e o número da loja e toque em localizar</p>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  style={{ ...input, flex: 2 }}
                  inputMode="numeric"
                  maxLength={9}
                  placeholder="CEP da loja"
                  value={cepLoja}
                  onChange={(e) => setCepLoja(e.target.value)}
                />
                <input
                  style={{ ...input, flex: 1 }}
                  placeholder="Número"
                  value={numeroLoja}
                  onChange={(e) => setNumeroLoja(e.target.value)}
                />
              </div>
              <button style={btnGhost} onClick={() => void localizarLoja()} disabled={localizando}>
                {localizando ? "Procurando..." : "Localizar loja no mapa"}
              </button>
              {achado ? <p style={{ ...dica, marginTop: 8, color: "#374151" }}>{achado}</p> : null}

              <p style={{ ...dica, marginTop: 10 }}>2) Confira (ou corrija) o endereço e o ponto no mapa</p>
              <input
                style={input}
                value={store.address}
                onChange={(e) => setStore({ ...store, address: e.target.value })}
                placeholder="Endereço da loja (texto)"
              />
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  key={`lat-${store.store_lat ?? "x"}`}
                  style={input}
                  inputMode="decimal"
                  placeholder="Latitude (ex: -22.9525)"
                  defaultValue={store.store_lat ?? ""}
                  onBlur={(e) => {
                    const v = e.target.value.trim().replace(",", ".");
                    const n = v === "" ? null : parseFloat(v);
                    setStore({ ...store, store_lat: n !== null && Number.isFinite(n) ? n : null });
                  }}
                />
                <input
                  key={`lon-${store.store_lon ?? "x"}`}
                  style={input}
                  inputMode="decimal"
                  placeholder="Longitude (ex: -46.5419)"
                  defaultValue={store.store_lon ?? ""}
                  onBlur={(e) => {
                    const v = e.target.value.trim().replace(",", ".");
                    const n = v === "" ? null : parseFloat(v);
                    setStore({ ...store, store_lon: n !== null && Number.isFinite(n) ? n : null });
                  }}
                />
              </div>
              {store.store_lat !== null && store.store_lon !== null ? (
                <p style={dica}>
                  <a
                    href={`https://www.google.com/maps?q=${store.store_lat},${store.store_lon}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "#2563eb", textDecoration: "underline" }}
                  >
                    Ver esse ponto no Google Maps
                  </a>{" "}
                  — se não for a sua loja, clique com o botão direito no local certo no Google Maps,
                  copie a latitude/longitude e cole acima.
                </p>
              ) : null}

              <p style={{ ...dica, marginTop: 10 }}>3) Salve</p>
              <button style={btn} onClick={() => void salvarLoja()}>
                Salvar loja
              </button>
            </div>
          </details>
        ) : null}

        {/* ---------- Categorias ---------- */}
        <details style={secao}>
          <summary style={secaoTitulo}>🗂️ Categorias ({categories.length})</summary>
          <div style={secaoCorpo}>
            {[...categories].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((c, index, arr) => (
              <div key={c.id} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <button type="button" style={{ ...btnGhost, padding: "3px 9px", lineHeight: 1 }} disabled={index === 0} onClick={() => void moverCategoria(index, -1)} title="Mover categoria para cima">▲</button>
                  <button type="button" style={{ ...btnGhost, padding: "3px 9px", lineHeight: 1 }} disabled={index === arr.length - 1} onClick={() => void moverCategoria(index, 1)} title="Mover categoria para baixo">▼</button>
                </div>
                <input style={{ ...input, marginBottom: 0 }} defaultValue={c.title} onBlur={(e) => void renomearCategoria(c, e.target.value)} />
                <button style={btnGhost} onClick={() => void removerCategoria(c)}>Remover</button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <input
                style={{ ...input, marginBottom: 0 }}
                placeholder="Nova categoria"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
              />
              <button style={btn} onClick={() => void adicionarCategoria()}>
                Adicionar
              </button>
            </div>
          </div>
        </details>

        {/* ---------- Produtos ---------- */}
        <section style={{ ...secao, overflow: "hidden" }}>
          <div style={{ ...secaoTitulo, cursor: "default" }}>🍽️ Produtos <span style={{ color: "#6b7280", fontWeight: 500 }}>({products.length})</span></div>
          <div style={secaoCorpo}>
            <p style={{ ...dica, marginTop: 0 }}>Escolha uma categoria para ver e editar somente os produtos dela.</p>
            <div role="tablist" aria-label="Filtrar produtos por categoria" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 10, marginBottom: 12 }}>
              <button
                type="button"
                role="tab"
                aria-selected={filtroCategoriaProduto === "todas"}
                onClick={() => setFiltroCategoriaProduto("todas")}
                style={{ ...(filtroCategoriaProduto === "todas" ? btn : btnGhost), whiteSpace: "nowrap", minHeight: 40 }}
              >
                Todos ({products.length})
              </button>
              {categories.map((c) => {
                const quantidade = products.filter((p) => p.category_id === c.id).length;
                const ativa = filtroCategoriaProduto === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={ativa}
                    onClick={() => setFiltroCategoriaProduto(c.id)}
                    style={{ ...(ativa ? btn : btnGhost), whiteSpace: "nowrap", minHeight: 40 }}
                  >
                    {c.title} ({quantidade})
                  </button>
                );
              })}
            </div>
            <button
              style={{ ...btn, marginBottom: 12 }}
              onClick={() =>
                setEditing({
                  category_id: categories[0]?.id ?? "",
                  name: "",
                  description: "",
                  price: 0,
                  sizes: [],
                  flavors: [],
                  single_flavors: [],
                  active: true,
                  position: products.length,
                })
              }
            >
              + Novo produto
            </button>
            {(filtroCategoriaProduto === "todas" ? categories : categories.filter((c) => c.id === filtroCategoriaProduto)).map((c) => (
              <div key={c.id} style={{ marginBottom: 18 }}>
                {filtroCategoriaProduto === "todas" ? <p style={{ fontSize: "0.85rem", color: "#92400e", fontWeight: 700, marginBottom: 8 }}>{c.title}</p> : null}
                {products
                  .filter((p) => p.category_id === c.id)
                  .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
                  .map((p, idx, arr) => (
                    <div
                      key={p.id}
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        padding: "6px 0",
                        borderBottom: "1px dashed #e5e7eb",
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <button
                          style={{ ...btnGhost, padding: "2px 8px", fontSize: "0.7rem", lineHeight: 1 }}
                          disabled={idx === 0}
                          onClick={() => void moverProduto(c.id, idx, -1)}
                          title="Mover para cima"
                        >
                          ▲
                        </button>
                        <button
                          style={{ ...btnGhost, padding: "2px 8px", fontSize: "0.7rem", lineHeight: 1 }}
                          disabled={idx === arr.length - 1}
                          onClick={() => void moverProduto(c.id, idx, 1)}
                          title="Mover para baixo"
                        >
                          ▼
                        </button>
                      </div>
                      {p.image_url ? (
                        <img src={p.image_url} alt="" style={{ width: 36, height: 36, borderRadius: 6 }} />
                      ) : null}
                      <div style={{ flex: 1, fontSize: "0.85rem" }}>
                        {p.name}{" "}
                        <span style={{ color: "#15803d" }}>
                          {money(p.price ?? p.sizes[0]?.price ?? 0)}
                        </span>
                        {!p.active ? <span style={{ color: "#ef4444" }}> (oculto)</span> : null}
                      </div>
                      <button style={btnGhost} onClick={() => setEditing(p)}>
                        Editar
                      </button>
                      <button style={btnGhost} onClick={() => void removerProduto(p)}>
                        Remover
                      </button>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </section>

        {telaPainelDono ? (
          <button type="button" className="owner-link" style={{ background: "transparent", border: 0, cursor: "pointer", font: "inherit" }} onClick={sairPainelDono}>← Voltar ao Painel de Gestão</button>
        ) : (
          <>
            <a href="/" className="owner-link">Voltar ao cardápio</a>
            <details style={{ marginTop: 28, padding: "10px 0", borderTop: "1px solid var(--bs-line)", textAlign: "center" }}>
              <summary style={{ cursor: "pointer", color: "var(--bs-muted)", fontSize: "0.72rem", listStyle: "none", userSelect: "none" }}>Acesso do proprietário</summary>
              <form onSubmit={entrarPainelDono} style={{ ...card, marginTop: 12, textAlign: "left" }}>
                <b style={{ display: "block", marginBottom: 8 }}>Painel reservado do dono</b>
                <label style={dica} htmlFor="senha-painel-dono">Senha de acesso</label>
                <input id="senha-painel-dono" type="password" inputMode="numeric" autoComplete="current-password" style={input} value={senhaDono} onChange={(e) => setSenhaDono(e.target.value)} placeholder="Digite a senha do proprietário" />
                {senhaDonoErro ? <p className="admin-error">{senhaDonoErro}</p> : null}
                <button type="submit" style={btn} disabled={senhaDonoCarregando || !senhaDono}>{senhaDonoCarregando ? "Validando..." : "Entrar no Painel do Dono"}</button>
              </form>
            </details>
          </>
        )}
      </div>

      {/* ---------- Editor de produto ---------- */}
      <div className={`st-overlay ${editing ? "active" : ""}`} onClick={() => setEditing(null)} />
      <div className={`bottom-sheet ${editing ? "active" : ""}`}>
        <div className="sheet-handle" />
        <div className="modal-body">
          {editing ? (
            <>
              <h2 style={{ fontWeight: 700, marginBottom: 10 }}>
                {editing.id ? "Editar produto" : "Novo produto"}
              </h2>

              <p style={dica}>Categoria</p>
              <select
                style={input}
                value={editing.category_id ?? ""}
                onChange={(e) => setEditing({ ...editing, category_id: e.target.value })}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <p style={dica}>Nome</p>
              <input
                style={input}
                value={editing.name ?? ""}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
              <p style={dica}>Descrição</p>
              <textarea
                style={{ ...input, height: 70 }}
                value={editing.description ?? ""}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              />
              <p style={dica}>Preço (deixe vazio se usar tamanhos)</p>
              <input
                style={input}
                type="number"
                step="0.01"
                value={editing.price ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, price: e.target.value === "" ? null : Number(e.target.value) })
                }
              />

              <p style={dica}>Foto</p>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                {editing.image_url ? (
                  <img src={editing.image_url} alt="" style={{ width: 48, height: 48, borderRadius: 8 }} />
                ) : null}
                <button
                  style={btnGhost}
                  onClick={() => void pickImage((url) => setEditing((p) => ({ ...p, image_url: url })))}
                >
                  Enviar foto
                </button>
              </div>
              <input
                style={input}
                placeholder="Ou cole o link da foto"
                value={editing.image_url ?? ""}
                onChange={(e) => setEditing({ ...editing, image_url: e.target.value })}
              />

              <details style={{ marginBottom: 10 }} open={(editing.sizes?.length ?? 0) > 0}>
                <summary style={{ fontWeight: 700, fontSize: "0.9rem", cursor: "pointer", padding: "6px 0" }}>
                  Tamanhos (opcional)
                </summary>
                <p style={dica}>Um por linha: Nome | preço (ex: 500 g | 39,90)</p>
                <textarea
                  style={{ ...input, height: 70 }}
                  defaultValue={(editing.sizes ?? []).map((s: Size) => `${s.label} | ${s.price}`).join("\n")}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      sizes: e.target.value
                        .split("\n")
                        .filter((l) => l.trim())
                        .map((l) => {
                          const [label, price] = l.split("|");
                          return {
                            label: (label ?? "").trim(),
                            price: Number((price ?? "0").trim().replace(",", ".")) || 0,
                          };
                        }),
                    })
                  }
                />
              </details>

              <details
                style={{ marginBottom: 10 }}
                open={
                  (editing.flavors?.length ?? 0) > 0 ||
                  (editing.single_flavors?.length ?? 0) > 0 ||
                  (editing.choice_groups?.length ?? 0) > 0
                }
              >
                <summary style={{ fontWeight: 700, fontSize: "0.9rem", cursor: "pointer", padding: "6px 0" }}>
                  Sabores e escolhas (opcional)
                </summary>
                <p style={dica}>Sabores múltiplos (um por linha)</p>
                <textarea
                  style={{ ...input, height: 70 }}
                  defaultValue={(editing.flavors ?? []).join("\n")}
                  onChange={(e) =>
                    setEditing({ ...editing, flavors: e.target.value.split("\n").filter((l) => l.trim()) })
                  }
                />
                <p style={dica}>Sabor único (um por linha)</p>
                <textarea
                  style={{ ...input, height: 70 }}
                  defaultValue={(editing.single_flavors ?? []).join("\n")}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      single_flavors: e.target.value.split("\n").filter((l) => l.trim()),
                    })
                  }
                />
                <p style={dica}>Quantidade de salgados no pacote (ex: 200)</p>
                <input
                  style={input}
                  type="number"
                  value={editing.units_base ?? ""}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      units_base: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
                <p style={dica}>1 sabor a cada quantos salgados? (ex: 25)</p>
                <input
                  style={input}
                  type="number"
                  min={1}
                  value={editing.units_per_flavor ?? 25}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      units_per_flavor: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
                {editing.units_base ? (
                  <p style={{ fontSize: "0.8rem", color: "#b45309", fontWeight: 600 }}>
                    O cliente poderá escolher até{" "}
                    {Math.max(1, Math.floor(editing.units_base / (editing.units_per_flavor || 25)))} sabor(es)
                  </p>
                ) : (
                  <p style={dica}>Sem quantidade: o cliente pode escolher todos os sabores.</p>
                )}
                <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
                  <input
                    type="checkbox"
                    checked={editing.allow_assorted ?? false}
                    onChange={(e) => setEditing({ ...editing, allow_assorted: e.target.checked })}
                  />
                  Cliente pode pedir sortidos (sem escolher sabores)
                </label>
                <p style={dica}>
                  Escolhas obrigatórias (uma por linha, formato "Título: opção 1, opção 2")
                  <br />
                  Ex: Refrigerante: Coca-Cola, Guaraná, Fanta
                </p>
                <textarea
                  style={{ ...input, height: 70 }}
                  defaultValue={(editing.choice_groups ?? [])
                    .map((g) => `${g.title}: ${g.options.join(", ")}`)
                    .join("\n")}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      choice_groups: e.target.value
                        .split("\n")
                        .filter((l) => l.includes(":"))
                        .map((l) => {
                          const i = l.indexOf(":");
                          return {
                            title: l.slice(0, i).trim(),
                            options: l
                              .slice(i + 1)
                              .split(",")
                              .map((o) => o.trim())
                              .filter(Boolean),
                          };
                        })
                        .filter((g) => g.title && g.options.length > 0),
                    })
                  }
                />
              </details>

              <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <input
                  type="checkbox"
                  checked={editing.active ?? true}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                Mostrar no cardápio
              </label>
              <div style={{ display: "flex", gap: 8, paddingBottom: 20 }}>
                <button style={btn} onClick={() => void salvarProduto()}>
                  Salvar
                </button>
                <button style={btnGhost} onClick={() => setEditing(null)}>
                  Cancelar
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
