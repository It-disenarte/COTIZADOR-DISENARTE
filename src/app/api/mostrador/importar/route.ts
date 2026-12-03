import { NextResponse } from "next/server";
import { manejador } from "@/lib/api";
import { ErrorHttp } from "@/lib/errores";
import { requireSesion } from "@/lib/sesion";
import { revisarImportacionMostrador } from "@/lib/servicios/mostrador";

/** Lee el Excel de precios de mostrador y devuelve qué entraría. No guarda nada. Exige x-cotizador (CSRF en multipart). */
export const POST = manejador(async (req: Request) => {
  if (req.headers.get("x-cotizador") !== "1") throw new ErrorHttp(400, "Petición no válida.", "CABECERA");
  const { usuario } = await requireSesion(req.headers);
  const formulario = await req.formData().catch(() => {
    throw new ErrorHttp(400, "Se esperaba un formulario con el archivo.", "FORMULARIO");
  });
  const archivo = formulario.get("archivo");
  if (!(archivo instanceof File)) throw new ErrorHttp(400, "Falta el archivo.", "ARCHIVO_FALTA");
  return NextResponse.json(await revisarImportacionMostrador(usuario, new Uint8Array(await archivo.arrayBuffer())));
});
