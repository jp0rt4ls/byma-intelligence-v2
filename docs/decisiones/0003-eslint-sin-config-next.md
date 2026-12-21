# 0003 · ESLint sin `eslint-config-next`

**Fecha:** 19/10/2026 · **Estado:** aceptada

## Contexto

La plantilla de Next.js instala `eslint-config-next`. Su cadena `@next/eslint-plugin-next → fast-glob → micromatch → braces@3.0.3` trae una vulnerabilidad alta ([GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm), CVSS 7.5) sin versión corregida publicada al 19/10/2026. Afecta solo herramientas de desarrollo, pero la regla de B0 es cero altas sin resolver.

## Decisión

Reemplazar `eslint-config-next` por `@eslint/js`, `typescript-eslint` (configuración `strictTypeChecked`), `eslint-plugin-react-hooks` y `eslint-plugin-jsx-a11y` (configuración estricta). Resultado: `npm audit` con 0 vulnerabilidades.

## Costo

Se pierden las reglas específicas de Next.js (por ejemplo, preferir `next/image` y `next/link`). Se compensa con revisión de código. Revisar en cada actualización de Next.js si `eslint-config-next` dejó de depender de `braces` vulnerable, y volver a incorporarlo en ese caso.
