// Productos de mostrador: precios de venta ya fijos, solo para consultarlos rápido. Funciones puras,
// compartidas entre pantalla y servidor. Nada de esto entra en el cálculo de las cotizaciones.

export type PrecioMostrador = { etiqueta: string; precio: string | null };

export type DatosMostrador = {
  producto: string;
  material: string | null;
  cantidad: string | null;
  precios: PrecioMostrador[];
};

export type ProductoMostrador = DatosMostrador & { id: string; nota: string | null };

/** Sin acentos ni mayúsculas, y "30 × 40" igual que "30x40": así se busca como se escribe en el mostrador. */
export const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/×/g, "x")
    .replace(/(\d)\s*x\s*(?=\d)/g, "$1x")
    .replace(/\s+/g, " ")
    .trim();

/** Lo que identifica a un producto: volver a capturarlo o importarlo es el mismo. */
export const claveMostrador = (p: Pick<DatosMostrador, "producto" | "material" | "cantidad">) =>
  [p.producto, p.material ?? "", p.cantidad ?? ""].map(normalizar).join("|");

/** Todas las palabras buscadas tienen que aparecer, en cualquier orden. */
export function coincide(p: DatosMostrador & { nota?: string | null }, consulta: string): boolean {
  const texto = normalizar([p.producto, p.material, p.cantidad, p.nota, ...p.precios.map((x) => x.etiqueta)].filter(Boolean).join(" "));
  return normalizar(consulta)
    .split(" ")
    .every((palabra) => texto.includes(palabra));
}

export type GrupoMostrador<T> = { clave: string; nombre: string; productos: T[] };

/** Un renglón del acordeón por nombre de producto, en orden alfabético. */
export function agruparPorProducto<T extends DatosMostrador>(productos: T[]): GrupoMostrador<T>[] {
  const grupos = new Map<string, GrupoMostrador<T>>();
  for (const p of productos) {
    const clave = normalizar(p.producto);
    const grupo = grupos.get(clave) ?? { clave, nombre: p.producto, productos: [] };
    grupo.productos.push(p);
    grupos.set(clave, grupo);
  }
  return [...grupos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
}

/**
 * Lo que queda al importar un producto que ya existe: el archivo manda en los precios que trae; uno vacío
 * no borra el capturado, lo marcado "N/A" se quita y los precios que el archivo no menciona se conservan.
 */
export function combinarPrecios(actual: PrecioMostrador[], nuevos: PrecioMostrador[], noAplica: string[] = []): PrecioMostrador[] {
  const quitar = new Set(noAplica.map(normalizar));
  const resultado = actual.filter((p) => !quitar.has(normalizar(p.etiqueta))).map((p) => ({ ...p }));
  for (const nuevo of nuevos) {
    const existente = resultado.find((p) => normalizar(p.etiqueta) === normalizar(nuevo.etiqueta));
    if (!existente) resultado.push({ ...nuevo });
    else if (nuevo.precio !== null) existente.precio = nuevo.precio;
  }
  return resultado;
}

const importe = (precio: string | null) => (precio === null ? null : Number(precio));

export const mismosPrecios = (a: PrecioMostrador[], b: PrecioMostrador[]) =>
  a.length === b.length &&
  a.every((p, i) => normalizar(p.etiqueta) === normalizar(b[i].etiqueta) && importe(p.precio) === importe(b[i].precio));
