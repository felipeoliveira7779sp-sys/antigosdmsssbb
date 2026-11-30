// ====================================================================
// FRETE POR DISTÂNCIA + CEP — Bella Salgadinhos
// Coloque este arquivo em: src/lib/frete.ts
// ====================================================================

export type CoordenadaGeo = { lat: number; lon: number };

export type FaixaFrete = { minKm: number; maxKm: number; base: number; retorno: number };

// Tabela enviada pelo cliente.
//  - base    = taxa de ida (paga no Pix)
//  - retorno = taxa quando o pagamento é Cartão ou Dinheiro (inclui o retorno do motoboy)
// Retorno para cartão e dinheiro: valor de ida acrescido de 30%.
export const TABELA_FRETE: FaixaFrete[] = [
  { minKm: 0, maxKm: 1, base: 6.0, retorno: 7.8 },
  { minKm: 1, maxKm: 2, base: 7.0, retorno: 9.1 },
  { minKm: 2, maxKm: 3.5, base: 8.0, retorno: 10.4 },
  { minKm: 3.5, maxKm: 5.5, base: 10.0, retorno: 13.0 },
  { minKm: 5.5, maxKm: 7.0, base: 11.0, retorno: 14.3 },
  { minKm: 7.0, maxKm: 9.0, base: 13.0, retorno: 16.9 },
  { minKm: 9.0, maxKm: 12.0, base: 15.0, retorno: 19.5 },
  { minKm: 12.0, maxKm: 15.0, base: 17.0, retorno: 22.1 },
  { minKm: 15.0, maxKm: 17.0, base: 19.0, retorno: 24.7 },
];

// Acima disso a loja não entrega
export const LIMITE_KM = 17;

export function buscarFaixa(km: number): FaixaFrete | null {
  if (!Number.isFinite(km) || km < 0 || km > LIMITE_KM) return null;
  return TABELA_FRETE.find((f) => km <= f.maxKm) ?? null;
}

export function cobraTaxaDeRetorno(pagamento: string) {
  return pagamento === "Cartão" || pagamento === "Dinheiro";
}

export function calcularTaxaEntrega(
  km: number,
  pagamento: string,
): { taxa: number; faixa: FaixaFrete; cobraRetorno: boolean } | null {
  const faixa = buscarFaixa(km);
  if (!faixa) return null;
  const cobraRetorno = cobraTaxaDeRetorno(pagamento);
  return { taxa: cobraRetorno ? faixa.retorno : faixa.base, faixa, cobraRetorno };
}

// ---------------------------------------------------------------------
// CEP
// ---------------------------------------------------------------------
export function limparCep(v: string) {
  return v.replace(/\D/g, "").slice(0, 8);
}

export function formatarCep(v: string) {
  const d = limparCep(v);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

async function fetchComTimeout(url: string, ms = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const arredondar1 = (n: number) => Math.round(n * 10) / 10;

function numeroValido(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) && n !== 0 ? n : null;
}

export type EnderecoCep = {
  cep: string;
  rua: string;
  bairro: string;
  cidade: string;
  uf: string;
  lat: number | null;
  lon: number | null;
};

type BrasilApiCep = {
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  location?: { coordinates?: { latitude?: string | number; longitude?: string | number } };
};

type ViaCepResp = {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
};

// 1) BrasilAPI v2 (traz o endereço e, quando existe, as coordenadas do CEP)
// 2) ViaCEP como reserva (só o endereço)
export async function buscarCep(cep: string): Promise<EnderecoCep> {
  const limpo = limparCep(cep);
  if (limpo.length !== 8) throw new Error("Digite o CEP com 8 números.");

  try {
    const r = await fetchComTimeout(`https://brasilapi.com.br/api/cep/v2/${limpo}`);
    if (r.ok) {
      const d = (await r.json()) as BrasilApiCep;
      return {
        cep: limpo,
        rua: d.street ?? "",
        bairro: d.neighborhood ?? "",
        cidade: d.city ?? "",
        uf: d.state ?? "",
        lat: numeroValido(d.location?.coordinates?.latitude),
        lon: numeroValido(d.location?.coordinates?.longitude),
      };
    }
  } catch {
    // segue para o ViaCEP
  }

  let r2: Response;
  try {
    r2 = await fetchComTimeout(`https://viacep.com.br/ws/${limpo}/json/`);
  } catch {
    throw new Error("Não foi possível consultar o CEP agora. Preencha o endereço manualmente.");
  }
  if (!r2.ok) throw new Error("CEP não encontrado. Confira os números ou preencha manualmente.");
  const d2 = (await r2.json()) as ViaCepResp;
  if (d2.erro) throw new Error("CEP não encontrado. Confira os números ou preencha manualmente.");
  return {
    cep: limpo,
    rua: d2.logradouro ?? "",
    bairro: d2.bairro ?? "",
    cidade: d2.localidade ?? "",
    uf: d2.uf ?? "",
    lat: null,
    lon: null,
  };
}

// ---------------------------------------------------------------------
// Google Maps: geocodificação, autocomplete e rotas
// ---------------------------------------------------------------------
import {
  buscarSugestoesGoogle,
  distanciaRotaGoogle,
  geocodificarEnderecoGoogle,
} from "./google-maps";

export type DadosEndereco = {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  coords: CoordenadaGeo | null;
  coordsOrigem?: "gps" | "cep";
  cep?: string;
};

export type SugestaoRua = {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  label: string;
  lat: number | null;
  lon: number | null;
  cep?: string;
  googlePrediction?: unknown;
};

// Sugestões de logradouro e endereço fornecidas pelo Google Places.
export async function buscarSugestoesRua(
  texto: string,
  cidade = "Rio Branco",
  uf = "AC",
  origem?: CoordenadaGeo,
): Promise<SugestaoRua[]> {
  return buscarSugestoesGoogle(texto, cidade, uf, origem);
}

export async function resolverCoordenadas(
  p: DadosEndereco,
): Promise<{ coords: CoordenadaGeo; estimada: boolean } | null> {
  // GPS do dispositivo sempre tem prioridade e não é substituído por geocodificação.
  if (p.coordsOrigem === "gps" && p.coords &&
      Number.isFinite(p.coords.lat) && Number.isFinite(p.coords.lon)) {
    return { coords: p.coords, estimada: false };
  }

  // Google Geocoding valida rua, bairro, número e CEP quando disponíveis.
  if (p.rua.trim()) {
    try {
      const resultado = await geocodificarEnderecoGoogle(
        p.rua, p.numero, p.bairro, p.cidade, p.uf, p.cep ?? "",
      );
      if (resultado) return { coords: resultado.coords, estimada: resultado.estimada };
    } catch {
      // Se a geocodificação falhar, ainda pode existir uma coordenada postal confiável.
    }
  }

  // Não usar o ponto genérico do CEP como se fosse a residência quando há número.
  // Isso evita cobrar um frete baseado no centro do CEP em vez da casa do cliente.
  if (p.numero.trim()) return null;

  // Último recurso para endereços sem número: coordenada do CEP (trecho postal).
  if (p.coords && Number.isFinite(p.coords.lat) && Number.isFinite(p.coords.lon)) {
    return { coords: p.coords, estimada: true };
  }
  return null;
}

function distanciaLinhaReta(a: CoordenadaGeo, b: CoordenadaGeo) {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

// Distância de carro calculada pelo Routes Library do Google Maps.
export async function distanciaRota(
  origem: CoordenadaGeo,
  destino: CoordenadaGeo,
): Promise<{ km: number; estimada: boolean }> {
  try {
    const km = await distanciaRotaGoogle(origem, destino);
    return { km: arredondar1(km), estimada: false };
  } catch {
    // Mantém o pedido possível, mas sinaliza claramente que foi estimativa.
    return { km: arredondar1(distanciaLinhaReta(origem, destino) * 1.3), estimada: true };
  }
}

export async function calcularKmEntrega(
  origem: CoordenadaGeo,
  p: DadosEndereco,
): Promise<{ km: number; estimada: boolean; coords: CoordenadaGeo }> {
  const destino = await resolverCoordenadas(p);
  if (!destino) throw new Error("Não consegui localizar esse endereço no mapa.");
  const rota = await distanciaRota(origem, destino.coords);
  return { ...rota, coords: destino.coords, estimada: destino.estimada || rota.estimada };
}