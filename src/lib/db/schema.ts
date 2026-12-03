import { boolean, customType, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
// Imports relativos: drizzle-kit lee este archivo fuera de Next y no resuelve el alias "@/".
import { sql } from "drizzle-orm";
import {
  COBROS_DIGITALES,
  ESTADOS_COTIZACION,
  FAMILIAS_RECETA,
  MODOS_COMPONENTE,
  TIPOS_COTIZACION,
  UNIDADES_COSTO,
  ZONAS,
} from "../catalogo/constantes";
import { ROLES } from "../roles";

export { ROLES, type Rol } from "../roles";

export const rolEnum = pgEnum("rol", ROLES);

// Columnas de tiempo. Las tablas de Better Auth exigen las llaves createdAt/updatedAt en TS;
// en SQL todas las tablas usan creado_en / actualizado_en.
const tiemposAuth = {
  createdAt: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("actualizado_en", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

const tiempos = {
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Tablas de Better Auth (las llaves TS son las que espera el adaptador)
// ---------------------------------------------------------------------------

export const usuarios = pgTable("usuarios", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("nombre").notNull(),
  email: text("correo").notNull().unique(),
  emailVerified: boolean("correo_verificado").notNull().default(false),
  image: text("imagen"),
  rol: rolEnum("rol").notNull().default("ventas"),
  activo: boolean("activo").notNull().default(true),
  debeCambiarPassword: boolean("debe_cambiar_password").notNull().default(true),
  ...tiemposAuth,
});

export const sesiones = pgTable(
  "sesiones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expiresAt: timestamp("expira_en", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip"),
    userAgent: text("user_agent"),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuarios.id, { onDelete: "cascade" }),
    ...tiemposAuth,
  },
  (t) => [index("sesiones_usuario_idx").on(t.userId)],
);

export const cuentas = pgTable(
  "cuentas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("cuenta_id").notNull(),
    providerId: text("proveedor_id").notNull(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuarios.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expira_en", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expira_en", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...tiemposAuth,
  },
  (t) => [index("cuentas_usuario_idx").on(t.userId)],
);

export const verificaciones = pgTable("verificaciones", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identificador").notNull(),
  value: text("valor").notNull(),
  expiresAt: timestamp("expira_en", { withTimezone: true }).notNull(),
  ...tiemposAuth,
});

// ---------------------------------------------------------------------------
// Catálogo (fase 2). Montos en numeric(14,4); Drizzle los devuelve como string
// para no perder precisión: se convierten con decimal.js en el motor.
// ---------------------------------------------------------------------------

export const unidadCostoEnum = pgEnum("unidad_costo", UNIDADES_COSTO);
export const familiaRecetaEnum = pgEnum("familia_receta", FAMILIAS_RECETA);
export const modoComponenteEnum = pgEnum("modo_componente", MODOS_COMPONENTE);
export const zonaEnum = pgEnum("zona", ZONAS);

const dinero = (nombre: string) => numeric(nombre, { precision: 14, scale: 4 });
const medida = (nombre: string) => numeric(nombre, { precision: 12, scale: 4 });

/**
 * Lista de precios de mostrador: precios de venta ya fijos, solo para consulta. A propósito no se
 * relaciona con insumos ni cotizaciones.
 */
export const productosMostrador = pgTable(
  "productos_mostrador",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    producto: text("producto").notNull(),
    material: text("material"),
    /** Como se lee: "1pz", "12pzs"… */
    cantidad: text("cantidad"),
    /** Uno o varios precios con nombre ("1 tono", "2 tonos"). precio null = por capturar. */
    precios: jsonb("precios").$type<{ etiqueta: string; precio: string | null }[]>().notNull(),
    nota: text("nota"),
    /** Producto + material + cantidad normalizados: así volver a importar actualiza en vez de duplicar. */
    clave: text("clave").notNull(),
    ...tiempos,
  },
  (t) => [uniqueIndex("productos_mostrador_clave").on(t.clave)],
);

/** A quién se le compra. Qué insumos surte cada uno está en insumos_proveedores. */
export const proveedores = pgTable("proveedores", {
  id: uuid("id").primaryKey().defaultRandom(),
  nombre: text("nombre").notNull(),
  contacto: text("contacto"),
  ubicacion: text("ubicacion"),
  /** Etiqueta "confiable / no confiable": solo orienta a quien compra. */
  confiable: boolean("confiable").notNull().default(true),
  comentario: text("comentario"),
  archivado: boolean("archivado").notNull().default(false),
  ...tiempos,
});

export const insumos = pgTable(
  "insumos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nombre: text("nombre").notNull(),
    /**
     * Cómo se le nombra al cliente en el PDF ("Corte de vinil de color" en lugar de "Vinil de corte
     * 1.22"). La IA lo propone desde el catálogo y alguien lo revisa. null = se usa el nombre.
     */
    nombreCliente: text("nombre_cliente"),
    categoria: text("categoria").notNull(),
    /** null mientras no se conozca la presentación de compra */
    unidadCosto: unidadCostoEnum("unidad_costo"),
    /** Costo sin IVA y sin margen. null = por capturar. */
    costo: dinero("costo"),
    /** Rollos: convierte costo por ML a costo por m² */
    anchoUtilM: medida("ancho_util_m"),
    /** Láminas: convierte costo por lámina a costo por m² */
    areaLaminaM2: medida("area_lamina_m2"),
    /** Rollo completo: su largo en metros. Con el ancho útil convierte el precio del rollo a metro y a m². */
    largoRolloM: medida("largo_rollo_m"),
    fuente: text("fuente"),
    requiereRevision: boolean("requiere_revision").notNull().default(false),
    archivado: boolean("archivado").notNull().default(false),
    /**
     * Cómo aparece este insumo en los archivos de costos ya importados ("sección|nombre",
     * normalizado). La siguiente importación lo reconoce directo, sin adivinar.
     */
    clavesImportacion: text("claves_importacion").array().notNull().default(sql`'{}'::text[]`),
    ...tiempos,
  },
  (t) => [index("insumos_nombre_idx").on(t.nombre)],
);

/** Qué proveedores surten cada insumo (muchos a muchos). Se borra con el insumo o con el proveedor. */
export const insumosProveedores = pgTable(
  "insumos_proveedores",
  {
    insumoId: uuid("insumo_id")
      .notNull()
      .references(() => insumos.id, { onDelete: "cascade" }),
    proveedorId: uuid("proveedor_id")
      .notNull()
      .references(() => proveedores.id, { onDelete: "cascade" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.insumoId, t.proveedorId] })],
);

export const recetas = pgTable("recetas", {
  id: uuid("id").primaryKey().defaultRandom(),
  nombre: text("nombre").notNull(),
  familia: familiaRecetaEnum("familia").notNull(),
  descripcionPdf: text("descripcion_pdf"),
  pctMerma: numeric("pct_merma", { precision: 6, scale: 4 }).notNull().default("0"),
  archivado: boolean("archivado").notNull().default(false),
  ...tiempos,
});

export const recetaComponentes = pgTable(
  "receta_componentes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recetaId: uuid("receta_id")
      .notNull()
      .references(() => recetas.id, { onDelete: "cascade" }),
    // restrict: un insumo usado en recetas se archiva, no se borra.
    insumoId: uuid("insumo_id")
      .notNull()
      .references(() => insumos.id, { onDelete: "restrict" }),
    modo: modoComponenteEnum("modo").notNull(),
    cantidad: medida("cantidad").notNull().default("1"),
    ...tiempos,
  },
  (t) => [index("receta_componentes_receta_idx").on(t.recetaId)],
);

export const parametros = pgTable("parametros", {
  id: uuid("id").primaryKey().defaultRandom(),
  clave: text("clave").notNull().unique(),
  /** null = por capturar */
  valor: dinero("valor"),
  descripcion: text("descripcion").notNull(),
  unidad: text("unidad").notNull(),
  ...tiempos,
});

export const estadoCotizacionEnum = pgEnum("estado_cotizacion", ESTADOS_COTIZACION);
export const tipoCotizacionEnum = pgEnum("tipo_cotizacion", TIPOS_COTIZACION);

export const cotizaciones = pgTable(
  "cotizaciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    folio: text("folio").notNull().unique(),
    clienteId: uuid("cliente_id").references(() => clientes.id),
    vendedorId: uuid("vendedor_id")
      .notNull()
      .references(() => usuarios.id),
    titulo: text("titulo").notNull(),
    solicitante: text("solicitante"),
    estado: estadoCotizacionEnum("estado").notNull().default("borrador"),
    /** Publicidad física (costo + fórmula del PNO) o digitalización (precios de lista). No cambia después. */
    tipo: tipoCotizacionEnum("tipo").notNull().default("fisica"),
    versionActual: integer("version_actual").notNull().default(1),
    /**
     * Autorización del análisis de costos (PNO-COM-01, punto de control de la Fase 1):
     * sin ella no se puede generar el documento para el cliente. Cualquier cambio posterior
     * la borra, porque los precios ya no son los que se autorizaron.
     */
    autorizadaPor: uuid("autorizada_por").references(() => usuarios.id),
    autorizadaEn: timestamp("autorizada_en", { withTimezone: true }),
    ...tiempos,
  },
  (t) => [index("cotizaciones_vendedor_idx").on(t.vendedorId), index("cotizaciones_estado_idx").on(t.estado)],
);

export const cotizacionVersiones = pgTable(
  "cotizacion_versiones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cotizacionId: uuid("cotizacion_id")
      .notNull()
      .references(() => cotizaciones.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    creadaPor: uuid("creada_por").references(() => usuarios.id),
    /** Todo lo capturado en el asistente */
    entrada: jsonb("entrada").notNull(),
    /** Snapshot de insumos, recetas y parámetros usados */
    precios: jsonb("precios").notNull(),
    /** Salida completa del motor. null mientras el borrador está incompleto y no se puede calcular. */
    resultado: jsonb("resultado"),
    /** Llamadas a Gemini, supuestos y links (fase 7) */
    trazabilidad: jsonb("trazabilidad"),
    pdfPath: text("pdf_path"),
    ...tiempos,
  },
  (t) => [
    index("cotizacion_versiones_cotizacion_idx").on(t.cotizacionId),
    uniqueIndex("cotizacion_versiones_unica").on(t.cotizacionId, t.version),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Fotos de referencia que salen en la página de cada opción del PDF.
 * Se guardan en la propia base (ya reducidas en el navegador, ~200 KB) para no
 * depender de otro servicio de archivos; se borran junto con la cotización.
 */
export const imagenesCotizacion = pgTable(
  "imagenes_cotizacion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cotizacionId: uuid("cotizacion_id")
      .notNull()
      .references(() => cotizaciones.id, { onDelete: "cascade" }),
    nombre: text("nombre").notNull(),
    tipo: text("tipo").notNull(),
    tamano: integer("tamano").notNull(),
    datos: bytea("datos").notNull(),
    subidaPor: uuid("subida_por").references(() => usuarios.id),
    ...tiempos,
  },
  (t) => [index("imagenes_cotizacion_cotizacion_idx").on(t.cotizacionId)],
);

/**
 * Una imagen por insumo, para reconocerlo en la ficha del catálogo. Aparte de "insumos" para que listar el
 * catálogo no cargue los bytes. Se borra con el insumo.
 */
export const imagenesInsumo = pgTable("imagenes_insumo", {
  insumoId: uuid("insumo_id")
    .primaryKey()
    .references(() => insumos.id, { onDelete: "cascade" }),
  tipo: text("tipo").notNull(),
  tamano: integer("tamano").notNull(),
  datos: bytea("datos").notNull(),
  subidaPor: uuid("subida_por").references(() => usuarios.id),
  ...tiempos,
});

/**
 * Una fila por llamada a Gemini: sirve para el límite por usuario y por hora, y como
 * trazabilidad (qué se pidió, qué respondió, con qué modelo). No guarda los archivos,
 * solo su nombre y tamaño. Son pocas filas: cada llamada es un botón que alguien presiona.
 */
export const llamadasIa = pgTable(
  "llamadas_ia",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuarios.id, { onDelete: "cascade" }),
    tarea: text("tarea").notNull(),
    modelo: text("modelo").notNull(),
    exito: boolean("exito").notNull(),
    /** Entrada resumida (sin archivos) */
    entrada: jsonb("entrada").notNull(),
    /** Respuesta ya validada, o el motivo del error */
    salida: jsonb("salida"),
    duracionMs: integer("duracion_ms").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("llamadas_ia_usuario_fecha_idx").on(t.usuarioId, t.creadoEn)],
);

export const clientes = pgTable(
  "clientes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nombreContacto: text("nombre_contacto").notNull(),
    /** Puesto del contacto: el PNO-COM-01 (7.1.1) lo pide para dirigirse a él por su cargo. */
    puesto: text("puesto"),
    empresa: text("empresa"),
    correo: text("correo"),
    telefono: text("telefono"),
    direccion: text("direccion"),
    kmDesdeSjr: medida("km_desde_sjr"),
    zona: zonaEnum("zona").notNull().default("local"),
    notas: text("notas"),
    ...tiempos,
  },
  (t) => [index("clientes_nombre_idx").on(t.nombreContacto), index("clientes_empresa_idx").on(t.empresa)],
);

export const cobroDigitalEnum = pgEnum("cobro_digital", COBROS_DIGITALES);

/**
 * Catálogo de servicios digitales ("insumos digitales"): paquetes web, módulos a la medida, logo,
 * redes, Google… A diferencia de los insumos, el precio es de venta (de lista), no un costo.
 * Precio null = por capturar. Cada cotización copia el precio al agregarlo: cambiarlo aquí no mueve lo cotizado.
 */
export const serviciosDigitales = pgTable("servicios_digitales", {
  id: uuid("id").primaryKey().defaultRandom(),
  nombre: text("nombre").notNull(),
  categoria: text("categoria").notNull(),
  cobro: cobroDigitalEnum("cobro").notNull().default("unico"),
  /** Pago único, mensual, o precio como dueño del paquete. Sin IVA. */
  precio: dinero("precio"),
  /** Paquete en renta: mensualidad y activación, con IVA incluido. */
  precioMensual: dinero("precio_mensual"),
  activacion: dinero("activacion"),
  mesesRenta: integer("meses_renta").notNull().default(12),
  /** Lo que incluye, una viñeta por renglón: sale en el PDF. */
  incluye: text("incluye"),
  tiempoEntrega: text("tiempo_entrega"),
  archivado: boolean("archivado").notNull().default(false),
  ...tiempos,
});
