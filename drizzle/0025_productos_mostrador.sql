-- Productos de mostrador: lista de precios de venta ya fijos (con IVA) para consulta rápida de ventas.
-- No se relacionan con insumos ni cotizaciones: no entran en ningún cálculo.
CREATE TABLE "productos_mostrador" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"producto" text NOT NULL,
	"material" text,
	"cantidad" text,
	"precios" jsonb NOT NULL,
	"nota" text,
	"clave" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "productos_mostrador_clave" ON "productos_mostrador" USING btree ("clave");
