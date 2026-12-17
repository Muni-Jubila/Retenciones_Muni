# Migración: quitar PORCENTAJE y MARCA_ESPECIAL de embargos

Elimina de `RETENCIONES_EMBARGO` las columnas legacy `PORCENTAJE` y
`MARCA_ESPECIAL`. Ambos campos no tenían datos cargados (todos NULL/0) y
`MARCA_ESPECIAL` no se usaba en ninguna funcionalidad.

## Ejecución

```bash
npx prisma db execute --file prisma/migrations/202612170001_embargo_quitar_porcentaje_marca/migration.sql --schema prisma/schema.prisma
npx prisma generate
npm run build
```
