import { moneyToInput, type EmbargoInput } from '@/lib/embargos'
import { normalizarCuenta } from '@/lib/cuenta'
import type { DatosOficio } from '@/lib/oficio-parser'

/** Convierte los datos detectados en el PDF a valores del formulario de embargo. */
export function oficioToPrefill(datos: DatosOficio): Partial<EmbargoInput> {
  const prefill: Partial<EmbargoInput> = {}
  if (datos.autos) prefill.autos = datos.autos
  if (datos.expediente) prefill.expediente = datos.expediente
  if (datos.fechaExpediente) prefill.fechaExpediente = datos.fechaExpediente
  if (datos.cuenta) {
    const cuenta = normalizarCuenta(datos.cuenta)
    if (cuenta) prefill.cuenta = cuenta
  }
  if (datos.cbu) prefill.cbu = datos.cbu
  if (datos.sucursal) prefill.sucursal = datos.sucursal
  if (datos.juez) prefill.juez = datos.juez
  // El campo “Juez” del formulario guarda el nombre del juez detectado en el
  // cierre del oficio. Si no aparece, queda vacío para completarlo manualmente.
  prefill.secretaria = datos.juezNombre
  if (datos.numeroOficio) prefill.numeroOficio = datos.numeroOficio
  if (datos.monto > 0) prefill.deuda = moneyToInput(datos.monto)
  return prefill
}

/**
 * Genera el alta completa de un embargo a partir del oficio y el agente
 * detectado. Los campos que no vienen en el PDF quedan vacíos para que el
 * servidor aplique los valores automáticos (estado, expediente de retenciones).
 */
export function oficioToEmbargoInput(datos: DatosOficio, idAgente: number): EmbargoInput {
  return {
    idAgente,
    estado: '',
    autos: '',
    expediente: '',
    expedienteRetenciones: '',
    fechaExpediente: '',
    cuenta: '',
    cbu: '',
    numeroOficio: '',
    sucursal: '',
    juez: '',
    instancia: '',
    nomenclatura: '',
    tipoProceso: '',
    secretaria: '',
    deuda: '',
    importeMensual: '',
    porcentaje: '',
    marcaEspecial: '',
    observaciones: '',
    ...oficioToPrefill(datos),
  }
}
