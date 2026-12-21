/**
 * Servidor de producción para las pruebas de interfaz (`npm run test:ui`).
 *
 * Levanta `next start` sobre el build existente en 127.0.0.1, con un puerto propio
 * (UI_TEST_PORT, predeterminado 3110; verify-headers usa 3100), espera a que responda
 * y lo cierra al final sin dejar procesos. No hace pedidos a ningún host externo.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

// Las pruebas leen su propio puerto; la regla de entorno de ESLint apunta al código de la app.
// eslint-disable-next-line no-restricted-properties
const PORT = process.env["UI_TEST_PORT"] ?? "3110";
const BUILD_ID = ".next/BUILD_ID";

export interface PageResponse {
  status: number;
  headers: Headers;
  html: string;
}

export interface UiServer {
  base: string;
  get: (path: string) => Promise<PageResponse>;
  stop: () => Promise<void>;
}

const exited = (child: ChildProcess, ms: number): Promise<boolean> =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve(true)
    : Promise.race([
        new Promise<boolean>((resolve) =>
          child.once("exit", () => {
            resolve(true);
          }),
        ),
        sleep(ms).then(() => false),
      ]);

export async function startServer(): Promise<UiServer> {
  if (!existsSync(BUILD_ID)) {
    throw new Error(`No existe ${BUILD_ID}. Corré npm run build antes de npm run test:ui.`);
  }
  const base = `http://127.0.0.1:${PORT}`;
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d: Buffer) => (log += d.toString()));
  child.stderr.on("data", (d: Buffer) => (log += d.toString()));

  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    if (await exited(child, 5000)) return;
    // Último recurso, solo sobre el árbol de este proceso.
    if (process.platform === "win32" && child.pid !== undefined) {
      try {
        execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        // Ya terminó.
      }
    } else {
      child.kill("SIGKILL");
    }
    await exited(child, 5000);
  };

  try {
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      if (child.exitCode !== null) throw new Error(`next start terminó con código ${String(child.exitCode)}.\n${log}`);
      try {
        await fetch(`${base}/`);
        ready = true;
      } catch {
        await sleep(500);
      }
    }
    if (!ready) throw new Error(`El servidor no respondió en 60 s en ${base}.\n${log}`);
  } catch (error) {
    await stop();
    throw error;
  }

  const get = async (path: string): Promise<PageResponse> => {
    const res = await fetch(base + path, { redirect: "manual" });
    return { status: res.status, headers: res.headers, html: await res.text() };
  };

  return { base, get, stop };
}
