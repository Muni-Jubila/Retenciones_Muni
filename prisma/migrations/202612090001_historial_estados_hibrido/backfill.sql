-- Reconciliación del historial de estados y creación del índice único filtrado.
-- Invariante: cada embargo tiene exactamente UNA fila abierta (FECHA_HASTA NULL)
-- y esa fila corresponde a su estado actual. Vale también para BAJA/CANCELADO:
-- el intervalo indica desde cuándo rige ese estado.
--
-- Idempotente. Ejecutar después de trigger.sql.

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'tempdb..#ult') IS NOT NULL DROP TABLE #ult;

SELECT h.[ID_HISTORIAL_ESTADO], h.[ID_EMBARGO], h.[ID_ESTADO_RETENCION],
       h.[FECHA_DESDE], h.[FECHA_HASTA],
       ROW_NUMBER() OVER (
         PARTITION BY h.[ID_EMBARGO]
         ORDER BY h.[FECHA_DESDE] DESC, h.[ID_HISTORIAL_ESTADO] DESC
       ) AS rn
  INTO #ult
  FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h;

-- A. Cerrar filas abiertas que no son la última o que no coinciden con el estado actual.
UPDATE h
   SET h.[FECHA_HASTA] = CASE
         WHEN SYSUTCDATETIME() < h.[FECHA_DESDE] THEN h.[FECHA_DESDE]
         ELSE SYSUTCDATETIME()
       END,
       h.[USUARIO_MODIFICACION] = COALESCE(h.[USUARIO_MODIFICACION], e.[USUARIO_ULTIMA_MODIFICACION], e.[USUARIO_CREACION])
  FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h
  JOIN #ult u ON u.[ID_EMBARGO] = h.[ID_EMBARGO] AND u.rn = 1
  JOIN [dbo].[RETENCIONES_EMBARGO] e ON e.[ID_EMBARGO] = h.[ID_EMBARGO]
  JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] s ON s.[NOMBRE] = e.[ESTADO]
 WHERE h.[FECHA_HASTA] IS NULL
   AND (
     h.[ID_HISTORIAL_ESTADO] <> u.[ID_HISTORIAL_ESTADO]
     OR h.[ID_ESTADO_RETENCION] <> s.[ID_ESTADO_RETENCION]
   );

-- B. Reabrir la última fila si coincide con el estado actual y no hay otra abierta.
UPDATE h
   SET h.[FECHA_HASTA] = NULL
  FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h
  JOIN #ult u ON u.[ID_HISTORIAL_ESTADO] = h.[ID_HISTORIAL_ESTADO]
  JOIN [dbo].[RETENCIONES_EMBARGO] e ON e.[ID_EMBARGO] = h.[ID_EMBARGO]
  JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] s ON s.[NOMBRE] = e.[ESTADO]
 WHERE u.[ID_ESTADO_RETENCION] = s.[ID_ESTADO_RETENCION]
   AND h.[FECHA_HASTA] IS NOT NULL
   AND NOT EXISTS (
     SELECT 1
       FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h2
      WHERE h2.[ID_EMBARGO] = h.[ID_EMBARGO]
        AND h2.[FECHA_HASTA] IS NULL
   );

-- C. Insertar la fila abierta del estado actual para los embargos que no tengan una.
INSERT INTO [dbo].[RETENCIONES_HISTORIAL_ESTADO]
    ([ID_EMBARGO], [ID_ESTADO_RETENCION], [FECHA_DESDE], [FECHA_HASTA], [USUARIO_MODIFICACION], [MOTIVO])
SELECT
    e.[ID_EMBARGO],
    s.[ID_ESTADO_RETENCION],
    COALESCE(u.[FECHA_HASTA], u.[FECHA_DESDE], e.[FECHA_ALTA], SYSUTCDATETIME()),
    NULL,
    COALESCE(e.[USUARIO_ULTIMA_MODIFICACION], e.[USUARIO_CREACION]),
    CASE WHEN e.[ESTADO] IN (N'BAJA', N'CANCELADO') THEN e.[MOTIVO_BAJA] ELSE NULL END
  FROM [dbo].[RETENCIONES_EMBARGO] e
  JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] s ON s.[NOMBRE] = e.[ESTADO]
  LEFT JOIN #ult u ON u.[ID_EMBARGO] = e.[ID_EMBARGO] AND u.rn = 1
 WHERE NOT EXISTS (
     SELECT 1
       FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h
      WHERE h.[ID_EMBARGO] = e.[ID_EMBARGO]
        AND h.[FECHA_HASTA] IS NULL
   );

-- Verificaciones antes de confirmar.
IF EXISTS (
    SELECT 1
      FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO]
     WHERE [FECHA_HASTA] IS NULL
     GROUP BY [ID_EMBARGO]
    HAVING COUNT(*) > 1
)
BEGIN
    THROW 51000, 'Hay más de una fila abierta de historial por embargo. Se cancela la reconciliación.', 1;
END

IF EXISTS (
    SELECT 1
      FROM [dbo].[RETENCIONES_EMBARGO] e
     WHERE NOT EXISTS (
         SELECT 1
           FROM [dbo].[RETENCIONES_HISTORIAL_ESTADO] h
           JOIN [dbo].[RETENCIONES_ESTADO_RETENCION] s
             ON s.[ID_ESTADO_RETENCION] = h.[ID_ESTADO_RETENCION]
          WHERE h.[ID_EMBARGO] = e.[ID_EMBARGO]
            AND h.[FECHA_HASTA] IS NULL
            AND s.[NOMBRE] = e.[ESTADO]
       )
)
BEGIN
    THROW 51001, 'Hay embargos sin una fila abierta que coincida con su estado actual.', 1;
END

IF NOT EXISTS (
    SELECT 1
      FROM sys.indexes
     WHERE name = N'uq_ret_hist_abierto'
       AND object_id = OBJECT_ID(N'dbo.RETENCIONES_HISTORIAL_ESTADO')
)
BEGIN
    CREATE UNIQUE INDEX [uq_ret_hist_abierto]
        ON [dbo].[RETENCIONES_HISTORIAL_ESTADO] ([ID_EMBARGO])
        WHERE [FECHA_HASTA] IS NULL;
END

DROP TABLE #ult;

COMMIT TRANSACTION;
