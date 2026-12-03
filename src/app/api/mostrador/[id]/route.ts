import { NextResponse } from "next/server";
import { leerJson, manejador } from "@/lib/api";
import { requirePermiso } from "@/lib/permisos";
import { requireSesion } from "@/lib/sesion";
import { actualizarProductoMostrador, eliminarProductoMostrador } from "@/lib/servicios/mostrador";
import { GuardarProductoMostrador } from "@/lib/validacion/mostrador";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = manejador<Ctx>(async (req, { params }) => {
  const { usuario } = await requireSesion(req.headers);
  requirePermiso(usuario, "catalogo.editar");
  const { id } = await params;
  const datos = await leerJson(req, GuardarProductoMostrador);
  return NextResponse.json({ producto: await actualizarProductoMostrador(usuario, id, datos) });
});

export const DELETE = manejador<Ctx>(async (req, { params }) => {
  const { usuario } = await requireSesion(req.headers);
  requirePermiso(usuario, "catalogo.editar");
  const { id } = await params;
  await eliminarProductoMostrador(usuario, id);
  return NextResponse.json({ ok: true });
});
