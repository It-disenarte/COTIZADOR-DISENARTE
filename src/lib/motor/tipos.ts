import type { FamiliaReceta, ModoComponente, UnidadCosto } from "@/lib/catalogo/constantes";
import type { Numerico } from "./numeros";

// ---------------------------------------------------------------------------
// Snapshot de precios: lo que el motor usa para calcular. Se guarda con cada
// versión de la cotización, así un cambio de catálogo no mueve lo ya cotizado.
// ---------------------------------------------------------------------------

export type InsumoSnapshot = {
  id: string;
  nombre: string;
  unidadCosto: UnidadCosto | null;
  costo: string | null;
  anchoUtilM: string | null;
  areaLaminaM2: string | null;
  /** Rollo completo: largo en metros. Las cotizaciones anteriores no lo traen. */
  largoRolloM?: string | null;
  requiereRevision: boolean;
  /** Para agrupar el catálogo en el asistente. Las cotizaciones viejas no lo traen. */
  categoria?: string;
  /** Cómo se le nombra al cliente en el PDF. null o ausente = se usa el nombre. */
  nombreCliente?: string | null;
  /** Fuente o nota del insumo (campo "Fuente / nota" del catálogo). Solo se muestra en el asistente; nunca sale al cliente. */
  fuente?: string | null;
  /** Versión de su imagen si tiene una (la ficha del asistente la pide a /api/insumos/<id>/imagen?v=<versión>). */
  imagenVersion?: string | null;
  /** Nombres de los proveedores a los que se les compra (solo interno; nunca salen al cliente). */
  proveedores?: string[];
  /** Archivado: ya no se ofrece en el asistente, pero las cotizaciones que lo usan siguen calculando. */
  archivado?: boolean;
};

export type ComponenteSnapshot = { insumoId: string; modo: ModoComponente; cantidad: string };

export type RecetaSnapshot = {
  id: string;
  nombre: string;
  familia: FamiliaReceta;
  descripcionPdf: string | null;
  pctMerma: string;
  componentes: ComponenteSnapshot[];
  archivado?: boolean;
};

export type ParametrosMotor = {
  margen: Numerico;
  pctMargenError: Numerico;
  pctConsumibles: Numerico;
  /** Cotización rápida: costos indirectos sobre el costo directo. Las cotizaciones anteriores no lo traen. */
  pctIndirectos?: Numerico;
  /** Cotización rápida: tarifa por hora del tiempo de desarrollo (diseño y producción). */
  tarifaHoraDesarrollo?: Numerico;
  tarifaInstaladorDia: Numerico;
  tarifaDisenoDia: Numerico;
  viaticosLocalDia: Numerico;
  viaticosForaneoDia: Numerico;
  rendimientoKmL: Numerico;
  /** null = por capturar: si hace falta para el traslado, el motor avisa. */
  precioGasolinaLitro: Numerico | null;
  precioGasolinaActualizadoEn?: Date | string | null;
  pctReventa: Numerico;
  iva: Numerico;
  alertaMargenMinimo: Numerico;
  alertaDesvioPrecio: Numerico;
  escenariosMargen: Numerico[];
};

export type Snapshot = {
  insumos: Record<string, InsumoSnapshot>;
  recetas: Record<string, RecetaSnapshot>;
  parametros: ParametrosMotor;
};

// ---------------------------------------------------------------------------
// Entrada: lo que se captura en el asistente
// ---------------------------------------------------------------------------

export type FilaLevantamiento = {
  /** Identifica el concepto para ligarle sus insumos. Las cotizaciones viejas no lo traen. */
  id?: string;
  /** Opción a la que pertenece: cada opción tiene sus propios conceptos. Las cotizaciones anteriores no lo traen. */
  opcionId?: string;
  concepto: string;
  anchoM: Numerico;
  altoM: Numerico;
  /** Una cantidad por área, en el mismo orden que `areas`. */
  cantidades: Numerico[];
};

export type Levantamiento = { areas: string[]; filas: FilaLevantamiento[] };

export type Extra = { concepto: string; monto: Numerico; escala: "una_vez" | "por_pieza" };

export type Operacion = {
  /** Trabajo en casa: sin viáticos, gasolina, casetas ni hospedaje. */
  trabajoEnInstalacionesDisenarte: boolean;
  diasDiseno: Numerico;
  /** Reemplaza días × tarifa (caso del Versa: $1,300). */
  disenoMontoManual?: Numerico | null;
  produccion: { personas: Numerico; dias: Numerico };
  instalacion: {
    incluye: boolean;
    personas: Numerico;
    dias: Numerico;
    /** Rotulación: la instalación se repite en cada unidad. */
    escalaPorPieza?: boolean;
  };
  viaticos: { tipo: "local" | "foraneo"; personas: Numerico; dias: Numerico; montoDiaManual?: Numerico | null };
  hospedaje: { incluye: boolean; noches: Numerico; costoNoche: Numerico };
  traslado: {
    kmPorTrayecto: Numerico;
    /** diario = un viaje redondo por día; una_vez = ida y vuelta al inicio y al final. */
    modo: "diario" | "una_vez";
    viajesRedondos?: Numerico | null;
    rendimientoKmL?: Numerico | null;
    casetasPorViaje: Numerico;
  };
  extras: Extra[];
};

/** Un insumo dentro de un concepto: cuánto se usa y cómo (por m², ml por pieza, por pieza o una vez). */
export type ComponenteConcepto = { insumoId: string; modo: ModoComponente; cantidad: Numerico };

/** Lo que nos hace un proveedor o una persona para un producto de maquila (la base, el cristal…). Costo por pieza. */
export type ParteMaquila = { concepto: string; proveedor?: string | null; costo: Numerico };

/**
 * Producto de maquila: una o varias partes que nos hacen fuera más lo que le ponemos nosotros (insumos y horas de
 * trabajo). Al cliente solo le sale su nombre, cantidad y precio. Sus insumos van en `materiales[id]` de la opción,
 * igual que su precio manual y su descripción.
 */
export type ProductoMaquila = {
  id: string;
  nombre: string;
  cantidad: Numerico;
  /** Medida para los insumos que se calculan por m² (p. ej. la placa). No sale al cliente. */
  anchoM: Numerico;
  altoM: Numerico;
  /** Horas de trabajo nuestro para todas las piezas. */
  horas: Numerico;
  partes: ParteMaquila[];
};

/**
 * Una opción de precio: una página del PDF. Cada concepto del levantamiento lleva sus propios
 * insumos dentro de la opción; si el cliente quiere comparar materiales, se agrega otra opción.
 */
export type OpcionCotizacion = {
  id: string;
  nombre: string;
  /** Sale en el PDF, debajo del alcance. */
  descripcion?: string | null;
  /** No entra en el cálculo: es la foto que acompaña a la opción en el PDF. */
  imagenId?: string | null;
  /** Productos de maquila de esta opción; salen en la misma tabla que los conceptos. */
  maquilas?: ProductoMaquila[];
  /** Insumos de cada concepto, por id de fila del levantamiento (o de producto de maquila). */
  materiales: Record<string, ComponenteConcepto[]>;
  /** Precio unitario capturado a mano, por id de fila. Vacío = el calculado. */
  preciosManuales?: Record<string, Numerico | null>;
  /**
   * Descripción de cada concepto para el PDF (una viñeta por renglón), por id de fila. Vacía = los
   * nombres para el cliente de sus insumos.
   */
  descripciones?: Record<string, string | null>;
  /**
   * Precio final que se quiere cobrar por esta opción (subtotal sin IVA). Si es mayor al calculado, la
   * diferencia se reparte entre sus filas según lo que pesa cada una. Vacío = el calculado.
   */
  precioObjetivo?: Numerico | null;
  /**
   * Aumento al precio calculado, en porcentaje (10 = 10% más). Se usa en la cotización rápida en lugar del precio
   * deseado y se recalcula solo si cambian los costos. Si hay los dos, manda este.
   */
  aumentoPct?: Numerico | null;
};

/** Forma anterior: una receta para todo el levantamiento. Se convierte sola al calcular. */
export type OpcionAnterior = { recetaId: string; precioUnitarioManual?: Numerico | null; imagenId?: string | null };

/**
 * Cotización rápida: máximo 3 conceptos por opción y una sola variable, el tiempo de desarrollo en horas (diseño y
 * producción juntos). El motor ignora el resto de la operación y aplica margen de error, indirectos y utilidad.
 */
export type CotizacionRapida = { horasDesarrollo: Numerico };

export type EntradaCotizacion = {
  /** Presente = es una cotización rápida. */
  rapida?: CotizacionRapida | null;
  levantamiento: Levantamiento;
  opciones: (OpcionCotizacion | OpcionAnterior)[];
  /** Texto libre que sale en el PDF ("5-7 días"). No entra en el cálculo. */
  tiempoEstimado?: string | null;
  /** "Resumen de alcance" del PDF (concepto y un párrafo corto). No entra en el cálculo. */
  alcance?: { concepto?: string | null; resumen?: string | null } | null;
  /** Lo que exige el PNO-COM-01 en la propuesta (7.3). No entra en el cálculo. */
  propuesta?: {
    noIncluye?: string | null;
    supuestos?: string | null;
    vigenciaDias?: Numerico | null;
    peticionAccion?: "visita" | "piloto" | "orden_compra" | "";
  };
  incluyeEnvio: boolean;
  /** Condiciones del sitio (PNO 7.1.7). No entra en el cálculo, pero sí en el PDF y las alertas. */
  sitio?: { retiroGraficosPrevios?: boolean; notasSuperficie?: string | null };
  operacion: Operacion;
  presentacion: {
    /** Unidades del proyecto completo para el escenario por volumen (amortiza el diseño). */
    unidadesVolumen?: Numerico | null;
    /** true: la operación va dentro del unitario; false: va como fila aparte. */
    operacionProrrateada: boolean;
    modalidades: "solo_una" | "A_y_B" | "piloto_y_volumen";
  };
  ajustes: {
    aplicaMargenError: boolean;
    aplicaConsumibles: boolean;
    margen?: Numerico | null;
    descuentoDecisionRapida?: { monto: Numerico; nota: string } | null;
    /** Precio final deseado (sin IVA) de una venta de pura reventa o maquila. Con conceptos va en cada opción. */
    precioObjetivo?: Numerico | null;
    /** El cliente solo ve el precio final con IVA: sin precios por concepto, subtotal ni IVA. */
    soloPrecioFinal?: boolean;
    ocultarUnitario?: boolean;
  };
  reventa: { nombre: string; precioReferencia: Numerico; cantidad: Numerico; link?: string | null; verificado: boolean }[];
};

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export type Alerta = { codigo: string; mensaje: string };

export type Desglose = {
  materiales: string;
  consumibles: string;
  produccion: string;
  instalacionPorPieza: string;
  extrasPorPieza: string;
  variable: string;
  /** Lo que nos cobran por maquila y nuestras horas en esos productos. Solo si la opción lleva maquila. */
  maquila?: string;
  manoObraMaquila?: string;
  diseno: string;
  instalacion: string;
  viaticos: string;
  gasolina: string;
  casetas: string;
  hospedaje: string;
  extrasUnaVez: string;
  fijo: string;
  costoTotal: string;
};

export type FilaPdf = {
  concepto: string;
  cantidad: string;
  unitario: string;
  subtotal: string;
  /** Viñetas de "Descripción:" en el PDF. Las cotizaciones anteriores y la fila de operación no la traen. */
  descripcion?: string[];
};

export type Variante = {
  clave: "unica" | "A" | "B";
  etiqueta: string;
  desglose: Desglose;
  /** Unitario promedio (subtotal de los conceptos ÷ piezas). El PDF usa el de cada concepto. */
  unitarioCalculado: string;
  unitario: string;
  filas: FilaPdf[];
  /** Precio de cada concepto. Las cotizaciones anteriores no lo traen. */
  conceptos?: ConceptoResultado[];
  subtotal: string;
  /** Con precio deseado: el subtotal que dio el cálculo y lo que se le sumó para llegar al deseado. */
  subtotalCalculado?: string;
  ajustePrecio?: string;
  descuento: string;
  iva: string;
  total: string;
  margenReal: string;
  /**
   * Con maquila: utilidad de lo que sí lleva la fórmula del PNO (sin la maquila y su recargo), que es la que se
   * comprueba contra el 30%. null = la opción es pura maquila y no hay nada que comprobar. Ausente = sin maquila.
   */
  margenPropio?: string | null;
  escenarios: { margen: string; unitario: string; subtotal: string }[];
  alertas: Alerta[];
};

/** Precio de un concepto dentro de una variante (lo que sale como fila en el PDF). */
export type ConceptoResultado = {
  filaId: string;
  concepto: string;
  piezas: string;
  /** Costo directo de sus insumos (con consumibles). */
  costo: string;
  /** Unitario sin redondear, para comparar contra un precio manual. */
  unitarioCalculado: string;
  unitario: string;
  subtotal: string;
  /** Viñetas de la descripción del concepto para el PDF. */
  descripcion: string[];
};

export type OpcionResultado = {
  /** Id de la opción. */
  id?: string;
  /** Igual que id; se conserva el nombre porque así lo guardaron las cotizaciones anteriores. */
  recetaId: string;
  nombre: string;
  descripcionPdf: string | null;
  variantes: Variante[];
  /** Los conceptos de esta opción (cada una tiene los suyos). Los resultados anteriores no lo traen. */
  levantamiento?: ResultadoCotizacion["levantamiento"];
};

export type ReventaResultado = {
  items: { nombre: string; cantidad: string; precioReferencia: string; unitario: string; subtotal: string; link: string | null; verificado: boolean }[];
  /**
   * Solo en cotizaciones de pura reventa o maquila (sin conceptos): diseño, envío, instalación y
   * extras como filas aparte, con la fórmula del PNO. Con conceptos, la operación va en ellos.
   */
  operacion?: FilaPdf[];
  /** Descuento por decisión rápida; solo en cotizaciones de pura reventa o maquila. */
  descuento?: string;
  /** Subtotal de artículos + operación, menos el descuento. */
  subtotal: string;
  /** Con precio deseado (solo pura reventa o maquila): el subtotal calculado y lo que se le sumó. */
  subtotalCalculado?: string;
  ajustePrecio?: string;
  iva: string;
  total: string;
};

export type ResultadoCotizacion = {
  levantamiento: {
    piezas: string;
    areaM2: string;
    filas: { concepto: string; anchoM: string; altoM: string; cantidades: string[]; piezas: string; areaM2: string }[];
    porArea: { area: string; piezas: string; areaM2: string }[];
  };
  opciones: OpcionResultado[];
  reventa: ReventaResultado;
  alertas: Alerta[];
};

/** Error de datos que impide calcular (costo faltante, conversión imposible). */
export class ErrorMotor extends Error {
  constructor(
    message: string,
    public readonly codigo: string,
    /** De qué concepto viene el error, para marcarlo en pantalla. */
    public readonly contexto?: { filaId?: string },
  ) {
    super(message);
    this.name = "ErrorMotor";
  }
}
