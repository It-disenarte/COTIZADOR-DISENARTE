import { headers } from "next/headers";
import { ProductosMostrador } from "@/components/mostrador/productos-mostrador";
import { tienePermiso } from "@/lib/permisos";
import { listarProductosMostrador } from "@/lib/servicios/mostrador";
import { requireSesion } from "@/lib/sesion";

export default async function PaginaMostrador() {
  const { usuario } = await requireSesion(await headers());
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Productos de mostrador</h1>
        <p className="text-sm text-muted-foreground">
          Precios de venta ya fijos, con IVA, para contestar rápido. Son solo de consulta: no entran en las cotizaciones ni
          en ningún cálculo.
        </p>
      </header>
      <ProductosMostrador productos={await listarProductosMostrador(usuario)} puedeEditar={tienePermiso(usuario, "catalogo.editar")} />
    </div>
  );
}
