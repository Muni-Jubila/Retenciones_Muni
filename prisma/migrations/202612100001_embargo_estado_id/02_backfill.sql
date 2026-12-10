-- Paso 2/2: backfill, FK, eliminación de ESTADO e índices.
-- Ejecutar después de 01_prepare.sql y antes de trigger.sql.

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'dbo.RETENCIONES_EMBARGO', N'ESTADO') IS NOT NULL
BEGIN
    UPDATE e
       SET e.[ID_ESTADO_RETENCION] = s.[ID_ESTADO_RETENCION]
      FROM [dbo].[RETENCIONES_EMBARGO] e
      JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] s
        ON s.[NOMBRE] = e.[ESTADO]
     WHERE e.[ID_ESTADO_RETENCION] IS NULL;
END

IF EXISTS (
    SELECT 1 FROM [dbo].[RETENCIONES_EMBARGO]
     WHERE [ID_ESTADO_RETENCION] IS NULL
)
    THROW 51000, 'Hay embargos sin ID_ESTADO_RETENCION. Se cancela la migración.', 1;

ALTER TABLE [dbo].[RETENCIONES_EMBARGO]
    ALTER COLUMN [ID_ESTADO_RETENCION] INT NOT NULL;

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
     WHERE name = N'fk_ret_embargo_estado_id'
       AND parent_object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
)
    ALTER TABLE [dbo].[RETENCIONES_EMBARGO]
        ADD CONSTRAINT [fk_ret_embargo_estado_id]
        FOREIGN KEY ([ID_ESTADO_RETENCION])
        REFERENCES [dbo].[RETENCIONES_ESTADO_RETENCION] ([ID_ESTADO_RETENCION]);

IF COL_LENGTH(N'dbo.RETENCIONES_EMBARGO', N'ESTADO') IS NOT NULL
    ALTER TABLE [dbo].[RETENCIONES_EMBARGO] DROP COLUMN [ESTADO];

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
     WHERE name = N'idx_embargo_estado'
       AND object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
)
    CREATE INDEX [idx_embargo_estado]
        ON [dbo].[RETENCIONES_EMBARGO] ([ID_ESTADO_RETENCION], [BIT_BORRADO]);

DECLARE @estadoActivo int;
SELECT @estadoActivo = [ID_ESTADO_RETENCION]
  FROM [dbo].[RETENCIONES_ESTADO_RETENCION]
 WHERE [NOMBRE] = N'ACTIVO';

IF @estadoActivo IS NULL
    THROW 51001, 'No existe el estado ACTIVO en RETENCIONES_ESTADO_RETENCION.', 1;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
     WHERE name = N'uq_embargo_activo_por_agente'
       AND object_id = OBJECT_ID(N'dbo.RETENCIONES_EMBARGO')
)
BEGIN
    DECLARE @sqlIndice nvarchar(max) =
        N'CREATE UNIQUE INDEX [uq_embargo_activo_por_agente]
            ON [dbo].[RETENCIONES_EMBARGO] ([ID_AGENTE])
            WHERE [BIT_BORRADO] = (0) AND [ID_ESTADO_RETENCION] = ' +
        CAST(@estadoActivo AS nvarchar(10));
    EXEC sys.sp_executesql @sqlIndice;
END

COMMIT TRANSACTION;
