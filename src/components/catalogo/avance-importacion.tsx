"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

const MAXIMO_S = 180;

const reloj = (segundos: number) => `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;

const etapa = (s: number) =>
  s < 4
    ? "Subiendo el archivo…"
    : s < 60
      ? "La IA está leyendo los renglones…"
      : s < 120
        ? "Sigue trabajando: las listas con muchas variantes tardan más…"
        : "Está tardando más de lo normal. Espera un poco más…";

/**
 * Pantalla de espera mientras la IA lee una lista de precios. La IA contesta todo junto al final, así que el
 * porcentaje es una estimación por tiempo (avanza rápido al principio y nunca llega a 100 antes de tiempo);
 * lo exacto es el reloj. Se monta al empezar el análisis, y ahí arranca la cuenta.
 */
export function AvanceImportacion() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const inicio = Date.now();
    const cada = setInterval(() => setSegundos(Math.floor((Date.now() - inicio) / 1000)), 500);
    return () => clearInterval(cada);
  }, []);
  const avance = Math.round(95 * (1 - Math.exp(-segundos / 45)));

  return (
    <div className="aparecer-carga fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md space-y-3 rounded-xl border bg-card px-5 py-4 text-sm shadow-lg">
        <p role="status" className="flex items-center gap-3 font-medium">
          <Loader2 className="size-5 shrink-0 animate-spin text-primary" />
          {etapa(segundos)}
        </p>
        <div
          role="progressbar"
          aria-label="Avance estimado"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={avance}
          className="h-2.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${avance}%` }} />
        </div>
        <p className="flex justify-between gap-3 tabular-nums">
          <span>Avance estimado: {avance}%</span>
          <span>
            {reloj(segundos)} de máximo {reloj(MAXIMO_S)}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">No cierres ni recargues la página: se perdería el análisis.</p>
      </div>
    </div>
  );
}
