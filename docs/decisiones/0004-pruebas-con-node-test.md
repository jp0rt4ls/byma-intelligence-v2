# 0004 · Pruebas con `node:test`

**Fecha:** 19/10/2026 · **Estado:** aceptada

Node 22.18 ejecuta TypeScript sin compilación previa, así que las pruebas de B0 usan `node --test` y `node:assert`, sin agregar Vitest ni Jest.

Cuando B5 necesite pruebas de componentes o comparación de series numéricas con mejores reportes, se evalúa Vitest (previsto en el documento de Etapa 1) con su justificación.

La verificación en navegador real de la CSP se hizo en la sesión 1 con un script fuera del repositorio (ver registro). Playwright entra al repositorio cuando existan recorridos de usuario (B3 en adelante).
