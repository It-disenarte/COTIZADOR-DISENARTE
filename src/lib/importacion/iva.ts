// Puro: lo usan el servidor al analizar y la pantalla cuando se corrige si un precio traía IVA.

/** Costo sin IVA de un precio que lo traía incluido. `iva` es la fracción del parámetro (0.16). */
export const quitarIva = (precio: string, iva: string): string => String(Number((Number(precio) / (1 + Number(iva))).toFixed(4)));
