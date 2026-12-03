import type { Desglose } from "@/lib/motor";

export type RenglonCosto = { etiqueta: string; valor: number };

/**
 * La operación separada por concepto, para el "Cómo se llega al precio" del precio en vivo (interno): así se
 * compara lo cobrado de cada cosa con lo que de verdad costó. Diseño y mano de obra salen siempre, aunque
 * vayan en cero, para que se note si no se están cobrando; lo demás solo cuando lleva monto.
 * La cotización rápida tiene una sola variable, el tiempo de desarrollo (diseño y producción juntos).
 */
export function renglonesOperacion(desglose: Desglose, rapida: boolean): RenglonCosto[] {
  const n = (valor: string | undefined) => Number(valor ?? 0);
  const siempre: RenglonCosto[] = rapida
    ? [{ etiqueta: "Tiempo de desarrollo", valor: n(desglose.diseno) }]
    : [
        { etiqueta: "Diseño", valor: n(desglose.diseno) },
        { etiqueta: "Mano de obra en taller", valor: n(desglose.produccion) },
      ];
  const conMonto: RenglonCosto[] = [
    { etiqueta: "Mano de obra en maquila", valor: n(desglose.manoObraMaquila) },
    { etiqueta: "Instalación", valor: n(desglose.instalacion) + n(desglose.instalacionPorPieza) },
    { etiqueta: "Viáticos", valor: n(desglose.viaticos) },
    { etiqueta: "Traslado (gasolina y casetas)", valor: n(desglose.gasolina) + n(desglose.casetas) },
    { etiqueta: "Hospedaje", valor: n(desglose.hospedaje) },
    { etiqueta: "Extras", valor: n(desglose.extrasUnaVez) + n(desglose.extrasPorPieza) },
  ];
  return [...siempre, ...conMonto.filter((r) => r.valor > 0)];
}
