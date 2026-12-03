import "server-only";
import type { Part } from "@google/genai";
import { z } from "zod";
import { UNIDADES_COSTO } from "@/lib/catalogo/constantes";
import type { UsuarioSesion } from "@/lib/permisos";
import { consultarGemini } from "./gemini";

/**
 * Lectura de listas de costos (el Excel de costos de Diseñarte o listas de proveedores).
 * La IA solo interpreta: qué renglones son insumos, qué columna es el costo y la unidad.
 * Los números de un Excel se comprueban después contra la celda real.
 */

const UNIDADES_IA = [...UNIDADES_COSTO, "desconocida"] as const;

const ListaCostosIa = z.object({
  filas: z
    .array(
      z.object({
        hoja: z.string().max(200),
        fila: z.number().int().min(0).max(100_000),
        seccion: z.string().max(200),
        nombre: z.string().trim().min(1).max(200),
        costo: z.number().min(0).max(100_000_000),
        columnaCosto: z.string().max(200),
        unidad: z.enum(UNIDADES_IA),
        anchoUtilM: z.number().min(0).max(10),
        coincideCon: z.string().max(200),
        confianza: z.number().min(0).max(1),
        nota: z.string().max(500),
        incluyeIva: z.boolean().default(false),
        incluyeUtilidad: z.boolean().default(false),
      }),
    )
    .max(500),
  notas: z.array(z.string().max(500)).max(20),
});

export type RenglonCostoIa = z.infer<typeof ListaCostosIa>["filas"][number];

const ESQUEMA = {
  type: "object",
  properties: {
    filas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          hoja: { type: "string", description: "Nombre de la hoja del Excel; vacío si es PDF." },
          fila: { type: "integer", description: "Número de fila del Excel (el que va antes de los dos puntos); en PDF, 0." },
          seccion: { type: "string", description: "Título de la sección o tabla donde está el renglón; vacío si no hay." },
          nombre: { type: "string", description: "Nombre del material tal como viene en el archivo." },
          costo: { type: "number", description: "Precio o costo unitario copiado exacto del archivo, sin hacer cuentas; 0 si está sin capturar." },
          columnaCosto: { type: "string", description: "Encabezado de la columna de donde sacaste el costo." },
          unidad: { type: "string", enum: [...UNIDADES_IA] },
          anchoUtilM: { type: "number", description: "Ancho del rollo en metros si el nombre o la tabla lo dice (p. ej. 1.22); si no, 0." },
          coincideCon: { type: "string", description: "Nombre EXACTO del insumo del catálogo al que corresponde, o vacío." },
          confianza: { type: "number", description: "De 0 a 1." },
          nota: { type: "string", description: "Dudas: IVA, utilidad incluida, unidad supuesta. Vacío si no hay." },
          incluyeIva: { type: "boolean", description: "true si el número que copiaste ya trae el IVA incluido." },
          incluyeUtilidad: { type: "boolean", description: "true si el número ya trae ganancia (precio de venta al público)." },
        },
        required: ["hoja", "fila", "seccion", "nombre", "costo", "columnaCosto", "unidad", "anchoUtilM", "coincideCon", "confianza", "nota", "incluyeIva", "incluyeUtilidad"],
      },
    },
    notas: { type: "array", items: { type: "string" } },
  },
  required: ["filas", "notas"],
};

const INSTRUCCIONES = `Eres asistente de costos de Diseñarte México (señalética, impresión gran formato, rotulación, corte láser).
Te dan una lista de costos (el Excel interno de la empresa o la lista de un proveedor) y el catálogo actual de insumos.
Extrae los materiales, procesos o productos de las listas de precios o costos. Reglas:
- costo: prefiere el costo SIN IVA y SIN utilidad ni margen. Si hay varias columnas (precio de compra, subtotal, IVA, costo,
  utilidad), usa la que representa ese costo (en el Excel de Diseñarte suele ser "Sub total"). Copia el número tal cual:
  nunca le restes ni le sumes nada, las cuentas las hace el sistema.
- Si solo existe un precio con IVA o con utilidad, úsalo y márcalo con incluyeIva o incluyeUtilidad.
- incluyeIva: true cuando el encabezado o una nota del archivo dicen que el número ya trae IVA ("con IVA", "IVA incluido",
  "estos precios incluyen IVA"). Un encabezado "+ IVA" sin más significa que el IVA va aparte (false), salvo que otra nota
  del archivo diga que ya está incluido. Si no se sabe, false y dilo en "nota".
- incluyeUtilidad: true en listas de precios de venta o de mostrador, aunque sean productos terminados. Si hay una columna
  por variante (p. ej. 1 tono y 2 tonos), un renglón por cada una, con el producto, el material y la variante en el nombre.
- unidad: m2 (metro cuadrado), ml (metro lineal de rollo), pieza, lamina (hoja completa de material). Deduce de encabezados
  como "/ ML", "PRECIO DE M2" o "por pieza". Si no se puede saber, "desconocida". No inventes.
- Ignora: calculadoras, simuladores o cotizadores de ejemplo, filas de totales, parámetros sueltos (tinta por mL, merma, etc.),
  variantes marcadas "N/A" (no existen) y listas de contactos o proveedores.
- Un producto o material listado con el precio vacío (pendiente de capturar) SÍ se incluye, con costo 0 y su unidad.
  Si la tabla tiene una columna por variante, un renglón por cada variante, aunque estén vacías.
- coincideCon: si el renglón es el mismo material que un insumo del catálogo, escribe el nombre del catálogo EXACTO. Ojo:
  la misma tela en secciones distintas (p. ej. impresión JV33 y UV) son insumos distintos. Si no hay uno claro, deja vacío.
- hoja y fila: de dónde salió el renglón, para poder comprobarlo. En PDF, hoja vacía y fila 0.
Responde solo con el JSON pedido.`;

export type ItemCatalogo = { nombre: string; categoria: string; unidad: string | null };

export async function interpretarListaCostos(
  actor: UsuarioSesion,
  fuente: { tipo: "tabla"; texto: string } | { tipo: "archivo"; mime: string; bytes: Uint8Array },
  catalogo: ItemCatalogo[],
  resumenEntrada: Record<string, unknown>,
) {
  const listaCatalogo = catalogo
    .map((i) => `- ${i.nombre} (${i.categoria}${i.unidad ? `, por ${i.unidad}` : ""})`)
    .join("\n");

  const partes: Part[] =
    fuente.tipo === "tabla"
      ? [{ text: `ARCHIVO (una línea por fila, "número: COLUMNA=valor"):\n${fuente.texto}` }]
      : [{ inlineData: { mimeType: fuente.mime, data: Buffer.from(fuente.bytes).toString("base64") } }];
  partes.push({ text: `CATÁLOGO ACTUAL DE INSUMOS:\n${listaCatalogo || "(vacío)"}` });

  return consultarGemini({
    actor,
    tarea: "catalogo",
    // Una lista de precios produce una respuesta larga y con el minuto de las demás tareas no alcanzaba.
    // Razonar poco basta: la IA solo copia renglones y cada precio se comprueba contra su celda.
    tiempoMaximoMs: 180_000,
    pensarPoco: true,
    instrucciones: INSTRUCCIONES,
    partes,
    esquemaJson: ESQUEMA,
    esquemaZod: ListaCostosIa,
    resumenEntrada,
  });
}
