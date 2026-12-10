-- Paso 1/2: preparar la tabla.
-- Backup del estado, quitar trigger/índices/FK/default viejos y agregar
-- ID_ESTADO_RETENCION como columna nullable.
--
-- Ejecutar con la aplicación detenida:
--   npx prisma db execute --file prisma/migrations/202612100001_embargo_estado_id/01_prepare.sql --schema prisma/schema.prisma

SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.RETENCIONES_EMBARGO_ESTADO_BAK_20261210', N'U') IS NOT NULL
    DROP TABLE [dbo].[RETENCIONES_EMBARGO_ESTADO_BAK_20261210];

IF COL_LENGTH(N'dbo.RETENCIONES_EMBARGO', N'ESTADO') IS NOT NULL
BEGIN
    SELECT [ID_EMBARGO], [ESTADO]
      INTO [dbo].[RETENCIONES_EMBARGO_ESTADO_BAK_20261210]
      FROM [dbo].[RETENCIONES_EMBARGO];
END

BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.trg_ret_hist_estado', N'TR') IS NOT NULL
    DROP TRIGGER [dbo].[trg_ret_hist_estado];

IF EXISTS (
    SELECT 1 FROM sys.indexes
     WHERE name = N'uq_embargo_activo_por_agente'
       AND object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
)
    DROP INDEX [uq_embargo_activo_por_agente] ON [dbo].[RETENCIONES_EMBARGO];

IF EXISTS (
    SELECT 1 FROM sys.indexes
     WHERE name = N'idx_embargo_estado'
       AND object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
)
    DROP INDEX [idx_embargo_estado] ON [dbo].[RETENCIONES_EMBARGO];

DECLARE @fkEstado sysname;
SELECT TOP 1 @fkEstado = fk.name
  FROM sys.foreign_keys fk
  JOIN sys.foreign_key_columns fkc
    ON fkc.constraint_object_id = fk.object_id
 WHERE fk.parent_object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
   AND COL_NAME(fkc.parent_object_id, fkc.parent_column_id) = N'ESTADO';
IF @fkEstado IS NOT NULL
    EXEC(N'ALTER TABLE [dbo].[RETENCIONES_EMBARGO] DROP CONSTRAINT [' + @fkEstado + N']');

DECLARE @defaultEstado sysname;
SELECT TOP 1 @defaultEstado = dc.name
  FROM sys.default_constraints dc
  JOIN sys.columns c
    ON c.object_id = dc.parent_object_id
   AND c.column_id = dc.parent_column_id
 WHERE dc.parent_object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
   AND c.name = N'ESTADO';
IF @defaultEstado IS NOT NULL
    EXEC(N'ALTER TABLE [dbo].[RETENCIONES_EMBARGO] DROP CONSTRAINT [' + @defaultEstado + N']');

IF COL_LENGTH(N'dbo.RETENCIONES_EMBARGO', N'ID_ESTADO_RETENCION') IS NULL
    ALTER TABLE [dbo].[RETENCIONES_EMBARGO] ADD [ID_ESTADO_RETENCION] INT NULL;

COMMIT TRANSACTION;
