# Seguridad

Referencia: **OWASP ASVS 5.0**. El detalle de cada control de B0 está en [docs/seguridad/ASVS-B0.md](docs/seguridad/ASVS-B0.md).

## Reportar un problema

Usá "Report a vulnerability" en la pestaña Security de GitHub, no un issue público.

## Reglas permanentes

1. **Datos:** solo datos sintéticos (`DATA_MODE=DEMO`). Ningún código consume, consulta ni descarga datos de BYMA. Una prueba automática falla si aparecen sus hosts en el código.
2. **Secretos:** nunca en el repositorio. Los archivos `.env*` están excluidos (salvo `.env.example`, sin valores reales). Las variables `NEXT_PUBLIC_*` llegan al navegador: nunca se usan para secretos. En B0 no hay secretos.
3. **Dependencias:** solo las necesarias. Cada dependencia nueva se justifica en el pull request.
4. **CI:** permisos mínimos (`contents: read`), acciones fijadas por hash de commit, `persist-credentials: false`. Gitleaks corre como binario oficial verificado por SHA-256 y escanea el historial de todas las referencias descargadas en el checkout (cobertura detallada en la decisión 0006).

## Plazos de remediación de dependencias (ASVS 15.1.1)

| Severidad | Plazo máximo para corregir o mitigar |
| --------- | ------------------------------------ |
| Crítica   | 48 horas                             |
| Alta      | 7 días                               |
| Media     | 30 días                              |
| Baja      | Próxima actualización programada     |

El CI bloquea cualquier vulnerabilidad alta o crítica (`npm audit --audit-level=high`), así que en la práctica no pueden entrar a la rama principal. Si una vulnerabilidad no tiene versión corregida, se reemplaza el paquete o se documenta una excepción con fecha de revisión en `docs/decisiones/`.

Dependabot revisa npm y GitHub Actions una vez por semana.

## Inventario de componentes (ASVS 15.1.2)

`package-lock.json` fija cada versión instalada y su origen (registro público de npm). Para generar un SBOM en formato CycloneDX:

```bash
npm sbom --sbom-format cyclonedx > sbom.json
```
