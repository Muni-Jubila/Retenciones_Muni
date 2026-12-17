# Migración: quitar TIPO_PROCESO de embargos

Elimina de `RETENCIONES_EMBARGO` la columna legacy `TIPO_PROCESO`.

## Ejecución

```bash
npx prisma db execute --file prisma/migrations/202612170002_embargo_quitar_tipo_proceso/migration.sql --schema prisma/schema.prisma
npx prisma generate
npm run build
```
