# 0005 · Rutas `/api`: cobertura del proxy y requisitos previos

**Fecha:** 19/10/2026 · **Estado:** aceptada · **Origen:** auditoría independiente del cierre de B0

## Contexto

En B0, el proxy excluía `/api` de su alcance. No había rutas de ese tipo, pero cualquier ruta futura habría quedado sin la CSP del proxy sin que nadie lo decidiera.

## Decisión

1. El proxy cubre todas las rutas, `/api` incluida. Solo quedan fuera los archivos estáticos de Next.js y los pedidos de prefetch. Las cabeceras estáticas de `next.config.ts` ya se aplicaban a todas las rutas.
2. Ninguna ruta `/api` se crea sin definir antes, en el mismo pull request:
   - **Autenticación y autorización:** quién puede llamarla y cómo se verifica (ASVS V6 a V8).
   - **Límites de pedidos:** tope por cliente y respuesta ante el exceso (ASVS V16 y la sección "Seguridad operacional" de la Etapa 1).
   - **Validación de entrada:** esquema de parámetros y cuerpo, con rechazo de todo lo que no coincida.
   - **Política de respuesta:** `Content-Type` explícito, sin CORS salvo lista permitida (ASVS 3.4.2) y sin datos que no sean `DEMO`.
   - **Pruebas:** al menos un caso que demuestre el rechazo sin autorización y otro el corte por límite.

## Consecuencias

- Las cabeceras y la CSP son una capa de defensa del navegador. No reemplazan autenticación, autorización ni límites de pedidos.
- El proxy agrega una CSP también a las respuestas JSON. Es inocuo y evita excepciones implícitas.
