// Relevo de la lista de gasolineras del Ministerio, para ejecutar en un ordenador en España (tarea programada).
//
// Desde diciembre de 2026 el Ministerio solo responde a conexiones españolas: ni los servidores de GitHub ni
// Cloudflare llegan. Este script descarga la lista desde casa y la deja, tal cual, en la rama `ministerio`
// del repositorio (un solo commit que se sustituye cada vez, sin historial). scripts/carburantes.mjs la lee de
// ahí cuando la descarga directa falla.
//
// No toca la carpeta de trabajo ni la rama actual: usa comandos internos de git (hash-object, commit-tree).
// Uso: node scripts/ministerio-casa.mjs

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const URL_MINISTERIO = "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/";
const RAMA = "ministerio";
const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const git = (args, input) => execFileSync("git", args, { cwd: REPO, input, encoding: "utf8" }).trim();

async function descargar() {
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(URL_MINISTERIO, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(120000) });
      if (r.ok) {
        const texto = await r.text();
        const j = JSON.parse(texto);
        if (j.ResultadoConsulta === "OK" && j.ListaEESSPrecio?.length > 8000) return { texto, fecha: j.Fecha, n: j.ListaEESSPrecio.length };
      }
    } catch {
      /* reintento */
    }
    await new Promise((r) => setTimeout(r, 30000 * i));
  }
  throw new Error("El Ministerio no responde");
}

const { texto, fecha, n } = await descargar();
const dir = mkdtempSync(join(tmpdir(), "ministerio-"));
try {
  const fichero = join(dir, "ministerio.json");
  writeFileSync(fichero, texto);
  const blob = git(["hash-object", "-w", fichero]);
  const arbol = git(["mktree"], `100644 blob ${blob}\tministerio.json\n`);
  const commit = git(["commit-tree", arbol, "-m", `Ministerio ${fecha}`], "");
  git(["push", "--force", "--quiet", "origin", `${commit}:refs/heads/${RAMA}`]);
  console.log(`Ministerio: ${n} gasolineras (${fecha}) subidas a la rama ${RAMA}.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
