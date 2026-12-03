"use client";

import { ClipboardPaste, Copy, Eye, GripVertical, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button, Card, CardContent, Input, limpiarNumero, Select, Textarea } from "@/components/ui";
import type { ModoComponente } from "@/lib/catalogo/constantes";
import {
  type BorradorCotizacion,
  filaNueva,
  agregarLevantamientoLeido,
  filasDesdeTsv,
  num,
  opcionNueva,
  txt,
  agregarOpcionCopiando,
  quitarOpcionDeEntrada,
} from "@/lib/cotizador/estado";
import { formatoMoneda } from "@/lib/formato";
import {
  type ComponenteConcepto,
  type ConsumoInsumo,
  consumoDeInsumo,
  costoDeConcepto,
  ErrorMotor,
  type FilaConId,
  filaDeProducto,
  type InsumoSnapshot,
  type OpcionCotizacion,
  type Snapshot,
} from "@/lib/motor";
import { cn } from "@/lib/utils";
import { MiniaturaInsumo } from "@/components/catalogo/imagen-insumo";
import { DetalleInsumo } from "./detalle-insumo";
import { FormularioInsumo, type InsumoGuardado } from "./formulario-insumo";
import { idFila } from "@/lib/cotizador/revision";
import { MAX_CONCEPTOS_RAPIDA } from "@/lib/motor/motor";
import { ImportarLevantamiento } from "./ia";

type Props = {
  borrador: BorradorCotizacion;
  cambiar: (cambios: (b: BorradorCotizacion) => BorradorCotizacion) => void;
  snapshot: Snapshot | null;
  /** Opción que se está editando: cada una tiene sus propios conceptos. */
  indiceOpcion: number;
  setIndiceOpcion: (indice: number) => void;
  /** Lugar en la columna derecha del asistente (debajo del precio en vivo) donde va el catálogo. */
  ranuraCatalogo?: HTMLElement | null;
  /** Quien edita el catálogo puede crear o corregir insumos desde aquí. */
  puedeEditarCatalogo?: boolean;
  /** Vuelve a descargar el catálogo (tras crear o editar un insumo). */
  recargarCatalogo?: () => Promise<void>;
};

// Desde "lg" existe la columna derecha del asistente; debajo de eso, todo va en una sola columna.
const CONSULTA_PANTALLA_GRANDE = "(min-width: 1024px)";

export function usePantallaGrande(): boolean {
  return useSyncExternalStore(
    (avisar) => {
      const consulta = window.matchMedia(CONSULTA_PANTALLA_GRANDE);
      consulta.addEventListener("change", avisar);
      return () => consulta.removeEventListener("change", avisar);
    },
    () => window.matchMedia(CONSULTA_PANTALLA_GRANDE).matches,
    () => false,
  );
}

const sinClave = <T,>(objeto: Record<string, T>, clave: string): Record<string, T> =>
  Object.fromEntries(Object.entries(objeto).filter(([k]) => k !== clave));

/** Lo que se arrastra del catálogo: el id de un insumo. */
export type Arrastre = { tipo: "insumo"; id: string };
export const TIPO_ARRASTRE = "application/x-disenarte-catalogo";

const UNIDAD_CORTA: Record<string, string> = {
  m2: "m²",
  ml: "metro lineal",
  rollo: "rollo",
  pieza: "pieza",
  lamina: "lámina",
  minuto: "minuto",
  ciento: "ciento",
  millar: "millar",
  persona: "persona",
};

/**
 * Cómo se consume un insumo recién agregado, según cómo se compra. Un rollo sin ancho útil
 * (vinil de rotulación) va por metros lineales por pieza: los metros salen del escaneo.
 */
export function modoInicial(insumo: Pick<InsumoSnapshot, "unidadCosto" | "anchoUtilM">): ModoComponente {
  if (insumo.unidadCosto === "ml" || insumo.unidadCosto === "rollo") return insumo.anchoUtilM ? "por_m2" : "por_ml";
  if (insumo.unidadCosto === "m2" || insumo.unidadCosto === "lamina") return "por_m2";
  return "por_pieza";
}

export function PasoLevantamiento({
  borrador,
  cambiar,
  snapshot,
  indiceOpcion,
  setIndiceOpcion,
  ranuraCatalogo,
  puedeEditarCatalogo = false,
  recargarCatalogo,
}: Props) {
  /** Formulario abierto: null = cerrado; { insumo: null } = nuevo. */
  const [formulario, setFormulario] = useState<{ insumo: InsumoSnapshot | null } | null>(null);
  const pantallaGrande = usePantallaGrande();
  const todasLasFilas = borrador.entrada.levantamiento.filas;
  const opciones = borrador.entrada.opciones;
  const activa = Math.min(indiceOpcion, Math.max(opciones.length - 1, 0));
  const opcion = opciones[activa];
  // La tabla muestra solo los conceptos de la opción que se está viendo.
  const filas = todasLasFilas.filter((f) => f.opcionId === opcion?.id);
  const [filaElegida, setFilaElegida] = useState<string | null>(filas[0]?.id ?? null);
  const [pegado, setPegado] = useState<string | null>(null);
  const [filaEncima, setFilaEncima] = useState<string | null>(null);
  const [opcionPorQuitar, setOpcionPorQuitar] = useState<string | null>(null);
  // Cotización rápida: máximo 3 conceptos por opción, sin pegar de Excel ni importar con IA.
  const rapida = !!borrador.entrada.rapida;
  const limiteAlcanzado = rapida && filas.length >= MAX_CONCEPTOS_RAPIDA;

  const editarEntrada = (transformar: (e: BorradorCotizacion["entrada"]) => BorradorCotizacion["entrada"]) =>
    cambiar((b) => ({ ...b, entrada: transformar(b.entrada) }));

  const editarLevantamiento = (cambios: Partial<BorradorCotizacion["entrada"]["levantamiento"]>) =>
    editarEntrada((e) => ({ ...e, levantamiento: { ...e.levantamiento, ...cambios } }));

  const editarFila = (id: string, cambios: Partial<(typeof filas)[number]>) =>
    editarLevantamiento({ filas: todasLasFilas.map((f) => (f.id === id ? { ...f, ...cambios } : f)) });

  /** Pone los conceptos de la opción activa; los de las otras opciones no se tocan. */
  const ponerFilas = (nuevas: typeof filas) =>
    editarLevantamiento({
      filas: [...todasLasFilas.filter((f) => f.opcionId !== opcion?.id), ...nuevas.map((f) => ({ ...f, opcionId: opcion?.id }))],
    });

  const editarOpcionActiva = (transformar: (o: OpcionCotizacion) => OpcionCotizacion) =>
    editarEntrada((e) => ({ ...e, opciones: e.opciones.map((o, i) => (i === activa ? transformar(o) : o)) }));

  const editarMateriales = (filaId: string, transformar: (lista: ComponenteConcepto[]) => ComponenteConcepto[]) =>
    editarOpcionActiva((o) => ({ ...o, materiales: { ...o.materiales, [filaId]: transformar(o.materiales[filaId] ?? []) } }));

  function agregarDelCatalogo(arrastre: Arrastre, filaId: string, recienCreado?: InsumoGuardado) {
    const insumo = recienCreado ?? snapshot?.insumos[arrastre.id];
    if (!insumo) return;
    // Por defecto la cantidad es automática (según las medidas); se puede cambiar a "total a mano".
    editarMateriales(filaId, (lista) => [...lista, { insumoId: insumo.id, modo: modoInicial(insumo), cantidad: "1" }]);
    setFilaElegida(filaId);
  }

  /** Copia los insumos de un concepto a los conceptos que todavía no tienen. */
  function usarEnVacios(filaId: string) {
    const origen = opcion?.materiales[filaId] ?? [];
    editarOpcionActiva((o) => {
      const materiales = { ...o.materiales };
      const descripciones = { ...(o.descripciones ?? {}) };
      const descripcion = o.descripciones?.[filaId];
      for (const f of filas) {
        if (f.id === filaId || materiales[f.id]?.length) continue;
        materiales[f.id] = origen.map((c) => ({ ...c }));
        if (descripcion && !descripciones[f.id]) descripciones[f.id] = descripcion;
      }
      return { ...o, materiales, descripciones };
    });
  }

  function quitarFila(id: string) {
    editarEntrada((e) => ({
      ...e,
      levantamiento: { ...e.levantamiento, filas: e.levantamiento.filas.filter((f) => f.id !== id) },
      // Sus insumos y su precio manual se van con él.
      opciones: e.opciones.map((o) => ({
        ...o,
        materiales: sinClave(o.materiales, id),
        preciosManuales: sinClave(o.preciosManuales ?? {}, id),
        descripciones: sinClave(o.descripciones ?? {}, id),
      })),
    }));
  }

  function quitarOpcion(id: string) {
    const indice = opciones.findIndex((o) => o.id === id);
    editarEntrada((e) => quitarOpcionDeEntrada(e, id));
    setOpcionPorQuitar(null);
    if (indice !== -1 && indice <= activa) setIndiceOpcion(Math.max(activa - 1, 0));
  }

  function agregarOpcion() {
    // La opción nueva parte de una copia de la actual; desde ahí es independiente.
    editarEntrada((e) => agregarOpcionCopiando(e, opcion, opcionNueva(opciones.length + 1)));
    setIndiceOpcion(opciones.length);
  }

  const destinoElegido = () => (filaElegida && filas.some((f) => f.id === filaElegida) ? filaElegida : filas[0]?.id);

  async function alGuardarInsumo(insumo: InsumoGuardado, agregarAlConcepto: boolean) {
    setFormulario(null);
    await recargarCatalogo?.();
    const destino = destinoElegido();
    if (agregarAlConcepto && destino) agregarDelCatalogo({ tipo: "insumo", id: insumo.id }, destino, insumo);
  }

  const panel = (
    <PanelCatalogo
      snapshot={snapshot}
      puedeEditar={puedeEditarCatalogo}
      alNuevo={() => setFormulario({ insumo: null })}
      alEditar={(insumo) => setFormulario({ insumo })}
      enColumna={pantallaGrande && !!ranuraCatalogo}
      filaElegida={filas.find((f) => f.id === filaElegida)?.concepto ?? null}
      alAgregar={(arrastre) => {
        const destino = destinoElegido();
        if (destino) agregarDelCatalogo(arrastre, destino);
      }}
    />
  );

  const totalPiezas = filas.reduce<number>((t, f) => t + f.cantidades.reduce<number>((s, c) => s + num(c), 0), 0);
  const totalM2 = filas.reduce(
    (t, f) => t + f.cantidades.reduce<number>((s, c) => s + num(c), 0) * num(f.anchoM) * num(f.altoM),
    0,
  );

  return (
    <div className="space-y-4">
      <div className="min-w-0 space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {opciones.map((o, i) =>
              opcionPorQuitar === o.id ? (
                <span
                  key={o.id}
                  className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/5 py-1 pl-3 pr-1 text-sm"
                >
                  ¿Quitar “{o.nombre || `Opción ${i + 1}`}” con sus conceptos?
                  <button
                    type="button"
                    onClick={() => quitarOpcion(o.id)}
                    className="rounded-full px-2 py-0.5 font-medium text-destructive hover:bg-destructive/10"
                  >
                    Sí, quitar
                  </button>
                  <button type="button" onClick={() => setOpcionPorQuitar(null)} className="rounded-full px-2 py-0.5 hover:bg-muted">
                    No
                  </button>
                </span>
              ) : (
                <span
                  key={o.id}
                  className={cn(
                    "inline-flex items-center rounded-full border text-sm transition-colors",
                    i === activa ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card hover:bg-muted",
                  )}
                >
                  <button type="button" onClick={() => setIndiceOpcion(i)} className={cn("py-1.5 pl-4", opciones.length > 1 ? "pr-1" : "pr-4")}>
                    {o.nombre || `Opción ${i + 1}`}
                  </button>
                  {opciones.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setOpcionPorQuitar(o.id)}
                      title="Quitar esta opción"
                      aria-label={`Quitar ${o.nombre || `la opción ${i + 1}`}`}
                      className="mr-1 rounded-full p-1 hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </span>
              ),
            )}
            <button
              type="button"
              onClick={agregarOpcion}
              className="rounded-full border border-dashed px-4 py-1.5 text-sm text-muted-foreground hover:bg-muted"
            >
              + Agregar opción
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Casi siempre basta con una opción. Si el cliente quiere comparar, agrega otra: empieza como copia de la
            actual y de ahí es independiente (agregar, cambiar o quitar conceptos e insumos en una no toca las demás).
            Cada opción es una página del PDF; su nombre y su foto se capturan{" "}
            {rapida ? "debajo de la tabla" : "en el paso siguiente"}. Si agregaste una de más, quítala con la ×.
          </p>
          {rapida ? (
            <p className="text-xs text-muted-foreground">
              Cotización rápida: máximo {MAX_CONCEPTOS_RAPIDA} conceptos por opción. Cada uno lleva sus insumos del
              catálogo; el tiempo de desarrollo se captura más abajo.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              ¿Todo lo que se vende es de reventa o maquila? Deja esta tabla vacía y captúralo en el paso “Reventa” o en
              “Maquila”.
            </p>
          )}
        </div>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Concepto</th>
                  <th className="px-2 py-2 font-medium">Ancho (m)</th>
                  <th className="px-2 py-2 font-medium">Alto (m)</th>
                  <th className="px-2 py-2 font-medium">Cantidad</th>
                  <th className="px-2 py-2 font-medium">Insumos {opciones.length > 1 && `· ${opcion?.nombre ?? ""}`}</th>
                  <th className="px-2 py-2 text-right font-medium">Costo</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {filas.map((fila, i) => {
                  const piezas = fila.cantidades.reduce<number>((s, c) => s + num(c), 0);
                  const m2 = piezas * num(fila.anchoM) * num(fila.altoM);
                  const componentes = opcion?.materiales[fila.id] ?? [];
                  let costo: string | null = null;
                  let errorCosto: string | null = null;
                  if (snapshot && componentes.length) {
                    try {
                      costo = costoDeConcepto(componentes, fila, snapshot).toFixed(2);
                    } catch (error) {
                      errorCosto = error instanceof ErrorMotor ? error.message : "Revisa las cantidades.";
                    }
                  }
                  return (
                    <tr
                      key={fila.id}
                      onClick={() => setFilaElegida(fila.id)}
                      className={cn("align-top", filaElegida === fila.id && "bg-primary/5")}
                    >
                      <td className="px-2 py-2">
                        <Input
                          className="h-9 min-w-36"
                          id={idFila(fila.id, "concepto")}
                          value={fila.concepto}
                          onChange={(e) => editarFila(fila.id, { concepto: e.target.value })}
                          aria-label={`Concepto de la fila ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-9 w-18"
                          inputMode="decimal"
                          id={idFila(fila.id, "ancho")}
                          value={txt(fila.anchoM)}
                          vacioEsCero
                          onChange={(e) => editarFila(fila.id, { anchoM: e.target.value })}
                          aria-label={`Ancho de la fila ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-9 w-18"
                          inputMode="decimal"
                          id={idFila(fila.id, "alto")}
                          value={txt(fila.altoM)}
                          vacioEsCero
                          onChange={(e) => editarFila(fila.id, { altoM: e.target.value })}
                          aria-label={`Alto de la fila ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-9 w-18"
                          inputMode="numeric"
                          id={idFila(fila.id, "cantidad")}
                          value={txt(fila.cantidades[0])}
                          vacioEsCero
                          onChange={(e) => editarFila(fila.id, { cantidades: [e.target.value] })}
                          aria-label={`Cantidad de la fila ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div
                          id={idFila(fila.id, "insumos")}
                          onDragOver={(e) => {
                            if (!e.dataTransfer.types.includes(TIPO_ARRASTRE)) return;
                            e.preventDefault();
                            setFilaEncima(fila.id);
                          }}
                          onDragLeave={() => setFilaEncima(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setFilaEncima(null);
                            const dato = e.dataTransfer.getData(TIPO_ARRASTRE);
                            if (dato) agregarDelCatalogo(JSON.parse(dato) as Arrastre, fila.id);
                          }}
                          className={cn(
                            "flex min-h-11 min-w-56 flex-wrap items-start gap-1.5 rounded-md border-[1.5px] border-dashed border-input p-1.5 transition-colors",
                            filaEncima === fila.id && "border-accent bg-accent/10",
                          )}
                        >
                          {componentes.length === 0 && (
                            <span className="px-1 py-1 text-xs text-muted-foreground">
                              Arrastra aquí los insumos de este concepto
                            </span>
                          )}
                          {componentes.map((c, k) => (
                            <ChipInsumo
                              key={`${c.insumoId}-${k}`}
                              componente={c}
                              fila={fila}
                              snapshot={snapshot}
                              nombre={snapshot?.insumos[c.insumoId]?.nombre ?? "Insumo"}
                              alCambiar={(cambios) =>
                                editarMateriales(fila.id, (lista) => lista.map((x, n) => (n === k ? { ...x, ...cambios } : x)))
                              }
                              alQuitar={() => editarMateriales(fila.id, (lista) => lista.filter((_, n) => n !== k))}
                            />
                          ))}
                        </div>
                        {componentes.length > 0 && filas.length > 1 && (
                          <button
                            type="button"
                            onClick={() => usarEnVacios(fila.id)}
                            className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <Copy className="size-3" /> Usar en los conceptos sin insumos
                          </button>
                        )}
                        {componentes.length > 0 && snapshot && (
                          <DescripcionConcepto
                            valor={txt(opcion?.descripciones?.[fila.id])}
                            automatica={componentes.flatMap((c) => {
                              const insumo = snapshot.insumos[c.insumoId];
                              return insumo ? [insumo.nombreCliente?.trim() || insumo.nombre] : [];
                            })}
                            alCambiar={(valor) =>
                              editarOpcionActiva((o) => ({ ...o, descripciones: { ...(o.descripciones ?? {}), [fila.id]: valor } }))
                            }
                          />
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right">
                        {costo !== null && <p>{formatoMoneda(costo)}</p>}
                        {errorCosto && <p className="max-w-48 whitespace-normal text-xs text-destructive">{errorCosto}</p>}
                        <p className="text-xs text-muted-foreground">
                          {piezas} pzas · {m2.toFixed(2)} m²
                        </p>
                      </td>
                      <td className="px-2 py-2">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          title="Quitar concepto"
                          onClick={(e) => {
                            e.stopPropagation();
                            quitarFila(fila.id);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-muted/40 text-sm font-medium">
                <tr>
                  <td className="px-2 py-2" colSpan={5}>
                    Total
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    {totalPiezas} pzas · {totalM2.toFixed(2)} m²
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t p-3">
            <Button
              type="button"
              variant="outline"
              disabled={limiteAlcanzado}
              title={limiteAlcanzado ? `La cotización rápida admite máximo ${MAX_CONCEPTOS_RAPIDA} conceptos por opción` : undefined}
              onClick={() => {
                const fila = filaNueva();
                ponerFilas([...filas, fila]);
                setFilaElegida(fila.id);
              }}
            >
              <Plus /> Agregar concepto
            </Button>
            {!rapida && (
              <Button type="button" variant="outline" onClick={() => setPegado(pegado === null ? "" : null)}>
                <ClipboardPaste /> Pegar de Excel
              </Button>
            )}
            {!rapida && (
              <ImportarLevantamiento
                alAplicar={(leido, modo) =>
                  // Si el documento reparte por áreas, cada área entra como concepto propio.
                  ponerFilas(agregarLevantamientoLeido({ ...borrador.entrada.levantamiento, filas }, leido, modo).filas)
                }
              />
            )}
            {limiteAlcanzado && (
              <span className="text-xs text-muted-foreground">
                Llegaste al máximo de {MAX_CONCEPTOS_RAPIDA} conceptos por opción de la cotización rápida.
              </span>
            )}
          </div>
          <p className="px-3 pb-3 text-xs text-muted-foreground">
            Si algo va en varias áreas o ubicaciones, captura un concepto por cada una. La cantidad de cada insumo se
            calcula sola con las medidas; si necesitas otra (desperdicio, ambas caras), presiona “Escribir otra
            cantidad”. Si el material se cobra por pieza, deja ancho y alto en 0. Para rotulación, escribe en el
            insumo los metros por pieza que salen del escaneo.
          </p>
        </Card>

        {opcion && snapshot && (
          <ResumenInsumos opcion={opcion} filas={[...filas, ...(opcion.maquilas ?? []).map(filaDeProducto)]} snapshot={snapshot} />
        )}

        {pegado !== null && (
          <Card>
            <CardContent className="space-y-2 pt-6">
              <Textarea
                value={pegado}
                onChange={(e) => setPegado(e.target.value)}
                placeholder={"Concepto\tAncho\tAlto\tCantidad"}
                className="min-h-28 font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Reemplaza la tabla de esta opción. Los insumos se vuelven a asignar después, porque los conceptos son nuevos.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const nuevas = filasDesdeTsv(pegado);
                  if (nuevas.length) ponerFilas(nuevas);
                  setPegado(null);
                }}
              >
                Reemplazar tabla con lo pegado
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {/* En pantalla grande el catálogo va en la columna derecha, para que la tabla use todo el ancho;
          en celular o tablet se queda aquí, junto a la tabla, para no tener que bajar a buscarlo. */}
      {pantallaGrande && ranuraCatalogo ? createPortal(panel, ranuraCatalogo) : panel}
      {formulario && (
        <FormularioInsumo
          insumo={formulario.insumo}
          categorias={Object.values(snapshot?.insumos ?? {}).map((i) => i.categoria ?? "")}
          conceptoElegido={filas.length ? (filas.find((f) => f.id === destinoElegido())?.concepto ?? "") : null}
          alCerrar={() => setFormulario(null)}
          alCambiarImagen={recargarCatalogo}
          alGuardar={alGuardarInsumo}
        />
      )}
    </div>
  );
}

/** Unidad de la cantidad escrita a mano: como se compra el insumo (tarjetas: por pieza). */
const UNIDAD_TOTAL: Record<string, string> = {
  m2: "m²",
  ml: "ml",
  rollo: "rollos",
  lamina: "láminas",
  pieza: "piezas",
  minuto: "min",
  ciento: "piezas",
  millar: "piezas",
  persona: "personas",
};

const numeroCorto = (valor: number) => valor.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/**
 * Un insumo dentro de un concepto, dicho en palabras: cuánto se usa y cuánto cuesta.
 * - Por medidas (lo normal en materiales por m²): no hay nada que llenar; se ve de dónde sale.
 * - Rotulación: pide los metros por pieza que salen del escaneo.
 * - Por pieza: pide cuántos lleva cada pieza.
 * - "Escribir otra cantidad" pasa a una cantidad total escrita a mano (queda marcada como tal,
 *   para que quien autoriza vea que no salió de las medidas); se puede volver al cálculo.
 */
export function ChipInsumo({
  componente,
  fila,
  snapshot,
  nombre,
  alCambiar,
  alQuitar,
}: {
  componente: ComponenteConcepto;
  fila: FilaConId;
  snapshot: Snapshot | null;
  nombre: string;
  alCambiar: (cambios: Partial<ComponenteConcepto>) => void;
  alQuitar: () => void;
}) {
  const insumo = snapshot?.insumos[componente.insumoId];
  let consumo: ConsumoInsumo | null = null;
  let error: string | null = null;
  if (snapshot) {
    try {
      consumo = consumoDeInsumo(componente, fila, snapshot);
    } catch (e) {
      error = e instanceof ErrorMotor ? e.message : "Revisa la cantidad.";
    }
  }

  const piezas = fila.cantidades.reduce<number>((s, c) => s + num(c), 0);
  const ancho = num(fila.anchoM);
  const alto = num(fila.altoM);
  const veces = num(componente.cantidad);
  const textoPiezas = `${numeroCorto(piezas)} pieza${piezas === 1 ? "" : "s"}`;
  const unidadManual = consumo?.unidad ?? UNIDAD_TOTAL[insumo?.unidadCosto ?? ""] ?? "unidades";

  const escribirAMano = () =>
    alCambiar({ modo: "fijo", cantidad: consumo ? String(Number(consumo.cantidad.toFixed(2))) : "" });
  const volverACalcular = () => alCambiar({ modo: insumo ? modoInicial(insumo) : "por_m2", cantidad: "1" });

  const campo = (etiqueta: string) => (
    <input
      inputMode="decimal"
      value={txt(componente.cantidad)}
      onChange={(e) => alCambiar({ cantidad: limpiarNumero(e.target.value, "decimal") })}
      // Igual que los demás campos numéricos: nunca se queda vacío y el 0 se reemplaza al escribir.
      onFocus={(e) => e.target.value === "0" && e.target.select()}
      onBlur={(e) => e.target.value.trim() === "" && alCambiar({ cantidad: "0" })}
      placeholder="0"
      aria-label={etiqueta}
      className="h-6 w-16 rounded border border-input bg-card px-1 text-foreground"
    />
  );

  return (
    <div className="grid gap-1 rounded-md bg-primary/10 py-1.5 pl-2 pr-1 text-xs text-primary">
      <div className="flex items-center justify-between gap-1">
        <span className="font-medium">{nombre}</span>
        <button type="button" onClick={alQuitar} aria-label={`Quitar ${nombre}`} className="rounded p-0.5 hover:bg-primary/15">
          <X className="size-3.5" />
        </button>
      </div>

      {componente.modo === "por_m2" && (
        <div className="text-foreground">
          {consumo && (
            <p>
              Se usan <strong>{numeroCorto(consumo.cantidad.toNumber())} {consumo.unidad}</strong>
            </p>
          )}
          {ancho > 0 && alto > 0 ? (
            <p className="text-muted-foreground">
              calculado: {numeroCorto(ancho)} × {numeroCorto(alto)} m × {textoPiezas}
              {veces !== 1 && ` × ${numeroCorto(veces)}`}
              {consumo && consumo.unidad !== "m²" && ` = ${numeroCorto(ancho * alto * piezas * veces)} m²`}
            </p>
          ) : (
            <p className="text-muted-foreground">El concepto no tiene medidas: escribe la cantidad a mano.</p>
          )}
        </div>
      )}

      {componente.modo === "por_ml" && (
        <div className="space-y-0.5 text-foreground">
          <label className="flex flex-wrap items-center gap-1">
            Metros por pieza (del escaneo): {campo(`Metros por pieza de ${nombre}`)}
          </label>
          {consumo && (
            <p>
              Se usan <strong>{numeroCorto(consumo.cantidad.toNumber())} m</strong>{" "}
              <span className="text-muted-foreground">({textoPiezas})</span>
            </p>
          )}
        </div>
      )}

      {componente.modo === "por_pieza" && (
        <div className="space-y-0.5 text-foreground">
          <label className="flex flex-wrap items-center gap-1">
            ¿Cuántos lleva cada pieza? {campo(`Cuántos ${nombre} lleva cada pieza`)}
          </label>
          {consumo && (
            <p>
              Se usan <strong>{numeroCorto(consumo.cantidad.toNumber())} {consumo.unidad}</strong>{" "}
              <span className="text-muted-foreground">({textoPiezas})</span>
            </p>
          )}
        </div>
      )}

      {componente.modo === "fijo" && (
        <label className="flex flex-wrap items-center gap-1 text-foreground">
          Se usan {campo(`Cantidad total de ${nombre}`)} {unidadManual}
          <span className="text-muted-foreground">(escrito a mano)</span>
        </label>
      )}

      {consumo && (
        <p className="text-foreground">
          Costo: <strong>{formatoMoneda(consumo.costo.toFixed(2))}</strong>
        </p>
      )}
      {error && <p className="max-w-60 text-destructive">{error}</p>}

      <button
        type="button"
        onClick={componente.modo === "fijo" ? volverACalcular : escribirAMano}
        className="justify-self-start text-[11px] underline underline-offset-2 hover:text-foreground"
      >
        {componente.modo === "fijo" ? "Volver a calcularlo" : "Escribir otra cantidad"}
      </button>
    </div>
  );
}

/**
 * Lo que dice el PDF debajo del concepto ("Descripción:" con viñetas). Vacío = el nombre para el
 * cliente de cada insumo, que se muestra de ejemplo; si se escribe algo, sale eso.
 */
function DescripcionConcepto({
  valor,
  automatica,
  alCambiar,
}: {
  valor: string;
  automatica: string[];
  alCambiar: (valor: string) => void;
}) {
  const [abierta, setAbierta] = useState(valor.trim() !== "");
  const vinetas = [...new Set(automatica)];

  if (!abierta) {
    return (
      <div className="mt-1 text-xs text-muted-foreground">
        <p>En el PDF: {vinetas.join(" · ")}</p>
        <button type="button" onClick={() => setAbierta(true)} className="underline underline-offset-2 hover:text-foreground">
          Escribir la descripción para el cliente
        </button>
      </div>
    );
  }
  return (
    <div className="mt-1 space-y-1">
      <Textarea
        value={valor}
        onChange={(e) => alCambiar(e.target.value)}
        placeholder={vinetas.join("\n")}
        aria-label="Descripción para el PDF"
        className="min-h-20 text-xs"
      />
      <p className="text-xs text-muted-foreground">
        Una viñeta por renglón; así sale en el PDF, sin cantidades ni costos. Vacía = los nombres de los insumos
        (los de ejemplo).{" "}
        {valor.trim() === "" && (
          <button type="button" onClick={() => setAbierta(false)} className="underline underline-offset-2 hover:text-foreground">
            Cerrar
          </button>
        )}
      </p>
    </div>
  );
}

/**
 * Suma de cada insumo en todos los conceptos de la opción: cuánto se usa en total y cuánto
 * cuesta. Es interno (sirve también como lista de compra); en el PDF nunca salen costos.
 */
function ResumenInsumos({ opcion, filas, snapshot }: { opcion: OpcionCotizacion; filas: FilaConId[]; snapshot: Snapshot }) {
  const totales = new Map<string, { cantidad: number; unidad: string; costo: number }>();
  for (const fila of filas) {
    for (const componente of opcion.materiales[fila.id] ?? []) {
      try {
        const consumo = consumoDeInsumo(componente, fila, snapshot);
        const clave = `${consumo.insumoId}|${consumo.unidad}`;
        const actual = totales.get(clave) ?? { cantidad: 0, unidad: consumo.unidad, costo: 0 };
        totales.set(clave, {
          cantidad: actual.cantidad + consumo.cantidad.toNumber(),
          unidad: actual.unidad,
          costo: actual.costo + consumo.costo.toNumber(),
        });
      } catch {
        // El insumo con datos incompletos ya muestra su aviso en la tabla.
      }
    }
  }
  if (totales.size === 0) return null;

  const renglones = [...totales.entries()]
    .map(([clave, t]) => {
      const insumo = snapshot.insumos[clave.split("|")[0]];
      return { id: clave, nombre: insumo?.nombre ?? "Insumo", largoRollo: Number(insumo?.largoRolloM ?? 0), ...t };
    })
    .sort((a, b) => b.costo - a.costo);
  const total = renglones.reduce((s, r) => s + r.costo, 0);

  return (
    <Card className="overflow-hidden">
      <div className="px-4 pt-4">
        <h3 className="text-sm font-medium">Insumos de {opcion.nombre || "la opción"}</h3>
        <p className="text-xs text-muted-foreground">
          La suma de cada insumo en todos los conceptos, en la unidad en que se compra. Sirve también como lista de
          compra. Es solo para uso interno: el PDF nunca muestra costos.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="mt-3 w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">Insumo</th>
              <th className="px-4 py-2 text-right font-medium">Total</th>
              <th className="px-4 py-2 text-right font-medium">Costo</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {renglones.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2">{r.nombre}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  {numeroCorto(r.cantidad)} {r.unidad}
                  {r.unidad === "láminas" && r.cantidad % 1 > 0 && (
                    <span className="block text-xs text-muted-foreground">se compran {Math.ceil(r.cantidad)}</span>
                  )}
                  {r.unidad === "ml" && r.largoRollo > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      se compra{Math.ceil(r.cantidad / r.largoRollo) === 1 ? "" : "n"} {Math.ceil(r.cantidad / r.largoRollo)} rollo
                      {Math.ceil(r.cantidad / r.largoRollo) === 1 ? "" : "s"} de {numeroCorto(r.largoRollo)} m
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right">{formatoMoneda(r.costo.toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-muted/40 font-medium">
            <tr>
              <td className="px-4 py-2" colSpan={2}>
                Total de materiales
              </td>
              <td className="whitespace-nowrap px-4 py-2 text-right">{formatoMoneda(total.toFixed(2))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="px-4 py-2 text-xs text-muted-foreground">
        Sin consumibles ni operación: esos se suman en el precio (paso Resumen).
      </p>
    </Card>
  );
}

export function PanelCatalogo({
  snapshot,
  enColumna,
  filaElegida,
  alAgregar,
  puedeEditar,
  alNuevo,
  alEditar,
}: {
  snapshot: Snapshot | null;
  puedeEditar: boolean;
  alNuevo: () => void;
  alEditar: (insumo: InsumoSnapshot) => void;
  /** En la columna derecha la lista se ajusta al alto de la pantalla, porque esa columna se queda fija. */
  enColumna: boolean;
  filaElegida: string | null;
  alAgregar: (arrastre: Arrastre) => void;
}) {
  const [busqueda, setBusqueda] = useState("");
  // "" = todas las categorías. Filtrar por tipo de insumo (sustrato, vinil, acrílico…) acorta la búsqueda.
  const [categoriaElegida, setCategoriaElegida] = useState("");
  /** Insumo cuya ficha completa está abierta (el ojito de cada ficha). */
  const [detalle, setDetalle] = useState<InsumoSnapshot | null>(null);

  /** Categorías con insumos disponibles, con cuántos hay en cada una. */
  const categorias = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const insumo of Object.values(snapshot?.insumos ?? {})) {
      if (insumo.archivado) continue;
      const categoria = insumo.categoria || "Otros";
      cuenta.set(categoria, (cuenta.get(categoria) ?? 0) + 1);
    }
    return [...cuenta.entries()].sort(([a], [b]) => a.localeCompare(b, "es"));
  }, [snapshot]);

  const grupos = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const coincide = (texto: string) => texto.toLowerCase().includes(q);
    const grupos = new Map<string, InsumoSnapshot[]>();
    for (const insumo of Object.values(snapshot?.insumos ?? {})) {
      const categoria = insumo.categoria || "Otros";
      if (insumo.archivado || !coincide(insumo.nombre)) continue;
      if (categoriaElegida && categoria !== categoriaElegida) continue;
      grupos.set(categoria, [...(grupos.get(categoria) ?? []), insumo]);
    }
    for (const lista of grupos.values()) lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    return [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b, "es"));
  }, [snapshot, busqueda, categoriaElegida]);

  const item = (arrastre: Arrastre, nombre: string, detalle: string, insumo: InsumoSnapshot) => (
    <div
      key={`${arrastre.tipo}-${arrastre.id}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TIPO_ARRASTRE, JSON.stringify(arrastre));
        e.dataTransfer.effectAllowed = "copy";
      }}
      className="flex cursor-grab items-center gap-2 rounded-md border bg-card px-2 py-1.5 text-xs hover:border-primary"
    >
      <GripVertical className="size-3.5 shrink-0 text-muted-foreground" />
      <MiniaturaInsumo insumoId={insumo.id} version={insumo.imagenVersion} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{nombre}</p>
        <p className="text-muted-foreground">{detalle}</p>
        {insumo.fuente?.trim() && (
          <p className="mt-0.5 line-clamp-2 italic text-muted-foreground" title={insumo.fuente.trim()}>
            {insumo.fuente.trim()}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 self-stretch">
        <button
          type="button"
          onClick={() => setDetalle(insumo)}
          title="Ver la ficha completa"
          aria-label={`Ver la ficha completa de ${nombre}`}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Eye className="size-3.5" />
        </button>
        <div className="mt-auto flex items-center">
          {puedeEditar && (
            <button
              type="button"
              onClick={() => alEditar(insumo)}
              title="Editar (p. ej. si cambió el precio)"
              aria-label={`Editar ${nombre}`}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => alAgregar(arrastre)}
            title="Agregar al concepto elegido"
            aria-label={`Agregar ${nombre} al concepto elegido`}
            className="rounded p-1 hover:bg-muted"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {detalle && <DetalleInsumo insumo={detalle} alCerrar={() => setDetalle(null)} />}
      <Card>
        <CardContent className="space-y-3 pt-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Catálogo</h3>
              {puedeEditar && (
                <Button type="button" size="sm" variant="outline" onClick={alNuevo}>
                  <Plus /> Nuevo insumo
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Arrastra a la columna Insumos, o elige un concepto y presiona +.
              {!puedeEditar && " ¿Falta un insumo o cambió un precio? Pídeselo a un administrador."}
              {filaElegida !== null && (
                <>
                  {" "}
                  Concepto elegido: <span className="font-medium text-foreground">{filaElegida || "sin nombre"}</span>.
                </>
              )}
            </p>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar insumo"
              aria-label="Buscar en el catálogo"
              className="h-9 pl-8"
            />
          </div>
          <div className="space-y-1">
            <Select
              value={categoriaElegida}
              onChange={(e) => setCategoriaElegida(e.target.value)}
              aria-label="Filtrar el catálogo por tipo de insumo"
              className="h-9"
            >
              <option value="">Todos los tipos de insumo</option>
              {categorias.map(([categoria, cuantos]) => (
                <option key={categoria} value={categoria}>
                  {categoria} ({cuantos})
                </option>
              ))}
            </Select>
            <p className="text-xs text-muted-foreground">
              Elige un tipo (sustrato, vinil, acrílico…) para ver solo esos insumos; la búsqueda se hace dentro del tipo.
            </p>
          </div>
          {!snapshot && <p className="text-xs text-muted-foreground">Cargando catálogo…</p>}
          <div className={cn("space-y-1.5 overflow-y-auto pr-1", enColumna ? "max-h-[calc(100vh-26rem)] min-h-40" : "max-h-128")}>
            {grupos.map(([categoria, lista]) => (
              <div key={categoria} className="space-y-1.5">
                <p className="pt-2 text-[11px] uppercase tracking-wide text-muted-foreground">{categoria}</p>
                {lista.map((insumo) =>
                  item(
                    { tipo: "insumo", id: insumo.id },
                    insumo.nombre,
                    insumo.costo == null
                      ? "Sin costo capturado"
                      : `${formatoMoneda(insumo.costo)} por ${UNIDAD_CORTA[insumo.unidadCosto ?? ""] ?? "unidad"}`,
                    insumo,
                  ),
                )}
              </div>
            ))}
            {snapshot && grupos.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Nada coincide{busqueda.trim() && <> con “{busqueda}”</>}
                {categoriaElegida && <> en {categoriaElegida}</>}.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
