import { NextResponse } from "next/server";
import { leerJson, manejador } from "@/lib/api";
import { requirePermiso } from "@/lib/permisos";
import { requireSesion } from "@/lib/sesion";
import { aplicarImportacionMostrador } from "@/lib/servicios/mostrador";
import { AplicarImportacionMostrador } from "@/lib/validacion/mostrador";

export const POST = manejador(async (req) => {
  const { usuario } = await requireSesion(req.headers);
  requirePermiso(usuario, "catalogo.editar");
  const datos = await leerJson(req, AplicarImportacionMostrador);
  return NextResponse.json(await aplicarImportacionMostrador(usuario, datos));
});
