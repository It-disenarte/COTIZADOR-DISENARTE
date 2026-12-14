import { PIEZAS_POR_UNIDAD } from "@/lib/catalogo/constantes";
import { CERO, d, type Decimal, money, round2, suma } from "./numeros";
import { type EntradaNormalizada, type FilaConId, normalizarEntrada } from "./normalizar";
import {
  type Alerta,
  type ComponenteConcepto,
  type ConceptoResultado,
  type Desglose,
  type EntradaCotizacion,
  ErrorMotor,
  type FilaLevantamiento,
  type FilaPdf,
  type InsumoSnapshot,
  type OpcionCotizacion,
  type ProductoMaquila,
  type OpcionResultado,
  type ResultadoCotizacion,
  type ReventaResultado,
  type Snapshot,
  type Variante,
} from "./tipos";

const DIAS_AVISO_GASOLINA = 7;

const vacio = (valor: unknown) => valor === null || valor === undefined || valor === "";

/** Usa el valor capturado; si viene vacío, el de respaldo (parámetro de la casa). */
const elegir = (valor: unknown, respaldo: unknown): Decimal => d((vacio(valor) ? respaldo : valor) as never);

// ---------------------------------------------------------------------------
// Levantamiento (6.2)
// ---------------------------------------------------------------------------

function calcularLevantamiento(entrada: EntradaNormalizada, filas = entrada.levantamiento.filas) {
  const { areas } = entrada.levantamiento;

  // Casilla vacía = 0 (el asistente calcula con lo que hay en pantalla).
  const valor = (v: unknown) => d(vacio(v) ? 0 : (v as never));
  const detalle = filas.map((fila) => {
    const cantidades = fila.cantidades.map(valor);
    const piezas = suma(cantidades);
    const areaPieza = valor(fila.anchoM).times(valor(fila.altoM));
    return { fila, cantidades, piezas, areaPieza, areaM2: piezas.times(areaPieza) };
  });

  const piezas = suma(detalle.map((f) => f.piezas));
  const areaM2 = suma(detalle.map((f) => f.areaM2));

  const porArea = areas.map((area, i) => {
    const piezasArea = suma(detalle.map((f) => f.cantidades[i] ?? CERO));
    const m2Area = suma(detalle.map((f) => (f.cantidades[i] ?? CERO).times(f.areaPieza)));
    return { area, piezas: piezasArea.toString(), areaM2: money(m2Area) };
  });

  return {
    piezas,
    areaM2,
    detalle,
    resumen: {
      piezas: piezas.toString(),
      areaM2: money(areaM2),
      filas: detalle.map((f) => ({
        concepto: f.fila.concepto,
        anchoM: valor(f.fila.anchoM).toString(),
        altoM: valor(f.fila.altoM).toString(),
        cantidades: f.cantidades.map((c) => c.toString()),
        piezas: f.piezas.toString(),
        areaM2: money(f.areaM2),
      })),
      porArea,
    },
  };
}

// ---------------------------------------------------------------------------
// Costo de materiales por receta (6.3)
// ---------------------------------------------------------------------------

/** Lleva el costo del insumo a costo por m², según cómo se compra. */
function costoPorM2(insumo: InsumoSnapshot): Decimal {
  const costo = exigirCosto(insumo);
  switch (insumo.unidadCosto) {
    case "m2":
      return costo;
    case "ml":
      return costo.div(anchoUtil(insumo));
    case "rollo":
      // Precio del rollo entre su superficie útil (ancho × largo).
      return costoPorMl(insumo).div(anchoUtil(insumo));
    case "lamina": {
      const area = d(insumo.areaLaminaM2);
      if (area.lte(0)) {
        throw new ErrorMotor(`"${insumo.nombre}" se compra por lámina y no tiene área capturada.`, "SIN_AREA_LAMINA");
      }
      return costo.div(area);
    }
    default:
      throw new ErrorMotor(
        `El insumo "${insumo.nombre}" se cobra por ${insumo.unidadCosto ?? "unidad sin definir"} y no se puede calcular por medidas. Presiona “Escribir otra cantidad” y escribe cuánto lleva.`,
        "UNIDAD_INCOMPATIBLE",
      );
  }
}

/** Ancho útil de un rollo (por metro lineal o completo), para llevarlo a m². */
function anchoUtil(insumo: InsumoSnapshot): Decimal {
  const ancho = d(insumo.anchoUtilM ?? 0);
  if (ancho.lte(0)) {
    throw new ErrorMotor(`"${insumo.nombre}" es un rollo y no tiene ancho útil capturado.`, "SIN_ANCHO_UTIL");
  }
  return ancho;
}

function exigirCosto(insumo: InsumoSnapshot): Decimal {
  if (insumo.costo === null) {
    throw new ErrorMotor(`Falta capturar el costo de "${insumo.nombre}".`, "SIN_COSTO");
  }
  return d(insumo.costo);
}

/**
 * Costo de una pieza cuando el insumo no se cobra por superficie. Las tarjetas se compran
 * por ciento o millar (PNO 9), así que el costo se reparte entre las piezas que trae la
 * presentación; el láser se cobra por minuto y los cursos por persona, uno a uno.
 */
function costoPorPieza(insumo: InsumoSnapshot): Decimal {
  const costo = exigirCosto(insumo);
  const porPresentacion = insumo.unidadCosto ? PIEZAS_POR_UNIDAD[insumo.unidadCosto] : undefined;
  return porPresentacion ? costo.div(porPresentacion) : costo;
}

/** Rotulación (PNO 9): el vinil se vende por metro lineal y los metros salen del escaneo de la unidad. */
function costoPorMl(insumo: InsumoSnapshot): Decimal {
  const costo = exigirCosto(insumo);
  if (insumo.unidadCosto === "rollo") {
    // Rollo completo: su precio entre los metros que trae.
    const largo = d(insumo.largoRolloM ?? 0);
    if (largo.lte(0)) {
      throw new ErrorMotor(`"${insumo.nombre}" se compra por rollo completo y no tiene el largo del rollo capturado.`, "SIN_LARGO_ROLLO");
    }
    return costo.div(largo);
  }
  if (insumo.unidadCosto !== "ml") {
    throw new ErrorMotor(
      `"${insumo.nombre}" se compra por ${insumo.unidadCosto ?? "unidad sin definir"}, no por metro lineal. Cámbialo a "por m²" o "por pieza".`,
      "UNIDAD_INCOMPATIBLE",
    );
  }
  return costo;
}

/** Cuánto se consume de un insumo en un concepto, en su unidad de compra, y cuánto cuesta. */
export type ConsumoInsumo = { insumoId: string; cantidad: Decimal; unidad: string; costo: Decimal };

/** Unidad en la que se cuenta lo consumido. Tarjetas: el costo se reparte por pieza (ver costoPorPieza). */
const UNIDAD_CONSUMO: Record<string, string> = {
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

function consumoDeComponente(componente: ComponenteConcepto, snapshot: Snapshot, piezas: Decimal, areaM2: Decimal): ConsumoInsumo {
  const insumo = snapshot.insumos[componente.insumoId];
  if (!insumo) throw new ErrorMotor("Un insumo del concepto ya no existe en el catálogo.", "INSUMO_INEXISTENTE");
  const cantidad = d(vacio(componente.cantidad) ? 0 : componente.cantidad);
  const unidad = UNIDAD_CONSUMO[insumo.unidadCosto ?? ""] ?? "unidades";
  const base = { insumoId: insumo.id };

  switch (componente.modo) {
    case "por_m2": {
      // Automático: el área del concepto (ancho × alto × piezas) por la cantidad (1 = una capa).
      const m2 = areaM2.times(cantidad);
      const costo = m2.times(costoPorM2(insumo));
      // Se expresa como se compra: láminas o metros del rollo (costoPorM2 ya validó área y ancho).
      if (insumo.unidadCosto === "lamina") return { ...base, cantidad: m2.div(d(insumo.areaLaminaM2)), unidad: "láminas", costo };
      if (insumo.unidadCosto === "ml" || insumo.unidadCosto === "rollo") {
        return { ...base, cantidad: m2.div(d(insumo.anchoUtilM)), unidad: "ml", costo };
      }
      return { ...base, cantidad: m2, unidad: "m²", costo };
    }
    case "por_ml": {
      const ml = piezas.times(cantidad);
      return { ...base, cantidad: ml, unidad: "ml", costo: ml.times(costoPorMl(insumo)) };
    }
    case "por_pieza": {
      const total = piezas.times(cantidad);
      return { ...base, cantidad: total, unidad, costo: total.times(costoPorPieza(insumo)) };
    }
    case "fijo":
      // Cantidad total escrita a mano, en la unidad en que se compra (2 láminas, 6 ml…).
      return { ...base, cantidad, unidad, costo: cantidad.times(costoPorPieza(insumo)) };
  }
}

/** Costo de los insumos de un concepto, según sus piezas y sus m². */
function materialesDeConcepto(componentes: ComponenteConcepto[], snapshot: Snapshot, piezas: Decimal, areaM2: Decimal): Decimal {
  return suma(componentes.map((c) => consumoDeComponente(c, snapshot, piezas, areaM2).costo));
}

const medidasDe = (fila: Pick<FilaLevantamiento, "anchoM" | "altoM" | "cantidades">) => {
  const valor = (v: unknown) => d(vacio(v) ? 0 : (v as never));
  const piezas = suma(fila.cantidades.map(valor));
  return { piezas, areaM2: piezas.times(valor(fila.anchoM)).times(valor(fila.altoM)) };
};

/**
 * Consumo de un insumo dentro de un concepto, para mostrarlo en la tabla del levantamiento
 * mientras se captura. Lanza ErrorMotor si al insumo le falta un dato (el asistente lo muestra).
 */
export function consumoDeInsumo(
  componente: ComponenteConcepto,
  fila: Pick<FilaLevantamiento, "anchoM" | "altoM" | "cantidades">,
  snapshot: Snapshot,
): ConsumoInsumo {
  const { piezas, areaM2 } = medidasDe(fila);
  return consumoDeComponente(componente, snapshot, piezas, areaM2);
}

/** Costo de materiales de un concepto (la suma de sus insumos). */
export function costoDeConcepto(
  componentes: ComponenteConcepto[],
  fila: Pick<FilaLevantamiento, "anchoM" | "altoM" | "cantidades">,
  snapshot: Snapshot,
): Decimal {
  const { piezas, areaM2 } = medidasDe(fila);
  return materialesDeConcepto(componentes, snapshot, piezas, areaM2);
}

// ---------------------------------------------------------------------------
// Costos de operación (6.4)
// ---------------------------------------------------------------------------

type CostosFijos = {
  diseno: Decimal;
  instalacion: Decimal;
  viaticos: Decimal;
  gasolina: Decimal;
  casetas: Decimal;
  hospedaje: Decimal;
  extrasUnaVez: Decimal;
  total: Decimal;
};

function calcularFijos(
  entrada: EntradaCotizacion,
  snapshot: Snapshot,
  incluirInstalacion: boolean,
  /** Unidades entre las que se reparte el diseño en el escenario por volumen (PNO 7.2.13). */
  amortizarDisenoEntre?: Decimal,
): CostosFijos {
  const p = snapshot.parametros;
  const op = entrada.operacion;

  const disenoCompleto = vacio(op.disenoMontoManual) ? d(op.diasDiseno).times(d(p.tarifaDisenoDia)) : d(op.disenoMontoManual);
  const diseno =
    amortizarDisenoEntre && amortizarDisenoEntre.gt(1) ? disenoCompleto.div(amortizarDisenoEntre) : disenoCompleto;

  const instalacionEscalaPorPieza = op.instalacion.escalaPorPieza === true;
  const instalacion =
    incluirInstalacion && op.instalacion.incluye && !instalacionEscalaPorPieza
      ? d(op.instalacion.personas).times(d(op.instalacion.dias)).times(d(p.tarifaInstaladorDia))
      : CERO;

  // Trabajo en casa o suministro sin instalación: no hay salida a campo.
  const haySalida = incluirInstalacion && !op.trabajoEnInstalacionesDisenarte && (op.instalacion.incluye || entrada.incluyeEnvio);

  let viaticos = CERO;
  let gasolina = CERO;
  let casetas = CERO;
  let hospedaje = CERO;

  if (haySalida) {
    const montoDia = elegir(
      op.viaticos.montoDiaManual,
      op.viaticos.tipo === "foraneo" ? p.viaticosForaneoDia : p.viaticosLocalDia,
    );
    viaticos = d(op.viaticos.personas).times(d(op.viaticos.dias)).times(montoDia);

    // Diario: un viaje redondo por día de instalación; si solo es entrega (sin instalación), uno.
    // Una vez: se quedan, así que es un viaje redondo.
    const viajesPorDefecto = op.instalacion.incluye ? op.instalacion.dias : 1;
    const viajes = op.traslado.modo === "diario" ? elegir(op.traslado.viajesRedondos, viajesPorDefecto) : d(1);
    const km = d(op.traslado.kmPorTrayecto).times(2).times(viajes);

    if (km.gt(0)) {
      const rendimiento = elegir(op.traslado.rendimientoKmL, p.rendimientoKmL);
      if (rendimiento.lte(0)) throw new ErrorMotor("El rendimiento del vehículo debe ser mayor a 0.", "RENDIMIENTO_INVALIDO");
      if (p.precioGasolinaLitro == null || p.precioGasolinaLitro === "") {
        throw new ErrorMotor("Falta capturar el precio de la gasolina en Parámetros.", "SIN_PRECIO_GASOLINA");
      }
      gasolina = km.div(rendimiento).times(d(p.precioGasolinaLitro));
    }
    casetas = d(op.traslado.casetasPorViaje).times(viajes);
    hospedaje = op.hospedaje.incluye ? d(op.hospedaje.noches).times(d(op.hospedaje.costoNoche)) : CERO;
  }

  const extrasUnaVez = suma(op.extras.filter((e) => e.escala === "una_vez").map((e) => d(e.monto)));
  const total = suma([diseno, instalacion, viaticos, gasolina, casetas, hospedaje, extrasUnaVez]);

  return { diseno, instalacion, viaticos, gasolina, casetas, hospedaje, extrasUnaVez, total };
}

// ---------------------------------------------------------------------------
// Precio (6.5)
// ---------------------------------------------------------------------------

type Costos = { variable: Decimal; fijos: CostosFijos; desglose: Desglose };

function armarDesglose(
  partes: {
    materiales: Decimal;
    consumibles: Decimal;
    produccion: Decimal;
    instalacionPorPieza: Decimal;
    extrasPorPieza: Decimal;
    variable: Decimal;
  },
  fijos: CostosFijos,
): Desglose {
  return {
    materiales: money(partes.materiales),
    consumibles: money(partes.consumibles),
    produccion: money(partes.produccion),
    instalacionPorPieza: money(partes.instalacionPorPieza),
    extrasPorPieza: money(partes.extrasPorPieza),
    variable: money(partes.variable),
    diseno: money(fijos.diseno),
    instalacion: money(fijos.instalacion),
    viaticos: money(fijos.viaticos),
    gasolina: money(fijos.gasolina),
    casetas: money(fijos.casetas),
    hospedaje: money(fijos.hospedaje),
    extrasUnaVez: money(fijos.extrasUnaVez),
    fijo: money(fijos.total),
    costoTotal: money(partes.variable.plus(fijos.total)),
  };
}

/**
 * factor = (1 + margen de error) × (1 + indirectos) ÷ (1 − margen). El margen es sobre precio de venta.
 * Los indirectos solo los lleva la cotización rápida; en las demás son cero y la fórmula es la del PNO.
 */
function factorPrecio(margen: Decimal, pctError: Decimal, aplicaError: boolean, indirectos: Decimal = CERO): Decimal {
  if (margen.gte(1)) throw new ErrorMotor("El margen debe ser menor a 1 (0.30 = 30%).", "MARGEN_INVALIDO");
  const conError = aplicaError ? pctError.plus(1) : d(1);
  return conError.times(indirectos.plus(1)).div(d(1).minus(margen));
}

/** Máximo de conceptos de una cotización rápida. */
export const MAX_CONCEPTOS_RAPIDA = 3;

/** Tarifa por hora de trabajo propio (cotización rápida y productos de maquila). */
const tarifaHora = (p: Snapshot["parametros"]): Decimal =>
  vacio(p.tarifaHoraDesarrollo) ? d(p.tarifaDisenoDia).div(8) : d(p.tarifaHoraDesarrollo as never);

/** Utilidad sin contar la maquila ni su recargo; null si fuera de eso no hay costo propio que comprobar. */
function utilidadPropia(subtotal: Decimal, costoTotal: Decimal, maquila: Decimal, precioMaquila: Decimal): Decimal | null {
  const venta = subtotal.minus(precioMaquila);
  const costo = costoTotal.minus(maquila);
  return costo.gt(0) && venta.gt(0) ? venta.minus(costo).div(venta) : null;
}

/** Un producto de maquila visto como fila del levantamiento: así calculan igual sus piezas e insumos. */
export function filaDeProducto(producto: ProductoMaquila): FilaConId {
  return {
    id: producto.id,
    concepto: producto.nombre,
    anchoM: producto.anchoM,
    altoM: producto.altoM,
    cantidades: [producto.cantidad],
  };
}

/**
 * Cotización rápida: lo único que se captura aparte de los conceptos es el tiempo de desarrollo, en horas.
 * Todo lo demás de la operación se anula, para que lo que haya quedado de otra captura no sume costo, y el
 * tiempo entra como diseño (costo directo) repartido entre los conceptos.
 */
function imponerRapida(entrada: EntradaNormalizada, snapshot: Snapshot): EntradaNormalizada {
  if (!entrada.rapida) return entrada;
  const p = snapshot.parametros;
  const horas = d(vacio(entrada.rapida.horasDesarrollo) ? 0 : (entrada.rapida.horasDesarrollo as never));
  const op = entrada.operacion;
  return {
    ...entrada,
    incluyeEnvio: false,
    reventa: [],
    opciones: entrada.opciones.map((o) => ({ ...o, maquilas: [] })),
    operacion: {
      ...op,
      trabajoEnInstalacionesDisenarte: true,
      diasDiseno: 0,
      disenoMontoManual: horas.times(tarifaHora(p)).toString(),
      produccion: { personas: 0, dias: 0 },
      instalacion: { incluye: false, personas: 0, dias: 0, escalaPorPieza: false },
      viaticos: { ...op.viaticos, personas: 0, dias: 0, montoDiaManual: null },
      hospedaje: { incluye: false, noches: 0, costoNoche: 0 },
      traslado: { ...op.traslado, kmPorTrayecto: 0, casetasPorViaje: 0 },
      extras: [],
    },
    presentacion: { ...entrada.presentacion, operacionProrrateada: true, modalidades: "solo_una" },
    ajustes: { ...entrada.ajustes, aplicaMargenError: true, aplicaConsumibles: false, margen: null },
  };
}

/** Costos indirectos que lleva la entrada: solo la cotización rápida. */
const indirectosDe = (entrada: EntradaNormalizada, snapshot: Snapshot): Decimal =>
  entrada.rapida ? d(vacio(snapshot.parametros.pctIndirectos) ? 0.05 : (snapshot.parametros.pctIndirectos as never)) : CERO;

export function calcular(entradaCapturada: EntradaCotizacion, snapshot: Snapshot): ResultadoCotizacion {
  const entrada = imponerRapida(normalizarEntrada(entradaCapturada, snapshot), snapshot);
  const p = snapshot.parametros;
  const indirectos = indirectosDe(entrada, snapshot);
  // De todas las opciones juntas: solo para saber si hay algo que producir.
  const todo = calcularLevantamiento(entrada, [
    ...entrada.levantamiento.filas,
    ...entrada.opciones.flatMap((o) => (o.maquilas ?? []).map(filaDeProducto)),
  ]);
  const margen = elegir(entrada.ajustes.margen, p.margen);
  const pctError = d(p.pctMargenError);
  const iva = d(p.iva);
  const alertasGenerales: Alerta[] = [];

  // Venta de pura reventa o maquila: no hay nada que producir, así que no hay opciones de material.
  // La propuesta es la tabla de artículos más la operación en filas aparte.
  if (todo.piezas.lte(0) && entrada.reventa.length > 0) {
    alertasDeOperacion(entrada, snapshot, alertasGenerales);
    const operacion = operacionAparte(entrada, snapshot, factorPrecio(margen, pctError, entrada.ajustes.aplicaMargenError, indirectos));
    const reventa = calcularReventa(entrada, snapshot, alertasGenerales, operacion);
    return { levantamiento: todo.resumen, opciones: [], reventa, alertas: dedupe(alertasGenerales) };
  }
  if (todo.piezas.lte(0)) throw new ErrorMotor("El levantamiento no tiene piezas.", "SIN_PIEZAS");
  if (entrada.opciones.length === 0) throw new ErrorMotor("Agrega al menos una opción.", "SIN_OPCIONES");

  const opciones: OpcionResultado[] = entrada.opciones.map((opcion) => {
    // Cada opción se calcula solo con sus conceptos.
    const productos = new Map((opcion.maquilas ?? []).map((m) => [m.id, m]));
    const filasOpcion = [
      ...entrada.levantamiento.filas.filter((f) => f.opcionId === opcion.id),
      ...[...productos.values()].map(filaDeProducto),
    ];
    const { piezas, detalle } = calcularLevantamiento(entrada, filasOpcion);
    // En el consolidado (lo lee el cliente) la maquila va por pieza: su medida solo sirve para calcular insumos.
    const { resumen } = calcularLevantamiento(
      entrada,
      filasOpcion.map((f) => (productos.has(f.id) ? { ...f, anchoM: "0", altoM: "0" } : f)),
    );
    if (piezas.lte(0)) {
      throw new ErrorMotor(
        `“${opcion.nombre}” no tiene conceptos con cantidad. Agrégalos en el paso Levantamiento o quita esa opción.`,
        "SIN_PIEZAS",
      );
    }
    // Un concepto sin piezas no se cotiza (p. ej. una fila que se dejó a medias).
    const conPiezas = detalle.filter((f) => f.piezas.gt(0));

    const porConcepto: CostoConcepto[] = conPiezas.map((f) => {
      try {
        const componentes = opcion.materiales[f.fila.id] ?? [];
        const producto = productos.get(f.fila.id);
        if (producto && !producto.partes.some((parte) => !vacio(parte.costo))) {
          throw new ErrorMotor(
            `"${producto.nombre || "Producto sin nombre"}" no tiene maquila capturada. Escribe qué nos hacen y cuánto cuesta en el paso Maquila.`,
            "MAQUILA_SIN_COSTO",
          );
        }
        if (!producto && componentes.length === 0) {
          throw new ErrorMotor(
            `"${f.fila.concepto || "Concepto sin nombre"}" no tiene insumos en "${opcion.nombre}". Agrégaselos en el paso Levantamiento.`,
            "CONCEPTO_SIN_INSUMOS",
          );
        }
        for (const componente of componentes) {
          const insumo = snapshot.insumos[componente.insumoId];
          if (insumo?.requiereRevision) {
            alertasGenerales.push({
              codigo: "INSUMO_POR_REVISAR",
              mensaje: `El insumo "${insumo.nombre}" está marcado como "Por revisar".`,
            });
          }
        }
        const materiales = materialesDeConcepto(componentes, snapshot, f.piezas, f.areaM2);
        const consumibles = entrada.ajustes.aplicaConsumibles ? materiales.times(d(p.pctConsumibles)) : CERO;
        // Maquila: lo que nos cobran (por pieza) va aparte porque lleva otro recargo; las horas son trabajo nuestro.
        const maquila = suma((producto?.partes ?? []).map((parte) => d(vacio(parte.costo) ? 0 : (parte.costo as never)))).times(f.piezas);
        const manoObra = producto ? d(vacio(producto.horas) ? 0 : (producto.horas as never)).times(tarifaHora(p)) : CERO;
        return {
          fila: f.fila,
          piezas: f.piezas,
          materiales,
          consumibles,
          maquila,
          manoObra,
          esMaquila: !!producto,
          directo: suma([materiales, consumibles, manoObra]),
        };
      } catch (error) {
        // Se le dice al asistente de qué concepto viene, para marcar su casilla de insumos.
        if (error instanceof ErrorMotor && !error.contexto?.filaId) {
          throw new ErrorMotor(error.message, error.codigo, { filaId: f.fila.id });
        }
        throw error;
      }
    });

    const materiales = suma(porConcepto.map((c) => c.materiales));
    const consumibles = suma(porConcepto.map((c) => c.consumibles));
    const produccion = d(entrada.operacion.produccion.personas)
      .times(d(entrada.operacion.produccion.dias))
      .times(d(p.tarifaInstaladorDia));
    const extrasPorPiezaUnitario = suma(entrada.operacion.extras.filter((e) => e.escala === "por_pieza").map((e) => d(e.monto)));
    const extrasPorPieza = extrasPorPiezaUnitario.times(piezas);

    // Unidades del proyecto completo, para amortizar el diseño (PNO-COM-01, 7.2.13 y 8.3).
    const unidadesVolumen = d(elegir(entrada.presentacion.unidadesVolumen, 0));
    const modalidades: {
      clave: Variante["clave"];
      etiqueta: string;
      incluirInstalacion: boolean;
      amortizarDisenoEntre?: Decimal;
    }[] =
      entrada.presentacion.modalidades === "A_y_B"
        ? [
            { clave: "A", etiqueta: "A) Suministro", incluirInstalacion: false },
            { clave: "B", etiqueta: "B) Suministro e instalación", incluirInstalacion: true },
          ]
        : entrada.presentacion.modalidades === "piloto_y_volumen"
          ? [
              { clave: "A", etiqueta: "A) Unidad piloto", incluirInstalacion: true },
              {
                clave: "B",
                etiqueta: `B) Precio unitario proyectado a ${unidadesVolumen.toString()} unidades`,
                incluirInstalacion: true,
                amortizarDisenoEntre: unidadesVolumen,
              },
            ]
          : [{ clave: "unica", etiqueta: opcion.nombre, incluirInstalacion: true }];

    if (entrada.presentacion.modalidades === "piloto_y_volumen" && unidadesVolumen.lte(1)) {
      throw new ErrorMotor(
        "Para el escenario por volumen captura entre cuántas unidades se amortiza el diseño (más de 1).",
        "SIN_UNIDADES_VOLUMEN",
      );
    }

    const variantes = modalidades.map(({ clave, etiqueta, incluirInstalacion, amortizarDisenoEntre }) => {
      const instalacionPorPiezaUnitario =
        incluirInstalacion && entrada.operacion.instalacion.incluye && entrada.operacion.instalacion.escalaPorPieza === true
          ? d(entrada.operacion.instalacion.personas).times(d(entrada.operacion.instalacion.dias)).times(d(p.tarifaInstaladorDia))
          : CERO;
      const instalacionPorPieza = instalacionPorPiezaUnitario.times(piezas);

      const maquila = suma(porConcepto.map((c) => c.maquila));
      const manoObraMaquila = suma(porConcepto.map((c) => c.manoObra));
      const variable = suma([materiales, consumibles, produccion, instalacionPorPieza, extrasPorPieza, maquila, manoObraMaquila]);
      const fijos = calcularFijos(entrada, snapshot, incluirInstalacion, amortizarDisenoEntre);
      const costos: Costos = {
        variable,
        fijos,
        desglose: {
          ...armarDesglose({ materiales, consumibles, produccion, instalacionPorPieza, extrasPorPieza, variable }, fijos),
          ...(porConcepto.some((c) => c.esMaquila) ? { maquila: money(maquila), manoObraMaquila: money(manoObraMaquila) } : {}),
        },
      };
      return calcularVariante({
        clave,
        etiqueta,
        opcion,
        entrada,
        costos,
        porConcepto,
        porPiezaUnitario: instalacionPorPiezaUnitario.plus(extrasPorPiezaUnitario),
        produccion,
        piezas,
        margen,
        pctError,
        indirectos,
        iva,
        snapshot,
      });
    });

    const aumento = vacio(opcion.aumentoPct) ? CERO : d(opcion.aumentoPct as never);
    if (aumento.gt(0)) {
      const calculado = d(variantes[variantes.length - 1].subtotal);
      aplicarPrecioObjetivo(variantes, round2(calculado.times(aumento.div(100).plus(1))), iva);
    } else if (!vacio(opcion.precioObjetivo)) {
      aplicarPrecioObjetivo(variantes, d(opcion.precioObjetivo as never), iva);
    }

    return { id: opcion.id, recetaId: opcion.id, nombre: opcion.nombre, descripcionPdf: opcion.descripcion ?? null, variantes, levantamiento: resumen };
  });

  alertasDeOperacion(entrada, snapshot, alertasGenerales);

  const reventa = calcularReventa(entrada, snapshot, alertasGenerales);

  return {
    // El resumen general (precio en vivo, mensajes) es el de la primera opción.
    levantamiento: opciones[0].levantamiento!,
    opciones,
    reventa,
    alertas: dedupe(alertasGenerales),
  };
}

/**
 * Precio deseado: el vendedor decide cobrar más de lo calculado. La diferencia se reparte entre las filas
 * de la opción según lo que pesa cada una, para que cada concepto del PDF suba en proporción y el
 * aumento se vea justificado. El objetivo es el de la modalidad principal (la última, con instalación);
 * si hay dos modalidades, la otra sube en la misma proporción. Nunca baja el precio: para eso está el
 * descuento.
 */
function aplicarPrecioObjetivo(variantes: Variante[], objetivo: Decimal, iva: Decimal) {
  const principal = variantes.at(-1);
  if (!principal) return;
  const base = d(principal.subtotal);
  if (base.lte(0)) return;
  if (objetivo.lt(base)) {
    principal.alertas.push({
      codigo: "OBJETIVO_MENOR",
      mensaje: `El precio deseado (${money(objetivo)}) es menor al calculado (${money(base)}): no se aplicó. Para bajar el precio usa el descuento.`,
    });
    return;
  }
  if (objetivo.eq(base)) return;
  const proporcion = objetivo.div(base);
  for (const variante of variantes) {
    repartirAumento(variante, variante === principal ? objetivo : round2(d(variante.subtotal).times(proporcion)), iva);
  }
}

type FilaConPrecio = { cantidad: string; unitario: string; subtotal: string };

/**
 * Sube las filas para que sumen `objetivo`, cada una en proporción a su subtotal. Los unitarios van a
 * centavos: lo que falte para llegar exacto se acomoda en una fila de cantidad 1, si la hay.
 */
function repartirEnFilas(filas: FilaConPrecio[], objetivo: Decimal): boolean {
  const sumaFilas = suma(filas.map((f) => d(f.subtotal)));
  if (sumaFilas.lte(0)) return false;
  const aumento = objetivo.minus(sumaFilas);
  for (const fila of filas) {
    const cantidad = d(fila.cantidad);
    if (cantidad.lte(0)) continue;
    const nuevoSubtotal = d(fila.subtotal).plus(aumento.times(d(fila.subtotal).div(sumaFilas)));
    const unitario = round2(nuevoSubtotal.div(cantidad));
    fila.unitario = unitario.toFixed(2);
    fila.subtotal = money(unitario.times(cantidad));
  }
  const resto = objetivo.minus(suma(filas.map((f) => d(f.subtotal))));
  const deUna = filas.filter((f) => d(f.cantidad).eq(1)).sort((a, b) => d(b.subtotal).cmp(d(a.subtotal)))[0];
  if (deUna && !resto.isZero()) {
    deUna.unitario = d(deUna.unitario).plus(resto).toFixed(2);
    deUna.subtotal = d(deUna.subtotal).plus(resto).toFixed(2);
  }
  return true;
}

function repartirAumento(v: Variante, objetivo: Decimal, iva: Decimal) {
  const descuento = d(v.descuento);
  const subtotalAnterior = d(v.subtotal);
  // El descuento se resta después: las filas tienen que sumar el objetivo más el descuento.
  if (!repartirEnFilas(v.filas, objetivo.plus(descuento))) return;

  // Los conceptos son las primeras filas, en el mismo orden (la fila de operación aparte va al final).
  v.conceptos?.forEach((c, i) => {
    c.unitario = v.filas[i].unitario;
    c.subtotal = v.filas[i].subtotal;
  });

  const subtotal = round2(suma(v.filas.map((f) => d(f.subtotal))).minus(descuento));
  const total = round2(subtotal.times(iva.plus(1)));
  const costo = d(v.desglose.costoTotal);
  v.subtotalCalculado = v.subtotal;
  v.ajustePrecio = subtotal.minus(d(v.subtotal)).toFixed(2);
  v.subtotal = subtotal.toFixed(2);
  v.iva = total.minus(subtotal).toFixed(2);
  v.total = total.toFixed(2);
  v.margenReal = subtotal.gt(0) ? subtotal.minus(costo).div(subtotal).toDecimalPlaces(4).toString() : "0";
  if (v.margenPropio != null) {
    // La maquila y su recargo no cambian al subir el precio: todo el aumento es de lo nuestro.
    const antes = d(v.margenPropio);
    const maquila = d(v.desglose.maquila ?? 0);
    const costoPropio = d(v.desglose.costoTotal).minus(maquila);
    const ventaAntes = costoPropio.div(d(1).minus(antes));
    const venta = ventaAntes.plus(subtotal.minus(subtotalAnterior));
    v.margenPropio = venta.gt(0) ? venta.minus(costoPropio).div(venta).toDecimalPlaces(4).toString() : v.margenPropio;
  }
  if (v.conceptos?.length) {
    const piezas = suma(v.conceptos.map((c) => d(c.piezas)));
    const subConceptos = suma(v.conceptos.map((c) => d(c.subtotal)));
    v.unitario = (v.conceptos.length === 1 ? d(v.conceptos[0].unitario) : round2(subConceptos.div(piezas))).toFixed(2);
  }
}

/** Alertas de operación (6.8). */
function alertasDeOperacion(entrada: EntradaNormalizada, snapshot: Snapshot, alertasGenerales: Alerta[]) {
  const p = snapshot.parametros;
  const op = entrada.operacion;
  const sinTraslado = d(op.traslado.kmPorTrayecto).lte(0);
  if (op.instalacion.incluye && !op.trabajoEnInstalacionesDisenarte && op.viaticos.tipo === "foraneo" && sinTraslado) {
    alertasGenerales.push({ codigo: "TRASLADO_EN_CERO", mensaje: "Hay instalación foránea pero el traslado quedó en cero." });
  }
  // Marcar "Incluye envío" y que no cambie el precio confunde: se dice qué falta.
  if (entrada.incluyeEnvio && !op.instalacion.incluye) {
    if (op.trabajoEnInstalacionesDisenarte) {
      alertasGenerales.push({
        codigo: "ENVIO_SIN_COSTO",
        mensaje: "Incluye envío, pero está marcado que el trabajo se hace en Diseñarte: el viaje de entrega no se está cobrando.",
      });
    } else if (sinTraslado && d(op.traslado.casetasPorViaje).lte(0)) {
      alertasGenerales.push({
        codigo: "ENVIO_SIN_COSTO",
        mensaje: "Incluye envío, pero el viaje de entrega no se está cobrando: faltan los km por trayecto.",
      });
    }
  }
  if (op.viaticos.tipo === "foraneo" && d(op.viaticos.dias).gt(1) && !op.hospedaje.incluye && !op.trabajoEnInstalacionesDisenarte) {
    alertasGenerales.push({ codigo: "SIN_HOSPEDAJE", mensaje: "Proyecto foráneo de más de un día sin hospedaje capturado." });
  }
  if (p.precioGasolinaActualizadoEn) {
    const dias = (Date.now() - new Date(p.precioGasolinaActualizadoEn).getTime()) / 86_400_000;
    if (dias > DIAS_AVISO_GASOLINA) {
      alertasGenerales.push({
        codigo: "GASOLINA_DESACTUALIZADA",
        mensaje: `El precio de la gasolina tiene ${Math.floor(dias)} días sin actualizarse.`,
      });
    }
  }
}

/**
 * Operación de una venta de pura reventa o maquila, en filas aparte (así lo pidió el dueño): el
 * diseño, la mano de obra en taller, el envío con la instalación y cada extra. Es trabajo propio,
 * así que lleva la fórmula del PNO; lo que es por pieza se multiplica por las piezas vendidas.
 */
function operacionAparte(entrada: EntradaNormalizada, snapshot: Snapshot, factor: Decimal): FilaPdf[] {
  const p = snapshot.parametros;
  const op = entrada.operacion;
  const piezas = suma(entrada.reventa.map((r) => d(vacio(r.cantidad) ? 0 : (r.cantidad as never))));
  const fijos = calcularFijos(entrada, snapshot, true);
  const instalacionPorPieza =
    op.instalacion.incluye && op.instalacion.escalaPorPieza === true
      ? d(op.instalacion.personas).times(d(op.instalacion.dias)).times(d(p.tarifaInstaladorDia)).times(piezas)
      : CERO;
  const produccion = d(op.produccion.personas).times(d(op.produccion.dias)).times(d(p.tarifaInstaladorDia));
  const campo = suma([fijos.instalacion, instalacionPorPieza, fijos.viaticos, fijos.gasolina, fijos.casetas, fijos.hospedaje]);
  const nombreCampo =
    op.instalacion.incluye && entrada.incluyeEnvio ? "Envío e instalación" : op.instalacion.incluye ? "Instalación" : "Envío";

  const partes: [string, Decimal][] = [
    ["Diseño", fijos.diseno],
    ["Mano de obra en taller", produccion],
    [nombreCampo, campo],
    ...op.extras.map((e): [string, Decimal] => [e.concepto || "Extra", d(e.monto).times(e.escala === "por_pieza" ? piezas : 1)]),
  ];
  return partes
    .filter(([, costo]) => costo.gt(0))
    .map(([concepto, costo]) => {
      const precio = round2(costo.times(factor));
      return { concepto, cantidad: "1", unitario: precio.toFixed(2), subtotal: precio.toFixed(2) };
    });
}

/**
 * Viñetas de "Descripción" de un concepto en el PDF: las que se escribieron para él o, si no hay,
 * el nombre para el cliente de cada insumo (su nombre del catálogo si no tiene uno). Nunca cantidades
 * ni costos: esto lo lee el cliente.
 */
function descripcionDeConcepto(opcion: OpcionCotizacion, filaId: string, snapshot: Snapshot): string[] {
  const escrita = (opcion.descripciones?.[filaId] ?? "")
    .split(/\r?\n/)
    .map((renglon) => renglon.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);
  if (escrita.length) return escrita;
  const nombres = (opcion.materiales[filaId] ?? []).flatMap((c) => {
    const insumo = snapshot.insumos[c.insumoId];
    return insumo ? [insumo.nombreCliente?.trim() || insumo.nombre] : [];
  });
  return [...new Set(nombres)];
}

type CostoConcepto = {
  fila: FilaConId;
  piezas: Decimal;
  materiales: Decimal;
  consumibles: Decimal;
  /** Lo que nos cobran por maquila: no lleva la fórmula del PNO sino el recargo de reventa. */
  maquila: Decimal;
  manoObra: Decimal;
  esMaquila: boolean;
  /** Costo propio (insumos, consumibles y mano de obra): el que lleva la fórmula del PNO. */
  directo: Decimal;
};

function calcularVariante(args: {
  clave: Variante["clave"];
  etiqueta: string;
  opcion: OpcionCotizacion;
  entrada: EntradaNormalizada;
  costos: Costos;
  porConcepto: CostoConcepto[];
  /** Instalación y extras que se cobran por pieza: cada concepto paga los de sus piezas. */
  porPiezaUnitario: Decimal;
  produccion: Decimal;
  piezas: Decimal;
  margen: Decimal;
  pctError: Decimal;
  indirectos: Decimal;
  iva: Decimal;
  snapshot: Snapshot;
}): Variante {
  const { clave, etiqueta, opcion, entrada, costos, porConcepto, porPiezaUnitario, produccion, piezas, margen, pctError, indirectos, iva, snapshot } =
    args;
  const p = snapshot.parametros;
  const alertas: Alerta[] = [];
  const factor = factorPrecio(margen, pctError, entrada.ajustes.aplicaMargenError, indirectos);
  const prorratear = entrada.presentacion.operacionProrrateada;

  // Lo que no es de un concepto en particular (producción y, si se prorratea, la operación) se
  // reparte según el costo directo de cada concepto. Si todo costara cero, según sus piezas.
  const pesoDe = (c: CostoConcepto) => c.directo.plus(c.maquila);
  const directoTotal = suma(porConcepto.map(pesoDe));
  const compartido = prorratear ? produccion.plus(costos.fijos.total) : produccion;
  const costoDe = (c: CostoConcepto) => {
    const peso = directoTotal.gt(0) ? pesoDe(c).div(directoTotal) : c.piezas.div(piezas);
    return c.directo.plus(porPiezaUnitario.times(c.piezas)).plus(compartido.times(peso));
  };
  /** Cada parte con su regla: lo nuestro con la fórmula del PNO y la maquila con el recargo de reventa. */
  const recargo = d(p.pctReventa).plus(1);
  const precioDe = (c: CostoConcepto, conFactor: Decimal) => costoDe(c).times(conFactor).plus(c.maquila.times(recargo));

  const conceptos: ConceptoResultado[] = porConcepto.map((c) => {
    const unitarioCalculado = precioDe(c, factor).div(c.piezas);
    const nombre = c.fila.concepto || opcion.nombre;

    const manual = opcion.preciosManuales?.[c.fila.id];
    let unitario = unitarioCalculado;
    if (!vacio(manual)) {
      unitario = d(manual as never);
      const desvio = unitarioCalculado.gt(0) ? unitario.minus(unitarioCalculado).abs().div(unitarioCalculado) : CERO;
      if (desvio.gt(d(p.alertaDesvioPrecio))) {
        alertas.push({
          codigo: "DESVIO_PRECIO",
          mensaje: `El unitario capturado de "${nombre}" se desvía ${desvio.times(100).toDecimalPlaces(1)}% del calculado (${money(unitarioCalculado)}).`,
        });
      }
    }

    // Redondeo final: la tabla del PDF debe cuadrar al multiplicar.
    const unitarioMostrado = round2(unitario);
    return {
      filaId: c.fila.id,
      concepto: nombre,
      piezas: c.piezas.toString(),
      costo: money(c.directo.plus(c.maquila)),
      unitarioCalculado: unitarioCalculado.toDecimalPlaces(4).toString(),
      unitario: unitarioMostrado.toFixed(2),
      subtotal: money(unitarioMostrado.times(c.piezas)),
      // De un producto de maquila el cliente solo ve el nombre: no se listan sus insumos.
      descripcion: c.esMaquila ? [] : descripcionDeConcepto(opcion, c.fila.id, snapshot),
    };
  });

  const filas: FilaPdf[] = conceptos.map((c) => ({
    concepto: c.concepto,
    cantidad: c.piezas,
    unitario: c.unitario,
    subtotal: c.subtotal,
    descripcion: c.descripcion,
  }));

  if (!prorratear && costos.fijos.total.gt(0)) {
    const precioOperacion = round2(costos.fijos.total.times(factor));
    filas.push({
      concepto: "Diseño, envío e instalación",
      cantidad: "1",
      unitario: precioOperacion.toFixed(2),
      subtotal: precioOperacion.toFixed(2),
    });
  }

  const descuento = elegir(entrada.ajustes.descuentoDecisionRapida?.monto, 0);
  const subtotal = round2(suma(filas.map((f) => d(f.subtotal))).minus(descuento));
  const total = round2(subtotal.times(iva.plus(1)));
  const ivaMonto = total.minus(subtotal);

  const costoTotal = costos.variable.plus(costos.fijos.total);
  const margenReal = subtotal.gt(0) ? subtotal.minus(costoTotal).div(subtotal) : CERO;
  const maquilaTotal = suma(porConcepto.map((c) => c.maquila));
  const propio = porConcepto.some((c) => c.esMaquila)
    ? utilidadPropia(subtotal, costoTotal, maquilaTotal, maquilaTotal.times(recargo))
    : undefined;
  const aRevisar = propio === undefined ? margenReal : propio;
  if (aRevisar && aRevisar.lt(d(p.alertaMargenMinimo))) {
    alertas.push({
      codigo: "MARGEN_BAJO",
      mensaje: `El margen real de "${etiqueta}" es ${aRevisar.times(100).toDecimalPlaces(1)}%, por debajo del mínimo.`,
    });
  }

  // Unitario de la opción: con un solo concepto es el suyo; con varios, el promedio.
  const subtotalConceptos = suma(conceptos.map((c) => d(c.subtotal)));
  const unitarioCalculado = suma(porConcepto.map((c) => precioDe(c, factor))).div(piezas);
  const unitario = conceptos.length === 1 ? d(conceptos[0].unitario) : round2(subtotalConceptos.div(piezas));

  const escenarios = p.escenariosMargen.map((escenario) => {
    const factorEscenario = factorPrecio(d(escenario), pctError, entrada.ajustes.aplicaMargenError, indirectos);
    const subtotalEscenario = suma(porConcepto.map((c) => round2(precioDe(c, factorEscenario).div(c.piezas)).times(c.piezas)));
    const operacionAparte = prorratear ? CERO : round2(costos.fijos.total.times(factorEscenario));
    return {
      margen: d(escenario).toString(),
      unitario: round2(subtotalEscenario.div(piezas)).toFixed(2),
      subtotal: money(subtotalEscenario.plus(operacionAparte)),
    };
  });

  return {
    clave,
    etiqueta,
    desglose: costos.desglose,
    unitarioCalculado: unitarioCalculado.toDecimalPlaces(4).toString(),
    unitario: unitario.toFixed(2),
    filas,
    conceptos,
    subtotal: subtotal.toFixed(2),
    descuento: money(descuento),
    iva: ivaMonto.toFixed(2),
    total: total.toFixed(2),
    margenReal: margenReal.toDecimalPlaces(4).toString(),
    ...(propio === undefined ? {} : { margenPropio: propio?.toDecimalPlaces(4).toString() ?? null }),
    escenarios,
    alertas,
  };
}

// ---------------------------------------------------------------------------
// Reventa (6.7): markup sin margen de venta ni margen de error
// ---------------------------------------------------------------------------

function calcularReventa(entrada: EntradaNormalizada, snapshot: Snapshot, alertas: Alerta[], operacion?: FilaPdf[]): ReventaResultado {
  const p = snapshot.parametros;
  const items = entrada.reventa.map((articulo) => {
    const unitario = round2(d(articulo.precioReferencia).times(d(p.pctReventa).plus(1)));
    const cantidad = d(articulo.cantidad);
    if (!articulo.verificado) {
      alertas.push({ codigo: "REVENTA_SIN_VERIFICAR", mensaje: `El artículo "${articulo.nombre}" no tiene precio verificado.` });
    }
    return {
      nombre: articulo.nombre,
      cantidad: cantidad.toString(),
      precioReferencia: money(d(articulo.precioReferencia)),
      unitario: unitario.toFixed(2),
      subtotal: money(unitario.times(cantidad)),
      link: articulo.link ?? null,
      verificado: articulo.verificado,
    };
  });

  // Con conceptos, el descuento ya se restó en su opción; sin ellos, se resta aquí.
  const descuento = operacion ? elegir(entrada.ajustes.descuentoDecisionRapida?.monto, 0) : CERO;
  const calculado = round2(suma([...items, ...(operacion ?? [])].map((i) => d(i.subtotal))).minus(descuento));

  // Precio deseado de una venta de pura reventa o maquila: el aumento se reparte entre artículos y operación.
  let ajuste: { subtotalCalculado: string; ajustePrecio: string } | null = null;
  const objetivo = operacion && !vacio(entrada.ajustes.precioObjetivo) ? d(entrada.ajustes.precioObjetivo as never) : null;
  if (objetivo && calculado.gt(0)) {
    if (objetivo.lt(calculado)) {
      alertas.push({
        codigo: "OBJETIVO_MENOR",
        mensaje: `El precio deseado (${money(objetivo)}) es menor al calculado (${money(calculado)}): no se aplicó. Para bajar el precio usa el descuento.`,
      });
    } else if (objetivo.gt(calculado) && repartirEnFilas([...items, ...(operacion ?? [])], objetivo.plus(descuento))) {
      ajuste = { subtotalCalculado: calculado.toFixed(2), ajustePrecio: "" };
    }
  }

  const subtotal = round2(suma([...items, ...(operacion ?? [])].map((i) => d(i.subtotal))).minus(descuento));
  if (ajuste) ajuste.ajustePrecio = subtotal.minus(calculado).toFixed(2);
  const total = round2(subtotal.times(d(p.iva).plus(1)));
  return {
    items,
    ...(operacion ? { operacion, descuento: money(descuento) } : {}),
    ...(ajuste ?? {}),
    subtotal: subtotal.toFixed(2),
    iva: total.minus(subtotal).toFixed(2),
    total: total.toFixed(2),
  };
}

const dedupe = (alertas: Alerta[]): Alerta[] => {
  const vistas = new Set<string>();
  return alertas.filter((a) => {
    const clave = `${a.codigo}|${a.mensaje}`;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
};
