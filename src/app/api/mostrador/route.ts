import { NextResponse } from "next/server";
import { leerJson, manejador } from "@/lib/api";
import { requirePermiso } from "@/lib/permisos";
import { requireSesion } from "@/lib/sesion";
import { crearProductoMostrador, listarProductosMostrador } from "@/lib/servicios/mostrador";
import { GuardarProductoMostrador } from "@/lib/validacion/mostrador";

export const GET = manejador(async (req) => {
  const { usuario } = await requireSesion(req.headers);
  return NextResponse.json({ productos: await listarProductosMostrador(usuario) });
});

export const POST = manejador(async (req) => {
  const { usuario } = await requireSesion(req.headers);
  requirePermiso(usuario, "catalogo.editar");
  const datos = await leerJson(req, GuardarProductoMostrador);
  return NextResponse.json({ producto: await crearProductoMostrador(usuario, datos) }, { status: 201 });
});
