/**
 * Utilidades para la Cuenta N° judicial.
 *
 * El formato fijo es 000000/0: 8 caracteres, con la barra siempre en la
 * posición 7 (6 dígitos, barra y 1 dígito).
 */

function onlyDigits(value: string): string {
  return value.replace(/\D/g, '')
}

/**
 * Normaliza una cuenta al formato 000000/0.
 *
 * - Si ya trae barra, respeta la parte izquierda (hasta 6 dígitos) y la
 *   derecha (1 dígito), completando con ceros a la izquierda si falta.
 * - Si viene sin barra (por ejemplo desde un PDF), completa con ceros a la
 *   izquierda hasta 8 caracteres y reemplaza el carácter 7 por la barra.
 *   Ej.: "8109408" -> "081094/8"; "67026401" -> "670264/1".
 * - Si no tiene dígitos (valores viejos como "NUEVA"), devuelve el texto tal cual.
 */
export function normalizarCuenta(value: string | null | undefined): string {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  if (raw.includes('/')) {
    const [leftRaw, rightRaw = ''] = raw.split('/')
    const leftDigits = onlyDigits(leftRaw)
    const rightDigits = onlyDigits(rightRaw)
    if (!leftDigits && !rightDigits) return raw
    const left = leftDigits.slice(-6).padStart(6, '0')
    const right = rightDigits.slice(0, 1) || '0'
    return `${left}/${right}`
  }

  const digits = onlyDigits(raw)
  if (!digits) return raw
  const padded = digits.slice(-8).padStart(8, '0')
  return `${padded.slice(0, 6)}/${padded[7]}`
}

/**
 * Máscara progresiva para el campo de Cuenta N°.
 * Mientras se escribe no completa con ceros; al llegar a 7/8 dígitos aplica
 * el formato con barra.
 */
export function formatearCuentaInput(value: string): string {
  const raw = String(value ?? '')
  if (!raw.trim()) return ''

  if (raw.includes('/')) {
    const [leftRaw, rightRaw = ''] = raw.split('/')
    const left = onlyDigits(leftRaw).slice(0, 6)
    const right = onlyDigits(rightRaw).slice(0, 1)
    return `${left}/${right}`
  }

  const digits = onlyDigits(raw)
  if (!digits) return ''
  if (digits.length <= 6) return digits
  if (digits.length === 7) return `${digits.slice(0, 6)}/${digits[6]}`
  return normalizarCuenta(digits)
}

/** true si la cuenta ya tiene exactamente el formato 000000/0. */
export function esCuentaCompleta(value: string | null | undefined): boolean {
  return /^\d{6}\/\d$/.test(String(value ?? '').trim())
}
