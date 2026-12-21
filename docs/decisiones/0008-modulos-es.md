# 0008 · El paquete se declara como módulo ES

**Fecha:** 21/10/2026 · **Estado:** aceptada · **Origen:** TAREA-04, punto 2

## Contexto

`package.json` no declaraba `"type"`. Node lo trataba como CommonJS. Al ejecutar las pruebas `.ts`, que usan `import` y `export`, detectaba sintaxis de módulo ES, volvía a analizar cada archivo y emitía la advertencia `MODULE_TYPELESS_PACKAGE_JSON`, una por archivo de prueba. No hacía fallar nada, pero ensuciaba la salida. La señalaron las auditorías 02 y 03.

Todo el código del repositorio ya es módulo ES. Una búsqueda de `require(`, `module.exports`, `__dirname` y `__filename` en los `.ts`, `.tsx`, `.mjs`, `.js` y `.cjs` versionados no encontró nada. `eslint.config.mjs` y `scripts/verify-headers.mjs` ya eran módulos ES por su extensión.

La guía de Next.js 16.4.2 (`node_modules/next/dist/docs/01-app/03-api-reference/05-config/02-typescript.md`, sección "For ESM Projects") dice que con `"type": "module"` se puede escribir `next.config.ts` directamente con sintaxis ESM. Para los proyectos CommonJS recomienda `next.config.mts`, justamente por el reanálisis.

## Decisión

Agregar `"type": "module"` a `package.json`. Es el único cambio. No se tocan `tsconfig.json`, `next.config.ts`, `eslint.config.mjs` ni ningún otro archivo de configuración. `package-lock.json` no cambia.

## Verificación

En Windows, con Node 24.19.0:

| Comprobación                   | Resultado                                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `npm test`                     | 61 de 61. **Cero** avisos `MODULE_TYPELESS_PACKAGE_JSON`; antes había uno por archivo de prueba |
| `npm run lint` y `typecheck`   | Sin errores                                                                                     |
| `npm run build` (`next build`) | Compila. `next.config.ts` se carga como ESM                                                     |
| `npm run verify:headers`       | 56 controles aprobados, 0 fallas                                                                |
| `next dev`                     | Responde 200 en `/` con la CSP con nonce, sin errores ni avisos en la consola                   |
| `package-lock.json`            | Sin cambios                                                                                     |

## Consecuencias

- Todo `.js` o `.ts` nuevo se interpreta como módulo ES. Un archivo que necesite CommonJS tiene que usar la extensión `.cjs` o `.cts`, según la misma guía de Next.
- Las pruebas siguen ejecutándose con `node --test` quitando los tipos, sin dependencias nuevas.
