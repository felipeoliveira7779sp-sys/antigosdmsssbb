import type { CoordenadaGeo, SugestaoRua } from "./frete";
import { obterGoogleMapsApiKey } from "./google-maps.functions";

type MapsNamespace = { importLibrary: (name: string) => Promise<unknown> };
type MapsWindow = Window & {
  google?: { maps?: MapsNamespace };
  __bellaGoogleMapsInit?: () => void;
};
type LatLngValue = { lat: () => number; lng: () => number };
type AddressComponent = { long_name?: string; short_name?: string; longText?: string; shortText?: string; types: string[] };
type GeocoderResult = {
  formatted_address?: string;
  address_components?: AddressComponent[];
  geometry?: { location?: LatLngValue };
  types?: string[];
};
type GeocoderLibrary = {
  Geocoder: new () => {
    geocode: (request: { address?: string; location?: { lat: number; lng: number } }) => Promise<{ results: GeocoderResult[] }>;
  };
};
type PlacesLibrary = {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: Record<string, unknown>) => Promise<{
      suggestions: { placePrediction?: {
        placeId: string;
        text: { toString: () => string };
        toPlace: () => {
          fetchFields: (request: { fields: string[] }) => Promise<void>;
          addressComponents?: AddressComponent[];
          formattedAddress?: string;
          location?: LatLngValue;
        };
      } }[];
    }>;
  };
};
type RoutesLibrary = {
  Route: {
    computeRoutes: (request: Record<string, unknown>) => Promise<{
      routes?: { distanceMeters?: number }[];
    }>;
  };
};

let mapsPromise: Promise<MapsNamespace> | null = null;
let apiKeyPromise: Promise<string> | null = null;
let placesToken: unknown = null;

async function obterChaveGoogleMaps(): Promise<string> {
  // Mantém compatibilidade com ambientes locais que já usam a variável Vite.
  const chaveLocal = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim();
  if (chaveLocal) return chaveLocal;

  // No Lovable, a chave é cadastrada como GOOGLE_MAPS_API_KEY em Project Settings → Secrets.
  if (!apiKeyPromise) {
    apiKeyPromise = obterGoogleMapsApiKey().catch((error: unknown) => {
      apiKeyPromise = null;
      throw error;
    });
  }
  return apiKeyPromise;
}

async function carregarMaps(): Promise<MapsNamespace> {
  if (typeof window === "undefined") throw new Error("O Google Maps só pode ser carregado no navegador.");
  const w = window as MapsWindow;
  if (w.google?.maps?.importLibrary) return w.google.maps;

  if (!mapsPromise) {
    mapsPromise = (async () => {
      const apiKey = await obterChaveGoogleMaps();
      return new Promise<MapsNamespace>((resolve, reject) => {
        const existente = document.querySelector<HTMLScriptElement>('script[data-bella-google-maps="true"]');
        if (existente) {
          existente.addEventListener("load", () => {
            const maps = (window as MapsWindow).google?.maps;
            if (maps?.importLibrary) resolve(maps);
            else reject(new Error("O Google Maps carregou, mas a inicialização não foi concluída. Atualize a página e tente novamente."));
          }, { once: true });
          existente.addEventListener("error", () => reject(new Error("Falha ao carregar o Google Maps. Confira a chave e as restrições no Google Cloud.")), { once: true });
          return;
        }

        // O callback global só é chamado pelo Google depois que o SDK e importLibrary
        // estão registrados. Isso evita resolver a Promise cedo demais no evento load.
        w.__bellaGoogleMapsInit = () => {
          const maps = (window as MapsWindow).google?.maps;
          if (maps?.importLibrary) resolve(maps);
          else reject(new Error("O Google Maps chamou o callback, mas não disponibilizou importLibrary."));
          delete (window as MapsWindow).__bellaGoogleMapsInit;
        };

        const script = document.createElement("script");
        script.dataset["bellaGoogleMaps"] = "true";
        script.async = true;
        script.defer = true;
        const params = new URLSearchParams({
          key: apiKey,
          v: "weekly",
          loading: "async",
          libraries: "places",
          callback: "__bellaGoogleMapsInit",
        });
        script.src = "https://maps.googleapis.com/maps/api/js?" + params.toString();
        script.onerror = () => {
          delete (window as MapsWindow).__bellaGoogleMapsInit;
          reject(new Error("Falha ao carregar o Google Maps. Confira a chave e as restrições no Google Cloud."));
        };
        document.head.appendChild(script);
      });
    })().catch((error: unknown) => {
      mapsPromise = null;
      throw error;
    });
  }
  return mapsPromise;
}
function componente(components: AddressComponent[], tipo: string, campo: "long_name" | "short_name" = "long_name"): string {
  const item = components.find((component) => component.types.includes(tipo));
  if (!item) return "";
  return campo === "short_name"
    ? item.shortText ?? item.short_name ?? item.longText ?? item.long_name ?? ""
    : item.longText ?? item.long_name ?? item.shortText ?? item.short_name ?? "";
}

function dadosDaGeocodificacao(result: GeocoderResult) {
  const c = result.address_components ?? [];
  return {
    rua: componente(c, "route"),
    numero: componente(c, "street_number"),
    bairro: componente(c, "sublocality_level_1") || componente(c, "neighborhood") || componente(c, "sublocality"),
    cidade: componente(c, "locality") || componente(c, "administrative_area_level_2") || "Rio Branco",
    uf: componente(c, "administrative_area_level_1", "short_name") || "AC",
    cep: componente(c, "postal_code"),
    coords: result.geometry?.location
      ? { lat: result.geometry.location.lat(), lon: result.geometry.location.lng() }
      : null,
  };
}

export async function buscarSugestoesGoogle(
  texto: string,
  cidade = "Rio Branco",
  uf = "AC",
  origem: CoordenadaGeo = { lat: -9.975, lon: -67.824 },
): Promise<SugestaoRua[]> {
  const termo = texto.trim();
  if (termo.length < 3) return [];
  const maps = await carregarMaps();
  const places = await maps.importLibrary("places") as PlacesLibrary;
  if (!placesToken) placesToken = new places.AutocompleteSessionToken();
  const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: termo + ", " + cidade + ", " + uf + ", Brasil",
    sessionToken: placesToken,
    includedRegionCodes: ["br"],
    language: "pt-BR",
    region: "br",
    locationBias: { center: { lat: origem.lat, lng: origem.lon }, radius: 50000 },
  });
  return (suggestions ?? []).slice(0, 8).flatMap((suggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return [];
    const predictionText = prediction as unknown as {
      mainText?: { toString: () => string };
      secondaryText?: { toString: () => string };
    };
    const mainText = predictionText.mainText?.toString() ?? prediction.text.toString();
    const secondary = predictionText.secondaryText?.toString() ?? "";
    const bairroSugerido = secondary.split(",").map((parte) => parte.trim())
      .find((parte) => parte && !parte.toLowerCase().includes(cidade.toLowerCase()) &&
        !/^[-A-Z]{2,3}$/i.test(parte)) ?? "";
    return [{
      rua: mainText,
      numero: "",
      bairro: bairroSugerido,
      cidade,
      uf,
      label: prediction.text.toString(),
      lat: null,
      lon: null,
      googlePrediction: prediction,
    } as SugestaoRua];
  });
}

// Os detalhes e coordenadas são solicitados somente quando o cliente escolhe uma sugestão,
// preservando o token de sessão do Places e evitando chamadas pagas para cada opção exibida.
export async function detalharPredicaoGoogle(prediction: unknown) {
  const maps = await carregarMaps();
  await maps.importLibrary("places");
  const placePrediction = prediction as {
    toPlace: () => {
      fetchFields: (request: { fields: string[] }) => Promise<void>;
      addressComponents?: AddressComponent[];
      formattedAddress?: string;
      location?: LatLngValue;
    };
  };
  const place = placePrediction.toPlace();
  await place.fetchFields({ fields: ["addressComponents", "formattedAddress", "location"] });
  placesToken = null;
  return dadosDaGeocodificacao({
    address_components: place.addressComponents ?? [],
    ...(place.location ? { geometry: { location: place.location } } : {}),
  });
}

export async function geocodificarEnderecoGoogle(
  rua: string,
  numero: string,
  bairro: string,
  cidade: string,
  uf: string,
  cep = "",
): Promise<{ coords: CoordenadaGeo; estimada: boolean; endereco: ReturnType<typeof dadosDaGeocodificacao> } | null> {
  const maps = await carregarMaps();
  const geocoding = await maps.importLibrary("geocoding") as GeocoderLibrary;
  const geocoder = new geocoding.Geocoder();
  // O número deve vir junto do logradouro (formato esperado pelo Geocoding),
  // nunca antes da rua: isso evita interpretar "186" como parte de outra localidade.
  const logradouro = numero.trim() ? `${rua.trim()}, ${numero.trim()}` : rua.trim();
  // Tenta primeiro o endereço completo e depois versões sem bairro/CEP,
  // pois CEP e bairro divergentes podem fazer o Google rejeitar a rua correta.
  const consultas = [
    [logradouro, bairro, cidade, uf, cep, "Brasil"],
    [logradouro, cidade, uf, "Brasil"],
    [rua.trim(), numero.trim(), cidade, uf, "Brasil"],
  ].map((partes) => partes.filter(Boolean).join(", "));
  const resultadosUnicos = new Map<string, GeocoderResult>();
  for (const address of consultas) {
    try {
      const resposta = await geocoder.geocode({ address });
      for (const result of resposta.results ?? []) {
        const key = result.geometry?.location
          ? `${result.geometry.location.lat()},${result.geometry.location.lng()}`
          : result.formatted_address ?? JSON.stringify(result.address_components ?? []);
        resultadosUnicos.set(key, result);
      }
      if (resultadosUnicos.size > 0) break;
    } catch {
      // Tenta a próxima forma do mesmo endereço.
    }
  }
  const results = [...resultadosUnicos.values()];
  if (!results.length) return null;
  // Normalização tolerante a variações fonéticas comuns em nomes brasileiros:
  // "Isaura" e "Izaura" passam a ter a mesma chave de comparação.
  const normalizar = (v: string) => v.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/([aeiou])s(?=[aeiou])/g, "$1z")
    .replace(/[^a-z0-9]/g, "");
  const alvoRua = normalizar(rua);
  const alvoBairro = normalizar(bairro);
  const alvoCep = cep.replace(/\D/g, "");
  const candidatos = results.map((result) => {
    const endereco = dadosDaGeocodificacao(result);
    const ruaEncontrada = normalizar(endereco.rua);
    const bairroEncontrado = normalizar(endereco.bairro);
    const cepEncontrado = endereco.cep.replace(/\D/g, "");
    const ruaConfere = !!alvoRua && (ruaEncontrada.includes(alvoRua) || alvoRua.includes(ruaEncontrada));
    const bairroConfere = !alvoBairro || !bairroEncontrado || bairroEncontrado.includes(alvoBairro) || alvoBairro.includes(bairroEncontrado);
    const cepConfere = !!alvoCep && !!cepEncontrado && cepEncontrado === alvoCep;
    const numeroNormalizado = normalizar(numero);
    const numeroEncontrado = normalizar(endereco.numero);
    const numeroConfere = !!numeroNormalizado && numeroEncontrado === numeroNormalizado;
    // Se o Google informou um número diferente, esse resultado não pode ser usado.
    // Se não informou número, aceita apenas como localização estimada.
    const numeroCompativel = !numeroNormalizado || !numeroEncontrado || numeroConfere;
    const score = (ruaConfere ? 10 : -100) + (bairroConfere ? 5 : -100) + (cepConfere ? 8 : 0) + (numeroConfere ? 20 : 0);
    return { endereco, score, numeroConfere, ruaConfere, bairroConfere, numeroCompativel };
  }).filter((item) => item.endereco.coords && item.ruaConfere && item.numeroCompativel)
    // Bairro divergente reduz a prioridade, mas não bloqueia uma rua/número corretos.
    .sort((a, b) => b.score - a.score);
  const melhor = candidatos[0];
  if (!melhor?.endereco.coords) return null;
  return { coords: melhor.endereco.coords, estimada: Boolean(numero) && !melhor.numeroConfere, endereco: melhor.endereco };
}

export async function enderecoReversoGoogle(coords: CoordenadaGeo) {
  const maps = await carregarMaps();
  const geocoding = await maps.importLibrary("geocoding") as GeocoderLibrary;
  const geocoder = new geocoding.Geocoder();
  const { results } = await geocoder.geocode({ location: { lat: coords.lat, lng: coords.lon } });
  const melhor = results.find((item) => (item.types ?? []).some((type) => ["street_address", "premise", "route"].includes(type))) ?? results[0];
  if (!melhor) throw new Error("O Google Maps não identificou um endereço para essa localização.");
  return dadosDaGeocodificacao(melhor);
}

export async function distanciaRotaGoogle(origem: CoordenadaGeo, destino: CoordenadaGeo): Promise<number> {
  const maps = await carregarMaps();
  const routes = await maps.importLibrary("routes") as RoutesLibrary;
  const { routes: resultados } = await routes.Route.computeRoutes({
    origin: { lat: origem.lat, lng: origem.lon },
    destination: { lat: destino.lat, lng: destino.lon },
    travelMode: "DRIVING",
    routingPreference: "TRAFFIC_UNAWARE",
    computeAlternativeRoutes: true,
    language: "pt-BR",
    region: "BR",
    fields: ["distanceMeters"],
  });
  const distancias = (resultados ?? []).map((route) => route.distanceMeters)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  if (!distancias.length) throw new Error("O Google Maps não encontrou uma rota de carro para esse endereço.");
  return Math.min(...distancias) / 1000;
}
