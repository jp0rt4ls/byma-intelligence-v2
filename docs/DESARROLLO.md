# Desarrollo y procedimientos

## Primer arranque

```bash
nvm use               # Node 22, según .nvmrc
npm ci
cp .env.example .env.local
npx next telemetry disable
npm run dev
```

## Abrir la terminal localmente

Con el servidor de desarrollo:

```bash
npm run dev
```

Abrir http://localhost:3000. Muestra la terminal DEMO, con datos sintéticos fijos ([decisión 0009](decisiones/0009-terminal-demo.md)).

Con el build de producción:

```bash
npm run build
npm start
```

También queda en http://localhost:3000.

El estado está en la URL. Por ejemplo, `/?simbolo=DEMOBETA&rango=3M&tipo=velas`, `/?comparar=DEMOBETA,DEMOGAMMA` o `/?rango=5A&moneda=usd` (gráfico en USD CCL, [decisión 0010](decisiones/0010-referencias-adr-sectores-demo.md)).

## Antes de cada push

```bash
npm run check
```

Corre, en este orden: formato, lint, tipos, pruebas, build, verificación de cabeceras y pruebas de interfaz (`test:ui`). El CI corre los mismos pasos, también `test:ui` después de `verify:headers`, y además audita dependencias y escanea secretos con gitleaks.

## Ramas y cambios

- `main` es la rama principal. Cada cambio entra por pull request con el CI en verde.
- Nombres de rama: `b1/motor-demo`, `fix/csp-estilos`, etc.
- Mensajes de commit en español, en imperativo: "Agrega verificador de cabeceras".

## Reglas de código

- TypeScript estricto, incluidos `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes`. No se usa `any`.
- El entorno se lee solo desde `src/lib/config/env.ts`; ESLint marca cualquier otro `process.env`.
- Valores ausentes como `null`, nunca como 0.
- Sin atributo `style` en JSX: la CSP lo bloquea. Usar clases CSS.
- Sin `eval`, `new Function` ni equivalentes.
- Ninguna URL de BYMA en el código (prueba `tests/policy/demo-policy.test.ts`).
- Todo el código es módulo ES: `package.json` declara `"type": "module"` ([decisión 0008](decisiones/0008-modulos-es.md)). Un archivo CommonJS necesitaría la extensión `.cjs` o `.cts`.

## Dependencias nuevas

Antes de agregar un paquete, responder en el pull request: qué problema resuelve, por qué no alcanza con lo que ya hay, y qué dependencias transitivas trae. `npm audit --audit-level=high` tiene que seguir en cero.

## Pruebas

- Unitarias y de política: `tests/**/*.test.ts`, con `node:test` (sin Vitest ni Jest en B0, ver [decisión 0004](decisiones/0004-pruebas-con-node-test.md)).
- Cabeceras y CSP: `scripts/verify-headers.mjs` contra el build de producción en `127.0.0.1`.
- Interfaz: `npm run test:ui` corre `tests/ui/**/*.spec.ts` con `node:test`. Levanta `next start` sobre el build existente en `127.0.0.1`, en el puerto 3110 o en el que indique `UI_TEST_PORT` (`verify:headers` usa el 3100), y lo cierra al terminar. Necesita el build: sin `.next/BUILD_ID` falla y pide correr `npm run build`. `npm run check` lo corre al final, después de `verify:headers`.

```bash
npm run build
npm run test:ui
```
