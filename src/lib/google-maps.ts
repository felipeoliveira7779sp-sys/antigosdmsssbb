import type { CoordenadaGeo, SugestaoRua } from "./frete";
import { obterGoogleMapsApiKey } from "./google-maps.functions";

type MapsNamespace = { importLibrary: (name: string) => Promise<unknown> };
type MapsWindow = Window & {
  google?: { maps?: MapsNamespace };
  __bellaGoogleMapsInit?: () => void;
};
type LatLngValue = { lat: () => number; lng: () => number };
type AddressComponent = { long_name: string; short_name: string; types: string[] };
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
  const chaveLocal = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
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
        script.dataset.bellaGoogleMaps = "true";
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

