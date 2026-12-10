# Migración: ESTADO varchar → ID_ESTADO_RETENCION

Reemplaza `RETENCIONES_EMBARGO.ESTADO` (nombre del estado) por
`ID_ESTADO_RETENCION` (FK a `RETENCIONES_ESTADO_RETENCION.ID_ESTADO_RETENCION`).

## Ejecución (SQL Server, con la aplicación detenida)

```bash
npx prisma db execute --file prisma/migrations/202612100001_embargo_estado_id/01_prepare.sql --schema prisma/schema.prisma
npx prisma db execute --file prisma/migrations/202612100001_embargo_estado_id/02_backfill.sql --schema prisma/schema.prisma
npx prisma db execute --file prisma/migrations/202612100001_embargo_estado_id/trigger.sql --schema prisma/schema.prisma
```

- `01_prepare.sql`: backup en `RETENCIONES_EMBARGO_ESTADO_BAK_20261210`, quita
  trigger/índices/FK/default viejos y agrega la columna nueva nullable.
- `02_backfill.sql`: completa los IDs, valida, crea la FK, elimina `ESTADO` y
  recrea los índices (incluido el único filtrado de embargo activo).
- `trigger.sql`: recrea `trg_ret_hist_estado` usando el ID.

Luego regenerar el cliente y compilar:

```bash
npx prisma generate
npm run build
```
