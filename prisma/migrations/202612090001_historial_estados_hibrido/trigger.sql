-- Trigger de historial de estados de embargos.
-- Debe ejecutarse solo (CREATE TRIGGER debe ser la primera sentencia del lote).

CREATE OR ALTER TRIGGER [dbo].[trg_ret_hist_estado]
ON [dbo].[RETENCIONES_EMBARGO]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @usr int = TRY_CAST(SESSION_CONTEXT(N'usuario_id') AS int);
    DECLARE @motivo nvarchar(300) = CAST(SESSION_CONTEXT(N'motivo') AS nvarchar(300));
    DECLARE @ahora datetime2(3) = SYSUTCDATETIME();

    -- Cerrar la fila abierta anterior cuando el estado cambió.
    UPDATE h
       SET h.[FECHA_HASTA] = @ahora,
           h.[USUARIO_MODIFICACION] = COALESCE(@usr, i.[USUARIO_ULTIMA_MODIFICACION]),
           h.[MOTIVO] = COALESCE(h.[MOTIVO], i.[MOTIVO_BAJA])
      FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h
      JOIN inserted i ON i.[ID_EMBARGO] = h.[ID_EMBARGO]
      JOIN deleted  d ON d.[ID_EMBARGO] = i.[ID_EMBARGO]
     WHERE h.[FECHA_HASTA] IS NULL
       AND i.[ESTADO] <> d.[ESTADO];

    -- Insertar la fila del estado nuevo (alta o cambio).
    -- La fila del estado actual queda abierta (FECHA_HASTA = NULL) incluso
    -- para BAJA / CANCELADO: el intervalo representa "desde cuándo" rige ese
    -- estado. Se cierra recién cuando el embargo cambia a otro estado.
    INSERT INTO [dbo].[RETENCIONES_HISTORIAL_ESTADO]
        ([ID_EMBARGO], [ID_ESTADO_RETENCION], [FECHA_DESDE], [FECHA_HASTA], [USUARIO_MODIFICACION], [MOTIVO])
    SELECT
        i.[ID_EMBARGO],
        c.[ID_ESTADO_RETENCION],
        CASE WHEN d.[ID_EMBARGO] IS NULL
             THEN COALESCE(i.[FECHA_ALTA], @ahora)
             ELSE @ahora
        END,
        NULL,
        COALESCE(@usr, i.[USUARIO_ULTIMA_MODIFICACION], i.[USUARIO_CREACION]),
        COALESCE(@motivo, CASE WHEN i.[ESTADO] IN (N'BAJA', N'CANCELADO') THEN i.[MOTIVO_BAJA] ELSE NULL END)
      FROM inserted i
      LEFT JOIN deleted d ON d.[ID_EMBARGO] = i.[ID_EMBARGO]
      JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] c ON c.[NOMBRE] = i.[ESTADO]
     WHERE d.[ID_EMBARGO] IS NULL OR i.[ESTADO] <> d.[ESTADO];
END
