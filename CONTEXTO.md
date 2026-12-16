# Contexto del proyecto — Cotizador Diseñarte México

Documento para quien retome el proyecto (persona o asistente). Explica qué es, cómo está hecho, qué reglas
manda, qué decisiones ya se tomaron y qué falta. El detalle fase por fase está en `README.md`.

---

## 1. Qué es

App web para que el equipo comercial de **Diseñarte México** (San Juan del Río, Querétaro: señalética,
impresión gran formato, rotulación, corte láser) cotice rápido y parejo, y entregue al cliente una propuesta
en PDF idéntica a la que hacían a mano en Canva.

Estado: **terminada y en producción**. Se sigue mejorando por encargos puntuales del dueño del negocio.

### Quién usa la app

| Rol | Puede |
|---|---|
| `admin` | Todo, incluyendo usuarios |
| `agente_admin` | Cotizar, ver todas las cotizaciones, editar catálogo, **autorizar análisis** |
| `ventas` | Cotizar lo suyo; ve el catálogo en solo lectura; **no** autoriza |

---

## 2. El documento que manda: PNO-COM-01

`PNO-COM-01 Elaboración de cotizaciones` v1.0 (julio 2026) es el procedimiento oficial de la empresa y **manda
sobre la especificación original** (`SPEC_COTIZADOR_DISENARTE.md`). Ante cualquier duda de negocio, se sigue el PNO.
Lo esencial, ya implementado y cubierto por `tests/pno.test.ts`:

- **Fórmulas (apartado 6), en este orden:**
  `costo directo` → `× 1.10` (margen de error) → `÷ 0.70` (margen del 30% **sobre venta**) → `× 1.16` (IVA).
  Nunca multiplicar por 1.30. En el código es `factorPrecio()` en `src/lib/motor/motor.ts`.
- **Valores homologados (apartado 5):** día de instalador y de diseño $700; viáticos $250 local / $500 foráneo;
  un solo vehículo a 12 km/L (fijo, no editable); margen 30%; margen de error 10%; IVA 16%. Viven en la tabla `parametros`, editables.
- **Comprobación de utilidad (6.8):** `(venta − costo) ÷ venta ≈ 0.30`. Es `margenReal` en cada variante y se
  muestra en el paso Resumen.
- **Punto de control de la Fase 1:** ninguna comunicación al cliente sin **autorización** del responsable. Sin
  ella, el PDF y los mensajes responden 409. Cualquier edición posterior borra la autorización.
- **Fase 2:** la propuesta debe decir expresamente **lo que no incluye**, los supuestos y la vigencia. (La
  petición de acción del PNO se quitó por decisión del dueño; ver apartado 7.)
- **Nunca sale el desglose de costos al cliente.** Solo precios de venta. Hay pruebas que lo verifican.
- **Unidades de venta (apartado 9):** rotulación y corte de vinil por **metro lineal**; lona, impresión y
  sustratos por **m²**; láser por **minuto**; tarjetas por **ciento/millar**; cursos por **persona**.

---

## 3. Stack

- **Next.js 16** (App Router). Ojo: esta versión trae cambios; `AGENTS.md` pide leer
  `node_modules/next/dist/docs/` antes de escribir código de framework. `params` y `searchParams` son promesas.
- **React 19**, **TypeScript estricto**, **Tailwind 4** con componentes propios estilo shadcn (`src/components/ui`).
- **Drizzle ORM** + **PostgreSQL 16**. El dinero es `numeric(14,4)` y Drizzle lo devuelve como **string**.
- **Better Auth** (correo y contraseña, sesiones en la base, argon2id).
- **Zod v4** para validar todo lo que entra por la API.
- **decimal.js** en el motor de cálculo: nunca se redondean los parciales.
- **pdf-lib** + fontkit para el PDF. Nada de Chromium.
- **Gemini** (`@google/genai`) para las funciones de IA.
- **Vitest** + **PGlite** (Postgres en memoria que corre las migraciones reales) para las pruebas.

---

## 4. Cómo correr el proyecto

```bash
npm install
cp .env.example .env     # llenar DATABASE_URL y BETTER_AUTH_SECRET
npm run db:local         # Postgres local sin Docker (PGlite), dejar corriendo en otra terminal
npm run db:migrate       # aplica migraciones
npm run dev
```

La primera vez, la app pide crear la cuenta admin en `/configuracion-inicial`.
Si se pierde el acceso: `npm run crear-admin`.

### Verificación obligatoria antes de dar algo por terminado

```bash
npx tsc --noEmit && npx eslint . && npx vitest run && npx next build
```

Las pruebas **no necesitan** base de datos: levantan Postgres en memoria y corren las migraciones de verdad.

---

## 5. Mapa del código

```
src/
  app/
    (app)/            pantallas con sesión: inicio, cotizaciones, catálogo, usuarios
    api/              rutas; todas envueltas en manejador() y validadas con Zod
    login, configuracion-inicial, cambiar-password
  components/
    cotizador/        asistente de 6 pasos y sus piezas (IA, km, fotos, mensajes, checklist)
    catalogo/         insumos, parámetros, importación de costos
    ui/               botones, inputs, cards… (sin librería externa)
  lib/
    motor/            CÁLCULO. Puro, sin base de datos. El corazón del sistema.
    pdf/              documento.ts (arma el PDF), lienzo.ts (dibujo), marca.ts (datos), plantillas/marco.pdf
    servicios/        acceso a datos + permisos; lo que usan las rutas
    validacion/       esquemas Zod
    ia/               tareas de Gemini (levantamiento, reventa, alcance, catálogo, mensajes)
    mapas/            enlace a Google Maps desde el taller
    importacion/      lectura de Excel y coincidencia de nombres con el catálogo
    db/schema.ts      esquema Drizzle
drizzle/              migraciones SQL, se aplican solas en cada despliegue
tests/                pruebas; tests/pno.test.ts verifica el cumplimiento del PNO
```

**Regla de oro:** el motor (`src/lib/motor`) no sabe de base de datos ni de HTTP. Recibe una `entrada` y un
`snapshot` del catálogo, y devuelve el resultado. Eso permite que una cotización vieja siga mostrando sus
números aunque cambien los precios: el snapshot se guarda con cada versión.

---

## 6. Cómo funciona el cotizador

Asistente de 6 pasos: **Datos → Levantamiento y materiales → Maquila → Opciones y fotos → Operación → Reventa → Resumen**.

- El **cliente** se captura dentro de la cotización (no hay pantalla de clientes) y se guarda solo.
- El **levantamiento** es una tabla de conceptos con **una sola columna "Cantidad"**. Si algo va en varias áreas,
  **cada área es un concepto distinto** ("Fotomural oficina", "Fotomural comedor"), aunque sean iguales. Se puede
  pegar desde Excel o importar con IA: si el archivo reparte por áreas, cada área entra como concepto. Si el
  material se cobra por pieza, se dejan ancho y alto en 0.
- **Cada concepto lleva sus propios insumos**: se arrastran del catálogo a la fila (o se elige la fila y se
  presiona +). El costo de cada concepto sale de sus insumos y cada uno tiene **su propio precio unitario** y su
  fila en el PDF. Producción y, si se prorratea, la operación se reparten según el costo de cada concepto.
- La cantidad de cada insumo es **automática por medidas** (`por_m2`: ancho × alto × piezas; el recuadro dice
  "Se usan 20 m² · calculado: 5 × 4 m × 1 pieza") o se escribe **a mano como total** con "Escribir otra
  cantidad" (`fijo`, queda marcada "escrito a mano"; p. ej. 2 láminas o el doble por ambas caras). También hay **metros lineales por pieza**
  (rotulación: los metros salen del escaneo) y **por pieza**. Cada insumo muestra lo que calculó, en su unidad de
  compra (`consumoDeInsumo` en el motor), y debajo de la tabla hay un **resumen de insumos** de la opción (total
  y costo por insumo; interno, nunca sale en el PDF).
- **PDF por concepto:** cada fila dice "Concepto:" y "Descripción:" con viñetas. Las viñetas son la descripción
  escrita para ese concepto en el paso 2 o, si está vacía, el **nombre para el cliente** de cada insumo
  (`insumos.nombre_cliente`; si no tiene, su nombre). El concepto del proyecto va arriba de la tabla ("Proyecto:").
  Nunca salen cantidades ni costos de los insumos.
- Desde el catálogo del paso 2, quien edita el catálogo puede **crear un insumo nuevo** o **editar uno** (p. ej. si
  cambió el precio) sin salir de la cotización (`formulario-insumo.tsx`). Se guarda en el catálogo y los precios se
  recalculan al momento; las cotizaciones autorizadas conservan el suyo. Ventas ve el catálogo sin esos botones.
- Las **categorías de los insumos** se eligen de una lista (`CATEGORIAS_INSUMO` en `src/lib/catalogo/constantes.ts`)
  en el catálogo, en el asistente y en la importación; una categoría antigua fuera de la lista se sigue mostrando hasta
  que se cambie. Con "➕ Nueva categoría…" (`selector-categoria.tsx`, en las tres pantallas) se agrega otra (decisión del
  dueño): no hay tabla, vuelve a salir en la lista mientras algún insumo la use; si lo escrito ya existe salvo acentos,
  mayúsculas o plural, se usa la que ya está (`canonizarCategoria`). Crear y editar insumos (catálogo y asistente) se hace
  en una ventana (`src/components/modal.tsx`).
- El **catálogo del paso 2** (`PanelCatalogo` en `paso-levantamiento.tsx`) se filtra por **tipo de insumo** (la categoría) con un
  selector, además de la búsqueda por nombre, y cada ficha muestra la **fuente / nota** del insumo si la tiene (`insumos.fuente`,
  viaja en el snapshot; solo interno, nunca sale en el PDF).
- Cada ficha del catálogo del asistente tiene un **ojito** (esquina superior derecha) que abre una ventana con la ficha
  completa del insumo en grande (`detalle-insumo.tsx`): imagen, nombre, nombre para el cliente, categoría, costo, unidad,
  medidas, estado "Por revisar" y la nota completa. Solo consulta.
- Cada insumo puede llevar **una imagen** (JPG o PNG, se reduce a 800 px en el navegador) que sale en su ficha del catálogo
  del asistente y en la tabla del catálogo. Se sube desde Catálogo → Insumos o desde el formulario del asistente
  (`imagen-insumo.tsx`). Vive en su tabla `imagenes_insumo` (bytea, una por insumo, se borra con el insumo) para que listar el
  catálogo no cargue los bytes: el snapshot y el listado traen solo `imagenVersion`, y la imagen se pide a
  `/api/insumos/<id>/imagen?v=<versión>` (cacheable; al reemplazarla cambia la versión). Solo interna: nunca sale en el PDF.
- **Proveedores** (Catálogo → "Proveedores", `proveedores-catalogo.tsx`): lista de proveedores con su ficha (nombre, contacto
  recurrente, ubicación, etiqueta **confiable / no confiable** y comentario) al lado de la lista de insumos. Se arrastra un insumo
  a un proveedor para decir que se le compra. Es **muchos a muchos** (tabla `insumos_proveedores`, decisión del dueño): arrastrar
  agrega, no reemplaza; cada insumo muestra sus proveedores con una X para quitar y un selector para agregar sin arrastrar.
  Borrar un proveedor no borra insumos.
  Es información interna: los nombres viajan en el snapshot (`proveedores`) para la ficha del ojito, y nunca sale en el PDF ni mensajes.
  Edita quien edita el catálogo; ventas solo lo ve. Pruebas: `tests/proveedores.test.ts`.
- **Rollo completo** (unidad `rollo`): se captura el precio del rollo, su ancho útil y su largo (`largo_rollo_m`);
  el motor lo lleva a costo por metro y por m² y cobra solo lo usado. El resumen de insumos dice cuántos rollos comprar.
- **Ya no hay recetas** (se quitaron en sept. 2026): ni en el catálogo ni en el asistente. Sus tablas siguen en la
  base, sin pantalla, solo para convertir las cotizaciones anteriores.
- Una **opción** es una página del PDF y es **independiente** (decisión del dueño): tiene sus propios conceptos e insumos
  (`fila.opcionId`), así que agregar, cambiar o quitar en una no toca las demás. Casi siempre hay una; "+ Agregar opción" crea
  una copia de la actual (`agregarOpcionCopiando`). El motor calcula cada opción solo con sus conceptos; la operación y la
  reventa son de toda la cotización. Las cotizaciones de antes (una tabla para todas) se reparten solas, sin cambiar precios
  (`repartirFilasPorOpcion`). El PDF **no lleva consolidado del levantamiento** (el dueño lo quitó en nov. 2026: hacía larguísimas las propuestas):
  va directo a la tabla de precios de cada opción.
  El precio en vivo muestra la **opción que se está viendo** (se cambia con las pestañas del
  levantamiento o tocando su renglón en la lista de totales del panel); los mensajes toman la primera. El precio manual se captura por concepto.
- Las cotizaciones anteriores (una receta por opción) se convierten solas al abrirlas o calcularlas
  (`src/lib/motor/normalizar.ts`): cada concepto recibe los insumos de la receta y el costo no cambia.
- Un **borrador** se guarda con solo los datos del paso 1; autorizar, el PDF y los mensajes exigen la cotización
  completa y dicen qué falta.
- El precio se recalcula **en vivo en el navegador** con el mismo motor del servidor.
- **Errores marcados casilla por casilla** (asistente de publicidad física, normal y rápida): lo que falta se revisa en
  este orden: `revisarCaptura` (`src/lib/cotizador/revision.ts`: título, contacto, y por concepto nombre, cantidad,
  insumos y ancho/alto si lleva un insumo por m²), el esquema Zod y los errores del motor (que traen el `filaId` del
  concepto). Cada `Pendiente` lleva `campo` = **id del elemento** de pantalla (`fila-<id>-cantidad`, `nombre-<opción>`,
  `reventa-nombre-0`…). Al presionar "Siguiente", "Autorizar" o "Generar PDF" con algo pendiente sale un cuadro de
  diálogo que dice qué falta; "Corregir ahora" (o "Ir a la casilla" en el precio en vivo) cambia de sección, centra la
  casilla, la enfoca y la marca en rojo (`data-error`, estilo en `globals.css`); la marca se quita al editar. Una casilla
  nueva que pueda fallar necesita su `id` y, en `campoDeRuta` (`validacion/cotizacion.ts`) o en `revisarCaptura`, su regla.
  No aplica a Digitalización.
- **Guardado automático:** dos segundos después de la última edición (en cuanto hay título y contacto), sin
  pantalla de carga; el pie del precio en vivo dice "Cambios sin guardar… / Guardando… / Guardado 3:41" o el error
  con "Intentar de nuevo". Solo guarda si alguien editó (abrir una cotización autorizada no la toca) y las
  escrituras van una a la vez (el primer guardado no se duplica). Si se cierra la pestaña con cambios, el navegador
  pregunta. Al cambiar de paso se guarda lo que falte.
- Los campos numéricos (inputMode `decimal`, `numeric`, `tel`) no aceptan letras: lo filtra `Input` en
  `src/components/ui` (`limpiarNumero`), en toda la app.
- **Incluye envío** sin instalación cobra la gasolina (y casetas) de **un viaje redondo** con los km por trayecto; los
  viáticos se capturan aparte. Si no puede cobrarlo (sin km, o marcado "en instalaciones de Diseñarte") sale la alerta
  `ENVIO_SIN_COSTO`.
- Una cotización **nueva empieza sin operación** (sin envío, diseño, instalación ni viáticos); al marcar
  "Incluye instalación" propone 2 personas × 1 día. El precio en vivo muestra **materiales contra operación** y
  avisa cuando la operación pesa más.
- En el "Cómo se llega al precio" del precio en vivo (interno) la operación sale **separada por concepto** (decisión del
  dueño, para comparar lo cobrado con lo real): diseño y mano de obra en taller siempre, y aparte instalación, viáticos,
  traslado, hospedaje y extras cuando llevan monto (`lib/cotizador/desglose.ts`). En la rápida, solo el tiempo de desarrollo.
- El precio en vivo suma aparte la **reventa** ("+ Reventa" y "Total de la propuesta"); en el PDF sigue en su propia
  página. Las **alertas** se abren con un clic: cada una dice qué hacer y lleva al paso donde se corrige
  (`pasoDeAlerta` en `src/lib/cotizador/pasos.ts`).
- El PDF se genera al momento, **nunca se guarda en disco**.
- **Mostrar el desglose de precios** (interruptor del Resumen, `ajustes.soloPrecioFinal`; decisión del dueño, para clientes
  que solo deben ver el precio): apagado, la tabla del PDF va sin columnas de precio y abajo queda solo el **precio final
  con IVA** (sin subtotal, descuento ni IVA); la hoja de materiales adicionales muestra solo su total, y a la IA de mensajes
  tampoco se le mandan los demás importes. Como cualquier edición, cambiarlo borra la autorización. No aplica a Digitalización.
- **Mostrar el costo unitario** (segundo interruptor del Resumen, `ajustes.ocultarUnitario`; decisión del dueño, dic. 2026): apagado, la tabla del
  PDF quita la columna "Costo unitario" y cada concepto muestra solo su subtotal; subtotal, IVA y total siguen. Solo se ofrece con el desglose encendido.
- **Precio final deseado** (paso Resumen, por opción, sin IVA): si es mayor al calculado, la diferencia se
  reparte entre las filas según lo que pesa cada una (`aplicarPrecioObjetivo` en el motor) y el PDF sale con esos
  precios; los centavos se acomodan en una fila de cantidad 1. Nunca baja el precio (para eso está el descuento). En una venta de pura reventa o maquila
  el campo va en la tarjeta de reventa (`ajustes.precioObjetivo`) y reparte entre artículos y filas de operación.
- **Reventa** (paso "Reventa"): lo que se compra y se vende **tal cual**, con el 35% de `pct_reventa` sobre lo que nos cuesta.
  Si **todo** es reventa, la tabla del levantamiento se deja vacía: el resultado no trae opciones (`opciones: []`), el PDF no
  lleva páginas de opciones y los artículos son la cotización, con la operación (diseño, mano de obra, envío e instalación, extras)
  en **filas aparte** con la fórmula del PNO (`reventa.operacion`). El descuento por decisión rápida se resta ahí. Con
  conceptos o maquila, los artículos siguen en la hoja "Materiales adicionales" y la operación va en los conceptos.
- **Maquila** (paso "Maquila", `paso-maquila.tsx`; separada de la reventa por decisión del dueño): un **producto** con nombre,
  cantidad, **una o varias maquilas** (trabajo, quién, costo por pieza), **nuestros insumos** (arrastrados del catálogo, con
  medida propia para los de m²) y **horas** de trabajo (totales). Cada parte lleva su regla (decisión del dueño): maquila
  × (1 + `pct_reventa`); insumos, consumibles y horas (× `tarifa_hora_desarrollo`) con la fórmula del PNO. Se guarda en
  `opciones[].maquilas` (cada opción tiene los suyos); sus insumos, precio manual y descripción usan los mismos mapas que
  los conceptos, por id del producto. El motor lo trata como un concepto más (misma tabla del PDF, reparto de
  la operación y precio deseado). **El cliente solo ve el nombre** (y la descripción, si se escribe): nunca la maquila, quién
  la hace ni los insumos. La comprobación del 30% usa `margenPropio` (sin la maquila); en pura maquila no aplica. La
  cotización rápida no lleva maquila. Lo capturado antes como maquila en la reventa sigue ahí con su mismo precio.
  Pruebas: `tests/maquila.test.ts`.

### 6.0 Cotización rápida

"Nueva cotización" (menú lateral) y "Publicidad física" (lista) llevan a `/cotizaciones/nueva`, una **pantalla** (no una ventana
encima, el dueño no la quiso así) que pregunta entre **cotización rápida** (`?modo=rapida`) y **asistente completo** (`?modo=completa`)
(`elegir-modo.tsx`). Sigue siendo tipo `fisica`: se reconoce por `entrada.rapida = { horasDesarrollo }` (el asistente cambia solo al
abrirla), así que usa el mismo PDF, autorización y mensajes.

- **Máximo 3 conceptos por opción**, cada uno con sus insumos del catálogo (se valida también al guardar el borrador). Sin pegar de Excel ni IA.
- **Opciones** (decisión del dueño): igual que en el asistente completo, independientes, cada una con su página del PDF y su
  precio final. Su nombre, descripción y foto aparecen en la página "Cotización" cuando hay más de una. El tiempo de
  desarrollo es uno solo y cada opción lo lleva completo.
- **Una sola variable: el tiempo de desarrollo en horas** (diseño y producción juntos), paso "Tiempo de desarrollo". Cuesta horas × `tarifa_hora_desarrollo`
  (parámetro, $87.50 = $700 ÷ 8, **por confirmar con el dueño**) y se reparte entre los conceptos: no sale como fila al cliente.
- **Fórmula:** `costo directo × 1.10 (margen de error) × 1.05 (indirectos, parámetro pct_indirectos) ÷ 0.70 (utilidad 30%) × 1.16`.
  Sin consumibles. La utilidad real sale ~39% porque los indirectos suben el precio sin entrar al costo.
- `imponerRapida()` en `motor.ts` anula instalación, viáticos, traslado, extras, reventa y margen capturado, aunque vengan en la entrada.
- **Solo dos secciones** (decisión del dueño): **Datos** (sin km ni zona) y **Cotización**, que junta en una página los conceptos con sus insumos, el tiempo de desarrollo y el resumen con autorización y PDF (`PASOS_RAPIDA`, `pasoDeRapida` en `pasos.ts`).
- **Precio final** (al final de la página): se aumenta por **porcentaje** (`opciones[].aumentoPct`, se recalcula si cambian los
  costos) o escribiendo el número sin IVA (`precioObjetivo`); llenar uno vacía el otro. Solo sube.
- Pruebas: `tests/rapida.test.ts` y el bloque "Cotización rápida" de `tests/pdf.test.ts`.

### 6.1 Digitalización (segundo tipo de cotización)

Además de la publicidad física, hay cotizaciones de **Digitalización**: páginas web, identidad de marca, Google y
redes sociales. La columna `cotizaciones.tipo` (`fisica` | `digital`) las distingue. Una cotización no cambia de
tipo después de creada (409 `TIPO_DISTINTO`). En la lista, "Nueva" ofrece dos botones y las digitales llevan su
etiqueta. Se abre con `/cotizaciones/nueva?tipo=digital`.

- **Aquí no se usa la fórmula del PNO.** Son **precios de lista**, sin costo directo ni margen. Viven en el
  catálogo `servicios_digitales` (Catálogo → "Servicios digitales").
- **Renta:** ya **incluye IVA**. El primer pago es la activación, que **incluye el primer mes**; después se paga la
  mensualidad (12 meses = activación + 11 mensualidades). Tolerancia de 1 día: sin pago, el sitio se da de baja y se
  reactiva al pagar (se mandan recordatorios antes, el día y el último día). El sitio y el dominio se quedan en el
  hosting que administra Diseñarte. Estas condiciones solo salen en el PDF si se ofrece renta.
- **IVA:** **Todo lo demás lleva IVA
  aparte**: el paquete en modalidad dueño, lo hecho a la medida y cualquier otro servicio.
- **Cobros:** `paquete` (tiene precio dueño, mensualidad, activación y meses de renta), `unico` o `mensual`.
  Con modalidad "ambas", el PDF muestra una página de renta y otra de dueño para que el cliente compare.
- **Lo hecho a la medida no tiene precio base:** cada módulo o sección se escribe a mano y, con "Guardar en el
  catálogo", queda como servicio para futuros proyectos. Los extras sembrados sin precio ("por capturar") se
  pueden cotizar, pero no autorizar hasta tener precio.
- **Pagos del modo dueño:** anticipo 70% y finiquito 30%, editable si se acuerda otra cosa con el cliente. El
  anticipo se calcula sobre el total con IVA.
- **Promociones:** hay dos predeterminadas (10% de contado + capacitación; 25% en 48 h + 1 año de soporte),
  apagadas. Se activan y se ajustan por cotización. Solo aplican a los pagos únicos. Hay alerta si están vencidas
  o si el descuento pasa de 30%.
- **Brief del cliente:** el cliente llena el Google Forms. Se sube el CSV de respuestas, se elige su fila y la IA
  propone paquete, extras, alcance, lo que no incluye y los supuestos, **solo del catálogo y sin precios**. Todo se
  revisa antes de aplicarlo.
- Pasos: **Datos → Servicios → Brief del cliente → Pago y promociones → Resumen**. Usa el mismo guardado
  automático (`use-guardado.ts`), la misma autorización y los mismos mensajes de correo/WhatsApp.
- **PDF:** mismo marco de Canva y mismo diseño, con textos propios (`src/lib/pdf/textos-digital.ts`): por qué,
  proceso, entregables y funcionalidad web (solo si lleva página), lo que no incluye y condiciones.
- Archivos: `motor/digital.ts` (cálculo puro), `validacion/digital.ts`, `cotizador/estado-digital.ts`,
  `cotizador/brief.ts` (lector del CSV), `ia/brief.ts`, `pdf/digital.ts`, `servicios/servicios-digitales.ts`,
  `components/cotizador/asistente-digital.tsx`, `pasos-digital.tsx` y `paso-brief.tsx`. Pruebas:
  `tests/digital.test.ts` y `tests/digitalizacion-api.test.ts`.

### 6.2 Productos de mostrador

Menú "Productos de mostrador" (`/mostrador`): lista de **precios de venta ya fijos, con IVA**, para que ventas conteste
rápido (decisión del dueño). Es **solo de consulta**: tabla propia (`productos_mostrador`), sin relación con insumos,
motor, cotizaciones ni PDF. Cada producto tiene material, cantidad, nota y **uno o varios precios con nombre** ("1 tono",
"2 tonos"; vacío = por capturar). Se ve como acordeón por nombre de producto, con buscador (palabras en cualquier orden,
sin acentos, "30 x 40" = "30x40"). Todos la ven; crea, importa y borra quien edita el catálogo.

- **Importar Excel** (`lib/importacion/mostrador.ts`, **sin IA**): tablas con encabezados "Producto", "Material", "Cantidad"
  y columnas con "Precio" (una por variante). Se muestra qué entra y qué cambia antes de aplicar. Producto + material +
  cantidad identifican el renglón: reimportar actualiza precios, una casilla vacía no borra el precio, "N/A" quita esa
  variante y nunca se eliminan productos. Los comentarios de las celdas de Excel no se leen.
- Pruebas: `tests/mostrador.test.ts`.

---

## 7. Decisiones tomadas (y por qué)

El dueño del negocio fue recortando alcance para que la app sea rápida de usar. **No re-proponer lo eliminado.**

| Decisión | Motivo |
|---|---|
| Sin bitácora de cambios | Solo usuarios autorizados editan; llenaría la base |
| Sin pantalla de clientes | Capturarlos antes era fricción; van dentro de la cotización |
| Sin catálogo de reventa | Es esporádico; se captura dentro de cada cotización |
| **Sin versiones ni historial** | No las quiere; una cotización se guarda sobre sí misma |
| Duplicar en vez de versionar | Para partir de una parecida o rehacer una cerrada |
| Vercel + Postgres en su VPS | Ya tenía esa combinación funcionando en otra app |
| pdf-lib en vez de Playwright | Chromium pesa ~50 MB y arranca lento en serverless |
| OpenStreetMap en vez de Google Maps | No quiere crear cuentas ni registrar tarjeta |
| Margen de error absorbe indirectos | No hay merma explícita; todo va en el 30% |
| Sin "petición de acción" en la propuesta | El dueño la quitó (sept. 2026) aunque el PNO la menciona; no sale en PDF ni mensajes |
| Sin escenario "piloto y volumen" en pantalla | El dueño lo quitó (sept. 2026); el motor lo sigue calculando para cotizaciones anteriores |
| Sin columnas por área | El dueño prefiere un concepto por área; las cotizaciones de antes se abren con un concepto por área (`separarAreasEnConceptos`) |
| Sin consolidado en el PDF | El dueño (nov. 2026): con varias opciones e insumos las propuestas quedaban eternas |
| Sin recetas | El dueño las quitó (sept. 2026): cada concepto lleva sus insumos directamente; las tablas quedan solo para cotizaciones anteriores |
| Correo y WhatsApp independientes | Son dos canales para mandar la misma propuesta; ninguno da por hecho que se mandó el otro |
| Sin búsqueda de precios de reventa con IA | El dueño la consideró irrelevante (sept. 2026): el precio de compra se captura a mano |
| Maquila separada de la reventa | El dueño (nov. 2026): la maquila se completa con insumos y horas nuestras; la parte maquilada conserva el 35% |
| Se pueden eliminar cotizaciones | Borrado definitivo (con sus fotos) por quien la hizo o quien ve todas; se confirma en pantalla |
| Digitalización con precios de lista | Los servicios digitales no tienen costo directo; el dueño fija precios de lista (sept. 2026) |
| Renta con IVA incluido; lo demás IVA aparte | Así se ofrecen los paquetes; el modo dueño, lo hecho a la medida y los extras llevan IVA aparte |
| Digitalización usa el mismo PDF | Mismo diseño de Canva, solo cambian los textos |

---

## 8. El PDF

Se dibuja sobre el **diseño real de Canva**: `scripts/extraer-plantillas.mts` toma el PDF exportado por Canva y
genera `src/lib/pdf/plantillas/marco.pdf` con 6 páginas (portada e interior sin texto, más Bienvenidos, Por qué,
Proceso y Condiciones tal cual). El motor escribe encima. Si cambia el diseño, se vuelve a correr ese script.

Detalles que costaron trabajo y conviene no volver a descubrir:

- Canva exporta con la **MediaBox corrida** (origen en y = 8.58 por el sangrado). Hay que pasarle esa caja a
  `embedPages`, o todo el diseño sube 8.58 pt y queda una franja blanca abajo.
- El marco se copia **una sola vez** por documento; si no, la textura de fondo (~1 MB) se duplica por página.
- Las texturas se reducen a 1400 px al extraer el marco: el PDF pasa de 3.5 MB a ~2 MB.
- **Cada opción cabe en su hoja** (decisión del dueño): tabla, totales y notas se miden y, si no caben, se reducen juntos
  (`Lienzo.ajustarAPagina`, hasta el 65%). Si ni así caben, se reparten en varias hojas y los totales acompañan a las
  últimas filas. La foto de referencia no entra en el ajuste. Lo que se dibuje dentro se ejecuta dos veces (medir y pintar).
- La página de cotización del Canva original traía la tabla **como imagen**; por eso el script la quita.

---

## 9. Integraciones externas y sus trampas

### Gemini (`src/lib/ia/`)

Seis tareas: leer levantamiento, redactar alcance, leer listas de costos, leer el **brief** de Digitalización
(propone servicios del catálogo por número; los que no existen se descartan), redactar el
mensaje para mandar la propuesta (correo o WhatsApp, cada uno con su botón) y proponer el **nombre para el
cliente** de los insumos (Catálogo → Insumos → "Sugerir con IA"; se revisa antes de guardar). Reglas que ya están aplicadas:

- Todo se pide con **esquema JSON** y se valida con Zod; si no cumple, se muestra error y se captura a mano.
- **Nunca** se llama sola: siempre por un botón.
- Límite de 30 llamadas por usuario por hora (`GEMINI_LIMITE_HORA`), y cada llamada queda en `llamadas_ia`.
- En la importación de costos desde Excel, **cada número que propone la IA se verifica contra la celda real**;
  si no está en esa fila, el renglón se descarta. Así no puede inventar precios.
- **Precios con IVA** (decisión del dueño): la IA solo marca `incluyeIva`; el sistema lo quita con el parámetro `iva`
  (`lib/importacion/iva.ts`) y la persona puede corregirlo por renglón. Los precios que **ya traen otros costos**
  (`incluyeUtilidad`, p. ej. lista de mostrador) se guardan **tal como vienen** (ni el IVA se les quita), con advertencia
  en la revisión y en la nota del insumo; no se preselecciona que reemplacen el costo de un insumo existente.
- Los productos listados **sin precio** (decisión del dueño) se pueden crear **"por revisar"**, con costo vacío: no se
  pueden cotizar hasta capturarlo y nunca actualizan (ni borran) el costo de un insumo existente. Las variantes "N/A" se omiten.
- A la IA de mensajes solo se le mandan **precios de venta**, jamás costos.
- La importación de costos tiene **3 minutos** y pide razonamiento bajo (`pensarPoco`): con 55 s Google cortaba con
  504 `DEADLINE_EXCEEDED`. Las demás tareas siguen con 55 s. Mientras tanto se muestra una barra de avance
  (`avance-importacion.tsx`): la IA contesta todo al final, así que el porcentaje es **estimado**; el reloj sí es real.
- Vercel no acepta peticiones de más de 4.5 MB: los archivos se limitan a 4 MB y las fotos se reducen en el
  navegador. Las rutas de IA llevan `maxDuration = 60`.

### Kilómetros (Google Maps)

Ya no hay cálculo automático ni sugerencias de dirección (se quitó OpenStreetMap en nov. 2026: no funcionaba bien).
El paso Datos tiene el botón "Abrir Google Maps desde Diseñarte" (`abrir-google-maps.tsx`, enlace en
`lib/mapas/google.ts`, sin llave ni cuenta): abre la ruta con el taller como salida y la dirección del cliente como
destino, y el vendedor copia los km a mano en el campo de abajo. Esos km alimentan la gasolina en Operación.

---

## 10. Despliegue

- **App y base en el VPS Hostinger del cliente, con Easypanel** (antes la app estaba en Vercel). Easypanel
  construye el `Dockerfile` desde GitHub (rama `main`): Next en modo `standalone` sobre `node:24-slim`.
- Al arrancar, el contenedor corre `scripts/migrar.mjs` y luego `server.js`: **las migraciones se aplican solas**
  en cada despliegue; si fallan, el contenedor no arranca y queda la versión anterior.
- `DATABASE_URL` usa el **nombre interno** del servicio de Postgres en Easypanel (`proyecto_servicio:5432`), no
  la IP pública: así el puerto de la base no necesita estar expuesto a internet.
- Variables en Easypanel (servicio → Entorno): `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
  (**obligatoria**, el dominio con https; el login solo se acepta desde ahí, si no responde 403 "Invalid origin"), `BETTER_AUTH_ORIGENES` (otros dominios, separados por comas), `GEMINI_API_KEY`, y opcionales `GEMINI_MODEL` (por defecto
  `gemini-3.8-flash`), `GEMINI_LIMITE_HORA`, `DB_POOL_MAX`.
- La imagen se compila con un `BETTER_AUTH_SECRET` de relleno (Better Auth lo exige al compilar); el real se
  lee al arrancar.
- `npm run crear-admin` usa tsx y no existe en la imagen: si se pierde el acceso, correrlo desde una PC con
  `DATABASE_URL` apuntando a la base (abriendo el puerto un momento) o desde la consola de Postgres.
- El script `vercel-build` y el respaldo a `VERCEL_*` en el código siguen ahí mientras Vercel no se apague.

---

## 11. Cómo trabajar en este proyecto

- **Todo en español**: nombres de variables, funciones, comentarios, mensajes de error y textos de pantalla.
- **Fechas siempre en hora del centro de México** (`ZONA_HORARIA` en `src/lib/formato.ts`): Vercel corre en UTC.
- Toda espera del servidor muestra `PantallaCarga` (`src/components/pantalla-carga.tsx`); lo que falta para
  calcular se avisa con el paso donde se captura (`src/lib/cotizador/pasos.ts`).
- Los comentarios explican **por qué**, no qué. Si algo se hizo raro por una limitación externa, se documenta.
- **Cada campo que pueda confundir lleva su texto de ayuda** debajo. Es petición expresa del dueño.
- Los mensajes de error se escriben para el vendedor, no para el programador: dicen qué hacer.
- Las pruebas nuevas describen **comportamiento de negocio**, no implementación.
- Nada de commits ni push sin que el dueño lo pida.
- Al terminar un cambio: `tsc`, `eslint`, `vitest`, `next build`.

---

## 12. Lo que falta / siguientes pasos

**Datos que el dueño debe capturar** (la especificación prohíbe inventarlos):

- Costo real del corte láser: ¿$5.08 o $50.81 por minuto? Cambia el costo de los insumos de acrílico y MDF.
- Precio de la gasolina Magna (hay alerta si tiene más de 7 días sin actualizarse).
- Costo del estireno cal. 20 y cal. 40, y del vinil fotoluminiscente.
- Respaldo de la base de datos fuera del VPS.
- Precios de los servicios digitales sembrados "por capturar" (página adicional, tienda en línea, logotipo,
  manual, fichas de Google, redes sociales, etc.).
- Días de aviso para cancelar servicios mensuales de Digitalización (manejo de redes, etc.).

**Mejoras posibles, ya conversadas:**

- Tipografía **Creato Display** en los títulos (falta conseguir los archivos; hoy se usa Poppins).
- Registrar la fecha del siguiente seguimiento (Fase 3 del PNO) y recordarlo.
- Enviar el correo desde la app en vez de copiarlo.
- Que la foto de la opción pueda subirse también desde el celular con la cámara.

---

## 13. Historial corto

Se construyó por fases: base y autenticación → catálogo → motor de cálculo → asistente → PDF → duplicar e IA →
identidad de marca → importación de costos → kilómetros automáticos → alineación con el PNO-COM-01 → correo y
WhatsApp → Digitalización (páginas web y servicios digitales). El `README.md` conserva las decisiones de cada fase con su justificación.
