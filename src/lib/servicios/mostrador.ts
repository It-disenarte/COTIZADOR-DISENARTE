import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { productosMostrador } from "@/lib/db/schema";
import { ErrorHttp } from "@/lib/errores";
import { esXlsx, leerExcel } from "@/lib/importacion/excel";
import { leerProductosMostrador, type ProductoLeido } from "@/lib/importacion/mostrador";
import { claveMostrador, combinarPrecios, mismosPrecios, type PrecioMostrador, type ProductoMostrador } from "@/lib/mostrador";
import { requirePermiso, type UsuarioSesion } from "@/lib/permisos";
import type { AplicarImportacionMostrador, GuardarProductoMostrador } from "@/lib/validacion/mostrador";
import { exigirUuid, noEncontrado } from "./comun";

const FILAS_MAXIMAS = 3000;
const TAMANO_MAXIMO = 4 * 1024 * 1024;

const columnas = {
  id: productosMostrador.id,
  producto: productosMostrador.producto,
  material: productosMostrador.material,
  cantidad: productosMostrador.cantidad,
  precios: productosMostrador.precios,
  nota: productosMostrador.nota,
};

export async function listarProductosMostrador(actor: UsuarioSesion | null): Promise<ProductoMostrador[]> {
  requirePermiso(actor, "catalogo.ver");
  return db.select(columnas).from(productosMostrador).orderBy(asc(productosMostrador.producto), asc(productosMostrador.material));
}

async function exigirQueNoExista(clave: string, propio?: string) {
  const [otro] = await db.select({ id: productosMostrador.id }).from(productosMostrador).where(eq(productosMostrador.clave, clave));
  if (otro && otro.id !== propio) {
    throw new ErrorHttp(409, "Ya existe un producto con ese nombre, material y cantidad: búscalo y edítalo.", "DUPLICADO");
  }
}

export async function crearProductoMostrador(actor: UsuarioSesion | null, datos: GuardarProductoMostrador): Promise<ProductoMostrador> {
  requirePermiso(actor, "catalogo.editar");
  const clave = claveMostrador(datos);
  await exigirQueNoExista(clave);
  const [nuevo] = await db.insert(productosMostrador).values({ ...datos, clave }).returning(columnas);
  return nuevo;
}

export async function actualizarProductoMostrador(
  actor: UsuarioSesion | null,
  id: string,
  datos: GuardarProductoMostrador,
): Promise<ProductoMostrador> {
  requirePermiso(actor, "catalogo.editar");
  exigirUuid(id, "Producto");
  const clave = claveMostrador(datos);
  await exigirQueNoExista(clave, id);
  const [despues] = await db.update(productosMostrador).set({ ...datos, clave }).where(eq(productosMostrador.id, id)).returning(columnas);
  if (!despues) noEncontrado("Producto");
  return despues;
}

export async function eliminarProductoMostrador(actor: UsuarioSesion | null, id: string): Promise<void> {
  requirePermiso(actor, "catalogo.editar");
  exigirUuid(id, "Producto");
  const borrados = await db.delete(productosMostrador).where(eq(productosMostrador.id, id)).returning({ id: productosMostrador.id });
  if (!borrados.length) noEncontrado("Producto");
}

export type CambioMostrador = ProductoLeido & {
  estado: "nuevo" | "cambia" | "igual";
  /** Los precios que quedarían guardados y, si ya existía, los que tiene hoy. */
  resultado: PrecioMostrador[];
  anteriores: PrecioMostrador[] | null;
};

const existentesPorClave = async () => new Map((await db.select().from(productosMostrador)).map((p) => [p.clave, p]));

/** Lee el Excel y dice qué entraría y qué cambiaría. No guarda nada. */
export async function revisarImportacionMostrador(actor: UsuarioSesion | null, bytes: Uint8Array) {
  requirePermiso(actor, "catalogo.editar");
  if (bytes.byteLength > TAMANO_MAXIMO) throw new ErrorHttp(413, "El archivo pesa más de 4 MB.", "ARCHIVO_GRANDE");
  const ilegible = new ErrorHttp(400, "No se pudo leer el Excel. Súbelo como .xlsx (no .xls, .csv ni PDF).", "EXCEL_INVALIDO");
  if (!esXlsx(bytes)) throw ilegible;
  const hojas = await leerExcel(bytes, FILAS_MAXIMAS).catch(() => {
    throw ilegible;
  });
  const { productos, avisos } = leerProductosMostrador(hojas);
  if (productos.length === 0) {
    throw new ErrorHttp(
      422,
      "No se encontraron productos. El Excel debe tener una fila de encabezados con “Producto” y al menos una columna que diga “Precio” (además de “Material” y “Cantidad”).",
      "IMPORTACION_VACIA",
    );
  }
  const existentes = await existentesPorClave();
  const cambios: CambioMostrador[] = productos.map((p) => {
    const actual = existentes.get(claveMostrador(p));
    if (!actual) return { ...p, estado: "nuevo", resultado: p.precios, anteriores: null };
    const resultado = combinarPrecios(actual.precios, p.precios, p.noAplica);
    return { ...p, estado: mismosPrecios(actual.precios, resultado) ? "igual" : "cambia", resultado, anteriores: actual.precios };
  });
  return { cambios, avisos };
}

/** Guarda lo revisado: crea lo nuevo y actualiza los precios de lo que ya estaba. Nunca borra productos. */
export async function aplicarImportacionMostrador(actor: UsuarioSesion | null, { productos }: AplicarImportacionMostrador) {
  requirePermiso(actor, "catalogo.editar");
  const existentes = await existentesPorClave();
  let creados = 0;
  let actualizados = 0;
  await db.transaction(async (tx) => {
    for (const { noAplica, ...p } of productos) {
      const clave = claveMostrador(p);
      const actual = existentes.get(clave);
      if (!actual) {
        const [nuevo] = await tx.insert(productosMostrador).values({ ...p, clave }).returning();
        existentes.set(clave, nuevo);
        creados++;
        continue;
      }
      const precios = combinarPrecios(actual.precios, p.precios, noAplica);
      if (precios.length === 0 || mismosPrecios(actual.precios, precios)) continue;
      await tx.update(productosMostrador).set({ precios }).where(eq(productosMostrador.id, actual.id));
      actualizados++;
    }
  });
  return { creados, actualizados };
}
