import { eq } from "drizzle-orm";
import { extractText, getDocumentProxy } from "unpdf";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ctxId, iniciarSesion, peticion } from "./helpers/http";

vi.mock("@/lib/db", async () => {
  const { crearDbPrueba } = await import("./helpers/db");
  return { db: await crearDbPrueba() };
});

const { db } = await import("@/lib/db");
const { insumos, parametros, recetas } = await import("@/lib/db/schema");
const { crearPrimerAdmin } = await import("@/lib/servicios/configuracion-inicial");
const { nombreArchivo } = await import("@/lib/pdf/documento");
const rutaCotizaciones = await import("@/app/api/cotizaciones/route");
const rutaPdf = await import("@/app/api/cotizaciones/[id]/pdf/route");
const rutaCotizacion = await import("@/app/api/cotizaciones/[id]/route");
const { formatoMoneda } = await import("@/lib/formato");
const rutaAutorizar = await import("@/app/api/cotizaciones/[id]/autorizar/route");

/** El PNO-COM-01 exige autorizar el análisis antes de generar la propuesta (Fase 1). */
const autorizar = (id: string) =>
  rutaAutorizar.POST(peticion("/api/cotizaciones/" + id + "/autorizar", { metodo: "POST", cookie, cuerpo: {} }), ctxId(id));

const ADMIN = { nombre: "Erick Medina", email: "admin@disenartemx.com", password: "Admin-Definitiva-2026" };
let cookie = "";
let cotizacionId = "";
let recetaId = "";

/** La cotización de Gandhi: 169 piezas en tres áreas, con dos items de reventa. */
function cotizacionGandhi(recetaId: string) {
  return {
    titulo: "Señalética protección civil",
    solicitante: "Claudia P.",
    cliente: {
      nombreContacto: "Claudia P.",
      empresa: "Gandhi",
      correo: "claudia@ejemplo.mx",
      telefono: "",
      direccion: "",
      kmDesdeSjr: "58.6",
      zona: "foraneo",
      notas: "",
    },
    entrada: {
      levantamiento: {
        areas: ["CENDI", "Primaria", "Secundaria"],
        filas: [
          { concepto: "Señalamiento 20 × 30 cm", anchoM: "0.20", altoM: "0.30", cantidades: ["30", "40", "39"] },
          { concepto: "Señalamiento 30 × 40 cm", anchoM: "0.30", altoM: "0.40", cantidades: ["20", "20", "20"] },
        ],
      },
      opciones: [{ recetaId, precioUnitarioManual: "" }],
      tiempoEstimado: "5-7 días",
      alcance: { concepto: "Señalética para protección civil", resumen: "Señalética completa para las 3 áreas." },
      incluyeEnvio: true,
      operacion: {
        trabajoEnInstalacionesDisenarte: false,
        diasDiseno: "2",
        disenoMontoManual: "",
        produccion: { personas: 2, dias: "3" },
        instalacion: { incluye: false, personas: 0, dias: "0", escalaPorPieza: false },
        viaticos: { tipo: "foraneo", personas: 2, dias: "1", montoDiaManual: "" },
        hospedaje: { incluye: false, noches: 0, costoNoche: "0" },
        traslado: { kmPorTrayecto: "58.6", modo: "una_vez", viajesRedondos: "", rendimientoKmL: "", casetasPorViaje: "120" },
        extras: [],
      },
      presentacion: { operacionProrrateada: true, modalidades: "solo_una" },
      ajustes: { aplicaMargenError: true, aplicaConsumibles: true, margen: "", descuentoDecisionRapida: null },
      reventa: [
        { nombre: "Detector de humo autónomo 9V", precioReferencia: "180", cantidad: "66", link: "", verificado: true },
        { nombre: "Botiquín equipado portátil", precioReferencia: "650", cantidad: "4", link: "", verificado: true },
      ],
    },
  };
}

async function textoDelPdf(archivo: Uint8Array) {
  const pdf = await getDocumentProxy(archivo);
  const { text } = await extractText(pdf, { mergePages: true });
  return { texto: text as string, paginas: pdf.numPages };
}

beforeAll(async () => {
  await crearPrimerAdmin(ADMIN);
  cookie = await iniciarSesion(ADMIN.email, ADMIN.password);

  await db.update(parametros).set({ valor: "24.50" }).where(eq(parametros.clave, "precio_gasolina_litro"));
  await db.update(insumos).set({ costo: "95", unidadCosto: "m2" }).where(eq(insumos.nombre, "Estireno cal. 40 blanco"));
  await db.update(insumos).set({ anchoUtilM: "1.52" }).where(eq(insumos.nombre, "Impresión JV33 vinil blanco"));

  const [receta] = await db.select().from(recetas).where(eq(recetas.nombre, "Estireno cal. 40 + impresión"));
  recetaId = receta.id;
  const res = await rutaCotizaciones.POST(
    peticion("/api/cotizaciones", { metodo: "POST", cookie, cuerpo: cotizacionGandhi(receta.id) }),
    undefined,
  );
  expect(res.status).toBe(201);
  cotizacionId = (await res.json()).id;
  await autorizar(cotizacionId);
});

describe("Criterio de la fase 5: el PDF de la propuesta", () => {
  it("cada concepto sale en su fila con su propio precio unitario", async () => {
    const abierta = await rutaCotizacion.GET(peticion(`/api/cotizaciones/${cotizacionId}`, { cookie }), ctxId(cotizacionId));
    const { cotizacion } = await abierta.json();
    const filas: { concepto: string; unitario: string }[] = cotizacion.resultado.opciones[0].variantes[0].filas;
    expect(filas.map((f) => f.concepto)).toEqual(["Señalamiento 20 × 30 cm", "Señalamiento 30 × 40 cm"]);
    // Piezas de distinto tamaño, distinto precio: ya no es un promedio.
    expect(filas[0].unitario).not.toBe(filas[1].unitario);

    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    const { texto } = await textoDelPdf(new Uint8Array(await res.arrayBuffer()));
    for (const fila of filas) expect(texto).toContain(`${formatoMoneda(fila.unitario)} MXN`);
  });

  it("se descarga como PDF con la nomenclatura del despacho", async () => {
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");

    const disposicion = res.headers.get("content-disposition") ?? "";
    expect(disposicion).toMatch(/^attachment; filename="COT-\d{8}-01_Senaletica_proteccion_civil_-_Claudia_P\.pdf"$/);
  });

  it("pesa menos de 5 MB y trae todas las páginas de la propuesta", async () => {
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    const archivo = new Uint8Array(await res.arrayBuffer());
    // PDF_SALIDA=ruta.pdf guarda la propuesta para revisarla a ojo.
    if (process.env.PDF_SALIDA) await (await import("node:fs/promises")).writeFile(process.env.PDF_SALIDA, archivo);

    expect(archivo.byteLength).toBeLessThan(5 * 1024 * 1024);
    expect(new TextDecoder().decode(archivo.slice(0, 5))).toBe("%PDF-");

    // Portada, bienvenidos, por qué, proceso, la opción, reventa y condiciones.
    const { paginas } = await textoDelPdf(archivo);
    expect(paginas).toBeGreaterThanOrEqual(7);
  });

  it("incluye portada, precios y condiciones comerciales", async () => {
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    const { texto } = await textoDelPdf(new Uint8Array(await res.arrayBuffer()));

    // Portada (dibujada por el motor sobre el marco)
    expect(texto).toContain("PROPUESTA");
    expect(texto).toContain("ECONÓMICA");
    expect(texto.replace(/\s/g, "")).toContain("SEÑALÉTICAPROTECCIÓNCIVIL");
    expect(texto).toContain("Claudia P.");
    expect(texto).toContain("Erick Medina");
    expect(texto.replace(/\s/g, "")).toMatch(/COT-\d{8}-01/);

    // Páginas fijas: salen tal cual del diseño de Canva (plantillas/marco.pdf)
    expect(texto).toMatch(/Bienvenidos/i);
    expect(texto).toMatch(/proceso de\s+trabajo/i);
    expect(texto).toMatch(/condiciones\s+comerciales/i);
    expect(texto).toContain("70% de anticipo y 30% al entregar");

    // Cotización: va directo a la tabla de precios, sin hojas de consolidado que alarguen la propuesta.
    expect(texto).not.toContain("Consolidado");
    expect(texto).not.toContain("Área total de producción");
    expect(texto).toContain("Estireno cal. 40 + impresión");
    expect(texto).toContain("5-7 días");
    // Resumen de alcance capturado (o redactado con la IA): el del proyecto va arriba de la tabla...
    expect(texto.replace(/\s+/g, " ")).toContain("Proyecto: Señalética para protección civil");
    // ...y cada fila dice su concepto con la descripción en viñetas.
    expect(texto.replace(/\s+/g, " ")).toContain("Concepto: Señalamiento 20 × 30 cm Descripción: •");
    expect(texto.replace(/\s+/g, " ")).toContain("Señalética completa para las 3 áreas.");
    expect(texto).toContain("Los precios unitarios y subtotales no incluyen IVA; el total ya lo incluye.");
    expect(texto).toContain("Materiales adicionales");
    // Dentro de la celda el nombre puede partirse en dos renglones.
    expect(texto.replace(/\s+/g, " ")).toContain("Detector de humo autónomo 9V");

    // Datos de contacto y bancarios del pie
    expect(texto).toContain("ventas@disenartemx.com");
    expect(texto).toContain("BBVA BANCOMER");
  });

  it("lleva la leyenda del diseño, obligatoria en cada página de cotización", async () => {
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    const { texto } = await textoDelPdf(new Uint8Array(await res.arrayBuffer()));
    expect(texto).toContain("El diseño presentado es un apoyo visual");
    expect(texto).toContain("cada pieza se autoriza antes de producción");
  });

  it("los importes del PDF son los mismos que calculó el motor", async () => {
    const detalle = await (await import("@/app/api/cotizaciones/[id]/route")).GET(
      peticion(`/api/cotizaciones/${cotizacionId}`, { cookie }),
      ctxId(cotizacionId),
    );
    const { cotizacion } = await detalle.json();
    const variante = cotizacion.resultado.opciones[0].variantes[0];

    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    const { texto } = await textoDelPdf(new Uint8Array(await res.arrayBuffer()));

    const pesos = (valor: string) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(valor));
    // El espacio de los miles que usa Intl no siempre sobrevive a la extracción de texto.
    const sinEspacios = texto.replace(/\s/g, "");
    expect(sinEspacios).toContain(pesos(variante.total).replace(/\s/g, ""));
    expect(sinEspacios).toContain(pesos(variante.subtotal).replace(/\s/g, ""));
  });

  it("respeta los permisos: otro vendedor no puede descargarla", async () => {
    const rutaUsuarios = await import("@/app/api/usuarios/route");
    const rutaCuentaPassword = await import("@/app/api/cuenta/password/route");
    await rutaUsuarios.POST(
      peticion("/api/usuarios", {
        metodo: "POST",
        cookie,
        cuerpo: { nombre: "Otro", email: "otro@disenartemx.com", rol: "ventas", passwordTemporal: "Temporal-1234567" },
      }),
      undefined,
    );
    const cookieOtro = await iniciarSesion("otro@disenartemx.com", "Temporal-1234567");
    await rutaCuentaPassword.POST(
      peticion("/api/cuenta/password", {
        metodo: "POST",
        cookie: cookieOtro,
        cuerpo: { actual: "Temporal-1234567", nueva: "Definitiva-1234567" },
      }),
      undefined,
    );

    const res = await rutaPdf.GET(
      peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie: cookieOtro }),
      ctxId(cotizacionId),
    );
    expect(res.status).toBe(403);
  });
});

describe("Foto de referencia por opción", () => {
  // PNG de 3 × 2 px: lo justo para reconocerlo dentro del PDF por sus medidas.
  const PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8DAwMDAwMAAAB7gAv+pMnULAAAAAElFTkSuQmCC"),
    (c) => c.charCodeAt(0),
  );
  const rutaImagenes = () => import("@/app/api/cotizaciones/[id]/imagenes/route");
  const rutaImagen = () => import("@/app/api/cotizaciones/[id]/imagenes/[imagenId]/route");

  function subida(bytes: Uint8Array, { cabecera = true, nombre = "foto.png" } = {}) {
    const formulario = new FormData();
    formulario.append("archivo", new File([bytes as BlobPart], nombre, { type: "image/png" }));
    const headers = new Headers({ cookie });
    if (cabecera) headers.set("x-cotizador", "1");
    return new Request(`http://localhost:3000/api/cotizaciones/${cotizacionId}/imagenes`, {
      method: "POST",
      headers,
      body: formulario,
    });
  }

  /** Imágenes de ciertas medidas dentro del PDF generado. */
  async function imagenesDe(archivo: Uint8Array, ancho: number, alto: number) {
    const { PDFDocument, PDFName, PDFRawStream } = await import("pdf-lib");
    const pdf = await PDFDocument.load(archivo);
    return pdf.context
      .enumerateIndirectObjects()
      .filter(
        ([, o]) =>
          o instanceof PDFRawStream &&
          String(o.dict.get(PDFName.of("Subtype"))) === "/Image" &&
          String(o.dict.get(PDFName.of("Width"))) === String(ancho) &&
          String(o.dict.get(PDFName.of("Height"))) === String(alto),
      ).length;
  }

  it("exige la cabecera x-cotizador (un formulario de otro sitio no puede subir)", async () => {
    const res = await (await rutaImagenes()).POST(subida(PNG, { cabecera: false }), ctxId(cotizacionId));
    expect(res.status).toBe(400);
  });

  it("rechaza lo que no es JPG o PNG aunque diga que sí", async () => {
    const falso = new TextEncoder().encode("<script>alert(1)</script>");
    const res = await (await rutaImagenes()).POST(subida(falso), ctxId(cotizacionId));
    expect(res.status).toBe(415);
  });

  it("sube la foto, la sirve de vuelta y sale en la página de la opción", async () => {
    const res = await (await rutaImagenes()).POST(subida(PNG), ctxId(cotizacionId));
    expect(res.status).toBe(201);
    const { id: imagenId } = await res.json();

    const ctxImagen = { params: Promise.resolve({ id: cotizacionId, imagenId }) };
    const vista = await (await rutaImagen()).GET(
      peticion(`/api/cotizaciones/${cotizacionId}/imagenes/${imagenId}`, { cookie }),
      ctxImagen,
    );
    expect(vista.status).toBe(200);
    expect(vista.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await vista.arrayBuffer())).toEqual(PNG);

    const pdfAntes = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    expect(await imagenesDe(new Uint8Array(await pdfAntes.arrayBuffer()), 3, 2)).toBe(0);

    // Se liga a la opción al guardar la cotización.
    const cuerpo = cotizacionGandhi(recetaId);
    cuerpo.entrada.opciones = [{ recetaId, precioUnitarioManual: "", imagenId } as (typeof cuerpo.entrada.opciones)[number]];
    const guardado = await (await import("@/app/api/cotizaciones/[id]/route")).PUT(
      peticion(`/api/cotizaciones/${cotizacionId}`, { metodo: "PUT", cookie, cuerpo }),
      ctxId(cotizacionId),
    );
    expect(guardado.status).toBe(200);
    await autorizar(cotizacionId);

    const pdf = await rutaPdf.GET(peticion(`/api/cotizaciones/${cotizacionId}/pdf`, { cookie }), ctxId(cotizacionId));
    expect(await imagenesDe(new Uint8Array(await pdf.arrayBuffer()), 3, 2)).toBe(1);
  });

  it("otro vendedor no puede ver ni subir fotos a una cotización ajena", async () => {
    const cookieOtro = await iniciarSesion("otro@disenartemx.com", "Definitiva-1234567");
    const formulario = new FormData();
    formulario.append("archivo", new File([PNG as BlobPart], "foto.png", { type: "image/png" }));
    const res = await (await rutaImagenes()).POST(
      new Request(`http://localhost:3000/api/cotizaciones/${cotizacionId}/imagenes`, {
        method: "POST",
        headers: { cookie: cookieOtro, "x-cotizador": "1" },
        body: formulario,
      }),
      ctxId(cotizacionId),
    );
    expect(res.status).toBe(403);
  });
});

describe("Totales en la misma hoja que su tabla", () => {
  /** Propuesta con tantos conceptos como se pida, y el texto de cada página por separado. */
  async function paginasCon(conceptos: number) {
    const base = cotizacionGandhi(recetaId);
    const filas = Array.from({ length: conceptos }, (_, i) => ({
      concepto: `Letrero número ${i + 1}`,
      anchoM: "0.5",
      altoM: "0.3",
      cantidades: ["2"],
    }));
    const cuerpo = {
      ...base,
      titulo: `Letreros ${conceptos}`,
      entrada: { ...base.entrada, levantamiento: { areas: ["Cantidad"], filas }, reventa: [] },
    };
    const creada = await rutaCotizaciones.POST(peticion("/api/cotizaciones", { metodo: "POST", cookie, cuerpo }), undefined);
    const id = (await creada.json()).id;
    await autorizar(id);
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${id}/pdf`, { cookie }), ctxId(id));
    const archivo = new Uint8Array(await res.arrayBuffer());
    if (process.env.PDF_SALIDA) await (await import("node:fs/promises")).writeFile(`${process.env.PDF_SALIDA}-${conceptos}.pdf`, archivo);
    const { text } = await extractText(await getDocumentProxy(archivo), { mergePages: false });
    return (text as string[]).map((t) => t.replace(/\s+/g, " "));
  }

  const conTotales = /Los precios unitarios y subtotales no incluyen IVA/;

  it("si por poco no cabe, la hoja se reduce y los totales no se van solos a otra página", async () => {
    const paginas = await paginasCon(6);
    const conFilas = paginas.filter((p) => p.includes("Concepto: Letrero"));
    expect(conFilas).toHaveLength(1);
    expect(conFilas[0]).toContain("Concepto: Letrero número 6");
    expect(conFilas[0]).toMatch(conTotales);
  });

  it("si son demasiados conceptos para una hoja, los totales acompañan a las últimas filas", async () => {
    const paginas = await paginasCon(25);
    expect(paginas.filter((p) => p.includes("Concepto: Letrero")).length).toBeGreaterThan(1);
    expect(paginas.find((p) => conTotales.test(p))).toContain("Concepto: Letrero número 25");
  });
});

describe("Solo precio final", () => {
  async function propuesta(titulo: string, soloPrecioFinal: boolean, ocultarUnitario = false) {
    const base = cotizacionGandhi(recetaId);
    const cuerpo = { ...base, titulo, entrada: { ...base.entrada, ajustes: { ...base.entrada.ajustes, soloPrecioFinal, ocultarUnitario } } };
    const creada = await rutaCotizaciones.POST(peticion("/api/cotizaciones", { metodo: "POST", cookie, cuerpo }), undefined);
    const id = (await creada.json()).id;
    await autorizar(id);
    const guardada = await (await rutaCotizacion.GET(peticion(`/api/cotizaciones/${id}`, { cookie }), ctxId(id))).json();
    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${id}/pdf`, { cookie }), ctxId(id));
    const archivo = new Uint8Array(await res.arrayBuffer());
    if (process.env.PDF_SALIDA) await (await import("node:fs/promises")).writeFile(`${process.env.PDF_SALIDA}-${titulo}.pdf`, archivo);
    const { text } = await extractText(await getDocumentProxy(archivo), { mergePages: true });
    return { texto: (text as string).replace(/\s+/g, " "), resultado: (guardada.cotizacion ?? guardada).resultado };
  }

  it("apagado el desglose, el cliente solo ve el precio final con IVA", async () => {
    const { texto, resultado } = await propuesta("Precio cerrado", true);
    const variante = resultado.opciones[0].variantes[0];
    expect(texto).toContain("Precio final");
    expect(texto).toContain(formatoMoneda(variante.total));
    // Los materiales adicionales son un cobro aparte: también solo su total.
    expect(texto).toContain("Total adicionales");
    expect(texto).toContain(formatoMoneda(resultado.reventa.total));
    for (const oculto of [variante.subtotal, variante.iva, variante.filas[0].unitario, resultado.reventa.subtotal]) {
      expect(texto).not.toContain(formatoMoneda(oculto));
    }
    expect(texto).not.toMatch(/Costo unitario|Subtotal|IVA 16%/);
    expect(texto).toContain("El precio ya incluye IVA.");
  });

  it("encendido (lo normal) sale todo el desglose", async () => {
    const { texto, resultado } = await propuesta("Con desglose", false);
    const variante = resultado.opciones[0].variantes[0];
    for (const visible of [variante.subtotal, variante.iva, variante.total]) expect(texto).toContain(formatoMoneda(visible));
    expect(texto).toContain("IVA 16%");
  });

  it("apagado el costo unitario, la tabla solo lleva el subtotal de cada concepto y los totales siguen", async () => {
    const { texto, resultado } = await propuesta("Sin unitario", false, true);
    const variante = resultado.opciones[0].variantes[0];
    expect(texto).not.toContain("Costo unitario");
    expect(texto).toContain("Subtotal");
    expect(texto).toContain(formatoMoneda(variante.filas[0].subtotal));
    expect(texto).toContain(formatoMoneda(variante.total));
    expect(texto).toContain("IVA 16%");
  });
});

describe("Nombre del archivo", () => {
  it("quita acentos y caracteres raros, y usa guion bajo", () => {
    expect(nombreArchivo({ folio: "COT-14092026-01", titulo: "Señalética protección civil", solicitante: "Claudia P." })).toBe(
      "COT-14092026-01_Senaletica_proteccion_civil_-_Claudia_P.pdf",
    );
  });

  it("funciona sin solicitante", () => {
    expect(nombreArchivo({ folio: "COT-14092026-02", titulo: "Rotulación flotilla", solicitante: null })).toBe(
      "COT-14092026-02_Rotulacion_flotilla.pdf",
    );
  });
});

describe("Cotización rápida", () => {
  it("se guarda, se autoriza y sale en el PDF con los precios por concepto y sin desglose de costos", async () => {
    const [estireno] = await db.select().from(insumos).where(eq(insumos.nombre, "Estireno cal. 40 blanco"));
    const base = cotizacionGandhi(recetaId);
    const rapida = {
      ...base,
      titulo: "Letreros rápidos",
      entrada: {
        ...base.entrada,
        rapida: { horasDesarrollo: "6" },
        levantamiento: {
          areas: ["Cantidad"],
          filas: [
            { id: "c1", concepto: "Letrero entrada", anchoM: "1", altoM: "0.5", cantidades: ["2"] },
            { id: "c2", concepto: "Letrero salida", anchoM: "0.5", altoM: "0.5", cantidades: ["1"] },
          ],
        },
        opciones: [
          {
            id: "o1",
            nombre: "Opción 1",
            materiales: {
              c1: [{ insumoId: estireno.id, modo: "por_m2", cantidad: "1" }],
              c2: [{ insumoId: estireno.id, modo: "por_m2", cantidad: "1" }],
            },
          },
        ],
        reventa: [],
      },
    };
    const creada = await rutaCotizaciones.POST(peticion("/api/cotizaciones", { metodo: "POST", cookie, cuerpo: rapida }), undefined);
    expect(creada.status).toBe(201);
    const id = (await creada.json()).id;
    expect((await autorizar(id)).status).toBe(200);

    const abierta = await rutaCotizacion.GET(peticion(`/api/cotizaciones/${id}`, { cookie }), ctxId(id));
    const variante = (await abierta.json()).cotizacion.resultado.opciones[0].variantes[0];
    // Insumos: 1.25 m² × $95 = $118.75; tiempo: 6 h × $87.50 = $525; directo $643.75 × 1.10 × 1.05 ÷ 0.70.
    expect(variante.desglose.costoTotal).toBe("643.75");
    expect(Number(variante.subtotal)).toBeCloseTo((643.75 * 1.1 * 1.05) / 0.7, 0);

    const res = await rutaPdf.GET(peticion(`/api/cotizaciones/${id}/pdf`, { cookie }), ctxId(id));
    expect(res.status).toBe(200);
    const { texto } = await textoDelPdf(new Uint8Array(await res.arrayBuffer()));
    for (const fila of variante.filas) expect(texto).toContain(`${formatoMoneda(fila.unitario)} MXN`);
    expect(texto).not.toContain("87.50");
  });

  it("rechaza un cuarto concepto al guardar", async () => {
    const base = cotizacionGandhi(recetaId);
    const filas = ["a", "b", "c", "d"].map((x) => ({ id: x, concepto: `Concepto ${x}`, anchoM: "1", altoM: "1", cantidades: ["1"] }));
    const res = await rutaCotizaciones.POST(
      peticion("/api/cotizaciones", {
        metodo: "POST",
        cookie,
        cuerpo: { ...base, entrada: { ...base.entrada, rapida: { horasDesarrollo: "4" }, levantamiento: { areas: ["Cantidad"], filas } } },
      }),
      undefined,
    );
    expect(res.status).toBe(400);
  });
});
