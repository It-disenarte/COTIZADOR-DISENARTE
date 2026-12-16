import { z } from "zod";

/**
 * Vacío, null o ausente: todo cuenta como "sin dato". El navegador a veces manda el objeto con solo
 * el campo que se editó (p. ej. las condiciones de la propuesta) y los demás llegan sin definir.
 * Los esquemas parciales (.partial) no pasan por aquí cuando falta el campo: ahí sigue significando "sin cambio".
 */
const vacioANull = (v: unknown) => (v === undefined || (typeof v === "string" && v.trim() === "") ? null : v);

/**
 * Número decimal validado y normalizado como string (así se guarda en numeric sin pasar por float).
 * Acepta number o string ("1,234.50" también).
 */
export function decimal({ min, max, maxExclusivo = false, escala = 4, mensajeMax }: { min?: number; max?: number; maxExclusivo?: boolean; escala?: number; mensajeMax?: string } = {}) {
  return z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === "number" ? String(v) : v.trim().replace(/,/g, "")))
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), { error: "Escribe un número válido." })
    .refine((v) => (v.split(".")[1]?.length ?? 0) <= escala, { error: `Máximo ${escala} decimales.` })
    .refine((v) => min === undefined || Number(v) >= min, { error: `Debe ser mayor o igual a ${min}.` })
    .refine((v) => max === undefined || (maxExclusivo ? Number(v) < max : Number(v) <= max), {
      error: mensajeMax ?? (maxExclusivo ? `Debe ser menor a ${max}.` : `Debe ser menor o igual a ${max}.`),
    });
}

/** Decimal opcional: "" o null → null. */
export const decimalOpcional = (opciones?: Parameters<typeof decimal>[0]) =>
  z.preprocess(vacioANull, decimal(opciones).nullable());

/** Un rollo no pasa de unos 5 m de ancho: más que eso casi siempre es el largo del rollo capturado en el ancho. */
export const ANCHO_UTIL_MAXIMO_M = 6;
export const anchoUtilRollo = () =>
  decimalOpcional({
    min: 0,
    max: ANCHO_UTIL_MAXIMO_M,
    mensajeMax: `El ancho útil es lo ancho del rollo en metros (p. ej. 1.22), no lo largo. Si es de ${ANCHO_UTIL_MAXIMO_M} m o más, revisa que no lo hayas capturado en el largo del rollo.`,
  });

/** Texto opcional: "" → null. */
export const textoOpcional = (max = 500) => z.preprocess(vacioANull, z.string().trim().max(max).nullable());

export const textoRequerido = (max = 200, mensaje = "Este campo es obligatorio.") =>
  z.string().trim().min(1, { error: mensaje }).max(max);

export const urlOpcional = z.preprocess(vacioANull, z.url({ error: "URL inválida." }).max(2000).nullable());

/** Fecha YYYY-MM-DD opcional. */
export const fechaOpcional = z.preprocess(
  vacioANull,
  z.iso.date({ error: "Fecha inválida." }).nullable(),
);

export const Uuid = z.uuid({ error: "Identificador inválido." });
