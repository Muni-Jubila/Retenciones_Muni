# Migración: CBU y N° de oficio en embargos

Agrega las columnas `CBU` y `NRO_OFICIO` a `RETENCIONES_EMBARGO` y un índice
sobre `NRO_OFICIO` para detectar oficios repetidos.

## Ejecución

```bash
npx prisma db execute --file prisma/migrations/202612160001_embargo_cbu_oficio/migration.sql --schema prisma/schema.prisma
npx prisma generate
npm run build
```

Opcionalmente, para recuperar el N° de oficio de embargos viejos que lo tenían
guardado en `OBSERVACIONES` con el formato "Oficio judicial N° ...", ejecutar
el backfill incluido en `backfill_nro_oficio.sql`.
