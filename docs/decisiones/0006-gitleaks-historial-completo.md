# 0006 · Gitleaks sobre el historial completo, con binario verificado

**Fecha:** 20/10/2026 · **Estado:** aceptada · **Origen:** auditoría de integración de B0 (mantenimiento M1)

## Contexto

En el push del merge del PR #1 a `main`, `gitleaks-action` informó `0 commits scanned`. La acción escanea solo el rango del evento, con `--no-merges --first-parent`. En un commit de merge, esas opciones descartan el merge y no recorren la rama integrada. Un secreto que llegara a `main` por un merge que no pasó por el escaneo de un PR quedaría sin revisar.

Se reprodujo en local con gitleaks 8.30.1. Se integró un token falso por merge (`--no-ff`) y:

| Modo                                                          | Resultado                                     |
| ------------------------------------------------------------- | --------------------------------------------- |
| El de la acción: `--no-merges --first-parent <base>..<merge>` | `scanned ~0 bytes`, `no leaks found`, exit 0  |
| Historial completo: `--log-opts="--all"`                      | `leaks found: 1` (regla `github-pat`), exit 1 |

## Decisión

El job `secretos` deja de usar `gitleaks-action` y ejecuta el binario oficial de gitleaks:

- Versión fijada: `8.30.1`, compilada en marzo de 2026.
- Integridad: antes de ejecutarlo se verifica el SHA-256 del archivo publicado (`551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`) contra el `checksums.txt` oficial del release. Si no coincide, el job falla.
- Alcance: `gitleaks git --log-opts="--all"` sobre un checkout con `fetch-depth: 0`. Escanea los commits alcanzables desde las referencias disponibles en ese checkout, incluidos los que entran por merges, tanto en pushes a `main` como en pull requests. Ver "Cobertura real".
- Permisos: el job vuelve a `contents: read`, heredado del workflow. Ya no necesita `pull-requests: read` ni `GITHUB_TOKEN`.

## Cobertura real

`--all` recorre solo las referencias que existen localmente en el runner. La cobertura depende de lo que descarga `actions/checkout`, no de todo lo que existe en GitHub. Según los logs de este repositorio, con `fetch-depth: 0` el checkout trae:

- Todas las ramas del repositorio (`+refs/heads/*:refs/remotes/origin/*`). En las corridas de M1 aparecieron las 6 ramas existentes.
- Todas las etiquetas (`+refs/tags/*:refs/tags/*`).
- En un pull request, la referencia de merge de ese PR (`refs/remotes/pull/<n>/merge`).

**Queda fuera del escaneo:**

- Las referencias de otros pull requests y las ramas de forks.
- Las ramas ya borradas y los commits que no son alcanzables desde ninguna referencia descargada.
- Cualquier cambio en el comportamiento de `actions/checkout` que reduzca lo que se descarga. Si se actualiza esa acción, hay que revisar en el log del job `secretos` las líneas `[new branch]`.

Para el objetivo de M1, detectar secretos en pushes y merges a `main` y en pull requests, esta cobertura alcanza: el commit que se integra siempre es alcanzable desde la referencia que se escanea. No es un escaneo de "todo GitHub".

**Prueba negativa con el mismo workflow:** el run `39462079312` se lanzó con "Use workflow from: `m1/prueba-secreto-falso`". El `ci.yml` de ese commit (`c289d42d`) es el mismo blob git que el del commit auditado `18c8e74` (`8e2de35b8ebfdbf390d3bf61058ec6f54a103287`).

## Consecuencias

- Cada corrida escanea todo el historial. Hoy tarda menos de un segundo; si el repositorio crece mucho, se revisa.
- Para actualizar gitleaks hay que cambiar la versión y el SHA-256 juntos. Dependabot no ve este binario, así que la revisión es manual.
- Se pierde el reporte SARIF como artefacto y el resumen de la acción. El resultado queda en el log del job.
- Un secreto en cualquier rama descargada hace fallar el CI de todas las ramas hasta que se limpie. Es intencional.

## Alternativas descartadas

- **Mantener la acción y agregar un segundo escaneo:** duplica herramientas y deja dos fuentes de verdad.
- **Escanear solo `HEAD` sin `--all`:** no cubre ramas abiertas, como las de Dependabot.
