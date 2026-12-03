import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

// Componentes base con la API y estilo de shadcn/ui. Se pueden reemplazar
// por los generados con `npx shadcn add` sin cambiar los imports de las pantallas.

const variantesBoton = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        accent: "bg-accent text-accent-foreground hover:bg-accent/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-card hover:bg-muted",
        ghost: "hover:bg-muted",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-xs",
        icon: "size-9",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof variantesBoton>) {
  return <button className={cn(variantesBoton({ variant, size }), className)} {...props} />;
}

const claseCampo =
  "flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/**
 * Deja solo lo que cabe en un campo numérico. "decimal": dígitos y un punto (la coma de miles se
 * quita: "1,500.50" → "1500.50"). "numeric": solo dígitos. "tel": dígitos, espacios, +, - y paréntesis.
 */
export function limpiarNumero(valor: string, modo: "decimal" | "numeric" | "tel"): string {
  if (modo === "tel") return valor.replace(/[^\d\s+()-]/g, "");
  if (modo === "numeric") return valor.replace(/\D/g, "");
  const [entero, ...resto] = valor.replace(/[^\d.]/g, "").split(".");
  return resto.length ? `${entero}.${resto.join("")}` : entero;
}

/**
 * Los campos marcados como numéricos (inputMode "decimal", "numeric" o "tel") no aceptan letras:
 * se filtran al escribir o pegar, en toda la app.
 *
 * Con `vacioEsCero`, el campo nunca se queda vacío: si se borra, vuelve a 0 al salir de él, y al
 * entrar en un 0 se selecciona, para que lo que se escriba lo reemplace (y no quede "05").
 */
export function Input({
  className,
  onChange,
  onFocus,
  onBlur,
  inputMode,
  vacioEsCero = false,
  placeholder,
  ...props
}: React.ComponentProps<"input"> & { vacioEsCero?: boolean }) {
  const numerico = inputMode === "decimal" || inputMode === "numeric" || inputMode === "tel";
  return (
    <input
      className={cn(claseCampo, className)}
      inputMode={inputMode}
      placeholder={placeholder ?? (vacioEsCero ? "0" : undefined)}
      onChange={
        numerico && onChange
          ? (e) => {
              const limpio = limpiarNumero(e.target.value, inputMode);
              if (limpio !== e.target.value) e.target.value = limpio;
              onChange(e);
            }
          : onChange
      }
      onFocus={(e) => {
        if (vacioEsCero && e.target.value === "0") e.target.select();
        onFocus?.(e);
      }}
      onBlur={(e) => {
        if (vacioEsCero && e.target.value.trim() === "" && onChange) {
          // Quien escucha solo lee e.target.value: se le avisa como si hubieran escrito el 0.
          e.target.value = "0";
          onChange(e as unknown as React.ChangeEvent<HTMLInputElement>);
        }
        onBlur?.(e);
      }}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(claseCampo, "pr-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(claseCampo, "h-auto min-h-20 py-2", className)} {...props} />;
}

export function Checkbox({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type="checkbox"
      className={cn("size-4 rounded border-input accent-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-ring", className)}
      {...props}
    />
  );
}

/** Interruptor de encendido y apagado. */
export function Switch({
  encendido,
  alCambiar,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "onChange"> & { encendido: boolean; alCambiar: (encendido: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={encendido}
      onClick={() => alCambiar(!encendido)}
      className={cn(
        "inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        encendido ? "bg-primary" : "bg-input",
        className,
      )}
      {...props}
    >
      <span className={cn("size-5 rounded-full bg-white shadow transition-transform", encendido && "translate-x-5")} />
    </button>
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("text-sm font-medium leading-none", className)} {...props} />;
}

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-xl border bg-card text-card-foreground shadow-sm", className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 p-6", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 className={cn("text-lg font-semibold leading-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("p-6 pt-0", className)} {...props} />;
}

const variantesBadge = cva("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    variant: {
      default: "bg-muted text-foreground",
      success: "bg-success/15 text-success",
      destructive: "bg-destructive/12 text-destructive",
      accent: "bg-accent/15 text-accent",
    },
  },
  defaultVariants: { variant: "default" },
});

export function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof variantesBadge>) {
  return <span className={cn(variantesBadge({ variant }), className)} {...props} />;
}

export function Aviso({ tipo = "error", children }: { tipo?: "error" | "ok"; children: React.ReactNode }) {
  return (
    <p
      role={tipo === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md px-3 py-2 text-sm",
        tipo === "error" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success",
      )}
    >
      {children}
    </p>
  );
}
