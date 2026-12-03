import { z } from "zod";
import { normalizar } from "@/lib/mostrador";
import { decimalOpcional, textoOpcional, textoRequerido } from "./comunes";

const Precios = z
  .array(
    z.object({
      etiqueta: textoRequerido(60, "Ponle nombre a cada precio, p. ej. “1 tono” o “Precio”."),
      // Vacío = por capturar.
      precio: decimalOpcional({ min: 0 }),
    }),
  )
  .min(1, { error: "Agrega al menos un precio (puede quedar vacío si aún no lo tienes)." })
  .max(12)
  .refine((lista) => new Set(lista.map((p) => normalizar(p.etiqueta))).size === lista.length, {
    error: "Hay dos precios con el mismo nombre.",
  });

const campos = {
  producto: textoRequerido(200, "Escribe el producto."),
  material: textoOpcional(200),
  cantidad: textoOpcional(60),
  precios: Precios,
};

export const GuardarProductoMostrador = z.object({ ...campos, nota: textoOpcional(1000) });
export type GuardarProductoMostrador = z.infer<typeof GuardarProductoMostrador>;

export const AplicarImportacionMostrador = z.object({
  productos: z
    .array(z.object({ ...campos, noAplica: z.array(z.string().max(60)).max(12).default([]) }))
    .min(1, { error: "No hay nada que importar." })
    .max(2000),
});
export type AplicarImportacionMostrador = z.infer<typeof AplicarImportacionMostrador>;
