# 0002 · CSP estricta con nonce por pedido

**Fecha:** 19/10/2026 · **Estado:** aceptada

## Decisión

La Content-Security-Policy usa un nonce nuevo en cada pedido, `strict-dynamic` y ningún `unsafe-inline`, siguiendo la guía oficial de Next.js 16 (`node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`). `unsafe-eval` solo en desarrollo.

**Generación del nonce:** 16 bytes de `crypto.getRandomValues()` codificados en base64, es decir, 128 bits de entropía. Se descartó `crypto.randomUUID()`: un UUID v4 tiene 128 bits, pero solo 122 son aleatorios. Corrección hecha a partir de la auditoría de cierre de B0; una prueba verifica que cada nonce decodificado tenga exactamente 16 bytes.

## Consecuencias

- Todas las páginas se renderizan en el servidor en cada pedido (`connection()` en el layout).
- `cacheComponents` y `partialPrefetching`, que venían activados en la plantilla, quedan apagados: la guía indica que el prerender parcial es incompatible con el nonce.
- No se puede usar el atributo `style` en JSX.

## Alternativa descartada

CSP fija en `next.config.ts` con `'unsafe-inline'`: permite páginas estáticas, pero deja pasar scripts inyectados, que es justamente lo que ASVS 3.4.3 pide limitar.
