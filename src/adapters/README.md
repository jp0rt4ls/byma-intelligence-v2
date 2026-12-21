# adapters/

Implementaciones de `MarketDataProvider` (ver `src/domain/contracts.ts`).

- `demo/`: datos sintéticos deterministas. Existe desde **B1** (TAREA-03). Su API pública está en `demo/README.md` y el generador, en `docs/decisiones/0007-generador-demo.md`.
- `delayed/` e `institutional/`: no existen hasta tener contrato con BYMA y aprobar la compuerta **G3**.

Regla: ninguna pantalla importa un adaptador directamente; todo pasa por el contrato.
