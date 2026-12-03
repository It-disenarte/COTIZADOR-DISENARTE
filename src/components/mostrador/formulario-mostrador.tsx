"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { useAvisos } from "@/components/avisos";
import { Modal } from "@/components/modal";
import { PantallaCarga } from "@/components/pantalla-carga";
import { Button, Input, Label, Textarea } from "@/components/ui";
import type { ProductoMostrador } from "@/lib/mostrador";
import { llamarApi } from "@/lib/utils";

type Props = {
  /** Sin producto = nuevo. */
  producto: ProductoMostrador | null;
  /** Productos que ya existen, para escribirlos igual y que queden en el mismo grupo. */
  nombres: string[];
  alCerrar: () => void;
  alGuardar: (producto: ProductoMostrador) => void;
};

export function FormularioMostrador({ producto, nombres, alCerrar, alGuardar }: Props) {
  const avisar = useAvisos();
  const [guardando, setGuardando] = useState(false);
  const [campos, setCampos] = useState({
    producto: producto?.producto ?? "",
    material: producto?.material ?? "",
    cantidad: producto?.cantidad ?? "",
    nota: producto?.nota ?? "",
  });
  const [precios, setPrecios] = useState(
    producto?.precios.map((p) => ({ etiqueta: p.etiqueta, precio: p.precio ?? "" })) ?? [{ etiqueta: "Precio", precio: "" }],
  );
  const editar = (cambios: Partial<typeof campos>) => setCampos((c) => ({ ...c, ...cambios }));
  const editarPrecio = (i: number, cambios: Partial<(typeof precios)[number]>) =>
    setPrecios((lista) => lista.map((p, k) => (k === i ? { ...p, ...cambios } : p)));

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    try {
      const { producto: guardado } = await llamarApi<{ producto: ProductoMostrador }>(
        producto ? `/api/mostrador/${producto.id}` : "/api/mostrador",
        producto ? "PATCH" : "POST",
        { ...campos, precios },
      );
      avisar({ tipo: "ok", texto: producto ? "Cambios guardados." : "Producto agregado." });
      alGuardar(guardado);
    } catch (error) {
      avisar({ tipo: "error", texto: error instanceof Error ? error.message : "No se pudo guardar." });
      setGuardando(false);
    }
  }

  return (
    <Modal
      titulo={producto ? "Editar producto de mostrador" : "Nuevo producto de mostrador"}
      descripcion="Solo es una lista de precios para consultar: no entra en las cotizaciones."
      alCerrar={alCerrar}
      className="max-w-lg"
    >
      {guardando && <PantallaCarga mensaje="Guardando…" />}
      <form onSubmit={guardar} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="mostrador-producto">Producto</Label>
          <Input
            id="mostrador-producto"
            list="mostrador-nombres"
            value={campos.producto}
            onChange={(e) => editar({ producto: e.target.value })}
            required
            autoFocus
          />
          <datalist id="mostrador-nombres">
            {nombres.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">P. ej. “Lona 2 × 1 m”. Los que se llamen igual se agrupan juntos.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="mostrador-material">Material</Label>
            <Input id="mostrador-material" value={campos.material} onChange={(e) => editar({ material: e.target.value })} />
            <p className="text-xs text-muted-foreground">Opcional. P. ej. “Lona front 13 oz con ojillos”.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mostrador-cantidad">Cantidad</Label>
            <Input id="mostrador-cantidad" value={campos.cantidad} onChange={(e) => editar({ cantidad: e.target.value })} placeholder="1pz" />
            <p className="text-xs text-muted-foreground">Por cuántas piezas es el precio.</p>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Precios</legend>
          {precios.map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label={`Nombre del precio ${i + 1}`} value={p.etiqueta} onChange={(e) => editarPrecio(i, { etiqueta: e.target.value })} required />
              <Input
                aria-label={`Importe del precio ${i + 1}`}
                inputMode="decimal"
                value={p.precio}
                onChange={(e) => editarPrecio(i, { precio: e.target.value })}
                placeholder="0.00"
                className="max-w-32"
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                title="Quitar este precio"
                aria-label={`Quitar el precio ${i + 1}`}
                disabled={precios.length === 1}
                onClick={() => setPrecios((lista) => lista.filter((_, k) => k !== i))}
              >
                <X />
              </Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setPrecios((lista) => [...lista, { etiqueta: "", precio: "" }])}>
            <Plus /> Agregar otro precio
          </Button>
          <p className="text-xs text-muted-foreground">
            Precio final al cliente, con IVA. Usa varios si cambia según la opción (“1 tono”, “2 tonos”). Vacío = por capturar.
          </p>
        </fieldset>

        <div className="space-y-1.5">
          <Label htmlFor="mostrador-nota">Nota para ventas</Label>
          <Textarea id="mostrador-nota" value={campos.nota} onChange={(e) => editar({ nota: e.target.value })} />
          <p className="text-xs text-muted-foreground">Opcional: tiempos, condiciones o lo que haya que avisarle al cliente.</p>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {producto ? "Guardar cambios" : "Agregar producto"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
