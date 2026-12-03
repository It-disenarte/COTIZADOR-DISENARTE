"use client";

import { ChevronDown, FileSpreadsheet, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useAvisos } from "@/components/avisos";
import { Modal } from "@/components/modal";
import { PantallaCarga } from "@/components/pantalla-carga";
import { Badge, Button, Card, Input } from "@/components/ui";
import { formatoMoneda } from "@/lib/formato";
import { agruparPorProducto, coincide, type GrupoMostrador, normalizar, type ProductoMostrador } from "@/lib/mostrador";
import { cn, llamarApi } from "@/lib/utils";
import { FormularioMostrador } from "./formulario-mostrador";
import { ImportarMostrador } from "./importar-mostrador";

const nombreCompleto = (p: ProductoMostrador) => [p.producto, p.material, p.cantidad].filter(Boolean).join(" · ");

/** Lista de precios de mostrador: un buscador y un acordeón por producto. */
export function ProductosMostrador({ productos, puedeEditar }: { productos: ProductoMostrador[]; puedeEditar: boolean }) {
  const router = useRouter();
  const avisar = useAvisos();
  const [actualizando, iniciarTransicion] = useTransition();
  const [busqueda, setBusqueda] = useState("");
  const [abiertos, setAbiertos] = useState<string[]>([]);
  const [editando, setEditando] = useState<ProductoMostrador | "nuevo" | null>(null);
  const [importando, setImportando] = useState(false);
  const [porEliminar, setPorEliminar] = useState<ProductoMostrador | null>(null);
  const [eliminando, setEliminando] = useState(false);

  const buscando = busqueda.trim() !== "";
  const visibles = buscando ? productos.filter((p) => coincide(p, busqueda)) : productos;
  const grupos = agruparPorProducto(visibles);
  const refrescar = () => iniciarTransicion(() => router.refresh());
  const alternar = (clave: string) => setAbiertos((a) => (a.includes(clave) ? a.filter((c) => c !== clave) : [...a, clave]));

  async function eliminar(p: ProductoMostrador) {
    setEliminando(true);
    try {
      await llamarApi(`/api/mostrador/${p.id}`, "DELETE");
      avisar({ tipo: "ok", texto: "Producto eliminado." });
      setPorEliminar(null);
      refrescar();
    } catch (e) {
      avisar({ tipo: "error", texto: e instanceof Error ? e.message : "No se pudo eliminar." });
    } finally {
      setEliminando(false);
    }
  }

  return (
    <div className="space-y-4">
      {(eliminando || actualizando) && <PantallaCarga mensaje={eliminando ? "Eliminando…" : "Actualizando…"} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar: lona 2x1, estireno 40, playera DTF…"
            aria-label="Buscar producto de mostrador"
            className="h-12 pl-11 text-base"
            autoFocus
          />
        </div>
        {puedeEditar && (
          <>
            <Button variant="accent" onClick={() => setEditando("nuevo")}>
              <Plus /> Nuevo producto
            </Button>
            <Button variant="outline" onClick={() => setImportando(true)}>
              <FileSpreadsheet /> Importar Excel
            </Button>
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {buscando
          ? `${visibles.length} resultado(s). Escribe más palabras para afinar: se buscan en producto, material, cantidad y nota.`
          : `${productos.length} precio(s) en ${grupos.length} producto(s). Toca un producto para ver sus precios.`}
      </p>

      {grupos.length === 0 && (
        <Card className="px-4 py-10 text-center text-sm text-muted-foreground">
          {productos.length > 0
            ? "Nada coincide con la búsqueda. Prueba con menos palabras."
            : puedeEditar
              ? "Todavía no hay productos. Crea el primero o importa tu Excel de precios de mostrador."
              : "Todavía no hay productos de mostrador. Pide a un administrador que los cargue."}
        </Card>
      )}

      <div className="space-y-2">
        {grupos.map((grupo) => (
          <Grupo
            key={grupo.clave}
            grupo={grupo}
            // Al buscar, lo encontrado se ve sin tener que abrir nada.
            abierto={buscando || abiertos.includes(grupo.clave)}
            alAlternar={() => alternar(grupo.clave)}
            puedeEditar={puedeEditar}
            alEditar={setEditando}
            alEliminar={setPorEliminar}
          />
        ))}
      </div>

      {editando && (
        <FormularioMostrador
          producto={editando === "nuevo" ? null : editando}
          nombres={[...new Set(productos.map((p) => p.producto))]}
          alCerrar={() => setEditando(null)}
          alGuardar={(guardado) => {
            setEditando(null);
            // Se deja abierto su grupo para que se vea dónde quedó.
            setAbiertos((a) => [...new Set([...a, normalizar(guardado.producto)])]);
            refrescar();
          }}
        />
      )}
      {importando && (
        <ImportarMostrador
          alCerrar={() => setImportando(false)}
          alAplicar={() => {
            setImportando(false);
            refrescar();
          }}
        />
      )}
      {porEliminar && (
        <Modal titulo="¿Eliminar producto?" alCerrar={() => setPorEliminar(null)} className="max-w-md">
          <p className="text-sm font-medium">{nombreCompleto(porEliminar)}</p>
          <p className="text-sm text-muted-foreground">Se borra de la lista de mostrador. No afecta ninguna cotización.</p>
          <div className="flex justify-end gap-2">
            <Button variant="destructive" disabled={eliminando} onClick={() => eliminar(porEliminar)}>
              <Trash2 /> Eliminar
            </Button>
            <Button variant="ghost" onClick={() => setPorEliminar(null)}>
              Cancelar
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Grupo({
  grupo,
  abierto,
  alAlternar,
  puedeEditar,
  alEditar,
  alEliminar,
}: {
  grupo: GrupoMostrador<ProductoMostrador>;
  abierto: boolean;
  alAlternar: () => void;
  puedeEditar: boolean;
  alEditar: (p: ProductoMostrador) => void;
  alEliminar: (p: ProductoMostrador) => void;
}) {
  // Una columna por cada nombre de precio que use alguno del grupo (1 tono, 2 tonos…).
  const variantes = [...new Map(grupo.productos.flatMap((p) => p.precios.map((x) => [normalizar(x.etiqueta), x.etiqueta] as const)))];
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={alAlternar} aria-expanded={abierto} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
        <span className="min-w-0 flex-1 font-medium">{grupo.nombre}</span>
        <Badge>{grupo.productos.length}</Badge>
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", abierto && "rotate-180")} />
      </button>
      {abierto && (
        <div className="overflow-x-auto border-t">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Material</th>
                <th className="px-4 py-2 font-medium">Cantidad</th>
                {variantes.map(([clave, etiqueta]) => (
                  <th key={clave} className="px-4 py-2 text-right font-medium">
                    {etiqueta}
                  </th>
                ))}
                {puedeEditar && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {grupo.productos.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="px-4 py-2.5">
                    {p.material ?? "—"}
                    {p.nota && <p className="mt-0.5 whitespace-pre-line text-xs text-muted-foreground">{p.nota}</p>}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{p.cantidad ?? "—"}</td>
                  {variantes.map(([clave]) => {
                    const precio = p.precios.find((x) => normalizar(x.etiqueta) === clave);
                    return (
                      <td key={clave} className="px-4 py-2.5 text-right whitespace-nowrap">
                        {!precio ? (
                          <span className="text-muted-foreground">N/A</span>
                        ) : precio.precio === null ? (
                          <span className="text-accent">Por capturar</span>
                        ) : (
                          <span className="text-base font-semibold tabular-nums">{formatoMoneda(precio.precio)}</span>
                        )}
                      </td>
                    );
                  })}
                  {puedeEditar && (
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">
                      <Button size="sm" variant="ghost" title="Editar" aria-label={`Editar ${nombreCompleto(p)}`} onClick={() => alEditar(p)}>
                        <Pencil />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Eliminar"
                        aria-label={`Eliminar ${nombreCompleto(p)}`}
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => alEliminar(p)}
                      >
                        <Trash2 />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
