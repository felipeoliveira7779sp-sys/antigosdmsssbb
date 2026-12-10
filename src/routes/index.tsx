import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";

import { fetchMenu, lojaEstaAberta, money, type Product, type Size } from "@/lib/menu-data";
import { createOrder, getClosedOrderSlots } from "@/lib/menu.functions";
import { detalharPredicaoGoogle, enderecoReversoGoogle } from "@/lib/google-maps";
import { agruparCardapio, precoSalgado, type ProdutoAgrupado } from "@/lib/agrupar-cardapio";
import {
  LIMITE_KM,
  buscarCep,
  buscarSugestoesRua,
  calcularKmEntrega,
  calcularTaxaEntrega,
  formatarCep,
  limparCep,
  type CoordenadaGeo,
  type DadosEndereco,
} from "@/lib/frete";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Bella Salgadinhos | Cardápio" },
      {
        name: "description",
        content: "Cardápio online da Bella Salgadinhos: salgadinhos e refrigerantes com entrega.",
      },
      { property: "og:title", content: "Bella Salgadinhos | Cardápio" },
      {
        property: "og:description",
        content: "Peça salgadinhos e refrigerantes direto pelo WhatsApp.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Cardapio,
});

type CartItem = {
  key: number;
  name: string;
  qty: number;
  unitPrice: number;
  sizeLabel: string;
  unitsPerPackage: number;
  flavors: string[];
  singleFlavor: string;
  choices: Record<string, string>;
  checklist: string[];
  obs: string;
};

type ChoiceGroup = { title: string; options: string[] };

type CalcFrete = {
  status: "idle" | "loading" | "ok" | "erro" | "fora";
  km: number | null;
  estimada: boolean;
  mensagem: string;
};

const CALC_VAZIO: CalcFrete = { status: "idle", km: null, estimada: false, mensagem: "" };

function formatarTelefone(valor: string) {
  const digitos = valor.replace(/\D/g, "").slice(0, 11);
  if (!digitos) return "";
  if (digitos.length <= 2) return `(${digitos}`;
  const ddd = digitos.slice(0, 2);
  const numero = digitos.slice(2);
  if (numero.length <= 4) return `(${ddd}) ${numero}`;
  if (digitos.length <= 10) return `(${ddd}) ${numero.slice(0, 4)}-${numero.slice(4)}`;
  return `(${ddd}) ${numero.slice(0, 5)}-${numero.slice(5)}`;
}

function basePrice(p: Product) {
  return p.price ?? (p.sizes[0]?.price ?? 0);
}

function getChoiceGroups(p: Product): ChoiceGroup[] {
  if (p.choice_groups && Array.isArray(p.choice_groups) && p.choice_groups.length > 0) {
    return p.choice_groups as ChoiceGroup[];
  }
  return [];
}

const fmtKm = (km: number) => String(km).replace(".", ",");

// Bairros temporariamente sem atendimento para entrega.
const BAIRROS_SEM_ENTREGA = ["Belo Jardim I", "Belo Jardim II", "Belo Jardim III", "Cidade do Povo"];
function bairroSemEntrega(valor: string) {
  const normalizar = (texto: string) => texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");
  const bairroNormalizado = normalizar(valor);
  return BAIRROS_SEM_ENTREGA.some((bairro) => bairroNormalizado === normalizar(bairro));
}

function Cardapio() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["menu"],
    queryFn: fetchMenu,
    refetchInterval: 60_000,
  });
  const doCreateOrder = useServerFn(createOrder);
  const doGetClosedOrderSlots = useServerFn(getClosedOrderSlots);
  const { data: horariosFechados = [] } = useQuery({
    queryKey: ["closed-order-slots"],
    queryFn: () => doGetClosedOrderSlots({ data: { startDate: dataLocalRioBranco() } }),
    refetchInterval: 10000,
    refetchIntervalInBackground: true,
  });
  const [enviando, setEnviando] = useState(false);
  const [introOpen, setIntroOpen] = useState(true);

  useEffect(() => {
    const introTimer = window.setTimeout(() => setIntroOpen(false), 2900);
    return () => window.clearTimeout(introTimer);
  }, []);

  // Produto aberto
  const [open, setOpen] = useState<ProdutoAgrupado | null>(null);
  const [sizeIdx, setSizeIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [flavors, setFlavors] = useState<string[]>([]);
  const [refriQtys, setRefriQtys] = useState<Record<string, number>>({});
  const [single, setSingle] = useState("");
  const [obs, setObs] = useState("");
  const [sortido, setSortido] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});

  // Carrinho e pedido
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [tipo, setTipo] = useState<"entrega" | "retirada">("entrega");
  const [nome, setNome] = useState("");
  const [tel, setTel] = useState("");
  const [ultimoToken, setUltimoToken] = useState("");
  const [perfilCarregado, setPerfilCarregado] = useState(false);
  const [pedidoParaRepetir, setPedidoParaRepetir] = useState<any[] | null>(null);

  useEffect(() => {
    try {
      const perfil = JSON.parse(localStorage.getItem("bella_cliente") || "null");
      if (perfil && typeof perfil === "object") {
        if (typeof perfil.nome === "string") setNome(perfil.nome);
        if (typeof perfil.telefone === "string") setTel(formatarTelefone(perfil.telefone));
      }
      const tokens = JSON.parse(localStorage.getItem("bella_pedidos_tokens") || "[]");
      if (Array.isArray(tokens) && tokens.length) setUltimoToken(String(tokens[0]));
      const repetir = localStorage.getItem("bella_repetir_pedido");
      if (repetir) {
        const itens = JSON.parse(repetir);
        if (Array.isArray(itens) && itens.length && itens.every((item) =>
          item && typeof item.name === "string" && Number.isInteger(item.qty) && item.qty > 0
        )) setPedidoParaRepetir(itens.slice(0, 100));
        localStorage.removeItem("bella_repetir_pedido");
      }
    } catch {
      localStorage.removeItem("bella_repetir_pedido");
    } finally {
      setPerfilCarregado(true);
    }
  }, []);

  useEffect(() => {
    if (!perfilCarregado || !nome.trim() || tel.replace(/\\D/g, "").length < 10) return;
    try {
      localStorage.setItem("bella_cliente", JSON.stringify({ nome: nome.trim(), telefone: tel.replace(/\\D/g, "") }));
    } catch { /* checkout continua mesmo se o navegador bloquear o armazenamento */ }
  }, [nome, tel, perfilCarregado]);
  useEffect(() => {
    if (!pedidoParaRepetir || !data?.products) return;
    const produtos = data.products as Product[];
    const normalizar = (v: string) => v.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").trim().toLowerCase();
    const indisponiveis: string[] = [];
    const revisados = pedidoParaRepetir.flatMap((item, i) => {
      const nome = normalizar(item.name || "");
      let produto = produtos.find((p) => normalizar(p.name) === nome);
      if (!produto && nome.startsWith("salgadinhos")) produto = produtos.find((p) => normalizar(p.name).includes("salgadinh") && p.active) ?? produtos.find((p) => normalizar(p.name).includes("salgadinh"));
      if (produto && !produto.active) { indisponiveis.push(item.name); return []; }
      let precoAtual: number | null = null;
      if (produto) {
        const tamanho = (Array.isArray(produto.sizes) ? produto.sizes : []).find((s) => normalizar(s.label) === normalizar(item.sizeLabel || ""));
        precoAtual = tamanho?.price ?? produto.price ?? produto.sizes?.[0]?.price ?? null;
      }
      return [{
        ...item, key: Date.now() + i,
        unitPrice: precoAtual != null && Number.isFinite(Number(precoAtual)) ? Number(precoAtual) : Number(item.unitPrice || 0),
        flavors: Array.isArray(item.flavors) ? item.flavors : [],
        choices: item.choices && typeof item.choices === "object" && !Array.isArray(item.choices) ? item.choices : {},
        checklist: Array.isArray(item.checklist) ? item.checklist : [],
        singleFlavor: typeof item.singleFlavor === "string" ? item.singleFlavor : "",
        sizeLabel: typeof item.sizeLabel === "string" ? item.sizeLabel : "",
        obs: typeof item.obs === "string" ? item.obs : "",
      }];
    });
    if (revisados.length) { setCart((atual) => [...atual, ...revisados]); setCartOpen(true); }
    if (indisponiveis.length) alert("Alguns produtos não estão mais disponíveis e foram removidos do pedido: " + indisponiveis.join(", "));
    if (revisados.length) alert("Confira seu carrinho: os preços foram atualizados conforme o cardápio atual sempre que o produto foi identificado.");
    else if (!indisponiveis.length) alert("Não foi possível identificar os produtos deste pedido no cardápio atual. Monte seu pedido novamente, por favor.");
    setPedidoParaRepetir(null);
  }, [pedidoParaRepetir, data]);
  const dataLocalRioBranco = (data = new Date()) => {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Rio_Branco", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(data);
    const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
    return `${valor("year")}-${valor("month")}-${valor("day")}`;
  };
  const [modoPedido, setModoPedido] = useState<"agora" | "agendado">("agendado");
  const [dataPedido, setDataPedido] = useState(() => dataLocalRioBranco());
  const [horario, setHorario] = useState("");
  const [pagamento, setPagamento] = useState("");
  const [troco, setTroco] = useState("");

  // Endereço de entrega
  const [cep, setCep] = useState("");
  const [rua, setRua] = useState("");
  const [sugestoesRua, setSugestoesRua] = useState<{ id: string; label: string; rua: string; numero: string; bairro: string; cidade: string; uf: string; cep: string; lat: number | null; lon: number | null; googlePrediction?: unknown }[]>([]);
  const [buscandoLocal, setBuscandoLocal] = useState(false);
  const [erroBuscaLocal, setErroBuscaLocal] = useState("");
  const buscaRuaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buscaRuaId = useRef(0);
  const [numero, setNumero] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [bairroBloqueado, setBairroBloqueado] = useState(false);
  const [cidade, setCidade] = useState("");
  const [uf, setUf] = useState("");
  const [coordsCliente, setCoordsCliente] = useState<CoordenadaGeo | null>(null);
  const [coordsEntrega, setCoordsEntrega] = useState<CoordenadaGeo | null>(null);
  const [coordsClienteOrigem, setCoordsClienteOrigem] = useState<"gps" | "cep" | null>(null);
  const [localizandoGps, setLocalizandoGps] = useState(false);
  const [calc, setCalc] = useState<CalcFrete>(CALC_VAZIO);
  const calcId = useRef(0);
  const [categoriaAtiva, setCategoriaAtiva] = useState("");

  const store = data?.store ?? null;

  // Baixa a logo assim que os dados da loja chegam, antes de ela ser exibida na abertura.
  useEffect(() => {
    if (!store?.logo_url) return;
    const logoPreload = new Image();
    logoPreload.fetchPriority = "high";
    logoPreload.decoding = "async";
    logoPreload.src = store.logo_url;
  }, [store?.logo_url]);

  const effectiveChoiceGroups = open ? getChoiceGroups(open) : [];
  const whatsLoja = "556892505137"; // WhatsApp da loja informado pelo proprietário
  // Prioriza as coordenadas salvas no painel; mantém o ponto confirmado como reserva.
  const lojaCoords: CoordenadaGeo | null = store?.store_lat != null && store?.store_lon != null ? { lat: store.store_lat, lon: store.store_lon } : { lat: -9.957724, lon: -67.825768 };

  // Salgadinhos e refrigerantes agrupados em um único card cada
  const grupos = useMemo(() => {
    if (!data) return [];
    return agruparCardapio(data.categories, data.products);
  }, [data]);

  useEffect(() => {
    const primeiroGrupo = grupos[0];
    if (!primeiroGrupo) return;
    setCategoriaAtiva((atual) => grupos.some((g) => g.id === atual) ? atual : primeiroGrupo.id);
    const atualizar = () => {
      let atual = primeiroGrupo.id;
      for (const grupo of grupos) {
        const secao = document.getElementById(`sec-${grupo.id}`);
        if (secao && secao.getBoundingClientRect().top <= 190) atual = grupo.id;
      }
      setCategoriaAtiva(atual);
    };
    window.addEventListener("scroll", atualizar, { passive: true });
    atualizar();
    return () => window.removeEventListener("scroll", atualizar);
  }, [grupos]);

  // Mantém a categoria ativa sempre visível na barra horizontal durante a rolagem.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".menu-page .sticky-nav");
    const ativa = nav?.querySelector<HTMLElement>(".nav-item.active");
    if (!nav || !ativa) return;

    const navRect = nav.getBoundingClientRect();
    const itemRect = ativa.getBoundingClientRect();
    const deslocamento = itemRect.left - navRect.left -
      (nav.clientWidth - ativa.offsetWidth) / 2;

    nav.scrollTo({
      left: nav.scrollLeft + deslocamento,
      behavior: "smooth",
    });
  }, [categoriaAtiva]);

  // Animação de entrada ao rolar a página (somente visual).
  useEffect(() => {
    const elementos = document.querySelectorAll(
      ".menu-page .store-info-card, .menu-page .menu-section, .menu-page .product-card",
    );
    elementos.forEach((elemento) => elemento.classList.add("bella-reveal"));
    if (!("IntersectionObserver" in window)) {
      elementos.forEach((elemento) => elemento.classList.add("is-visible"));
      return;
    }
    const observador = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((entrada) => {
          if (entrada.isIntersecting) {
            entrada.target.classList.add("is-visible");
            observador.unobserve(entrada.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -35px 0px" },
    );
    elementos.forEach((elemento) => observador.observe(elemento));
    return () => observador.disconnect();
  }, [grupos]);

  const isRefri = open?._modo === "refri";
  const isSalgados = open?._modo === "salgados";
  const refriPrecos = open?._refriPrecos ?? {};
  const totalRefri = Object.entries(refriQtys).reduce((a, [f, q]) => a + (refriPrecos[f] ?? 0) * q, 0);
  const tamanhoAtual = open?.sizes[sizeIdx]?.label ?? "";

  const unitPrice = open
    ? isSalgados
      ? precoSalgado(open, tamanhoAtual, flavors, sortido)
      : open.sizes.length > 0
        ? (open.sizes[sizeIdx]?.price ?? 0)
        : (open.price ?? 0)
    : 0;

  const maxSabores = open
    ? isSalgados
      ? Math.min(open.flavors.length, (open._maxSabores?.[tamanhoAtual] ?? 4) * qty)
      : Math.min(
          open.flavors.length,
          open.units_base
            ? Math.max(1, Math.floor((open.units_base * qty) / (open.units_per_flavor || 25)))
            : open.flavors.length,
        )
    : 0;

  // ----- Frete -----
  const kmAtual: number | null = calc.status === "ok" ? calc.km : null;
  const frete = tipo === "entrega" && kmAtual !== null ? calcularTaxaEntrega(kmAtual, pagamento) : null;
  const sobretaxa = store?.surcharge_active ? store.surcharge_amount : 0;
  const sobretaxaAplicada = frete ? sobretaxa : 0;
  const taxaTotal = frete ? frete.taxa + sobretaxaAplicada : 0;

  // A quantidade de unidades é salva no item quando ele entra no carrinho,
  // usando o tamanho escolhido ou units_base do cadastro do produto.
  const unidadesSalgadosNoCarrinho = cart.reduce(
    (total, item) => total + item.unitsPerPackage * item.qty,
    0,
  );
  // R$ 1,00 por cento equivalente: cada meio cento (50 unidades) soma R$ 0,50.
  const adicionalCartaoCentos =
    pagamento === "Cartão" ? unidadesSalgadosNoCarrinho / 100 : 0;
  const centosEquivalentesTexto = (unidadesSalgadosNoCarrinho / 100).toLocaleString("pt-BR", {
    maximumFractionDigits: 2,
  });
  const precoUnitarioNoPagamento = (item: CartItem) => item.unitPrice;
  const subtotalBase = cart.reduce((a, i) => a + i.unitPrice * i.qty, 0);
  const subtotal = subtotalBase + adicionalCartaoCentos;
  const qtdTotal = cart.reduce((a, i) => a + i.qty, 0);

  const pedidoAgoraBloqueado = (() => {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Rio_Branco",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "00";
    const dataHoje = `${valor("year")}-${valor("month")}-${valor("day")}`;
    const minutoAtual = Number(valor("hour")) * 60 + Number(valor("minute"));
    const inicioPrevisto = minutoAtual + 40;
    const fimPrevisto = minutoAtual + 70;
    return horariosFechados.some((slot: any) => {
      if (slot.scheduled_date !== dataHoje) return false;
      if (slot.scheduled_hour === "DIA_TODO") return true;
      const [hora = "0"] = String(slot.scheduled_hour ?? "").split(":");
      const inicioSlot = Number(hora) * 60;
      if (!Number.isFinite(inicioSlot)) return false;
      return inicioSlot < fimPrevisto && inicioSlot + 60 > inicioPrevisto;
    });
  })();

  const horarios: string[] = (() => {
    const faixa = store?.hours_text?.match(/(\d{1,2})(?::(\d{2}))?\s*h?\s*[-–a]\s*(\d{1,2})(?::(\d{2}))?\s*h?/i);
    if (!faixa) return [];
    const inicio = Number(faixa[1]) * 60 + Number(faixa[2] ?? 0);
    const fim = Number(faixa[3]) * 60 + Number(faixa[4] ?? 0);
    if (fim < inicio) return [];
    const agora = new Date();
    const hoje = dataLocalRioBranco(agora);
    const ehHoje = dataPedido === hoje;
    const localParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Rio_Branco", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(agora);
    const valor = (tipo: string) => localParts.find((p) => p.type === tipo)?.value ?? "";
    const diasPermitidos = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const [ano = 0, mes = 1, dia = 1] = dataPedido.split("-").map(Number);
    const diaEscolhido = new Date(Date.UTC(ano, mes - 1, dia, 12)).toLocaleDateString("en-US", { timeZone: "America/Rio_Branco", weekday: "short" });
    if (!diasPermitidos.includes(diaEscolhido)) return [];
    const minutoAtual = Number(valor("hour")) * 60 + Number(valor("minute"));
    const primeiroHorario = ehHoje ? Math.max(inicio, Math.ceil((minutoAtual + 30) / 30) * 30) : inicio;
    const lista: string[] = [];
    for (let minuto = primeiroHorario; minuto <= fim; minuto += 30) {
      lista.push(`${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`);
    }
    return lista;
  })();

  function openProduct(p: ProdutoAgrupado) {
    if (!p.active) return;
    setOpen(p);
    setSizeIdx(0);
    setQty(1);
    setFlavors([]);
    setRefriQtys({});
    setSingle(p.single_flavors[0] ?? "");
    setObs("");
    setSortido(false);
    setChoices({});
  }

  function toggleFlavor(f: string) {
    setFlavors((cur) => {
      if (cur.includes(f)) return cur.filter((x) => x !== f);
      if (cur.length >= maxSabores) {
        alert(`Para esta quantidade você pode escolher no máximo ${maxSabores} sabor(es).`);
        return cur;
      }
      return [...cur, f];
    });
  }

  function addToCart() {
    if (!open) return;
    if (isRefri) {
      const escolhidos = Object.entries(refriQtys).filter(([, q]) => q > 0);
      if (escolhidos.length === 0) {
        alert("Escolha a quantidade de pelo menos 1 refrigerante.");
        return;
      }
      const agora = Date.now();
      setCart((c) => [
        ...c,
        ...escolhidos.map(([f, q], i) => ({
          key: agora + i,
          name: f,
          qty: q,
          unitPrice: refriPrecos[f] ?? 0,
          sizeLabel: "",
          unitsPerPackage: 0,
          flavors: [],
          singleFlavor: "",
          choices: {},
          checklist: [],
          obs,
        })),
      ]);
      setOpen(null);
      return;
    }
    if (open.flavors.length > 0 && !sortido && flavors.length === 0) {
      alert("Por favor, marque pelo menos 1 sabor (ou escolha Sortidos).");
      return;
    }
    const faltando = effectiveChoiceGroups.find((g) => !choices[g.title]);
    if (faltando) {
      alert(`Por favor, selecione uma opção para: "${faltando.title}"`);
      return;
    }
    setCart((c) => [
      ...c,
      {
        key: Date.now(),
        name: isSalgados ? `Salgadinhos - ${tamanhoAtual}` : open.name,
        qty,
        unitPrice,
        sizeLabel: isSalgados
          ? tamanhoAtual
          : (open.sizes[sizeIdx]?.label || open.description || ""),
        unitsPerPackage: (() => {
          const categoria = data?.categories.find((cat) => cat.id === open.category_id)?.title ?? "";
          const normalizar = (valor: string) => valor
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
          const referencia = normalizar([
            categoria,
            open.name,
            tamanhoAtual,
            open.sizes[sizeIdx]?.label ?? "",
            open.description ?? "",
          ].join(" "));
          const cadastrado = Number(open.units_base);

          // Combos aditivos são somados antes de detectar "meio cento".
          const partesCombo = /\+/.test(referencia)
            ? [...referencia.matchAll(/\b(\d{1,3})\s*(?:unidades?|un|salgados?|pastel(?:es)?|mistos?|coxinhas?|quibes?)\b/g)]
                .map((match) => Number(match[1]))
                .filter((unidades) => unidades > 0 && unidades <= 100)
            : [];
          if (partesCombo.length >= 2) return partesCombo.reduce((total, unidades) => total + unidades, 0);

          // Detecta meio cento antes de "cento", inclusive formatos como "1/2 cento".
          const ehMeioCento =
            /meio[ -]?cento/.test(referencia) ||
            /1\s*\/\s*2\s*cento/.test(referencia) ||
            /50\s*(unidades?|un|salgados)/.test(referencia) ||
            /\b50\b/.test(referencia);
          if (ehMeioCento) return 50;

          // A categoria/tamanho de cento tem prioridade sobre o cadastro genérico.
          if (/\bcento\b/.test(referencia) || /100\s*(unidades?|un|salgados)/.test(referencia) || /\b100\b/.test(referencia)) return 100;
          if (Number.isFinite(cadastrado) && cadastrado > 0) return cadastrado;
          return 0;
        })(),
        flavors: open.flavors.length > 0 ? (sortido ? ["Sortidos"] : flavors) : [],
        singleFlavor: open.single_flavors.length > 0 ? single : "",
        choices: Object.fromEntries(effectiveChoiceGroups.map((g) => [g.title, choices[g.title] ?? ""])),
        checklist: [],
        obs,
      },
    ]);
    setOpen(null);
  }

  // ----- Endereço / CEP / cálculo da taxa -----
  function limparCalculo(limparCoordenadas = true) {
    calcId.current++;
    setCalc(CALC_VAZIO);
    setCoordsEntrega(null);
    if (limparCoordenadas) {
      setCoordsCliente(null);
      setCoordsClienteOrigem(null);
    }
  }

  async function calcular(dados: DadosEndereco, id: number) {
    if (!lojaCoords) {
      setCalc({
        status: "erro",
        km: null,
        estimada: false,
        mensagem:
          "A loja ainda não configurou o ponto de saída das entregas.",
      });
      return;
    }
    setCalc({ status: "loading", km: null, estimada: false, mensagem: "Calculando a distância..." });
    try {
      const r = await calcularKmEntrega(lojaCoords, dados);
      if (id !== calcId.current) return;
      setCoordsEntrega(r.coords);
      setCalc({
        status: r.km > LIMITE_KM ? "fora" : "ok",
        km: r.km,
        estimada: r.estimada,
        mensagem: "",
      });
    } catch (e) {
      if (id !== calcId.current) return;
      setCalc({
        status: "erro",
        km: null,
        estimada: false,
        mensagem: e instanceof Error ? e.message : "Não foi possível calcular.",
      });
    }
  }

  async function consultarCepECalcular(cepFormatado: string) {
    // O CEP passou a ser a referência do endereço: não manter sugestões
    // que pertenciam à rua digitada anteriormente.
    cancelarBuscaRua();
    setSugestoesRua([]);
    setErroBuscaLocal("");
    const id = ++calcId.current;
    setCalc({ status: "loading", km: null, estimada: false, mensagem: "Buscando o CEP..." });
    try {
      const end = await buscarCep(cepFormatado);
      if (id !== calcId.current) return;
      setRua(end.rua);
      setBairro(end.bairro);
      setBairroBloqueado(Boolean(end.bairro));
      setCidade(end.cidade);
      setUf(end.uf);
      // Primeiro tentamos localizar rua e número no mapa. Se o OSM não tiver
      // a numeração/bairro, as coordenadas do CEP ficam como último recurso
      // aproximado, e o cálculo será marcado como estimado.
      const coords = end.lat !== null && end.lon !== null
        ? { lat: end.lat, lon: end.lon }
        : null;
      setCoordsCliente(coords);
      setCoordsClienteOrigem(coords ? "cep" : null);
      if (!end.rua) {
        setCalc({
          status: "erro",
          km: null,
          estimada: false,
          mensagem:
            'Esse CEP é geral da cidade. Digite a rua e clique em "Calcular taxa de entrega".',
        });
        return;
      }
      // O CEP preenche o endereço, mas não calcula ainda: o cliente precisa
      // informar o número da residência antes de calcular a rota.
      setCalc({
        status: "erro",
        km: null,
        estimada: false,
        mensagem: 'CEP preenchido. Informe o número da residência e clique em "Calcular taxa de entrega".',
      });
    } catch (e) {
      if (id !== calcId.current) return;
      setCalc({
        status: "erro",
        km: null,
        estimada: false,
        mensagem: e instanceof Error ? e.message : "Não foi possível consultar o CEP.",
      });
    }
  }

  // Cancela autocomplete anterior para impedir que respostas atrasadas
  // reabram sugestões de um endereço que o cliente já trocou ou selecionou.
  function cancelarBuscaRua() {
    buscaRuaId.current++;
    if (buscaRuaTimer.current) {
      clearTimeout(buscaRuaTimer.current);
      buscaRuaTimer.current = null;
    }
    setBuscandoLocal(false);
  }

  function aoDigitarRua(valor: string) {
    setBairroBloqueado(false);
    setRua(valor);
    setCep("");
    setSugestoesRua([]);
    setErroBuscaLocal("");
    const preservarGps = coordsClienteOrigem === "gps";
    limparCalculo(!preservarGps);

    const buscaId = ++buscaRuaId.current;
    if (buscaRuaTimer.current) clearTimeout(buscaRuaTimer.current);
    if (valor.trim().length < 3) {
      setBuscandoLocal(false);
      return;
    }

    buscaRuaTimer.current = setTimeout(async () => {
      setBuscandoLocal(true);
      try {
        // Autocomplete oficial do Google Places, limitado ao Brasil e priorizando a região da loja.
        const resultadosGoogle = await buscarSugestoesRua(valor, "Rio Branco", "AC", lojaCoords ?? undefined);
        const lista = resultadosGoogle.map((item, indice) => ({
          id: "google-" + indice + "-" + item.label,
          label: item.label, rua: item.rua, numero: item.numero, bairro: item.bairro,
          cidade: item.cidade, uf: item.uf, cep: item.cep ?? "",
          lat: item.lat, lon: item.lon, googlePrediction: item.googlePrediction,
        }));
        // Evita sugestões repetidas e impede que uma busca antiga sobrescreva a mais nova.
        const unicas = Array.from(new Map(lista.map((item) => [
          item.cep ? `${item.rua.toLocaleLowerCase("pt-BR")}-${item.bairro.toLocaleLowerCase("pt-BR")}-${item.cep}` : item.id,
          item,
        ])).values());
        if (buscaId === buscaRuaId.current) setSugestoesRua(unicas);
      } catch {
        if (buscaId === buscaRuaId.current) {
          setSugestoesRua([]);
          setErroBuscaLocal("Não foi possível buscar a rua agora. Você pode preencher o endereço manualmente.");
        }
      } finally {
        if (buscaId === buscaRuaId.current) setBuscandoLocal(false);
      }
    }, 500);
  }

  async function selecionarSugestaoRua(s: { id: string; label: string; rua: string; numero: string; bairro: string; cidade: string; uf: string; cep: string; lat: number | null; lon: number | null; googlePrediction?: unknown }) {
    cancelarBuscaRua();
    setSugestoesRua([]);
    const selectionId = ++calcId.current;
    let endereco = { rua: s.rua, numero: s.numero, bairro: s.bairro, cidade: s.cidade, uf: s.uf, cep: s.cep, coords: s.lat !== null && s.lon !== null ? { lat: s.lat, lon: s.lon } : null };
    if (s.googlePrediction) {
      try { endereco = await detalharPredicaoGoogle(s.googlePrediction); }
      catch { /* mantém os dados básicos da sugestão */ }
    }
    if (selectionId !== calcId.current) return;
    const bairroSelecionado = endereco.bairro?.trim() || s.bairro?.trim() || "";
    setRua(endereco.rua || s.rua || s.label);
    setNumero(endereco.numero || "");
    setBairro(bairroSelecionado);
    setBairroBloqueado(Boolean(bairroSelecionado));
    setCidade(endereco.cidade || s.cidade || "Rio Branco");
    setUf(endereco.uf || s.uf || "AC");
    setCep(endereco.cep ? formatarCep(endereco.cep) : "");
    const preservarGps = coordsClienteOrigem === "gps";
    if (!preservarGps) {
      setCoordsCliente(endereco.coords);
      setCoordsClienteOrigem(endereco.coords ? "cep" : null);
    }
    setCoordsEntrega(null);
    setCalc(CALC_VAZIO);
  }

  function aoDigitarCep(valor: string) {
    cancelarBuscaRua();
    setSugestoesRua([]);
    setErroBuscaLocal("");
    setBairroBloqueado(false);
    const formatado = formatarCep(valor);
    setCep(formatado);
    limparCalculo();
    if (limparCep(formatado).length === 8) void consultarCepECalcular(formatado);
  }

  // Edições de referências invalidam coordenadas de CEP, mas preservam GPS confirmado.
  function editarEndereco(setter: (v: string) => void, valor: string) {
    setter(valor);
    const preservarGps = coordsClienteOrigem === "gps";
    limparCalculo(!preservarGps);
  }

  // Número e complemento refinam o endereço sem descartar o ponto já obtido por CEP/GPS.
  function editarNumero(valor: string) {
    setNumero(valor);
    calcId.current++;
    setCalc(CALC_VAZIO);
    setCoordsEntrega(null);
  }

  function editarComplemento(valor: string) {
    setComplemento(valor);
    calcId.current++;
    setCalc(CALC_VAZIO);
    setCoordsEntrega(null);
  }

  async function usarLocalizacaoAtual() {
    if (!navigator.geolocation) {
      setCalc({ status: "erro", km: null, estimada: false, mensagem: "Seu navegador não oferece localização. Digite o endereço manualmente." });
      return;
    }
    setLocalizandoGps(true);
    setErroBuscaLocal("");
    const id = ++calcId.current;
    setCalc({ status: "loading", km: null, estimada: false, mensagem: "Obtendo sua localização..." });
    navigator.geolocation.getCurrentPosition(async (position) => {
      if (id !== calcId.current) return;
      const coords = { lat: position.coords.latitude, lon: position.coords.longitude };
      try {
        const enderecoGps = await enderecoReversoGoogle(coords);
        if (id !== calcId.current) return;
        const ruaGps = enderecoGps.rua;
        if (!ruaGps) throw new Error("O GPS encontrou sua posição, mas o Google Maps não identificou a rua. Digite o endereço manualmente.");
        const bairroGps = enderecoGps.bairro;
        const numeroGps = enderecoGps.numero;
        setRua(ruaGps); setNumero(numeroGps); setBairro(bairroGps);
        setBairroBloqueado(Boolean(bairroGps)); setCidade("Rio Branco"); setUf("AC");
        setCep(enderecoGps.cep ? formatarCep(enderecoGps.cep) : "");
        setCoordsCliente(coords); setCoordsClienteOrigem("gps");
        cancelarBuscaRua();
        setSugestoesRua([]); setErroBuscaLocal("");
        void calcular({ rua: ruaGps, numero: numeroGps, bairro: bairroGps, cidade: "Rio Branco", uf: "AC", coords, coordsOrigem: "gps" }, id);
      } catch (error) {
        if (id === calcId.current) setCalc({ status: "erro", km: null, estimada: false, mensagem: error instanceof Error ? error.message : "Não foi possível usar sua localização." });
      } finally { setLocalizandoGps(false); }
    }, (error) => {
      if (id !== calcId.current) return;
      const mensagem = error.code === error.PERMISSION_DENIED
        ? "Permissão de localização negada. Permita o acesso no navegador ou digite o endereço manualmente."
        : error.code === error.POSITION_UNAVAILABLE
          ? "Não foi possível obter sua posição. Confira o GPS ou digite o endereço manualmente."
          : "A localização demorou demais. Tente novamente ou digite o endereço manualmente.";
      setCalc({ status: "erro", km: null, estimada: false, mensagem }); setLocalizandoGps(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  function calcularPeloBotao() {
    if (!rua || !cidade || !uf) {
      alert("Digite o CEP (ou preencha rua, cidade e UF) para calcular a entrega.");
      return;
    }
    const id = ++calcId.current;
    void calcular({ rua, numero, bairro, cidade, uf, coords: coordsCliente, cep: limparCep(cep), ...(coordsClienteOrigem ? { coordsOrigem: coordsClienteOrigem } : {}) }, id);
  }

  async function sendOrder() {
    if (enviando) return;
    const hojeLocal = dataLocalRioBranco();
    if (modoPedido === "agora" && !lojaEstaAberta(store?.open_status, new Date(), store?.hours_text)) {
      alert("A loja está fechada para pedidos de hoje. Escolha uma data futura para agendar.");
      return;
    }
    if (modoPedido === "agora" && pedidoAgoraBloqueado) {
      alert("Pedidos imediatos indisponíveis neste horário. Escolha um horário futuro disponível para agendar.");
      return;
    }
    const telefoneDigitos = tel.replace(/\D/g, "");
    if (telefoneDigitos.length !== 10 && telefoneDigitos.length !== 11) {
      alert("Informe um telefone válido com DDD. Exemplo: (68) 99999-9999.");
      return;
    }
    if (!nome || !tel || !pagamento || (modoPedido === "agendado" && (!dataPedido || !horario))) {
      alert("Preencha todos os campos obrigatórios!");
      return;
    }
    if (tipo === "entrega") {
      if (bairroSemEntrega(bairro)) {
        alert("No momento, não realizamos entregas para este bairro. Escolha retirada ou informe outro endereço.");
        return;
      }
      if (!rua || !numero || !bairro || !cidade) {
        alert("Preencha o endereço completo: rua, número, bairro e cidade.");
        return;
      }
      if (kmAtual === null || !frete) {
        alert(
          calc.status === "fora"
            ? "Esse endereço fica fora da nossa área de entrega. Escolha retirada ou fale com a loja."
            : "Calcule a taxa de entrega antes de enviar o pedido.",
        );
        return;
      }
    }
    if (!whatsLoja) {
      alert("O WhatsApp da loja ainda não foi configurado no painel.");
      return;
    }

    const dataEfetiva = modoPedido === "agora" ? hojeLocal : dataPedido;
    const horarioEfetivo = modoPedido === "agora" ? "40-70 min" : horario;
    const [ano, mes, dia] = dataEfetiva.split("-");
    const enderecoCompleto = `${rua}, ${numero}${complemento ? ` - ${complemento}` : ""}, ${bairro}, ${cidade}${uf ? ` - ${uf}` : ""}, Brasil`;
    const coordenadasMapa = coordsEntrega ?? coordsCliente;
    const coordenadasTexto = coordenadasMapa
      ? coordenadasMapa.lat.toFixed(6) + ", " + coordenadasMapa.lon.toFixed(6)
      : "";
    const limparTexto = (valor: string) => valor.replace(/[\r\n]+/g, " ").trim();
    const nomeLoja = limparTexto(store?.name ?? "Bella Salgadinhos");
    let txt = "🎉 *PEDIDO Nº A DEFINIR - " + nomeLoja + "*\n";
    txt += "👤 *Cliente:* " + limparTexto(nome) + "\n";
    txt += "📱 *Telefone:* " + tel + "\n";
    txt += modoPedido === "agora"
      ? "⏱️ *Pedido:* Para agora (prazo estimado de 40 a 70 minutos)\n"
      : "📅 *Agendamento:* " + dia + "/" + mes + "/" + ano + " às " + horario + "\n";
    txt += "🚚 *Tipo:* " + (tipo === "entrega" ? "Entrega" : "Retirada") + "\n";
    if (tipo === "entrega") {
      txt += "📍 *Endereço:* " + limparTexto(rua) + ", Nº " + numero + (complemento ? " - " + limparTexto(complemento) : "") + "\n";
      txt += "🏘️ *Bairro:* " + limparTexto(bairro) + " - " + limparTexto(cidade) + (uf ? "/" + uf : "") + (cep ? " - CEP " + cep : "") + "\n";
      if (coordenadasMapa) txt += "📍 *Abrir localização no Google Maps:* https://www.google.com/maps?q=" + coordenadasMapa.lat.toFixed(6) + "," + coordenadasMapa.lon.toFixed(6) + "\n";
      txt += "📏 *Distância:* ~" + fmtKm(kmAtual ?? 0) + " km" + (calc.estimada ? " (estimada)" : "") + "\n";
    }
    txt += "\n📦 *ITENS:*\n";
    cart.forEach((i) => {
      const nomeProduto = limparTexto(i.name);
      const tamanhoProduto = limparTexto(i.sizeLabel ?? "");
      const detalheTamanho = tamanhoProduto ? " (" + tamanhoProduto + ")" : "";
      txt += "*• " + i.qty + "x " + nomeProduto + detalheTamanho + " - " + money(precoUnitarioNoPagamento(i) * i.qty) + "*\n";
      if (i.flavors.length) txt += "  Sabores: " + i.flavors.map(limparTexto).join(", ") + "\n";
      if (i.singleFlavor) txt += "  Sabor: " + limparTexto(i.singleFlavor) + "\n";
      const escolhas = Object.entries(i.choices);
      if (escolhas.length) txt += "  Adicionais: " + escolhas.map(([k, v]) => limparTexto(k) + ": " + limparTexto(v)).join(" | ") + "\n";
      if (i.obs) txt += "  Observação: " + limparTexto(i.obs) + "\n";
    });
    txt += "\n💳 *Pagamento:* " + pagamento;
    if (pagamento === "Dinheiro" && troco) txt += " (Troco para: R$ " + troco + ")";
    if (tipo === "entrega" && frete) {
      txt += "\n🛵 *Taxa de entrega:* " + money(frete.taxa);
      if (frete.cobraRetorno) txt += " (inclui retorno do motoboy)";
      if (sobretaxaAplicada > 0) txt += "\n* " + limparTexto(store?.surcharge_label ?? "Taxa adicional") + ": " + money(sobretaxaAplicada) + "*";
    }
    if (adicionalCartaoCentos > 0) txt += "\n*Adicional do cartão (" + centosEquivalentesTexto + " cento(s) equivalente(s)): " + money(adicionalCartaoCentos) + "*";
    txt += "\n💰 *TOTAL: " + money(subtotal + taxaTotal) + "*";

    // Registra o pedido antes de abrir o WhatsApp
    setEnviando(true);
    try {
      const { id, trackingToken } = await doCreateOrder({
        data: {
          customer_name: nome,
          customer_phone: telefoneDigitos,
          order_type: tipo,
          order_mode: modoPedido,
          scheduled_date: dataEfetiva,
          scheduled_time: horarioEfetivo,
          payment_method: pagamento,
          change_for: pagamento === "Dinheiro" && troco ? troco : null,
          cep: tipo === "entrega" && cep ? cep : null,
          address:
            tipo === "entrega"
              ? `${rua}, ${numero}${complemento ? ` - ${complemento}` : ""} - ${bairro}, ${cidade}${uf ? `/${uf}` : ""}`
              : null,
          distance_km: tipo === "entrega" ? kmAtual : null,
          distance_estimated: tipo === "entrega" && calc.estimada,
          delivery_fee: tipo === "entrega" && frete ? frete.taxa : 0,
          return_fee_applied: Boolean(tipo === "entrega" && frete?.cobraRetorno),
          surcharge: sobretaxaAplicada,
          subtotal,
          total: subtotal + taxaTotal,
          items: cart.map(({ key: _k, ...i }) => i),
        },
      });
      // Insere o identificador no cabeçalho sem depender de emojis ou formatação especial.
      txt = txt.replace("PEDIDO Nº A DEFINIR", `PEDIDO Nº ${id.slice(0, 8).toUpperCase()}`);
      try {
        const salvos = JSON.parse(localStorage.getItem("bella_pedidos_tokens") || "[]");
        const anteriores = Array.isArray(salvos) ? salvos.filter((t) => typeof t === "string" && /^[a-f0-9]{64}$/i.test(t)) : [];
        localStorage.setItem("bella_pedidos_tokens", JSON.stringify([trackingToken, ...anteriores.filter((t) => t !== trackingToken)].slice(0, 50)));
        localStorage.setItem("bella_cliente", JSON.stringify({ nome: nome.trim(), telefone: telefoneDigitos }));
        setUltimoToken(trackingToken);
      } catch { /* o pedido não depende do armazenamento local */ }
      const trackingUrl = new URL(`/acompanhar/${trackingToken}`, window.location.origin).toString();
      txt += `\n\n🔎 *Acompanhe seu pedido:* ${trackingUrl}`;
    } catch (e) {
      setEnviando(false);
      alert(e instanceof Error ? e.message : "Não foi possível registrar o pedido.");
      return;
    }
    setEnviando(false);
    setCart([]);
    setCartOpen(false);
    // Envia todo o pedido em um único parâmetro de texto do WhatsApp.
    const whatsappUrl = `https://wa.me/${whatsLoja}?text=${encodeURIComponent(txt)}`;
    window.location.assign(whatsappUrl);
  }

  const aberto = lojaEstaAberta(store?.open_status, new Date(), store?.hours_text);
  const semPonto = !lojaCoords;

  return (
    <div className="bella st-body menu-page">
      {introOpen ? (
        <section className="bella-welcome" aria-label="Boas-vindas à Bella Salgadinhos">
          <div className="bella-welcome-glow" aria-hidden="true" />
          <div className="bella-welcome-content">
            {store?.logo_url ? (
              <img
                className="bella-welcome-logo"
                src={store.logo_url}
                alt="Logo da Bella Salgadinhos"
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            ) : (
              <div className="bella-welcome-mark" aria-hidden="true">B<span>♥</span></div>
            )}
            <p className="bella-welcome-eyebrow">SEJA BEM-VINDO(A)</p>
            <h1>{store?.name ?? "Bella Salgadinhos"}</h1>
            <p className="bella-welcome-message">Sabor que acolhe, carinho em cada pedacinho.</p>
            <div className="bella-welcome-divider"><span /> <b>FEITO COM CARINHO</b> <span /></div>
            <p className="bella-welcome-message bella-welcome-signoff">Seu momento delicioso começa agora.</p>
          </div>
          <div className="bella-welcome-orbit bella-welcome-orbit-one" aria-hidden="true" />
          <div className="bella-welcome-orbit bella-welcome-orbit-two" aria-hidden="true" />
        </section>
      ) : null}
      <div className="app-container" style={{ paddingBottom: "100px" }}>
        <header>
          <div
            className="store-cover ember-hero"
            style={store?.cover_url ? { backgroundImage: `url('${store.cover_url}')` } : undefined}
          >
            <div className="ember-hero-shade" />
            <div className="ember-hero-copy">
              <p className="ember-script">Feito com carinho. Servido com sabor.</p>
              <h1 className="ember-display">{store?.name ?? "Bella Salgadinhos"}</h1>
              <p className="ember-hero-description">{store?.description || "Escolha seus favoritos e monte seu pedido."}</p>
              <div className="ember-hero-actions">
                <a href="#catalogo" className="ember-primary-action">Ver cardápio <span aria-hidden="true">↗</span></a>
                <span className={aberto ? "ember-open-state is-open" : "ember-open-state"}>
                  <i /> {aberto ? "Aberto agora" : "Fechado"}
                </span>
              </div>
            </div>
            {store?.logo_url ? (
              <img src={store.logo_url} alt="Logo da Bella Salgadinhos" className="store-logo-main" />
            ) : null}
            <div className="ember-hero-stamp" aria-hidden="true"><span>BELLA</span><b>♥</b><small>FEITO COM CARINHO</small></div>
          </div>

          <div className="store-info-card">
            <p className="store-eyebrow">CARDÁPIO DIGITAL · BELLA SALGADINHOS</p>
            <div className="store-badges">
              <span className={aberto ? "badge-open" : "badge-closed"}>
                {aberto ? "Aberto Agora" : "Fechado"}
              </span>
              <span className="badge-delivery">{store?.hours_text ?? "Consulte nossos horários"}</span>
            </div>
          </div>
        </header>

        <nav className="sticky-nav" aria-label="Categorias do cardápio">
          {grupos.map((c) => (
            <button
              key={c.id}
              className={`nav-item ${c.id === categoriaAtiva ? "active" : ""}`}
              onClick={() =>
                document.getElementById(`sec-${c.id}`)?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {c.title}
            </button>
          ))}
        </nav>

        <main id="catalogo" className="ember-catalog">
          {isLoading ? (
            <p className="menu-feedback">Carregando cardápio...</p>
          ) : null}
          {isError ? (
            <p className="menu-feedback">
              Não foi possível carregar o cardápio agora. Tente novamente em instantes.
            </p>
          ) : null}

          {grupos.map((c) => (
            <section className="menu-section" id={`sec-${c.id}`} key={c.id}>
              <h2 className="section-title">{c.title}</h2>
              {c.items.map((p) => (
                <button
                  className={`product-card ember-product-card ${!p.active ? "is-disabled" : ""}`}
                  key={p.id}
                  onClick={() => openProduct(p)}
                  disabled={!p.active}
                >
                  <span className="ember-product-media">
                    {p.image_url ? (
                      <img src={p.image_url} className="product-img" alt={p.name} loading="lazy" />
                    ) : (
                      <span className="ember-image-placeholder" aria-hidden="true">✦</span>
                    )}
                    {!p.active ? <span className="product-unavailable">Indisponível</span> : null}
                    <span className="product-add" aria-hidden="true">+</span>
                  </span>
                  <span className="product-info">
                    <span className="product-title">{p.name}</span>
                    <span className="product-desc">{p.description}</span>
                    <span className="ember-product-bottom">
                      <span className="product-price">
                        {p.sizes.length > 0 || p._modo ? "A partir de " : ""}
                        {money(basePrice(p))}
                      </span>
                      <span className="ember-product-cta">Personalizar <span aria-hidden="true">↗</span></span>
                    </span>
                  </span>
                </button>
              ))}
            </section>
          ))}
        </main>

        <a href="/painel" className="owner-link">
          Área do dono da loja
        </a>
      </div>

      {qtdTotal > 0 ? (
        <button className="float-cart-bar visible" style={{ bottom: "calc(76px + env(safe-area-inset-bottom))" }} onClick={() => setCartOpen(true)}>
          <span className="cart-left">
            <span className="cart-icon" aria-hidden="true">🛒</span>
            <span className="cart-copy"><strong>Ver carrinho</strong><small>{qtdTotal} {qtdTotal === 1 ? "item no pedido" : "itens no pedido"}</small></span>
            <span key={qtdTotal} className="cart-count ember-count-pop">{qtdTotal}</span>
          </span>
          <span className="cart-total">{money(subtotal)}</span>
        </button>
      ) : null}

      <nav aria-label="Navegação do cliente" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 80, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 4, padding: "8px 12px calc(8px + env(safe-area-inset-bottom))", background: "rgba(255,255,255,.97)", borderTop: "1px solid #eadfd3", boxShadow: "0 -6px 24px rgba(58,39,20,.08)", backdropFilter: "blur(12px)" }}>
        <a href="/" aria-current="page" style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#a96f52", textDecoration: "none", fontSize: 11, fontWeight: 850 }}><span style={{ fontSize: 20 }}>🛍️</span>Cardápio</a>
        <a href={ultimoToken ? `/acompanhar/${ultimoToken}` : "/historico"} style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#66594d", textDecoration: "none", fontSize: 11, fontWeight: 750 }}><span style={{ fontSize: 20 }}>📦</span>Acompanhar</a>
        <a href="/historico" style={{ display: "grid", justifyItems: "center", gap: 3, padding: "5px 2px", color: "#66594d", textDecoration: "none", fontSize: 11, fontWeight: 750 }}><span style={{ fontSize: 20 }}>🕘</span>Histórico</a>
      </nav>

      <div
        className={`st-overlay ${open || cartOpen ? "active" : ""}`}
        onClick={() => {
          setOpen(null);
          setCartOpen(false);
        }}
      />

      {/* Modal do Produto */}
      <div className={`bottom-sheet product-sheet ${open ? "active" : ""}`}>
        {open ? (
          <>
            <div className="modal-img-wrapper">
              {open.image_url ? (
                <img src={open.image_url} className="modal-main-img" alt={open.name} />
              ) : null}
              <button className="btn-close" onClick={() => setOpen(null)} aria-label="Fechar produto">
                ✕
              </button>
            </div>
            <div className="modal-body">
              <h2 className="modal-title">{open.name}</h2>
              <p className="modal-desc" style={{ whiteSpace: "pre-line" }}>
                {open.description}
              </p>
              <p className="modal-price">{money(isRefri ? totalRefri : unitPrice)}</p>

              {open.sizes.length > 0 ? (
                <div className="size-selector">
                  {open.sizes.map((s: Size, i: number) => (
                    <button
                      key={s.label}
                      className={`size-option ${i === sizeIdx ? "selected" : ""}`}
                      onClick={() => {
                        setSizeIdx(i);
                        setFlavors([]);
                      }}
                    >
                      <div className="size-option-label">{s.label}</div>
                      <div className="size-option-price">{money(s.price)}</div>
                    </button>
                  ))}
                </div>
              ) : null}

              {open.flavors.length > 0 && open.allow_assorted && !isRefri ? (
                <div className="delivery-options" style={{ marginBottom: 12 }}>
                  <button
                    className={`delivery-option ${!sortido ? "selected" : ""}`}
                    onClick={() => setSortido(false)}
                  >
                    Quero escolher os sabores
                  </button>
                  <button
                    className={`delivery-option ${sortido ? "selected" : ""}`}
                    onClick={() => setSortido(true)}
                  >
                    Sortidos
                  </button>
                </div>
              ) : null}

              {isRefri ? (
                <div className="obs-box" style={{ marginBottom: 12 }}>
                  <b>Escolha a quantidade de cada um</b>
                  <div className="option-list">
                    {open.flavors.map((f) => (
                      <div key={f} className="option-row">
                        <span>
                          {f}
                          <span className="option-price">{money(refriPrecos[f] ?? 0)}</span>
                        </span>
                        <div className="qty-controls">
                          <button
                            className="qty-btn"
                            onClick={() => setRefriQtys((c) => ({ ...c, [f]: Math.max(0, (c[f] ?? 0) - 1) }))}
                            aria-label={`Diminuir ${f}`}
                          >
                            -
                          </button>
                          <span className="qty-value">{refriQtys[f] ?? 0}</span>
                          <button
                            className="qty-btn"
                            onClick={() => setRefriQtys((c) => ({ ...c, [f]: (c[f] ?? 0) + 1 }))}
                            aria-label={`Aumentar ${f}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {open.flavors.length > 0 && !sortido && !isRefri ? (
                <div className="obs-box" style={{ marginBottom: 12 }}>
                  <b>Sabores (escolha até {maxSabores})</b>
                  <div className="option-list">
                    {open.flavors.map((f) => (
                      <label key={f} className="option-row">
                        <input
                          className="choice-input"
                          type="checkbox"
                          checked={flavors.includes(f)}
                          onChange={() => toggleFlavor(f)}
                        />
                        {f}
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              {open.single_flavors.length > 0 ? (
                <div className="obs-box" style={{ marginBottom: 12 }}>
                  <b>Escolha o sabor</b>
                  <div className="option-list">
                    {open.single_flavors.map((f) => (
                      <label key={f} className="option-row">
                        <input
                          className="choice-input"
                          type="radio"
                          name="single"
                          checked={single === f}
                          onChange={() => setSingle(f)}
                        />
                        {f}
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              {effectiveChoiceGroups.map((g) => (
                <div className="obs-box" style={{ marginBottom: 12 }} key={g.title}>
                  <b>
                    {g.title} <span className="required-mark">*</span>
                  </b>
                  <div className="option-list">
                    {g.options.map((o) => (
                      <label key={o} className="option-row">
                        <input
                          className="choice-input"
                          type="radio"
                          name={`choice-${g.title}`}
                          checked={choices[g.title] === o}
                          onChange={() => setChoices((c) => ({ ...c, [g.title]: o }))}
                        />
                        {o}
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <div className="obs-box">
                <b style={{ fontSize: "0.9rem" }}>Observações</b>
                <textarea
                  className="obs-textarea"
                  value={obs}
                  onChange={(e) => setObs(e.target.value)}
                  placeholder="Ex: sem cebola, entregar na portaria..."
                />
              </div>
            </div>
            <div className="modal-footer">
              {!isRefri ? (
                <div className="qty-controls">
                  <button className="qty-btn" onClick={() => setQty((q) => Math.max(1, q - 1))}>
                    -
                  </button>
                  <span className="qty-value">{qty}</span>
                  <button className="qty-btn" onClick={() => setQty((q) => q + 1)}>
                    +
                  </button>
                </div>
              ) : null}
              <button className="btn-add" onClick={addToCart}>
                <span>Adicionar</span>
                <span>{money(isRefri ? totalRefri : unitPrice * qty)}</span>
              </button>
            </div>
          </>
        ) : null}
      </div>

      {/* Resumo do Carrinho */}
      <div className={`bottom-sheet cart-sheet ${cartOpen ? "active" : ""}`}>
        <div className="sheet-handle" />
        <div className="cart-header">
          <div className="cart-heading">
            <span className="cart-kicker">BELLA SALGADINHOS · SEU PEDIDO</span>
            <span className="cart-title">Seu carrinho</span>
            <span className="cart-subtitle">{qtdTotal} {qtdTotal === 1 ? "item selecionado" : "itens selecionados"}</span>
          </div>
          <button className="btn-close" onClick={() => setCartOpen(false)} aria-label="Fechar carrinho">
            ✕
          </button>
        </div>
        <div className="modal-body">
          {cart.map((i, idx) => (
            <div className="cart-item-row" key={i.key}>
              <div style={{ flex: 1 }}>
                <b>
                  {i.qty}x {i.name}
                </b>
                {i.sizeLabel ? <span className="cart-item-add-text">{i.sizeLabel}</span> : null}
                {Array.isArray(i.flavors) && i.flavors.length > 0 ? (
                  <span className="cart-item-add-text cart-item-choice">
                    Sabores: {i.flavors.join(", ")}
                  </span>
                ) : null}
                {i.choices && typeof i.choices === "object" && Object.keys(i.choices).length > 0 ? (
                  <span className="cart-item-add-text cart-item-choice">
                    Escolhas: {Object.entries(i.choices).map(([k, v]) => `${k}: ${v}`).join(" | ")}
                  </span>
                ) : null}
                {i.singleFlavor ? (
                  <span className="cart-item-add-text cart-item-choice">
                    Sabor: {i.singleFlavor}
                  </span>
                ) : null}
                {i.obs ? <span className="cart-item-add-text">Obs: {i.obs}</span> : null}
                <span className="cart-item-price">{money(precoUnitarioNoPagamento(i) * i.qty)}</span>
              </div>
              <button
                className="cart-remove"
                onClick={() => setCart((c) => c.filter((_, n) => n !== idx))}
              >
                Remover
              </button>
            </div>
          ))}

          <div className="form-section">
            <h3>Tipo de Entrega</h3>
            <div className="delivery-options">
              <button
                className={`delivery-option ${tipo === "entrega" ? "selected" : ""}`}
                onClick={() => setTipo("entrega")}
              >
                Entrega
              </button>
              <button
                className={`delivery-option ${tipo === "retirada" ? "selected" : ""}`}
                onClick={() => setTipo("retirada")}
              >
                Retirada
              </button>
            </div>
          </div>

          <div className="form-section">
            <h3>Quando deseja receber?</h3>
            <div className="delivery-options">
              <button type="button" className={`delivery-option ${modoPedido === "agendado" ? "selected" : ""}`} onClick={() => setModoPedido("agendado")}>Agendar pedido</button>
              <button type="button" className={`delivery-option ${modoPedido === "agora" ? "selected" : ""}`} disabled={pedidoAgoraBloqueado} onClick={() => { if (pedidoAgoraBloqueado) return; setModoPedido("agora"); setDataPedido(dataLocalRioBranco()); setHorario(""); }}>Pedir agora</button>
            </div>
            {pedidoAgoraBloqueado ? <div className="notice notice-info">🚫 Pedidos imediatos indisponíveis neste horário. Escolha um horário futuro disponível.</div> : null}
            {modoPedido === "agora" && !pedidoAgoraBloqueado ? <div className="notice notice-info">⏱️ Prazo estimado de preparo: <b>40 a 70 minutos</b>.</div> : modoPedido === "agora" ? null : (
              <div className="datetime-section">
                <div className="input-group"><input type="date" min={dataLocalRioBranco()} className="input-control" value={dataPedido} onChange={(e) => { setDataPedido(e.target.value); setHorario(""); }} /></div>
                <div className="input-group"><select className="input-control" value={horario} onChange={(e) => setHorario(e.target.value)}><option value="">Selecione o horário...</option>{horarios.map((h) => {
                  const horaFechada = h.slice(0, 2) + ":00";
                  const fechado = horariosFechados.some((slot: any) => slot.scheduled_date === dataPedido && slot.scheduled_hour === horaFechada);
                  return <option key={h} value={h} disabled={fechado}>{h}{fechado ? " — Indisponível" : ""}</option>;
                })}</select>{horarios.length === 0 ? <small style={{ color: "#dc2626", fontWeight: 700 }}>⚠️ Atenção: não há horários disponíveis para esta data. Escolha outra data.</small> : null}</div>
              </div>
            )}
          </div>

          <div className="form-section">
            <h3>📍 Seus Dados</h3>
            <div className="input-group">
              <input
                className="input-control"
                placeholder="Seu Nome completo"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
            </div>
            <div className="input-group">
              <input
                className="input-control"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={16}
                placeholder="(68) 99999-9999"
                value={tel}
                onChange={(e) => setTel(formatarTelefone(e.target.value))}
              />
              <small className="field-help">Digite DDD + número. Ex.: (68) 99999-9999</small>
            </div>
          </div>

          {tipo === "entrega" ? (
            <div className="form-section">
              <h3>🏠 Endereço de entrega</h3>

              {store?.surcharge_active && sobretaxa > 0 ? (
                <div className="notice notice-warning">
                  ⚠️ {store.surcharge_label}: adicional de {money(sobretaxa)} na entrega.
                </div>
              ) : null}

              <button type="button" className="btn-location" onClick={() => void usarLocalizacaoAtual()} disabled={localizandoGps || calc.status === "loading"}>
                {localizandoGps ? "Obtendo localização..." : "📍 Usar minha localização atual"}
              </button>
              <div className="input-group">
                <input
                  className="input-control"
                  inputMode="numeric"
                  maxLength={9}
                  placeholder="CEP (só números)"
                  value={cep}
                  onChange={(e) => aoDigitarCep(e.target.value)}
                />
              </div>
              <div className="input-group">
                <input
                  className="input-control"
                  placeholder="Digite rua ou nome do estabelecimento"
                  value={rua}
                  onChange={(e) => aoDigitarRua(e.target.value)}
                />
              </div>
              {buscandoLocal ? <p className="field-help">Buscando endereços no Google Maps...</p> : null}
              {erroBuscaLocal ? <p className="field-help">{erroBuscaLocal}</p> : null}
              {sugestoesRua.length > 0 ? (
                <div className="address-suggestions">
                  {sugestoesRua.map((s) => <button key={s.id} type="button" className="address-suggestion" onClick={() => selecionarSugestaoRua(s)}>{s.label}</button>)}
                  <div className="address-source">Sugestões de endereço pelo Google Maps; CEP pelos Correios (ViaCEP)</div>
                </div>
              ) : null}
              <div className="input-group" style={{ display: "flex", gap: 8 }}>
                <input
                  className="input-control"
                  style={{ flex: 1 }}
                  placeholder="Número"
                  value={numero}
                  onChange={(e) => editarNumero(e.target.value)}
                />
                <input
                  className="input-control"
                  style={{ flex: 2 }}
                  placeholder="Complemento (opcional)"
                  value={complemento}
                  onChange={(e) => editarComplemento(e.target.value)}
                />
              </div>
              <div className="input-group">
                <input
                  className={`input-control ${bairroBloqueado ? "is-readonly" : ""}`}
                  placeholder="Bairro"
                  value={bairro}
                  readOnly={bairroBloqueado}
                  onChange={(e) => { if (!bairroBloqueado) editarEndereco(setBairro, e.target.value); }}
                  title={bairroBloqueado ? "Bairro preenchido pela busca do endereço e bloqueado para evitar alterações." : "O bairro será preenchido ao selecionar uma rua ou CEP."}
                />
              </div>
              <div className="input-group" style={{ display: "flex", gap: 8 }}>
                <input
                  className="input-control"
                  style={{ flex: 3 }}
                  placeholder="Cidade"
                  value={cidade}
                  onChange={(e) => editarEndereco(setCidade, e.target.value)}
                />
                <input
                  className="input-control"
                  style={{ flex: 1 }}
                  maxLength={2}
                  placeholder="UF"
                  value={uf}
                  onChange={(e) => editarEndereco(setUf, e.target.value.toUpperCase())}
                />
              </div>

              <button
                type="button"
                className="btn-calculate"
                onClick={calcularPeloBotao}
                disabled={calc.status === "loading"}
              >
                {calc.status === "loading" ? "Calculando..." : "Calcular taxa de entrega"}
              </button>

              {calc.status === "loading" ? (
                <div className="notice notice-info">⏳ {calc.mensagem}</div>
              ) : null}

              {kmAtual !== null ? (
                <div className="notice notice-info">
                  <div className="notice-distance">
                    <span>
                      📍{" "}
                      { `Distância: ~${fmtKm(kmAtual)} km${calc.estimada ? " (estimada)" : ""}` }
                    </span>
                    <span className="notice-freight">
                      {frete ? money(frete.taxa) : "—"}
                    </span>
                  </div>
                  <span>
                    {!pagamento
                      ? "A taxa pode mudar conforme a forma de pagamento."
                      : frete?.cobraRetorno
                        ? "Inclui o retorno do motoboy (cartão/dinheiro)."
                        : "Taxa de ida (Pix, sem taxa de retorno)."}
                  </span>
                </div>
              ) : null}

              {calc.status === "fora" ? (
                <div className="notice notice-error">
                  <span>
                    Esse endereço fica a ~{calc.km !== null ? fmtKm(calc.km) : "?"} km, fora da nossa
                    área de entrega (até {LIMITE_KM} km). Escolha retirada
                    {whatsLoja ? " ou fale com a loja:" : "."}
                  </span>
                  {whatsLoja ? (
                    <a
                      href={`https://api.whatsapp.com/send?phone=${whatsLoja}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Falar com a loja no WhatsApp
                    </a>
                  ) : null}
                </div>
              ) : null}

              {calc.status === "erro" && calc.mensagem ? (
                <div className="notice notice-warning">{calc.mensagem}</div>
              ) : null}

            </div>
          ) : null}

          <div className="form-section">
            <h3>💳 Forma de Pagamento</h3>
            <div className="input-group">
              <select
                className="input-control"
                value={pagamento}
                onChange={(e) => setPagamento(e.target.value)}
              >
                <option value="">Selecione...</option>
                <option value="Pix">Pix{tipo === "entrega" ? " — sem taxa de retorno" : ""}</option>
                <option value="Cartão">
                  Cartão{tipo === "entrega" ? " — com taxa de retorno do motoboy" : ""}
                </option>
                <option value="Dinheiro">
                  Dinheiro{tipo === "entrega" ? " — com taxa de retorno do motoboy" : ""}
                </option>
              </select>
            </div>
            {pagamento === "Dinheiro" ? (
              <div className="input-group">
                <input
                  className="input-control"
                  placeholder="Precisa de troco para quanto? (Ex: 100)"
                  value={troco}
                  onChange={(e) => setTroco(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          <div className="receipt-card">
            <div className="receipt-line">
              <span>Subtotal</span>
              <span>{money(subtotal)}</span>
            </div>
            {tipo === "entrega" ? (
              <div className="receipt-line">
                <span>Taxa de entrega</span>
                <span>{frete ? money(frete.taxa) : "a calcular"}</span>
              </div>
            ) : null}
            {tipo === "entrega" && sobretaxaAplicada > 0 ? (
              <div className="receipt-line">
                <span>{store?.surcharge_label}</span>
                <span>{money(sobretaxaAplicada)}</span>
              </div>
            ) : null}
            {adicionalCartaoCentos > 0 ? (
              <div className="receipt-line">
                <span>Adicional do cartão ({centosEquivalentesTexto} cento(s) equivalente(s))</span>
                <span>{money(adicionalCartaoCentos)}</span>
              </div>
            ) : null}
            <div className="receipt-total">
              <span>Total</span>
              <span>{money(subtotal + taxaTotal)}</span>
            </div>
          </div>

          <button className="btn-whatsapp" onClick={() => void sendOrder()} disabled={enviando || horarios.length === 0 || (dataPedido === dataLocalRioBranco() && !aberto)}>
            {horarios.length === 0
              ? "Não há horários disponíveis nesta data"
              : !aberto && dataPedido === dataLocalRioBranco()
                ? "Loja fechada para pedidos de hoje"
              : enviando
                ? "Registrando pedido..."
                : "Enviar Pedido no WhatsApp"}
          </button>
        </div>
      </div>
    </div>
  );
}
