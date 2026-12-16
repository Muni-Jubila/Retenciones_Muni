-- Backfill opcional: recupera el N° de oficio guardado en OBSERVACIONES
-- con el formato "Oficio judicial N° 145786883." de los embargos cargados
-- antes de existir la columna NRO_OFICIO.

;WITH origen AS (
  SELECT
    ID_EMBARGO,
    SUBSTRING(
      OBSERVACIONES,
      CHARINDEX(N'Oficio judicial N', OBSERVACIONES) + LEN(N'Oficio judicial N'),
      100
    ) AS resto
  FROM dbo.RETENCIONES_EMBARGO
  WHERE NRO_OFICIO IS NULL
    AND OBSERVACIONES LIKE N'%Oficio judicial N%'
),
limpio AS (
  SELECT
    ID_EMBARGO,
    LTRIM(RTRIM(SUBSTRING(
      resto,
      PATINDEX(N'%[0-9A-Za-z]%', resto),
      100
    ))) AS resto
  FROM origen
)
UPDATE e
SET e.NRO_OFICIO = SUBSTRING(
  l.resto,
  1,
  PATINDEX(N'%[^0-9A-Za-z/-]%', l.resto + N' ') - 1
)
FROM dbo.RETENCIONES_EMBARGO e
JOIN limpio l ON l.ID_EMBARGO = e.ID_EMBARGO
WHERE LEN(l.resto) > 0;
