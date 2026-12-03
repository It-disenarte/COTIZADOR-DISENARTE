import { claveMostrador, type DatosMostrador, normalizar, type PrecioMostrador } from "@/lib/mostrador";
import type { Celda, Hoja } from "./excel";

/**
 * Lee la lista de precios de mostrador tal como la arma Diseñarte: tablas con encabezados "Producto",
 * "Material", "Cantidad" y una o varias columnas con "Precio" (una por variante: 1 tono, 2 tonos…).
 * Es un formato fijo, así que se lee directo, sin IA: los precios quedan exactos y no hay espera.
 */

export type ProductoLeido = DatosMostrador & {
  /** Variantes marcadas "N/A": ese precio no existe para este producto. */
  noAplica: string[];
};

const texto = (c: Celda | undefined) => (c === null || c === undefined ? "" : String(c).trim());

/** "PRECIO 1 TONO + IVA" → "1 tono". */
function nombreDePrecio(encabezado: string): string {
  const limpio = encabezado
    .replace(/\+\s*iva|iva incluido|con iva|precios?/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : "Precio";
}

const esNoAplica = (c: Celda | undefined) => /^(n\s*\/\s*a|no aplica)$/i.test(texto(c));

function leerPrecio(c: Celda | undefined): string | null {
  const n = typeof c === "number" ? c : Number(texto(c).replace(/[$,\s]/g, "") || NaN);
  return Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(2))) : null;
}

type Columnas = { producto: number; material: number; cantidad: number; precios: { columna: number; etiqueta: string }[] };

function encabezados(fila: Celda[]): Columnas | null {
  // Las celdas vacías de en medio también cuentan: la posición es la columna.
  const nombres = Array.from(fila, (c) => normalizar(texto(c)));
  const producto = nombres.findIndex((n) => n === "producto" || n === "productos");
  if (producto === -1) return null;
  const precios = nombres.flatMap((n, columna) => (n.includes("precio") ? [{ columna, etiqueta: nombreDePrecio(texto(fila[columna])) }] : []));
  if (precios.length === 0) return null;
  return { producto, material: nombres.indexOf("material"), cantidad: nombres.indexOf("cantidad"), precios };
}

export function leerProductosMostrador(hojas: Hoja[]): { productos: ProductoLeido[]; avisos: string[] } {
  const porClave = new Map<string, ProductoLeido>();
  const repetidos = new Set<string>();

  for (const hoja of hojas) {
    let columnas: Columnas | null = null;
    for (const fila of hoja.filas) {
      const nuevas = encabezados(fila);
      if (nuevas) {
        columnas = nuevas;
        continue;
      }
      if (!columnas) continue;
      const producto = texto(fila[columnas.producto]).slice(0, 200);
      const material = texto(fila[columnas.material]).slice(0, 200) || null;
      const cantidad = texto(fila[columnas.cantidad]).slice(0, 60) || null;
      const celdas = columnas.precios.map(({ columna, etiqueta }) => ({ etiqueta, celda: fila[columna] }));
      // Un texto suelto en la columna de producto (una nota bajo la tabla) no es un producto.
      if (!producto || (!material && !cantidad && celdas.every((c) => !texto(c.celda)))) continue;

      const precios: PrecioMostrador[] = celdas
        .filter((c) => !esNoAplica(c.celda))
        .map((c) => ({ etiqueta: c.etiqueta, precio: leerPrecio(c.celda) }));
      if (precios.length === 0) continue;

      const noAplica = celdas.filter((c) => esNoAplica(c.celda)).map((c) => c.etiqueta);
      const leido = { producto, material, cantidad, precios, noAplica };
      const clave = claveMostrador(leido);
      if (porClave.has(clave)) repetidos.add([producto, material, cantidad].filter(Boolean).join(" · "));
      porClave.set(clave, leido);
    }
  }

  const avisos = [...repetidos].map((r) => `"${r}" viene repetido en el archivo: se toma el último renglón.`);
  return { productos: [...porClave.values()], avisos };
}
