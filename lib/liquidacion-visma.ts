import ExcelJS from 'exceljs'

/**
 * Archivo de interfaz para VISMA (liquidación de sueldos) / Pago de Haberes.
 *
 * Columnas: CUIL del titular, CBU/CVU y monto a descontar.
 * Una fila por agente con el saldo pendiente del embargo activo o, si no tiene
 * uno activo, de su embargo en espera más antiguo con saldo pendiente.
 */

export interface FilaLiquidacionVisma {
  cuil: string
  cbu: string
  monto: number
}

const ENCABEZADOS = [
  'CUIL DEL TITULAR / BENEFICIARIO',
  'CBU / CVU',
  'MONTO',
]

const COLOR_ENCABEZADO = 'FF009688'
const BORDE_ENCABEZADO = { style: 'thin' as const, color: { argb: 'FFFFFFFF' } }

export async function generarExcelLiquidacionVisma(filas: FilaLiquidacionVisma[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const hoja = workbook.addWorksheet('Pago de Haberes', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  hoja.columns = [
    { width: 38 },
    { width: 34 },
    { width: 24 },
  ]

  const encabezado = hoja.addRow(ENCABEZADOS)
  encabezado.height = 28
  encabezado.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Calibri' }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ENCABEZADO } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false }
    cell.border = {
      top: BORDE_ENCABEZADO,
      left: BORDE_ENCABEZADO,
      bottom: BORDE_ENCABEZADO,
      right: BORDE_ENCABEZADO,
    }
  })

  for (const fila of filas) {
    const row = hoja.addRow([null, null, null])

    const cuilCell = row.getCell(1)
    cuilCell.value = fila.cuil || null
    cuilCell.numFmt = '@'
    cuilCell.alignment = { horizontal: 'center' }

    const cbuCell = row.getCell(2)
    cbuCell.value = fila.cbu || null
    cbuCell.numFmt = '@'
    cbuCell.alignment = { horizontal: 'center' }

    const montoCell = row.getCell(3)
    montoCell.value = Number(fila.monto.toFixed(2))
    montoCell.numFmt = '#,##0.00'
    montoCell.alignment = { horizontal: 'right' }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
