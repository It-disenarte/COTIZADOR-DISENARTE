"use client";

import { CheckCircle2, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { useAvisos } from "@/components/avisos";
import { Modal } from "@/components/modal";
import { PantallaCarga } from "@/components/pantalla-carga";
import { Aviso, Badge, Button, Input, Label } from "@/components/ui";
import { formatoMoneda } from "@/lib/formato";
import type { PrecioMostrador } from "@/lib/mostrador";
import type { CambioMostrador } from "@/lib/servicios/mostrador";
import { llamarApi } from "@/lib/utils";

type Revision = { cambios: CambioMostrador[]; avisos: string[] };

const ETIQUETA = { nuevo: "Nuevo", cambia: "Cambia precio", igual: "Sin cambios" } as const;

const enTexto = (precios: PrecioMostrador[]) => precios.map((p) => `${p.etiqueta}: ${formatoMoneda(p.precio)}`).join(" · ");

/** Subir el Excel de precios de mostrador: primero se muestra qué entraría y nada cambia hasta “Aplicar”. */
export function ImportarMostrador({ alCerrar, alAplicar }: { alCerrar: () => void; alAplicar: () => void }) {
  const avisar = useAvisos();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [revision, setRevision] = useState<Revision | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revisar() {
    if (!archivo) return;
    setError(null);
    setOcupado("Leyendo el archivo…");
    try {
      const formulario = new FormData();
      formulario.append("archivo", archivo);
      const respuesta = await fetch("/api/mostrador/importar", { method: "POST", headers: { "x-cotizador": "1" }, body: formulario });
      const datos = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) throw new Error(datos.error ?? `No se pudo leer el archivo (el servidor respondió ${respuesta.status}).`);
      setRevision(datos as Revision);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally {
      setOcupado(null);
    }
  }

  const porAplicar = revision?.cambios.filter((c) => c.estado !== "igual") ?? [];
  const cuantos = (estado: CambioMostrador["estado"]) => revision?.cambios.filter((c) => c.estado === estado).length ?? 0;

  async function aplicar() {
    setError(null);
    setOcupado("Guardando los productos…");
    try {
      const hecho = await llamarApi<{ creados: number; actualizados: number }>("/api/mostrador/importar/aplicar", "POST", {
        productos: porAplicar.map(({ producto, material, cantidad, precios, noAplica }) => ({ producto, material, cantidad, precios, noAplica })),
      });
      avisar({ tipo: "ok", texto: `Listo: ${hecho.creados} producto(s) nuevo(s) y ${hecho.actualizados} actualizado(s).` });
      alAplicar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      setOcupado(null);
    }
  }

  return (
    <Modal titulo="Importar precios de mostrador" alCerrar={alCerrar} className="max-w-3xl">
      {ocupado && <PantallaCarga mensaje={ocupado} />}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1 space-y-1.5">
          <Label htmlFor="archivo-mostrador">Excel (.xlsx, máximo 4 MB)</Label>
          <Input
            id="archivo-mostrador"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
              setRevision(null);
              setError(null);
            }}
          />
        </div>
        <Button type="button" onClick={revisar} disabled={!archivo || !!ocupado}>
          <FileSpreadsheet /> Revisar archivo
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Columnas: <strong>Producto</strong>, <strong>Material</strong>, <strong>Cantidad</strong> y una o varias que digan{" "}
        <strong>Precio</strong> (p. ej. “Precio 1 tono”, “Precio 2 tonos”). Los precios se guardan tal como vienen, así que deben
        ser los finales, con IVA. “N/A” = esa opción no existe; vacío = por capturar. No se borra ningún producto.
      </p>

      {error && <Aviso tipo="error">{error}</Aviso>}

      {revision && (
        <div className="space-y-3">
          <p className="text-sm">
            <strong>{cuantos("nuevo")}</strong> nuevos, <strong>{cuantos("cambia")}</strong> con cambios y {cuantos("igual")} sin
            cambios.
          </p>
          {revision.avisos.map((a) => (
            <p key={a} className="text-xs text-accent">
              {a}
            </p>
          ))}
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-sm">
            {revision.cambios.map((c, i) => (
              <li key={i} className="space-y-0.5 px-3 py-2">
                <p className="flex items-start justify-between gap-2">
                  <span className="font-medium">{[c.producto, c.material, c.cantidad].filter(Boolean).join(" · ")}</span>
                  <Badge variant={c.estado === "igual" ? "default" : "accent"}>{ETIQUETA[c.estado]}</Badge>
                </p>
                <p className="text-xs">{enTexto(c.resultado)}</p>
                {c.estado === "cambia" && c.anteriores && <p className="text-xs text-muted-foreground">Antes: {enTexto(c.anteriores)}</p>}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="button" variant="accent" onClick={aplicar} disabled={porAplicar.length === 0 || !!ocupado}>
              <CheckCircle2 /> Aplicar {porAplicar.length} cambio(s)
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
