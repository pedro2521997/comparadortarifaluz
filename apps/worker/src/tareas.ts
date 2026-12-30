// Horario de las tareas automáticas (hora de Madrid). GitHub lanza sus horarios con horas de retraso y los mensajes de
// Telegram perdían su turno; el cron de Cloudflare es puntual, así que es el Worker quien da la orden a GitHub.
// Sin el secreto TAREAS_TOKEN no hace nada y siguen valiendo solo los horarios de GitHub (.github/workflows).
//
// TAREAS_TOKEN: token de GitHub «fine-grained», solo para este repositorio, con el permiso Actions: Read and write.

const REPO = "pedro2521997/comparadortarifaluz";

export type Flujo = "redes" | "diario" | "tarifas";
interface Tarea {
  flujo: Flujo;
  /** Solo si ya está guardado el precio de mañana. */
  conManana?: boolean;
}

// A medianoche no hace falta build: el de la tarde deja preparadas las páginas del día siguiente y el Worker las sirve desde
// las 0:00.
// Los horarios de GitHub hacen de repaso; scripts/redes.mjs apunta lo publicado y nunca lo repite.
const HORARIO: Record<string, Tarea> = {
  "05:00": { flujo: "tarifas" }, // catálogo de la CNMC
  "07:30": { flujo: "redes" }, // la luz de hoy
  "12:30": { flujo: "redes" }, // consejo del día
  "13:15": { flujo: "diario" }, // publica el catálogo de la mañana
  "18:00": { flujo: "redes" }, // resumen del mes o cambios en las tarifas, si los hay
  "20:30": { flujo: "redes", conManana: true }, // la luz de mañana, en cuanto está, y el aviso si es un día excepcional; los viernes, la invitación al canal de gasolina, y los domingos, a compartir este
  "20:45": { flujo: "diario", conManana: true },
  "21:30": { flujo: "redes", conManana: true },
};

const RELOJ = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Lo que toca en el cuarto de hora de `momento`, o null. */
export function tareaDe(momento: Date, hayManana: boolean): Flujo | null {
  const [h, m] = RELOJ.format(momento).split(":");
  const t = HORARIO[`${h}:${String(Math.floor(Number(m) / 15) * 15).padStart(2, "0")}`];
  return t && (!t.conManana || hayManana) ? t.flujo : null;
}

/** Da la orden a GitHub (workflow_dispatch). Dos intentos; si falla, queda el repaso y el horario de GitHub. */
export async function lanzar(flujo: Flujo, token: string, pedir: typeof fetch = fetch): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const r = await pedir(`https://api.github.com/repos/${REPO}/actions/workflows/${flujo}.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "comparadortarifaluz-worker", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
    }).catch(() => null);
    if (r?.ok) return true;
    console.log(`Tarea ${flujo}: GitHub responde ${r?.status ?? "sin conexión"}`);
    if (r && r.status < 500) return false; // token caducado o sin permiso: repetir no lo arregla
  }
  return false;
}
