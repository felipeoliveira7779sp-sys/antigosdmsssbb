import { createServerFn } from "@tanstack/react-start";

/**
 * Retorna a chave pública do Google Maps configurada nos Secrets do servidor.
 * A chave do Maps JavaScript precisa chegar ao navegador para carregar o SDK;
 * restrinja-a por HTTP referrer e pelas APIs permitidas no Google Cloud.
 */
export const obterGoogleMapsApiKey = createServerFn({ method: "GET" }).handler(async () => {
  const apiKey = process.env["GOOGLE_MAPS_API_KEY"]?.trim();
  if (!apiKey) {
    throw new Error(
      "Google Maps não configurado. Cadastre GOOGLE_MAPS_API_KEY em Project Settings → Secrets no Lovable.",
    );
  }
  return apiKey;
});
