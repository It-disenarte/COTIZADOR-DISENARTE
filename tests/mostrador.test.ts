import { beforeAll, describe, expect, it, vi } from "vitest";
import { ctxId, iniciarSesion, peticion } from "./helpers/http";
import { crearXlsx } from "./helpers/xlsx";

vi.mock("@/lib/db", async () => {
  const { crearDbPrueba } = await import("./helpers/db");
  return { db: await crearDbPrueba() };
});

const { crearPrimerAdmin } = await import("@/lib/servicios/configuracion-inicial");
const { agruparPorProducto, coincide } = await import("@/lib/mostrador");
const rutaUsuarios = await import("@/app/api/usuarios/route");
const rutaCuentaPassword = await import("@/app/api/cuenta/password/route");
const rutaMostrador = await import("@/app/api/mostrador/route");
const rutaProducto = await import("@/app/api/mostrador/[id]/route");
const rutaImportar = await import("@/app/api/mostrador/importar/route");
const rutaAplicar = await import("@/app/api/mostrador/importar/aplicar/route");

// Productos de mostrador: una lista de precios fijos para que ventas conteste rápido. No cotiza nada.

const ADMIN = { nombre: "Admin", email: "admin@disenartemx.com", password: "Admin-Definitiva-2026" };
let cookieAdmin = "";
let cookieVentas = "";

/** Como la lista de Diseñarte: notas arriba, dos tablas y una columna de precio por variante. */
const excel = (precioEstireno = 113.56) =>
  crearXlsx([
    {
      nombre: "Precios",
      filas: [
        ["Lista de precios realizada con el cotizador, estos costos incluyen ganancia e IVA"],
        [],
        ["Producto", "Material", "Cantidad", "PRECIO 1 TONO + IVA", "PRECIO 2 TONOS + IVA"],
        ["Señaletica Estandar 30x40cm", "Corte de vinil sobre estireno 40", "1pz", precioEstireno, 128.25],
        ["Señaletica Estandar 30x40cm", "Eco solvente sobre estireno 40", "1pz", "$126.25", "N/A"],
        [],
        ["Producto", "Material", "Cantidad", "PRECIO 1 TONO + IVA", "PRECIO 2 TONOS + IVA"],
        ["Playeras", "DTF", "12pzs", null, null],
      ],
    },
    { nombre: "Proveedores", filas: [["Proveedor", "Contacto"], ["Creaciones", "555"]] },
  ]);

function subir(bytes: Uint8Array, cookie = cookieAdmin) {
  const formulario = new FormData();
  formulario.append("archivo", new File([bytes as BlobPart], "mostrador.xlsx"));
  return rutaImportar.POST(
    new Request("http://localhost:3000/api/mostrador/importar", {
      method: "POST",
      headers: { cookie, "x-cotizador": "1", origin: "http://localhost:3000" },
      body: formulario,
    }),
    undefined,
  );
}
const aplicar = (productos: unknown[]) =>
  rutaAplicar.POST(peticion("/api/mostrador/importar/aplicar", { metodo: "POST", cookie: cookieAdmin, cuerpo: { productos } }), undefined);
const listar = async (cookie = cookieAdmin) =>
  (await (await rutaMostrador.GET(peticion("/api/mostrador", { cookie }), undefined)).json()).productos;
const crear = (cuerpo: Record<string, unknown>, cookie = cookieAdmin) =>
  rutaMostrador.POST(peticion("/api/mostrador", { metodo: "POST", cookie, cuerpo }), undefined);

beforeAll(async () => {
  await crearPrimerAdmin(ADMIN);
  cookieAdmin = await iniciarSesion(ADMIN.email, ADMIN.password);
  const temporal = "Temporal-1234567";
  await rutaUsuarios.POST(
    peticion("/api/usuarios", {
      metodo: "POST",
      cookie: cookieAdmin,
      cuerpo: { nombre: "Ventas", email: "v@disenartemx.com", rol: "ventas", passwordTemporal: temporal },
    }),
    undefined,
  );
  const provisional = await iniciarSesion("v@disenartemx.com", temporal);
  await rutaCuentaPassword.POST(
    peticion("/api/cuenta/password", { metodo: "POST", cookie: provisional, cuerpo: { actual: temporal, nueva: "Definitiva-1234567" } }),
    undefined,
  );
  cookieVentas = await iniciarSesion("v@disenartemx.com", "Definitiva-1234567");
});

describe("Importar la lista de precios de mostrador", () => {
  it("lee las tablas tal cual: precios exactos, N/A fuera, vacío por capturar, y no guarda sin confirmar", async () => {
    const res = await subir(excel());
    expect(res.status).toBe(200);
    const { cambios } = await res.json();
    expect(cambios.map((c: { estado: string }) => c.estado)).toEqual(["nuevo", "nuevo", "nuevo"]);
    expect(cambios[0].precios).toEqual([
      { etiqueta: "1 tono", precio: "113.56" },
      { etiqueta: "2 tonos", precio: "128.25" },
    ]);
    expect(cambios[1].precios).toEqual([{ etiqueta: "1 tono", precio: "126.25" }]);
    expect(cambios[2].precios.map((p: { precio: string | null }) => p.precio)).toEqual([null, null]);
    expect(await listar()).toHaveLength(0);

    expect(await (await aplicar(cambios)).json()).toEqual({ creados: 3, actualizados: 0 });
    expect(await listar(cookieVentas)).toHaveLength(3);
  });

  it("volver a subirla actualiza precios sin duplicar, y una casilla vacía no borra lo capturado", async () => {
    const playera = (await listar()).find((p: { producto: string }) => p.producto === "Playeras");
    await rutaProducto.PATCH(
      peticion(`/api/mostrador/${playera.id}`, {
        metodo: "PATCH",
        cookie: cookieAdmin,
        cuerpo: { ...playera, precios: [{ etiqueta: "1 tono", precio: "900" }], nota: "Tallas CH a XG" },
      }),
      ctxId(playera.id),
    );
    const { cambios } = await (await subir(excel(120))).json();
    expect(cambios.map((c: { estado: string }) => c.estado)).toEqual(["cambia", "igual", "cambia"]);
    expect(await (await aplicar(cambios)).json()).toEqual({ creados: 0, actualizados: 2 });

    const lista = await listar();
    expect(lista).toHaveLength(3);
    expect(lista.find((p: { material: string }) => p.material === "Corte de vinil sobre estireno 40").precios[0].precio).toBe("120");
    expect(lista.find((p: { producto: string }) => p.producto === "Playeras")).toMatchObject({
      nota: "Tallas CH a XG",
      precios: [
        { etiqueta: "1 tono", precio: "900" },
        { etiqueta: "2 tonos", precio: null },
      ],
    });
  });

  it("un Excel sin esas columnas explica cómo debe venir", async () => {
    const res = await subir(crearXlsx([{ nombre: "Otra", filas: [["Material", "Costo"], ["Vinil", 10]] }]));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("Producto");
  });
});

describe("Capturar y consultar", () => {
  it("ventas consulta pero no cambia la lista, y el mismo producto no entra dos veces", async () => {
    const cuerpo = { producto: "Lona 2 × 1 m", material: "Front 13 oz", cantidad: "1pz", precios: [{ etiqueta: "Precio", precio: "350" }], nota: "" };
    expect((await crear(cuerpo, cookieVentas)).status).toBe(403);
    expect((await subir(excel(), cookieVentas)).status).toBe(403);
    expect((await crear(cuerpo)).status).toBe(201);
    expect((await crear({ ...cuerpo, producto: "lona 2x1 m" })).status).toBe(409);
  });

  it("el buscador entiende palabras en cualquier orden, sin acentos y con medidas escritas como sea", async () => {
    const lista = await listar();
    const buscar = (q: string) => lista.filter((p: never) => coincide(p, q)).length;
    expect(buscar("lona 2x1")).toBe(1);
    expect(buscar("2 x 1 LONA")).toBe(1);
    expect(buscar("señalética estireno")).toBe(2);
    expect(buscar("estireno eco")).toBe(1);
    expect(buscar("acrílico")).toBe(0);
    expect(agruparPorProducto(lista as never[]).map((g) => g.productos.length)).toEqual([1, 1, 2]);
  });

  it("se puede eliminar un producto", async () => {
    const [primero] = await listar();
    const res = await rutaProducto.DELETE(peticion(`/api/mostrador/${primero.id}`, { metodo: "DELETE", cookie: cookieAdmin }), ctxId(primero.id));
    expect(res.status).toBe(200);
    expect(await listar()).toHaveLength(3);
  });
});
