"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui";
import { canonizarCategoria, opcionesCategoria } from "@/lib/catalogo/constantes";

const NUEVA = "__nueva__";

type Props = {
  id?: string;
  /** Dentro de un formulario: nombre con el que se envía. */
  name?: string;
  /** Controlado (`value` + `alCambiar`) o con valor inicial (`defaultValue`). */
  value?: string;
  defaultValue?: string;
  alCambiar?: (categoria: string) => void;
  /** Categorías que ya tienen los insumos del catálogo: las agregadas vuelven a salir en la lista. */
  usadas: readonly string[];
  etiqueta?: string;
};

/** Elegir la categoría de un insumo de la lista, o agregar una nueva escribiéndola. */
export function SelectorCategoria({ id, name, value, defaultValue = "", alCambiar, usadas, etiqueta }: Props) {
  const [propio, setPropio] = useState(defaultValue);
  /** Texto de la categoría nueva; null = se está eligiendo de la lista. */
  const [escrito, setEscrito] = useState<string | null>(null);
  const actual = value ?? propio;
  const poner = (categoria: string) => {
    setPropio(categoria);
    alCambiar?.(categoria);
  };
  // Se compara contra lo que ya había, no contra lo que se va escribiendo.
  const existentes = opcionesCategoria(null, usadas);
  const yaExiste = escrito !== null && actual !== "" && existentes.includes(actual) && actual !== escrito.trim();

  return (
    <div className="space-y-2">
      <Select
        id={id}
        aria-label={etiqueta}
        required
        value={escrito !== null ? NUEVA : actual}
        onChange={(e) => {
          const nueva = e.target.value === NUEVA;
          setEscrito(nueva ? "" : null);
          poner(nueva ? "" : e.target.value);
        }}
      >
        {escrito === null && !actual && <option value="">Elige la categoría…</option>}
        {opcionesCategoria(escrito === null ? actual : null, usadas).map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value={NUEVA}>➕ Nueva categoría…</option>
      </Select>
      {escrito !== null && (
        <>
          <Input
            aria-label="Nombre de la categoría nueva"
            placeholder="Nombre de la categoría nueva"
            value={escrito}
            maxLength={100}
            required
            autoFocus
            onChange={(e) => {
              setEscrito(e.target.value);
              poner(canonizarCategoria(e.target.value, existentes));
            }}
          />
          <p className="text-xs text-muted-foreground">
            {yaExiste
              ? `Ya existe: se usará “${actual}”.`
              : "Queda en la lista en cuanto se guarde un insumo con ella."}
          </p>
        </>
      )}
      {name && <input type="hidden" name={name} value={actual} />}
    </div>
  );
}
