# Historial de estados de embargos (modelo híbrido)

> Nota: esta migración se aplicó antes de reemplazar `ESTADO` por
> `ID_ESTADO_RETENCION`. No volver a ejecutarla después de
> `202612100001_embargo_estado_id`.

- `migration.sql`: migración completa e idempotente (trigger + reconciliación + índice).
- `trigger.sql`: solo el trigger `trg_ret_hist_estado`.
- `backfill.sql`: solo la reconciliación del historial y el índice `uq_ret_hist_abierto`.

## Invariante

Cada embargo tiene exactamente una fila abierta (`FECHA_HASTA IS NULL`) en
`RETENCIONES_HISTORIAL_ESTADO`, y esa fila corresponde a su estado actual. Vale
también para `BAJA` y `CANCELADO`: el intervalo indica desde cuándo rige ese
estado y se cierra cuando el embargo cambia a otro.

## Aplicación en SQL Server

```bash
npx prisma db execute --file prisma/migrations/202612090001_historial_estados_hibrido/migration.sql --schema prisma/schema.prisma
```

Antes de aplicar se guardó el historial original en:

```text
dbo.RETENCIONES_HISTORIAL_ESTADO_BAK_20261209
```

Se puede eliminar esa tabla cuando la migración esté validada en producción.
