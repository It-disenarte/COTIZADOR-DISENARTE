/**
 * Por qué falló la llamada a Gemini, dicho para quien está en la pantalla: "no se pudo" a secas no deja
 * saber si conviene reintentar, partir el archivo o avisar al administrador.
 */
export function motivoDeFallo(error: unknown, { agotoElTiempo, modelo }: { agotoElTiempo: boolean; modelo: string }): string {
  const estado = (error as { status?: unknown } | null)?.status;
  const texto = error instanceof Error ? `${error.name} ${error.message}` : String(error);

  if (agotoElTiempo || /abort|timed? ?out|deadline/i.test(texto)) {
    return "La IA tardó demasiado en contestar. Intenta de nuevo; si se repite, usa un archivo más corto (por partes).";
  }
  if (estado === 429 || /RESOURCE_EXHAUSTED|quota/i.test(texto)) {
    return "Se agotó el cupo de la IA en la cuenta de Google. Espera unos minutos; si sigue, el administrador debe revisar el plan de la llave (GEMINI_API_KEY).";
  }
  if (estado === 401 || estado === 403 || /API[ _]?key/i.test(texto)) {
    return "Google rechazó la llave de la IA. El administrador debe revisar GEMINI_API_KEY.";
  }
  if (estado === 404) {
    return `El modelo de IA configurado (${modelo}) no está disponible. El administrador debe revisar GEMINI_MODEL.`;
  }
  if (estado === 500 || estado === 502 || estado === 503 || /UNAVAILABLE|overloaded/i.test(texto)) {
    return "El servicio de IA de Google está saturado o caído en este momento. Intenta de nuevo en unos minutos.";
  }
  if (typeof estado === "number") {
    return `La IA no aceptó la petición (código ${estado}). Avisa al administrador.`;
  }
  return "No se pudo conectar con la IA. Intenta de nuevo en un momento.";
}
