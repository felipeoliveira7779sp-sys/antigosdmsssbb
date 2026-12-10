import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

function checkPassword(password: string) {
  const expected = process.env["ADMIN_PASSWORD"];
  if (!expected) {
    throw new Error(
      "Configuração do painel incompleta: ADMIN_PASSWORD não está configurada no servidor.",
    );
  }
  // Remove espaços acidentais no início/fim sem alterar espaços internos.
  if (password.trim() !== expected.trim()) {
    throw new Error("Senha incorreta");
  }
}

async function admin() {
  const { getSupabaseAdmin } = await import("@/lib/supabase-admin.server");
  return getSupabaseAdmin();
}

async function checkOwnerPassword(password: string) {
  const expected = process.env["OWNER_PANEL_PASSWORD"];
  if (!expected) {
    throw new Error("O acesso do Painel do Dono ainda não foi configurado. Defina OWNER_PANEL_PASSWORD nas variáveis de ambiente do projeto.");
  }
  const { timingSafeEqual } = await import("node:crypto");
  const supplied = Buffer.from(password);
  const configured = Buffer.from(expected);
  if (supplied.length !== configured.length || !timingSafeEqual(supplied, configured)) {
    throw new Error("Senha do Painel do Dono incorreta.");
  }
}

const ownerPanelLoginSchema = z.object({ password: z.string().min(1).max(100) });
export const loginOwnerPanel = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ownerPanelLoginSchema.parse(d))
  .handler(async ({ data }) => {
    await checkOwnerPassword(data.password);
    return { ok: true };
  });


const photonSearchSchema = z.object({ input: z.string().trim().min(3).max(180) });

const ufPorEstado: Record<string, string> = {
  Acre: "AC", Alagoas: "AL", Amapá: "AP", Amazonas: "AM", Bahia: "BA",
  Ceará: "CE", "Distrito Federal": "DF", "Espírito Santo": "ES", Goiás: "GO",
  Maranhão: "MA", "Mato Grosso": "MT", "Mato Grosso do Sul": "MS",
  "Minas Gerais": "MG", Pará: "PA", Paraíba: "PB", Paraná: "PR",
  Pernambuco: "PE", Piauí: "PI", "Rio de Janeiro": "RJ",
  "Rio Grande do Norte": "RN", "Rio Grande do Sul": "RS", Rondônia: "RO",
  Roraima: "RR", "Santa Catarina": "SC", "São Paulo": "SP", Sergipe: "SE",
  Tocantins: "TO",
};

export const buscarLocaisGratuitos = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => photonSearchSchema.parse(d))
  .handler(async ({ data }) => {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", data.input);
    url.searchParams.set("lat", "-9.975");
    url.searchParams.set("lon", "-67.824");
    url.searchParams.set("zoom", "12");
    url.searchParams.set("limit", "8");
    url.searchParams.set("countrycode", "BR");

    const response = await fetch(url, {
      headers: { Accept: "application/geo+json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("A busca gratuita de locais está indisponível no momento.");
    const json = await response.json() as {
      features?: {
        properties?: {
          name?: string; street?: string; housenumber?: string; district?: string;
          suburb?: string; neighbourhood?: string; locality?: string; city?: string;
          county?: string; state?: string; countrycode?: string; osm_key?: string; osm_type?: string;
          osm_id?: number | string;
        };
        geometry?: { coordinates?: number[] };
      }[];
    };

    return (json.features ?? []).flatMap((feature, index) => {
      const p = feature.properties ?? {};
      const coordinates = feature.geometry?.coordinates;
      if (p.countrycode && p.countrycode.toUpperCase() !== "BR") return [];
      if (!coordinates || coordinates.length < 2) return [];
      const estado = p.state ?? "";
      const uf = ufPorEstado[estado] ?? (/^[A-Z]{2}$/.test(estado) ? estado : "");
      const nome = p.name ?? "";
      const rua = p.street ?? (p.osm_key === "highway" ? nome : "");
      const bairro = p.district ?? p.suburb ?? p.neighbourhood ?? p.locality ?? "";
      const cidade = p.city ?? p.county ?? "";
      const partes = [nome, rua && rua !== nome ? rua : "", p.housenumber, bairro, cidade, uf || estado]
        .filter((parte, i, all) => Boolean(parte) && all.indexOf(parte) === i);
      const label = partes.join(", ") || nome || rua;
      if (!label) return [];
      return [{
        id: `${p.osm_type ?? "osm"}-${p.osm_id ?? index}`,
        label,
        rua: rua || nome,
        numero: p.housenumber ?? "",
        bairro,
        cidade,
        uf,
        lat: coordinates[1],
        lon: coordinates[0],
      }];
    });
  });

export const loginAdmin = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string }) => z.object({ password: z.string() }).parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    return { ok: true };
  });

const storeSchema = z.object({
  password: z.string(),
  name: z.string().min(1),
  description: z.string(),
  logo_url: z.string().nullable(),
  cover_url: z.string().nullable(),
  whatsapp: z.string(),
  hours_text: z.string(),
  address: z.string(),
  store_lat: z.number().nullable(),
  store_lon: z.number().nullable(),
  open_status: z.enum(["auto", "open", "closed"]),
  surcharge_active: z.boolean(),
  surcharge_amount: z.number().min(0),
  surcharge_label: z.string(),
});

export const saveStore = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => storeSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { password: _pw, ...fields } = data;
    const { data: existing } = await db.from("store_settings").select("id").limit(1).maybeSingle();
    if (existing) {
      const { error } = await db
        .from("store_settings")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await db.from("store_settings").insert(fields);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

const categorySchema = z.object({
  password: z.string(),
  id: z.string().nullable(),
  title: z.string().min(1),
  position: z.number(),
});

export const saveCategory = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => categorySchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    if (data.id) {
      const { error } = await db
        .from("menu_categories")
        .update({ title: data.title, position: data.position })
        .eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await db
        .from("menu_categories")
        .insert({ title: data.title, position: data.position });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const deleteCategory = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string }) =>
    z.object({ password: z.string(), id: z.string() }).parse(d),
  )
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { error } = await db.from("menu_categories").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const productSchema = z.object({
  password: z.string(),
  id: z.string().nullable(),
  category_id: z.string(),
  name: z.string().min(1),
  description: z.string(),
  price: z.number().nullable(),
  image_url: z.string().nullable(),
  sizes: z.array(z.object({ label: z.string(), price: z.number() })),
  flavors: z.array(z.string()),
  single_flavors: z.array(z.string()),
  units_base: z.number().nullable(),
  units_per_flavor: z.number().int().min(1),
  allow_assorted: z.boolean(),
  choice_groups: z.array(z.object({ title: z.string(), options: z.array(z.string()) })),
  active: z.boolean(),
  is_promotion: z.boolean().default(false),
  position: z.number(),
});

export const saveProduct = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => productSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { password: _pw, id, ...fields } = data;
    if (id) {
      const { error } = await db.from("menu_products").update(fields).eq("id", id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await db.from("menu_products").insert(fields);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string }) =>
    z.object({ password: z.string(), id: z.string() }).parse(d),
  )
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { error } = await db.from("menu_products").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const uploadImage = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; fileName: string; contentType: string; base64: string }) =>
    z
      .object({
        password: z.string(),
        fileName: z.string(),
        contentType: z.string(),
        base64: z.string(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    const safeName = data.fileName.replace(/[^a-zA-Z0-9.\-_]/g, "_");
    const path = `${Date.now()}-${safeName}`;
    const { error } = await db.storage
      .from("menu")
      .upload(path, bytes, { contentType: data.contentType, upsert: true });
    if (error) throw new Error(error.message);
    // Bucket "menu" é público: devolve a URL pública permanente
    const { data: pub } = db.storage.from("menu").getPublicUrl(path);
    return { url: pub.publicUrl };
  });

// ================= Pedidos =================
const orderItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  qty: z.number().int().min(1),
  unitPrice: z.number().nonnegative(),
  sizeLabel: z.string().optional().default(""),
  // Quantidade real de unidades por embalagem, preservada no pedido para a cozinha.
  // Opcional para manter compatibilidade com pedidos antigos e integrações anteriores.
  unitsPerPackage: z.number().int().min(0).max(10000).optional().default(0),
  // O cardápio novo envia arrays; string permanece aceita para pedidos antigos.
  flavors: z.union([z.array(z.string()), z.string()]).optional().default([]),
  singleFlavor: z.string().optional().default(""),
  // O cardápio novo envia objeto de escolhas; string permanece aceita para pedidos antigos.
  choices: z.union([z.record(z.string(), z.string()), z.string()]).optional().default({}),
  checklist: z.array(z.string()).optional().default([]),
  obs: z.string().optional().default(""),
});

const BAIRROS_SEM_ENTREGA = ["Belo Jardim I", "Belo Jardim II", "Belo Jardim III", "Cidade do Povo"];
function enderecoEmBairroSemEntrega(endereco: string | null) {
  const normalizar = (texto: string) => texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");
  const enderecoNormalizado = normalizar(endereco ?? "");
  return BAIRROS_SEM_ENTREGA.some((bairro) => enderecoNormalizado.includes(normalizar(bairro)));
}

const orderSchema = z.object({
  customer_name: z.string().trim().min(1).max(120),
  customer_phone: z.string().trim().min(1).max(40),
  order_type: z.enum(["entrega", "retirada"]),
  order_mode: z.enum(["agora", "agendado"]).default("agora"),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().max(10),
  payment_method: z.string().max(40),
  change_for: z.string().max(40).nullable(),
  cep: z.string().max(10).nullable(),
  address: z.string().max(400).nullable(),
  distance_km: z.number().nullable(),
  distance_estimated: z.boolean(),
  delivery_fee: z.number().min(0),
  return_fee_applied: z.boolean(),
  surcharge: z.number().min(0),
  subtotal: z.number().min(0),
  total: z.number().min(0),
  items: z.array(orderItemSchema).min(1).max(100),
});


const kitchenControlStartSchema = z.object({
  password: z.string(),
  candidateStart: z.string().datetime().nullable(),
});

// Retorna um único marco inicial para todos os aparelhos. Se houver um marco
// legado salvo em algum navegador, mantém sempre o mais antigo para não ocultar pedidos.
export const getKitchenControlStart = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => kitchenControlStartSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { data: startedAt, error } = await db.rpc("get_or_init_kitchen_control_start", {
      p_candidate_start: data.candidateStart,
    });
    if (error) throw new Error("Não foi possível sincronizar o início da cozinha: " + error.message);
    return { startedAt: String(startedAt) };
  });

const ordersReportSchema = z.object({
  ownerPassword: z.string().min(1).max(100),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dateField: z.enum(["pedido", "agendada"]).default("pedido"),
});

function nextDateISO(value: string) {
  const [year = 0, month = 1, day = 1] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + 1));
  return date.toISOString().slice(0, 10);
}

// Relatório usa o dia civil de Rio Branco (UTC-05:00), onde a Bella opera.
export const fetchOrdersReport = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ordersReportSchema.parse(d))
  .handler(async ({ data }) => {
    await checkOwnerPassword(data.ownerPassword);
    if (data.endDate < data.startDate) {
      throw new Error("A data final não pode ser anterior à data inicial.");
    }
    const db = await admin();
    const colunaData = data.dateField === "agendada" ? "scheduled_date" : "created_at";
    const start = data.dateField === "agendada"
      ? data.startDate
      : new Date(`${data.startDate}T00:00:00-05:00`).toISOString();
    const end = data.dateField === "agendada"
      ? nextDateISO(data.endDate)
      : new Date(`${nextDateISO(data.endDate)}T00:00:00-05:00`).toISOString();
    const { data: rows, error, count } = await db
      .from("orders")
      .select(
        "id, created_at, customer_name, customer_phone, order_type, order_mode, scheduled_date, scheduled_time, payment_method, payment_confirmed, change_for, cep, address, distance_km, distance_estimated, delivery_fee, surcharge, subtotal, total, items, status, ready_at, dispatched_at, completed_at",
        { count: "exact" },
      )
      .gte(colunaData, start)
      .lt(colunaData, end)
      .order("created_at", { ascending: false })
      .range(0, 4999);
    if (error) throw new Error("Não foi possível carregar os relatórios: " + error.message);
    let dailyClosure = null;
    if (data.dateField === "pedido" && data.startDate === data.endDate) {
      const { data: fechamento, error: erroFechamento } = await db
        .from("daily_sales_closures")
        .select("*")
        .eq("business_date", data.startDate)
        .maybeSingle();
      if (erroFechamento) throw new Error("Não foi possível consultar o fechamento diário: " + erroFechamento.message);
      dailyClosure = fechamento;
    }
    return { orders: rows ?? [], totalCount: count ?? 0, truncated: (count ?? 0) > 5000, dailyClosure };
  });

const closeDailySalesSchema = z.object({
  ownerPassword: z.string().min(1).max(100),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const closeDailySales = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => closeDailySalesSchema.parse(d))
  .handler(async ({ data }) => {
    await checkOwnerPassword(data.ownerPassword);
    const db = await admin();
    const start = new Date(`${data.businessDate}T00:00:00-05:00`).toISOString();
    const end = new Date(`${nextDateISO(data.businessDate)}T00:00:00-05:00`).toISOString();
    const { data: pedidos, error, count } = await db
      .from("orders")
      .select("id, items", { count: "exact" })
      .eq("status", "entregue")
      .gte("created_at", start)
      .lt("created_at", end)
      .range(0, 4999);
    if (error) throw new Error("Não foi possível calcular as vendas finalizadas: " + error.message);
    if ((count ?? 0) > 5000) throw new Error("Este dia possui mais de 5.000 pedidos finalizados. Não foi possível fechar com segurança.");

    let packagesCount = 0;
    let totalUnits = 0;
    let unidentifiedPackages = 0;
    const flavorBreakdown: Record<string, number> = {};
    for (const pedido of pedidos ?? []) {
      for (const item of Array.isArray(pedido.items) ? pedido.items as any[] : []) {
        const quantidade = Math.max(0, Math.floor(Number(item.qty) || 0));
        if (!quantidade) continue;
        packagesCount += quantidade;
        const unidadesInformadas = Number(item.unitsPerPackage ?? item.units_per_package) || 0;
        const texto = [item.sizeLabel, item.size_label, item.name].filter(Boolean).join(" ")
          .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        // Combos aditivos corrigem inclusive pedidos antigos gravados com 50 por engano.
        const partesCombo = /\+/.test(texto)
          ? [...texto.matchAll(/\b(\d{1,3})\s*(?:unidades?|un|salgados?|pastel(?:es)?|mistos?|coxinhas?|quibes?)\b/g)]
              .map((match) => Number(match[1])).filter((n) => n > 0 && n <= 100)
          : [];
        const unidadesPorPacote = partesCombo.length >= 2
          ? partesCombo.reduce((total, n) => total + n, 0)
          : unidadesInformadas > 0 ? unidadesInformadas
            : /meio\s*cento|1\s*\/\s*2\s*cento|\b50\b/.test(texto) ? 50
              : /\bcento\b|\b100\b/.test(texto) ? 100 : 0;
        if (!unidadesPorPacote) {
          unidentifiedPackages += quantidade;
          continue;
        }
        const unidades = unidadesPorPacote * quantidade;
        totalUnits += unidades;
        const sabores = [
          ...(Array.isArray(item.flavors) ? item.flavors : typeof item.flavors === "string" ? [item.flavors] : []),
          ...(item.singleFlavor ? [String(item.singleFlavor)] : []),
        ].map((sabor: any) => String(sabor).trim()).filter(Boolean);
        for (const sabor of sabores) flavorBreakdown[sabor] = (flavorBreakdown[sabor] ?? 0) + unidades;
      }
    }

    const snapshot = {
      business_date: data.businessDate,
      orders_count: pedidos?.length ?? 0,
      packages_count: packagesCount,
      total_units: totalUnits,
      total_centos: Number((totalUnits / 100).toFixed(2)),
      unidentified_packages: unidentifiedPackages,
      flavor_breakdown: flavorBreakdown,
    };
    const { data: inserido, error: erroInsercao } = await db
      .from("daily_sales_closures")
      .insert(snapshot)
      .select("*")
      .maybeSingle();
    if (!erroInsercao && inserido) return { closure: inserido, alreadyClosed: false };
    if (erroInsercao?.code !== "23505") {
      throw new Error("Não foi possível salvar o fechamento diário: " + (erroInsercao?.message ?? "erro desconhecido"));
    }
    const { data: existente, error: erroConsulta } = await db
      .from("daily_sales_closures")
      .select("*")
      .eq("business_date", data.businessDate)
      .single();
    if (erroConsulta || !existente) throw new Error("O dia já estava fechado, mas não foi possível recuperar o fechamento salvo.");
    return { closure: existente, alreadyClosed: true };
  });


// A cozinha continua usando a senha normal do Painel de Gestão.
// O relatório financeiro, separado no Painel do Dono, usa outra autenticação.
const kitchenOrdersSchema = z.object({
  password: z.string().min(1).max(100),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const fetchKitchenOrders = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => kitchenOrdersSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    if (data.endDate < data.startDate) {
      throw new Error("A data final não pode ser anterior à data inicial.");
    }
    const db = await admin();
    const { data: rows, error, count } = await db
      .from("orders")
      .select(
        "id, created_at, customer_name, customer_phone, order_type, order_mode, scheduled_date, scheduled_time, payment_method, payment_confirmed, change_for, cep, address, distance_km, distance_estimated, delivery_fee, surcharge, subtotal, total, items, status, ready_at, dispatched_at, completed_at",
        { count: "exact" },
      )
      .gte("scheduled_date", data.startDate)
      .lt("scheduled_date", nextDateISO(data.endDate))
      .order("created_at", { ascending: false })
      .range(0, 4999);
    if (error) throw new Error("Não foi possível carregar os pedidos da cozinha: " + error.message);
    return { orders: rows ?? [], totalCount: count ?? 0, truncated: (count ?? 0) > 5000 };
  });


const archiveUnconfirmedOrdersSchema = z.object({
  password: z.string(),
  orderIds: z.array(z.string().uuid()).max(5000),
});

export const archiveUnconfirmedOrders = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => archiveUnconfirmedOrdersSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const ids = [...new Set(data.orderIds)];
    if (!ids.length) return { archived: 0 };
    const db = await admin();
    const { data: atualizados, error } = await db
      .from("orders")
      .update({ status: "sem_baixa" })
      .in("id", ids)
      .not("status", "in", '("entregue","cancelado","sem_baixa")')
      .select("id");
    if (error) throw new Error("Não foi possível arquivar pedidos antigos: " + error.message);
    return { archived: atualizados?.length ?? 0 };
  });

const updateOrderStatusSchema = z.object({
  password: z.string(),
  orderId: z.string().uuid(),
  status: z.enum(["novo", "em_preparo", "pronto", "em_entrega", "entregue", "sem_baixa"]),
});

export const updateOrderStatus = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => updateOrderStatusSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const agora = new Date().toISOString();
    const atualizacao: { status: string; ready_at?: string | null; dispatched_at?: string | null; completed_at?: string | null } = { status: data.status };
    if (data.status === "pronto") {
      atualizacao.ready_at = agora;
      atualizacao.dispatched_at = null;
      atualizacao.completed_at = null;
    } else if (data.status === "em_entrega") {
      atualizacao.dispatched_at = agora;
      atualizacao.completed_at = null;
    } else if (data.status === "entregue") {
      atualizacao.completed_at = agora;
    } else if (data.status === "novo" || data.status === "em_preparo") {
      atualizacao.ready_at = null;
      atualizacao.dispatched_at = null;
      atualizacao.completed_at = null;
    }
    const { error } = await db.from("orders").update(atualizacao).eq("id", data.orderId);
    if (error) throw new Error("Não foi possível atualizar a etapa do pedido: " + error.message);
    return { ok: true };
  });

const updateOrderDetailsSchema = z.object({
  password: z.string().min(1).max(100),
  orderId: z.string().uuid(),
  orderMode: z.enum(["agora", "agendado"]),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  paymentMethod: z.enum(["Pix", "Dinheiro", "Cartão"]),
  itemQuantities: z.array(z.number().int().min(0).max(999)).max(100),
  items: z.array(orderItemSchema).min(1).max(100).optional(),
});
export const updateOrderDetails = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => updateOrderDetailsSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { data: pedido, error: erroPedido } = await db.from("orders")
      .select("id, status, order_type, order_mode, scheduled_date, scheduled_time, payment_method, change_for, distance_km, delivery_fee, return_fee_applied, surcharge, subtotal, total, items")
      .eq("id", data.orderId).single();
    if (erroPedido || !pedido) throw new Error("Pedido não encontrado.");
    if (["entregue", "cancelado", "sem_baixa"].includes(String(pedido.status))) {
      throw new Error("Não é possível editar um pedido finalizado, cancelado ou arquivado.");
    }
    const mesmoHorarioAtual = pedido.order_mode === "agendado"
      && String(pedido.scheduled_date) === data.scheduledDate
      && String(pedido.scheduled_time ?? "").slice(0, 2) === data.scheduledTime.slice(0, 2);
    if (data.orderMode === "agendado" && !mesmoHorarioAtual) {
      const { data: bloqueio, error: erroBloqueio } = await db.from("closed_order_slots")
        .select("scheduled_hour")
        .eq("scheduled_date", data.scheduledDate)
        .eq("scheduled_hour", data.scheduledTime.slice(0, 2) + ":00")
        .maybeSingle();
      if (erroBloqueio) throw new Error("Não foi possível verificar a disponibilidade do horário.");
      if (bloqueio) throw new Error("Esse horário está fechado para novos pedidos. Escolha outro horário.");
    }

    const itensOriginais = Array.isArray(pedido.items) ? pedido.items : [];
    if (data.itemQuantities.length !== itensOriginais.length) {
      throw new Error("A lista de produtos mudou. Atualize a cozinha e tente novamente.");
    }
    const itensAtualizados = data.items ?? itensOriginais
      .map((item: any, index: number) => ({ ...item, qty: data.itemQuantities[index] }))
      .filter((item: any) => item.qty > 0);
    if (!itensAtualizados.length) throw new Error("O pedido precisa ter pelo menos um produto. Para desistência, use Cancelar pedido.");
    const pagamentoNovo = data.paymentMethod.toLowerCase();
    const subtotalBase = itensAtualizados.reduce((total: number, item: any) =>
      total + (Math.max(0, Number(item.unitPrice ?? item.unit_price) || 0) * item.qty), 0);
    const centos = itensAtualizados.reduce((total: number, item: any) => {
      const tamanho = String(item.sizeLabel ?? item.size_label ?? "").toLowerCase();
      const unidadesSalvas = Number(item.unitsPerPackage ?? item.units_per_package) || 0;
      const unidades = unidadesSalvas > 0 ? unidadesSalvas
        : /meio.?cento|50\s*(unidades|unid)?/.test(tamanho) ? 50
          : /cento|100\s*(unidades|unid)?/.test(tamanho) ? 100 : 0;
      return total + (unidades * item.qty) / 100;
    }, 0);
    const adicionalCartaoNovo = pagamentoNovo.includes("cart") ? centos : 0;
    const novoSubtotal = Number((subtotalBase + adicionalCartaoNovo).toFixed(2));

    let novoFrete = Number(pedido.delivery_fee) || 0;
    let novoRetorno = Boolean(pedido.return_fee_applied);
    if (pedido.order_type === "entrega" && Number(pedido.distance_km) > 0) {
      const { calcularTaxaEntrega } = await import("@/lib/frete");
      const calculado = calcularTaxaEntrega(Number(pedido.distance_km), data.paymentMethod);
      if (calculado) {
        novoFrete = calculado.taxa;
        novoRetorno = calculado.cobraRetorno;
      }
    }
    const novoTotal = Number((novoSubtotal + novoFrete + (Number(pedido.surcharge) || 0)).toFixed(2));
    const { error } = await db.from("orders").update({
      order_mode: data.orderMode,
      scheduled_date: data.scheduledDate,
      scheduled_time: data.scheduledTime,
      payment_method: data.paymentMethod,
      change_for: data.paymentMethod === "Dinheiro" ? pedido.change_for : null,
      items: itensAtualizados,
      subtotal: novoSubtotal,
      delivery_fee: novoFrete,
      return_fee_applied: novoRetorno,
      total: novoTotal,
    }).eq("id", data.orderId);
    if (error) throw new Error("Não foi possível salvar as alterações: " + error.message);
    return { ok: true, total: novoTotal };
  });

const updateOrderPaymentSchema = z.object({
  password: z.string(),
  orderId: z.string().uuid(),
  paymentConfirmed: z.boolean(),
});

export const updateOrderPayment = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => updateOrderPaymentSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { error } = await db
      .from("orders")
      .update({ payment_confirmed: data.paymentConfirmed })
      .eq("id", data.orderId);
    if (error) throw new Error("Não foi possível atualizar a confirmação do pagamento: " + error.message);
    return { ok: true, paymentConfirmed: data.paymentConfirmed };
  });

const setOrderCanceledSchema = z.object({ password: z.string(), orderId: z.string().min(1) });

export const deleteOrderFromKitchen = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => setOrderCanceledSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { error } = await db.from("orders").delete().eq("id", data.orderId);
    if (error) throw new Error("Não foi possível excluir o pedido: " + error.message);
    return { ok: true };
  });

const cancelOrderFromKitchenSchema = z.object({ password: z.string().min(1).max(100), orderId: z.string().uuid() });
export const cancelOrderFromKitchen = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => cancelOrderFromKitchenSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    const { data: updated, error } = await db.from("orders")
      .update({ status: "cancelado" })
      .eq("id", data.orderId)
      .not("status", "in", '("entregue","cancelado","sem_baixa")')
      .select("id")
      .maybeSingle();
    if (error) throw new Error("Não foi possível cancelar o pedido: " + error.message);
    if (!updated) throw new Error("Este pedido já foi finalizado, cancelado ou arquivado.");
    return { ok: true };
  });

const cancelOrderFromReportSchema = z.object({ ownerPassword: z.string().min(1).max(100), orderId: z.string().uuid() });
export const cancelOrderFromReport = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => cancelOrderFromReportSchema.parse(d))
  .handler(async ({ data }) => {
    await checkOwnerPassword(data.ownerPassword);
    const db = await admin();
    const { error } = await db.from("orders").update({ status: "cancelado" }).eq("id", data.orderId);
    if (error) throw new Error("Não foi possível marcar o pedido como cancelado: " + error.message);
    return { ok: true };
  });

const closedOrderSlotsReadSchema = z.object({ startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export const getClosedOrderSlots = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => closedOrderSlotsReadSchema.parse(d))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: rows, error } = await db
      .from("closed_order_slots")
      .select("scheduled_date, scheduled_hour")
      .gte("scheduled_date", data.startDate)
      .order("scheduled_date", { ascending: true });
    if (error) throw new Error("Não foi possível consultar os horários fechados: " + error.message);
    return rows ?? [];
  });

const setClosedOrderSlotSchema = z.object({
  password: z.string().min(1).max(100),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledHour: z.string().regex(/^(0[8-9]|1[0-8]):00$/),
  closed: z.boolean(),
});
export const setClosedOrderSlot = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => setClosedOrderSlotSchema.parse(d))
  .handler(async ({ data }) => {
    checkPassword(data.password);
    const db = await admin();
    if (data.closed) {
      const { error } = await db.from("closed_order_slots").upsert({
        scheduled_date: data.scheduledDate,
        scheduled_hour: data.scheduledHour,
      }, { onConflict: "scheduled_date,scheduled_hour" });
      if (error) throw new Error("Não foi possível fechar esse horário: " + error.message);
    } else {
      const { error } = await db.from("closed_order_slots")
        .delete()
        .eq("scheduled_date", data.scheduledDate)
        .eq("scheduled_hour", data.scheduledHour);
      if (error) throw new Error("Não foi possível reabrir esse horário: " + error.message);
    }
    return { ok: true };
  });

function horarioAtualRioBranco() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Rio_Branco",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "00";
  return {
    data: `${valor("year")}-${valor("month")}-${valor("day")}`,
    minutos: Number(valor("hour")) * 60 + Number(valor("minute")),
  };
}

export const createOrder = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => orderSchema.parse(d))
  .handler(async ({ data }) => {
    const { createHash, randomBytes } = await import("node:crypto");
    const db = await admin();
    if (data.order_type === "entrega" && enderecoEmBairroSemEntrega(data.address)) {
      throw new Error("No momento, não realizamos entregas para este bairro. Escolha retirada ou informe outro endereço.");
    }
    if (data.order_mode === "agora") {
      // Pedido imediato tem previsão de preparo entre 40 e 70 minutos.
      // Se essa janela coincidir com uma faixa fechada pela loja, não aceitar
      // o pedido para agora; caso contrário ele entraria em um horário lotado.
      const agora = horarioAtualRioBranco();
      const inicioPrevisto = agora.minutos + 40;
      const fimPrevisto = agora.minutos + 70;
      const { data: bloqueios, error: erroBloqueios } = await db
        .from("closed_order_slots")
        .select("scheduled_hour")
        .eq("scheduled_date", agora.data);
      if (erroBloqueios) {
        console.error("createOrder immediate closed slot check", erroBloqueios);
        throw new Error("Não foi possível confirmar a disponibilidade para pedidos imediatos. Tente novamente.");
      }
      const coincideComHorarioFechado = (bloqueios ?? []).some((slot: any) => {
        if (slot.scheduled_hour === "DIA_TODO") return true;
        const [hora = "0"] = String(slot.scheduled_hour ?? "").split(":");
        const inicioSlot = Number(hora) * 60;
        if (!Number.isFinite(inicioSlot)) return false;
        const fimSlot = inicioSlot + 60;
        return inicioSlot < fimPrevisto && fimSlot > inicioPrevisto;
      });
      if (coincideComHorarioFechado) {
        throw new Error("No momento, a previsão de 40 a 70 minutos coincide com um horário que a loja já deixou indisponível. Escolha um horário futuro disponível para agendar seu pedido.");
      }
    }
    if (data.order_mode === "agendado") {
      const horaFechada = String(data.scheduled_time).slice(0, 2) + ":00";
      const { data: bloqueio, error: erroBloqueio } = await db
        .from("closed_order_slots")
        .select("scheduled_hour")
        .eq("scheduled_date", data.scheduled_date)
        .eq("scheduled_hour", horaFechada)
        .maybeSingle();
      if (erroBloqueio) {
        console.error("createOrder closed slot check", erroBloqueio);
        throw new Error("Não foi possível confirmar a disponibilidade desse horário. Tente novamente.");
      }
      if (bloqueio) throw new Error("Esse horário acabou de ser fechado pela loja. Escolha outro horário, por favor.");
    }
    const trackingToken = randomBytes(32).toString("hex");
    const trackingTokenHash = createHash("sha256").update(trackingToken).digest("hex");
    const { data: row, error } = await db
      .from("orders")
      .insert({ ...data, tracking_token_hash: trackingTokenHash })
      .select("id")
      .single();
    if (error || !row) {
      console.error("createOrder", error);
      throw new Error("Não foi possível registrar o pedido. Tente novamente.");
    }
    return { id: row.id as string, trackingToken };
  });

const orderTrackingSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i),
});

const orderHistorySchema = z.object({ tokens: z.array(z.string().regex(/^[a-f0-9]{64}$/i)).max(50) });

export const getOrdersHistory = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => orderHistorySchema.parse(d))
  .handler(async ({ data }) => {
    if (!data.tokens.length) return [];
    const { createHash } = await import("node:crypto");
    const tokenByHash = new Map(data.tokens.map((token) => [
      createHash("sha256").update(token.toLowerCase()).digest("hex"), token.toLowerCase(),
    ]));
    const db = await admin();
    const { data: orders, error } = await db.from("orders")
      .select("id, tracking_token_hash, status, order_type, order_mode, scheduled_date, scheduled_time, created_at, ready_at, dispatched_at, completed_at, items, subtotal, delivery_fee, surcharge, total, payment_method")
      .in("tracking_token_hash", [...tokenByHash.keys()])
      .order("created_at", { ascending: false }).limit(50);
    if (error) throw new Error("Não foi possível carregar seu histórico agora.");
    return (orders ?? []).map(({ tracking_token_hash, ...order }) => ({
      ...order, trackingToken: tokenByHash.get(tracking_token_hash) ?? null,
    }));
  });

export const getOrderTracking = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => orderTrackingSchema.parse(d))
  .handler(async ({ data }) => {
    const { createHash } = await import("node:crypto");
    const tokenHash = createHash("sha256").update(data.token.toLowerCase()).digest("hex");
    const db = await admin();
    const { data: order, error } = await db
      .from("orders")
      .select("status, order_type, order_mode, scheduled_date, scheduled_time, created_at, ready_at, dispatched_at, completed_at")
      .eq("tracking_token_hash", tokenHash)
      .maybeSingle();
    if (error) throw new Error("Não foi possível consultar o acompanhamento agora.");
    if (!order) return null;
    return order;
  });
