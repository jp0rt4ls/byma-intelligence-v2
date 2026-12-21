# BYMA Intelligence

Prototipo conceptual independiente de **JMG Studio** para una evolución de la experiencia de análisis del mercado argentino.

> **Sin afiliación con BYMA.** Este proyecto no fue encargado, aprobado ni patrocinado por BYMA. No consume datos, APIs ni contenido de BYMA: todo dato que muestre será **sintético**. La marca BYMA pertenece a sus titulares y se menciona solo para describir el caso de uso.

> **En desarrollo:** sigo trabajando en este proyecto. Esta es la copia pública (v2), sin claves ni documentación interna.

**Demo:** https://byma-intelligence-v2.vercel.app (se abre sin usuario ni contraseña)

![Terminal con gráfico de velas, panel de instrumentos y señales, sobre datos sintéticos](docs/captura.png)

## Qué muestra

Una terminal de mercado con gráficos, indicadores técnicos (medias, EMA, MACD y RSI), tipos de cambio implícitos, riesgo país, mapa de calor por sector y un radar de señales con reglas explicadas. Los instrumentos y todos los precios son inventados.

## Requisitos

- Node.js 22.18 o superior (ver `.nvmrc`). Las pruebas usan el ejecutor nativo de Node con TypeScript sin dependencias extra.
- npm 10.

## Comandos

```bash
npm ci                    # instalar exactamente lo del package-lock
npm run dev               # servidor de desarrollo en http://localhost:3000
npm run check             # todo lo que corre el CI, en orden
```

| Comando                  | Qué hace                                                                      |
| ------------------------ | ----------------------------------------------------------------------------- |
| `npm run format:check`   | Verifica formato con Prettier (`npm run format` corrige)                      |
| `npm run lint`           | ESLint con reglas de tipos, accesibilidad y hooks; cero advertencias          |
| `npm run typecheck`      | TypeScript en modo estricto                                                   |
| `npm test`               | Pruebas unitarias y de política DEMO (`node --test`)                          |
| `npm run build`          | Build de producción                                                           |
| `npm run verify:headers` | Levanta el build en local y verifica cabeceras y CSP (requiere `build` antes) |
| `npm run audit:deps`     | Falla con vulnerabilidades altas o críticas                                   |

## Estructura

```
src/
  app/          Rutas de Next.js (App Router)
  proxy.ts      Nonce y Content-Security-Policy por pedido
  lib/
    security/   CSP y cabeceras de seguridad
    config/     Lectura de entorno (único lugar que lee process.env)
  domain/       Contratos de datos (solo tipos)
  adapters/     Proveedores de datos (B1 en adelante)
  engines/      Indicadores y señales (B5 y B6)
  features/     Pantallas (B3 a B6)
tests/          Pruebas unitarias y de política
scripts/        Verificación de cabeceras
docs/           Arquitectura, desarrollo, seguridad, decisiones y registro de sesiones
```

## Documentación

- [Arquitectura](docs/ARQUITECTURA.md)
- [Desarrollo y procedimientos](docs/DESARROLLO.md)
- [Seguridad](SECURITY.md) y [controles ASVS de B0](docs/seguridad/ASVS-B0.md)
- [Decisiones técnicas](docs/decisiones/)

## Telemetría

Next.js envía telemetría anónima por defecto. Este proyecto la desactiva en CI (`NEXT_TELEMETRY_DISABLED=1`); para desactivarla en tu máquina: `npx next telemetry disable`.
