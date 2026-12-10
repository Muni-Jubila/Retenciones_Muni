'use server'

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireAuthenticatedSession } from '@/lib/auth-session'
import { logServerError } from '@/lib/safe-error'
import { composeFullName, dbDateToStr, mapEmpleado, type Empleado } from '@/lib/empleados'
import type { FilaLiquidacionVisma } from '@/lib/liquidacion-visma'
import { getDateValidationError } from '@/lib/format-utils'
import { fechaBuenosAires, rangoDiaBuenosAires, rangoPeriodoBuenosAires } from '@/lib/timezone'
import { conAuditoria, establecerMotivoAuditoria } from '@/lib/auditoria'
import {
  ESTADOS_EMBARGO,
  formatExpedienteRetenciones,
  formatMoney,
  ordenarEmbargos,
  periodoActual,
  periodoLabel,
  periodoSiguiente,
  parseExpedienteRetenciones,
  parseMoneyInput,
  roundMoney,
  SALARIO_MINIMO_DEFAULT,
  toCsv,
  type ConsultaEmbargosFiltros,
  type ConsultaRangoFiltros,
  type Embargo,
  type EmbargoInput,
  type EstadoEmbargo,
  type ResumenRetencion,
  type RetencionEmbargo,
  type RetencionInput,
} from '@/lib/embargos'

const includeEmbargo = {
  DATOS_PERSONALES_AGENTE_JUBILA: {
    select: {
      DNI_AGENTE: true,
      APELLIDO_AGENTE: true,
      SEGUNDO_APELLIDO_AGENTE: true,
      NOMBRE_AGENTE: true,
      SEGUNDO_NOMBRE_AGENTE: true,
      PROGRAMA: true,
      SECRETARIA: true,
      CARGO: true,
    },
  },
  RETENCION_EMBARGO: {
    orderBy: { PERIODO: 'asc' as const },
  },
} as const

type EmbargoDb = Prisma.EMBARGOGetPayload<{ include: typeof includeEmbargo }>
type RetencionDb = Prisma.RETENCION_EMBARGOGetPayload<Record<string, never>>

function decimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(roundMoney(value).toFixed(2))
}

type RetencionMontos = {
  RETENCION_MENSUAL: Prisma.Decimal | number | null
  RETENCION_SUELDO?: Prisma.Decimal | number | null
  RETENCION_REFRIGERIO?: Prisma.Decimal | number | null
}

/**
 * Importe efectivo de una retención. El total se guarda en RETENCION_MENSUAL;
 * para registros viejos sin total se usa la suma del desglose manual.
 */
function montoRetenido(retencion: RetencionMontos): number {
  const mensual = Number(retencion.RETENCION_MENSUAL ?? 0)
  if (mensual > 0) return roundMoney(mensual)
  return roundMoney(Number(retencion.RETENCION_SUELDO ?? 0) + Number(retencion.RETENCION_REFRIGERIO ?? 0))
}

function parseDate(value: string): Date | null {
  const parts = value.trim().split('/')
  if (parts.length !== 3) return null
  const [day, month, year] = parts.map(Number)
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) return null
  return new Date(Date.UTC(year, month - 1, day))
}

function mapRetencion(fila: RetencionDb): RetencionEmbargo {
  const sueldo = Number(fila.SUELDO)
  const refrigerio = Number(fila.REFRIGERIO)
  const retencionMensualGuardada = Number(fila.RETENCION_MENSUAL)
  let retencionSueldo = Number(fila.RETENCION_SUELDO ?? 0)
  let retencionRefrigerio = Number(fila.RETENCION_REFRIGERIO ?? 0)
  // Registros anteriores al desglose manual: se muestra el total en sueldo
  // para no perder el importe al editarlos.
  if (retencionSueldo === 0 && retencionRefrigerio === 0 && retencionMensualGuardada > 0) {
    retencionSueldo = retencionMensualGuardada
  }
  const retencionMensual =
    retencionMensualGuardada > 0
      ? retencionMensualGuardada
      : roundMoney(retencionSueldo + retencionRefrigerio)

  return {
    id: fila.ID_RETENCION,
    idEmbargo: fila.ID_EMBARGO,
    periodo: fila.PERIODO,
    sueldo,
    refrigerio,
    retencionSueldo,
    retencionRefrigerio,
    salarioMinimo: Number(fila.SALARIO_MINIMO ?? SALARIO_MINIMO_DEFAULT),
    retencionMensual,
    saldo: Number(fila.SALDO),
    devolucion: Number(fila.DEVOLUCION),
    observaciones: fila.OBSERVACIONES ?? '',
    fechaRegistro: fechaBuenosAires(fila.FECHA_REGISTRO),
  }
}

function mapEmbargo(fila: EmbargoDb): Embargo {
  const retenciones = [...fila.RETENCION_EMBARGO].sort((a, b) => a.PERIODO.localeCompare(b.PERIODO))
  const deuda = Number(fila.DEUDA)
  const totalRetenido = roundMoney(
    retenciones.reduce((acc, item) => acc + montoRetenido(item), 0),
  )
  const totalDevuelto = roundMoney(
    retenciones.reduce((acc, item) => acc + Number(item.DEVOLUCION), 0),
  )
  const ultima = retenciones[retenciones.length - 1]
  const saldoActual = Number(fila.SALDO_ACTUAL)

  return {
    id: fila.ID_EMBARGO,
    idAgente: fila.ID_AGENTE,
    dni: fila.DATOS_PERSONALES_AGENTE_JUBILA.DNI_AGENTE ?? '',
    agente: composeFullName({
      apellido: fila.DATOS_PERSONALES_AGENTE_JUBILA.APELLIDO_AGENTE,
      segundoApellido: fila.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_APELLIDO_AGENTE,
      nombre: fila.DATOS_PERSONALES_AGENTE_JUBILA.NOMBRE_AGENTE,
      segundoNombre: fila.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_NOMBRE_AGENTE,
    }),
    estado: (fila.ESTADO as EstadoEmbargo) ?? 'ESPERA',
    autos: fila.AUTOS ?? '',
    expediente: fila.EXPEDIENTE ?? '',
    expedienteRetenciones: formatExpedienteRetenciones(fila.NRO_EXPEDIENTE_RETENCIONES),
    fechaExpediente: dbDateToStr(fila.FECHA_EXPEDIENTE),
    cuenta: fila.CUENTA ?? '',
    sucursal: fila.SUCURSAL ?? '',
    juez: fila.JUEZ ?? '',
    instancia: fila.INSTANCIA ?? '',
    nomenclatura: fila.NOMENCLATURA ?? '',
    tipoProceso: fila.TIPO_PROCESO ?? '',
    secretaria: fila.SECRETARIA ?? '',
    deuda,
    importeMensual: Number(fila.IMPORTE_MENSUAL),
    porcentaje: Number(fila.PORCENTAJE ?? 0),
    marcaEspecial: fila.MARCA_ESPECIAL ?? '',
    observaciones: fila.OBSERVACIONES ?? '',
    fechaAlta: fechaBuenosAires(fila.FECHA_ALTA),
    fechaBaja: fechaBuenosAires(fila.FECHA_BAJA),
    motivoBaja: fila.MOTIVO_BAJA ?? '',
    saldoActual,
    totalRetenido,
    totalDevuelto,
    cantidadRetenciones: retenciones.length,
    primerPeriodo: retenciones[0]?.PERIODO ?? '',
    ultimoPeriodo: ultima?.PERIODO ?? '',
    programa: fila.DATOS_PERSONALES_AGENTE_JUBILA.PROGRAMA ?? '',
    secretariaAgente: fila.DATOS_PERSONALES_AGENTE_JUBILA.SECRETARIA ?? '',
    cargo: fila.DATOS_PERSONALES_AGENTE_JUBILA.CARGO ?? '',
  }
}

function validarEstado(estado: string): EstadoEmbargo | null {
  const found = ESTADOS_EMBARGO.find((item) => item.value === estado)
  return found ? found.value : null
}

function validarEmbargo(input: EmbargoInput): { error?: string; field?: string } {
  if (!Number.isInteger(input.idAgente) || input.idAgente <= 0) {
    return { error: 'Seleccione un agente válido.', field: 'idAgente' }
  }
  if (input.autos.trim().length > 500) return { error: 'Los autos superan los 500 caracteres.', field: 'autos' }
  if (input.expediente.trim() && !/^\d{1,8}$/.test(input.expediente.trim())) {
    return {
      error: 'El Expediente Judicial N° debe contener solo números, con un máximo de 8 dígitos.',
      field: 'expediente',
    }
  }
  if (input.cuenta.trim() && !/^\d{1,8}$/.test(input.cuenta.trim())) {
    return { error: 'La Cuenta N° debe contener solo números, con un máximo de 8 dígitos.', field: 'cuenta' }
  }
  if (input.expedienteRetenciones.trim() && parseExpedienteRetenciones(input.expedienteRetenciones) === null) {
    return { error: 'El Expediente Retenciones N° debe tener el formato 000.000/00 (máximo 8 dígitos).', field: 'expedienteRetenciones' }
  }
  if (input.sucursal.trim().length > 50) return { error: 'La sucursal supera los 50 caracteres.', field: 'sucursal' }
  if (input.juez.trim().length > 255) return { error: 'El juzgado supera los 255 caracteres.', field: 'juez' }
  if (input.secretaria.trim().length > 100) return { error: 'El juez supera los 100 caracteres.', field: 'secretaria' }
  if (/\d/.test(input.secretaria)) return { error: 'El Juez no puede contener números.', field: 'secretaria' }
  if (input.observaciones.trim().length > 1000) return { error: 'Las observaciones superan los 1000 caracteres.', field: 'observaciones' }

  const fechaError = getDateValidationError(input.fechaExpediente, true)
  if (fechaError) return { error: fechaError, field: 'fechaExpediente' }

  const deuda = parseMoneyInput(input.deuda)
  if (deuda < 0) return { error: 'La deuda no puede ser negativa.', field: 'deuda' }
  const importe = parseMoneyInput(input.importeMensual)
  if (importe < 0) return { error: 'El importe mensual no puede ser negativo.', field: 'importeMensual' }
  const porcentaje = parseMoneyInput(input.porcentaje)
  if (porcentaje < 0 || porcentaje > 100) {
    return { error: 'El porcentaje debe estar entre 0 y 100.', field: 'porcentaje' }
  }

  return {}
}

function buildEmbargoData(input: EmbargoInput) {
  return {
    AUTOS: input.autos.trim() || null,
    EXPEDIENTE: input.expediente.trim() || null,
    FECHA_EXPEDIENTE: input.fechaExpediente.trim() ? parseDate(input.fechaExpediente) : null,
    CUENTA: input.cuenta.trim() || null,
    SUCURSAL: input.sucursal.trim() || null,
    JUEZ: input.juez.trim() || null,
    INSTANCIA: input.instancia.trim() || null,
    NOMENCLATURA: input.nomenclatura.trim() || null,
    TIPO_PROCESO: input.tipoProceso.trim() || null,
    SECRETARIA: input.secretaria.trim() || null,
    DEUDA: decimal(parseMoneyInput(input.deuda)),
    IMPORTE_MENSUAL: decimal(parseMoneyInput(input.importeMensual)),
    PORCENTAJE: input.porcentaje.trim() ? decimal(parseMoneyInput(input.porcentaje)) : null,
    MARCA_ESPECIAL: input.marcaEspecial.trim() || null,
    OBSERVACIONES: input.observaciones.trim() || null,
  }
}

function esEstadoCerrado(estado: string): boolean {
  return estado === 'BAJA' || estado === 'CANCELADO'
}

/**
 * El primer embargo de un agente queda ACTIVO; si ya tiene otro vigente o en
 * espera, el nuevo se carga en ESPERA. Los estados no se eligen desde el alta.
 */
async function estadoInicialEmbargo(idAgente: number): Promise<EstadoEmbargo> {
  const anterior = await prisma.eMBARGO.findFirst({
    where: {
      ID_AGENTE: idAgente,
      BIT_BORRADO: false,
      ESTADO: { in: ['ACTIVO', 'ESPERA'] },
    },
    select: { ID_EMBARGO: true },
  })
  return anterior ? 'ESPERA' : 'ACTIVO'
}

/**
 * Activa el siguiente embargo en espera del agente cuando no queda ninguno
 * activo. Devuelve true si activó un registro.
 */
async function activarSiguienteEmbargoEnEspera(idAgente: number, excluirId?: number): Promise<boolean> {
  const activo = await prisma.eMBARGO.findFirst({
    where: {
      ID_AGENTE: idAgente,
      BIT_BORRADO: false,
      ESTADO: 'ACTIVO',
      ...(excluirId ? { ID_EMBARGO: { not: excluirId } } : {}),
    },
    select: { ID_EMBARGO: true },
  })
  if (activo) return false

  const siguiente = await prisma.eMBARGO.findFirst({
    where: {
      ID_AGENTE: idAgente,
      BIT_BORRADO: false,
      ESTADO: 'ESPERA',
      ...(excluirId ? { ID_EMBARGO: { not: excluirId } } : {}),
    },
    orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
    select: { ID_EMBARGO: true },
  })
  if (!siguiente) return false

  try {
    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: siguiente.ID_EMBARGO },
      data: { ESTADO: 'ACTIVO', FECHA_BAJA: null, MOTIVO_BAJA: null },
    })
  } catch (error) {
    // Otro proceso pudo activar un embargo del mismo agente entre la lectura y
    // la escritura. El índice único parcial impide el doble activo.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return false
    }
    throw error
  }
  return true
}

/**
 * Recalcula el saldo de todas las retenciones de un embargo en orden cronológico.
 * El saldo inicial es la deuda y se descuenta cada retención, sumando devoluciones.
 */
async function recalcularSaldos(idEmbargo: number): Promise<number | null> {
  const embargo = await prisma.eMBARGO.findUnique({
    where: { ID_EMBARGO: idEmbargo },
    include: { RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } } },
  })
  if (!embargo) return null

  let saldo = Number(embargo.DEUDA)
  for (const retencion of embargo.RETENCION_EMBARGO) {
    saldo = roundMoney(saldo - montoRetenido(retencion) + Number(retencion.DEVOLUCION))
    if (Number(retencion.SALDO) !== saldo) {
      await prisma.rETENCION_EMBARGO.update({
        where: { ID_RETENCION: retencion.ID_RETENCION },
        data: { SALDO: decimal(saldo) },
      })
    }
  }

  if (saldo <= 0 && (embargo.ESTADO === 'ACTIVO' || embargo.ESTADO === 'ESPERA')) {
    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: idEmbargo },
      data: {
        ESTADO: 'BAJA',
        FECHA_BAJA: new Date(),
        MOTIVO_BAJA: 'Deuda cancelada',
        SALDO_ACTUAL: decimal(saldo),
      },
    })
    await activarSiguienteEmbargoEnEspera(embargo.ID_AGENTE, idEmbargo)
  } else if (
    saldo > 0 &&
    embargo.ESTADO === 'BAJA' &&
    embargo.MOTIVO_BAJA === 'Deuda cancelada'
  ) {
    // Si se eliminó o corrigió una retención, la deuda vuelve a estar pendiente.
    // Si otro embargo ya está activo, este vuelve a espera para no duplicar activos.
    const otroActivo = await prisma.eMBARGO.findFirst({
      where: {
        ID_AGENTE: embargo.ID_AGENTE,
        BIT_BORRADO: false,
        ESTADO: 'ACTIVO',
        ID_EMBARGO: { not: idEmbargo },
      },
      select: { ID_EMBARGO: true },
    })
    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: idEmbargo },
      data: {
        ESTADO: otroActivo ? 'ESPERA' : 'ACTIVO',
        FECHA_BAJA: null,
        MOTIVO_BAJA: null,
        SALDO_ACTUAL: decimal(saldo),
      },
    })
  } else {
    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: idEmbargo },
      data: { SALDO_ACTUAL: decimal(saldo) },
    })
  }

  return saldo
}

export interface EmbargoActionResult {
  ok: boolean
  error?: string
  field?: string
  embargo?: Embargo
}

export interface RetencionActionResult {
  ok: boolean
  error?: string
  field?: string
  retencion?: RetencionEmbargo
  saldoActual?: number
}

export async function listarEmbargosDeAgente(idAgente: number): Promise<Embargo[]> {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(idAgente) || idAgente <= 0) return []
    const filas = await prisma.eMBARGO.findMany({
      where: { ID_AGENTE: idAgente, BIT_BORRADO: false },
      include: includeEmbargo,
    })
    return ordenarEmbargos(filas.map(mapEmbargo))
  } catch (error) {
    logServerError('[listarEmbargosDeAgente] Error:', error)
    throw new Error('No se pudieron cargar los embargos del agente.')
  }
}

export interface FichaAgenteData {
  agente: Empleado
  embargos: Embargo[]
  retencionesPorEmbargo: Record<number, RetencionEmbargo[]>
}

/**
 * Carga en una sola acción el agente, sus embargos y las retenciones de cada
 * embargo. Evita tres Server Actions separadas y tres validaciones de sesión.
 */
export async function obtenerFichaAgente(idAgente: number): Promise<FichaAgenteData | null> {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(idAgente) || idAgente <= 0) return null

    const [filaAgente, filas] = await Promise.all([
      prisma.dATOS_PERSONALES_AGENTE_JUBILA.findFirst({
        where: { ID_DATOS_PERSONALES_AGENTE_JUBILA: idAgente, BIT_BORRADO: false },
        include: { REGIMEN_JUBILATORIO: true },
      }),
      prisma.eMBARGO.findMany({
        where: { ID_AGENTE: idAgente, BIT_BORRADO: false },
        include: includeEmbargo,
        orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      }),
    ])

    if (!filaAgente) return null

    const retencionesPorEmbargo: Record<number, RetencionEmbargo[]> = {}
    for (const fila of filas) {
      retencionesPorEmbargo[fila.ID_EMBARGO] = [...fila.RETENCION_EMBARGO]
        .sort((a, b) => a.PERIODO.localeCompare(b.PERIODO))
        .map(mapRetencion)
    }

    return {
      agente: mapEmpleado(filaAgente),
      embargos: ordenarEmbargos(filas.map(mapEmbargo)),
      retencionesPorEmbargo,
    }
  } catch (error) {
    logServerError('[obtenerFichaAgente] Error:', error)
    throw new Error('No se pudo cargar la ficha del agente.')
  }
}

export const crearEmbargo = conAuditoria(async (input: EmbargoInput): Promise<EmbargoActionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    const validation = validarEmbargo(input)
    if (validation.error) return { ok: false, error: validation.error, field: validation.field }

    const agente = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findFirst({
      where: { ID_DATOS_PERSONALES_AGENTE_JUBILA: input.idAgente, BIT_BORRADO: false },
      select: { ID_DATOS_PERSONALES_AGENTE_JUBILA: true },
    })
    if (!agente) return { ok: false, error: 'El agente no existe o está dado de baja.' }

    const expediente = input.expediente.trim()
    if (expediente) {
      const duplicado = await prisma.eMBARGO.findFirst({
        where: {
          ID_AGENTE: input.idAgente,
          EXPEDIENTE: expediente,
          BIT_BORRADO: false,
        },
        select: { ID_EMBARGO: true },
      })
      if (duplicado) {
        return {
          ok: false,
          error: 'Ya existe un embargo con ese expediente para este agente.',
          field: 'expediente',
        }
      }
    }

    const nroRetenciones = parseExpedienteRetenciones(input.expedienteRetenciones)
    if (input.expedienteRetenciones.trim() && nroRetenciones === null) {
      return {
        ok: false,
        error: 'El Expediente Retenciones N° debe tener el formato 000.000/00 (máximo 8 dígitos).',
        field: 'expedienteRetenciones',
      }
    }
    if (nroRetenciones) {
      const duplicadoNro = await prisma.eMBARGO.findFirst({
        where: { NRO_EXPEDIENTE_RETENCIONES: nroRetenciones },
        select: { ID_EMBARGO: true },
      })
      if (duplicadoNro) {
        return {
          ok: false,
          error: 'Ya existe un embargo con ese N° de expediente de retenciones.',
          field: 'expedienteRetenciones',
        }
      }
    }

    const estadoNuevo = await estadoInicialEmbargo(input.idAgente)
    const creado = await prisma.eMBARGO.create({
      data: {
        ID_AGENTE: input.idAgente,
        ...buildEmbargoData(input),
        SALDO_ACTUAL: decimal(parseMoneyInput(input.deuda)),
        ESTADO: estadoNuevo,
        ...(nroRetenciones ? { NRO_EXPEDIENTE_RETENCIONES: nroRetenciones } : {}),
        FECHA_ALTA: new Date(),
        FECHA_BAJA: null,
        MOTIVO_BAJA: null,
        USUARIO_CREACION: session.userId,
      },
      include: includeEmbargo,
    })

    return { ok: true, embargo: mapEmbargo(creado) }
  } catch (error) {
    logServerError('[crearEmbargo] Error:', error)
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return {
        ok: false,
        error: 'El agente ya tiene un embargo activo. Recargá la ficha e intentá nuevamente.',
      }
    }
    return { ok: false, error: 'No se pudo guardar el embargo.' }
  }
})

export const actualizarEmbargo = conAuditoria(async (id: number, input: EmbargoInput): Promise<EmbargoActionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Embargo inválido.' }

    const validation = validarEmbargo(input)
    if (validation.error) return { ok: false, error: validation.error, field: validation.field }

    const actual = await prisma.eMBARGO.findFirst({
      where: { ID_EMBARGO: id, BIT_BORRADO: false },
      select: {
        ID_EMBARGO: true,
        ID_AGENTE: true,
        DEUDA: true,
        ESTADO: true,
        NRO_EXPEDIENTE_RETENCIONES: true,
      },
    })
    if (!actual) return { ok: false, error: 'El embargo no existe o fue eliminado.' }

    const expediente = input.expediente.trim()
    if (expediente) {
      const duplicado = await prisma.eMBARGO.findFirst({
        where: {
          ID_AGENTE: actual.ID_AGENTE,
          EXPEDIENTE: expediente,
          BIT_BORRADO: false,
          ID_EMBARGO: { not: id },
        },
        select: { ID_EMBARGO: true },
      })
      if (duplicado) {
        return {
          ok: false,
          error: 'Ya existe otro embargo con ese expediente para este agente.',
          field: 'expediente',
        }
      }
    }

    const estadoAnterior = actual.ESTADO as EstadoEmbargo
    const estadoSolicitado = validarEstado(input.estado)
    // Desde la edición sólo se permite cancelar. Activo, en espera y baja son
    // estados automáticos del circuito.
    const cancelaAhora = estadoSolicitado === 'CANCELADO' && !esEstadoCerrado(estadoAnterior)

    const data: Prisma.EMBARGOUncheckedUpdateInput = {
      ...buildEmbargoData(input),
      FECHA_ULTIMA_MODIFICACION: new Date(),
      USUARIO_ULTIMA_MODIFICACION: session.userId,
    }

    if (cancelaAhora) {
      data.ESTADO = 'CANCELADO'
      data.FECHA_BAJA = new Date()
      data.MOTIVO_BAJA = 'Cambio de estado a cancelado'
    }

    const nroRetenciones = parseExpedienteRetenciones(input.expedienteRetenciones)
    if (input.expedienteRetenciones.trim() && nroRetenciones === null) {
      return {
        ok: false,
        error: 'El Expediente Retenciones N° debe tener el formato 000.000/00 (máximo 8 dígitos).',
        field: 'expedienteRetenciones',
      }
    }
    if (nroRetenciones && nroRetenciones !== actual.NRO_EXPEDIENTE_RETENCIONES) {
      const duplicadoNro = await prisma.eMBARGO.findFirst({
        where: { NRO_EXPEDIENTE_RETENCIONES: nroRetenciones, ID_EMBARGO: { not: id } },
        select: { ID_EMBARGO: true },
      })
      if (duplicadoNro) {
        return {
          ok: false,
          error: 'Ya existe un embargo con ese N° de expediente de retenciones.',
          field: 'expedienteRetenciones',
        }
      }
      data.NRO_EXPEDIENTE_RETENCIONES = nroRetenciones
    }

    const actualizado = await prisma.eMBARGO.update({
      where: { ID_EMBARGO: id },
      data,
      include: includeEmbargo,
    })

    if (cancelaAhora) {
      await activarSiguienteEmbargoEnEspera(actual.ID_AGENTE, id)
    }

    // Si cambió la deuda, los saldos históricos deben recalcularse.
    if (Number(actual.DEUDA) !== Number(actualizado.DEUDA)) {
      await recalcularSaldos(id)
      const recargado = await prisma.eMBARGO.findUniqueOrThrow({
        where: { ID_EMBARGO: id },
        include: includeEmbargo,
      })
      return { ok: true, embargo: mapEmbargo(recargado) }
    }

    return { ok: true, embargo: mapEmbargo(actualizado) }
  } catch (error) {
    logServerError('[actualizarEmbargo] Error:', error)
    return { ok: false, error: 'No se pudieron guardar los cambios del embargo.' }
  }
})

export const cambiarEstadoEmbargo = conAuditoria(async (
  id: number,
  estado: string,
  motivo?: string,
): Promise<EmbargoActionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    establecerMotivoAuditoria(motivo?.trim() || 'Cambio de estado a cancelado')
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Embargo inválido.' }
    const nuevoEstado = validarEstado(estado)
    if (nuevoEstado !== 'CANCELADO') {
      return {
        ok: false,
        error: 'Sólo se puede cancelar manualmente un embargo. Los demás estados se asignan automáticamente.',
      }
    }

    const actual = await prisma.eMBARGO.findFirst({
      where: { ID_EMBARGO: id, BIT_BORRADO: false },
      select: { ID_EMBARGO: true, ID_AGENTE: true, ESTADO: true },
    })
    if (!actual) return { ok: false, error: 'El embargo no existe o fue eliminado.' }
    if (esEstadoCerrado(actual.ESTADO)) {
      return { ok: false, error: 'El embargo ya está cerrado.' }
    }

    const actualizado = await prisma.eMBARGO.update({
      where: { ID_EMBARGO: id },
      data: {
        ESTADO: 'CANCELADO',
        FECHA_BAJA: new Date(),
        MOTIVO_BAJA: motivo?.trim() || 'Cambio de estado a cancelado',
        FECHA_ULTIMA_MODIFICACION: new Date(),
        USUARIO_ULTIMA_MODIFICACION: session.userId,
      },
      include: includeEmbargo,
    })

    await activarSiguienteEmbargoEnEspera(actual.ID_AGENTE, id)

    return { ok: true, embargo: mapEmbargo(actualizado) }
  } catch (error) {
    logServerError('[cambiarEstadoEmbargo] Error:', error)
    return { ok: false, error: 'No se pudo cambiar el estado del embargo.' }
  }
})

export const eliminarEmbargo = conAuditoria(async (id: number): Promise<{ ok: boolean; error?: string }> => {
  try {
    const session = await requireAuthenticatedSession()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Embargo inválido.' }

    const actual = await prisma.eMBARGO.findFirst({
      where: { ID_EMBARGO: id, BIT_BORRADO: false },
      select: { ID_EMBARGO: true, ID_AGENTE: true, ESTADO: true },
    })
    if (!actual) return { ok: false, error: 'El embargo no existe o ya fue eliminado.' }

    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: id },
      data: {
        BIT_BORRADO: true,
        FECHA_BAJA: new Date(),
        FECHA_ULTIMA_MODIFICACION: new Date(),
        USUARIO_ULTIMA_MODIFICACION: session.userId,
      },
    })

    if (actual.ESTADO === 'ACTIVO') {
      await activarSiguienteEmbargoEnEspera(actual.ID_AGENTE, id)
    }

    return { ok: true }
  } catch (error) {
    logServerError('[eliminarEmbargo] Error:', error)
    return { ok: false, error: 'No se pudo eliminar el embargo.' }
  }
})

export async function listarRetenciones(idEmbargo: number): Promise<RetencionEmbargo[]> {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(idEmbargo) || idEmbargo <= 0) return []
    const filas = await prisma.rETENCION_EMBARGO.findMany({
      where: { ID_EMBARGO: idEmbargo },
      orderBy: { PERIODO: 'asc' },
    })
    return filas.map(mapRetencion)
  } catch (error) {
    logServerError('[listarRetenciones] Error:', error)
    throw new Error('No se pudieron cargar las retenciones.')
  }
}

function validarPeriodo(periodo: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo.trim())
}

export const crearRetencion = conAuditoria(async (input: RetencionInput): Promise<RetencionActionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    if (!Number.isInteger(input.idEmbargo) || input.idEmbargo <= 0) {
      return { ok: false, error: 'Embargo inválido.' }
    }
    const periodo = input.periodo.trim()
    if (!validarPeriodo(periodo)) return { ok: false, error: 'Período inválido (usar aaaa-mm).', field: 'periodo' }

    const embargo = await prisma.eMBARGO.findFirst({
      where: { ID_EMBARGO: input.idEmbargo, BIT_BORRADO: false },
      include: { RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } } },
    })
    if (!embargo) return { ok: false, error: 'El embargo no existe o fue eliminado.' }
    if (embargo.ESTADO !== 'ACTIVO') {
      return { ok: false, error: 'Solo se pueden agregar retenciones a un embargo activo.' }
    }

    const existente = embargo.RETENCION_EMBARGO.find((item) => item.PERIODO === periodo)
    if (existente) {
      return { ok: false, error: `Ya existe una retención para ${periodoLabel(periodo)}.`, field: 'periodo' }
    }

    let retencionSueldo = parseMoneyInput(input.retencionSueldo)
    let retencionRefrigerio = parseMoneyInput(input.retencionRefrigerio)
    if (retencionSueldo < 0 || retencionRefrigerio < 0) {
      return {
        ok: false,
        error: 'Las retenciones de sueldo y refrigerio no pueden ser negativas.',
        field: 'retencionSueldo',
      }
    }
    const devolucion = parseMoneyInput(input.devolucion)
    if (devolucion < 0) return { ok: false, error: 'La devolución no puede ser negativa.', field: 'devolucion' }

    const saldoPrevio = roundMoney(
      embargo.RETENCION_EMBARGO.filter((item) => item.PERIODO < periodo).reduce(
        (acc, item) => acc - montoRetenido(item) + Number(item.DEVOLUCION),
        Number(embargo.DEUDA),
      ),
    )
    // La suma de ambas retenciones no puede superar el saldo pendiente.
    // Si se excede, se ajusta primero la retención de sueldo y luego la de refrigerio.
    const saldoDisponible = Math.max(saldoPrevio, 0)
    let retencion = roundMoney(retencionSueldo + retencionRefrigerio)
    if (retencion > saldoDisponible) {
      const excedente = roundMoney(retencion - saldoDisponible)
      if (retencionSueldo >= excedente) {
        retencionSueldo = roundMoney(retencionSueldo - excedente)
      } else {
        const resto = roundMoney(excedente - retencionSueldo)
        retencionSueldo = 0
        retencionRefrigerio = roundMoney(Math.max(retencionRefrigerio - resto, 0))
      }
      retencion = roundMoney(retencionSueldo + retencionRefrigerio)
    }
    if (retencion === 0 && devolucion === 0) {
      return {
        ok: false,
        error:
          saldoDisponible <= 0
            ? 'El embargo no tiene saldo pendiente para retener.'
            : 'Ingrese al menos una retención de sueldo o refrigerio.',
        field: 'retencionSueldo',
      }
    }

    const saldo = roundMoney(saldoPrevio - retencion + devolucion)

    const creada = await prisma.rETENCION_EMBARGO.create({
      data: {
        ID_EMBARGO: input.idEmbargo,
        PERIODO: periodo,
        RETENCION_SUELDO: decimal(retencionSueldo),
        RETENCION_REFRIGERIO: decimal(retencionRefrigerio),
        RETENCION_MENSUAL: decimal(retencion),
        DEVOLUCION: decimal(devolucion),
        SALDO: decimal(saldo),
        OBSERVACIONES: input.observaciones.trim() || null,
        USUARIO_CREACION: session.userId,
      },
    })

    const saldoFinal = await recalcularSaldos(input.idEmbargo)
    return { ok: true, retencion: mapRetencion(creada), saldoActual: saldoFinal ?? saldo }
  } catch (error) {
    logServerError('[crearRetencion] Error:', error)
    return { ok: false, error: 'No se pudo registrar la retención.' }
  }
})

export const actualizarRetencion = conAuditoria(async (
  id: number,
  input: Omit<RetencionInput, 'idEmbargo'>,
): Promise<RetencionActionResult> => {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Retención inválida.' }
    const periodo = input.periodo.trim()
    if (!validarPeriodo(periodo)) return { ok: false, error: 'Período inválido (usar aaaa-mm).', field: 'periodo' }

    const actual = await prisma.rETENCION_EMBARGO.findUnique({ where: { ID_RETENCION: id } })
    if (!actual) return { ok: false, error: 'La retención no existe.' }

    const duplicado = await prisma.rETENCION_EMBARGO.findFirst({
      where: {
        ID_EMBARGO: actual.ID_EMBARGO,
        PERIODO: periodo,
        ID_RETENCION: { not: id },
      },
      select: { ID_RETENCION: true },
    })
    if (duplicado) {
      return { ok: false, error: `Ya existe una retención para ${periodoLabel(periodo)}.`, field: 'periodo' }
    }

    let retencionSueldo = parseMoneyInput(input.retencionSueldo)
    let retencionRefrigerio = parseMoneyInput(input.retencionRefrigerio)
    if (retencionSueldo < 0 || retencionRefrigerio < 0) {
      return {
        ok: false,
        error: 'Las retenciones de sueldo y refrigerio no pueden ser negativas.',
        field: 'retencionSueldo',
      }
    }
    const devolucion = parseMoneyInput(input.devolucion)
    if (devolucion < 0) return { ok: false, error: 'La devolución no puede ser negativa.', field: 'devolucion' }

    const embargo = await prisma.eMBARGO.findUnique({
      where: { ID_EMBARGO: actual.ID_EMBARGO },
      include: { RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } } },
    })
    if (!embargo) return { ok: false, error: 'El embargo asociado no existe.' }

    const saldoPrevio = roundMoney(
      embargo.RETENCION_EMBARGO.filter((item) => item.PERIODO < periodo && item.ID_RETENCION !== id).reduce(
        (acc, item) => acc - montoRetenido(item) + Number(item.DEVOLUCION),
        Number(embargo.DEUDA),
      ),
    )
    // Igual que en el alta: el total se ajusta al saldo pendiente, primero
    // sobre la retención de sueldo y luego sobre la de refrigerio.
    const saldoDisponible = Math.max(saldoPrevio, 0)
    let retencion = roundMoney(retencionSueldo + retencionRefrigerio)
    if (retencion > saldoDisponible) {
      const excedente = roundMoney(retencion - saldoDisponible)
      if (retencionSueldo >= excedente) {
        retencionSueldo = roundMoney(retencionSueldo - excedente)
      } else {
        const resto = roundMoney(excedente - retencionSueldo)
        retencionSueldo = 0
        retencionRefrigerio = roundMoney(Math.max(retencionRefrigerio - resto, 0))
      }
      retencion = roundMoney(retencionSueldo + retencionRefrigerio)
    }
    if (retencion === 0 && devolucion === 0) {
      return {
        ok: false,
        error:
          saldoDisponible <= 0
            ? 'El embargo no tiene saldo pendiente para retener.'
            : 'Ingrese al menos una retención de sueldo o refrigerio.',
        field: 'retencionSueldo',
      }
    }

    const saldo = roundMoney(saldoPrevio - retencion + devolucion)
    const actualizada = await prisma.rETENCION_EMBARGO.update({
      where: { ID_RETENCION: id },
      data: {
        PERIODO: periodo,
        RETENCION_SUELDO: decimal(retencionSueldo),
        RETENCION_REFRIGERIO: decimal(retencionRefrigerio),
        RETENCION_MENSUAL: decimal(retencion),
        DEVOLUCION: decimal(devolucion),
        SALDO: decimal(saldo),
        OBSERVACIONES: input.observaciones.trim() || null,
      },
    })

    const saldoFinal = await recalcularSaldos(actual.ID_EMBARGO)
    return { ok: true, retencion: mapRetencion(actualizada), saldoActual: saldoFinal ?? saldo }
  } catch (error) {
    logServerError('[actualizarRetencion] Error:', error)
    return { ok: false, error: 'No se pudo actualizar la retención.' }
  }
})

export const eliminarRetencion = conAuditoria(async (id: number): Promise<{ ok: boolean; error?: string; saldoActual?: number }> => {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Retención inválida.' }
    const actual = await prisma.rETENCION_EMBARGO.findUnique({
      where: { ID_RETENCION: id },
      select: { ID_RETENCION: true, ID_EMBARGO: true },
    })
    if (!actual) return { ok: false, error: 'La retención no existe.' }

    await prisma.rETENCION_EMBARGO.delete({ where: { ID_RETENCION: id } })
    const saldoFinal = await recalcularSaldos(actual.ID_EMBARGO)
    return { ok: true, saldoActual: saldoFinal ?? undefined }
  } catch (error) {
    logServerError('[eliminarRetencion] Error:', error)
    return { ok: false, error: 'No se pudo eliminar la retención.' }
  }
})

function buildConsultaWhere(filtros: ConsultaEmbargosFiltros): Prisma.EMBARGOWhereInput {
  const where: Prisma.EMBARGOWhereInput = { BIT_BORRADO: false }
  const condiciones: Prisma.EMBARGOWhereInput[] = []
  const texto = (filtros.texto ?? '').trim()
  const tipo = filtros.tipo ?? 'TODAS'
  const hace30Dias = new Date()
  hace30Dias.setDate(hace30Dias.getDate() - 30)

  const dnis = (filtros.dnis ?? [])
    .map((dni) => dni.replace(/\D/g, ''))
    .filter((dni) => dni.length > 0)
  if (dnis.length > 0) {
    condiciones.push({ DATOS_PERSONALES_AGENTE_JUBILA: { DNI_AGENTE: { in: [...new Set(dnis)] } } })
  }

  if (filtros.estado && validarEstado(filtros.estado)) {
    condiciones.push({ ESTADO: filtros.estado })
  }
  if (filtros.periodo && validarPeriodo(filtros.periodo)) {
    condiciones.push({ RETENCION_EMBARGO: { some: { PERIODO: filtros.periodo } } })
  }

  switch (tipo) {
    case 'AGENTE':
      if (texto) {
        const digits = texto.replace(/[.\s-]/g, '')
        condiciones.push({
          OR: [
            { DATOS_PERSONALES_AGENTE_JUBILA: { DNI_AGENTE: { contains: digits } } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { APELLIDO_AGENTE: { contains: texto } } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { SEGUNDO_APELLIDO_AGENTE: { contains: texto } } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { NOMBRE_AGENTE: { contains: texto } } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { SEGUNDO_NOMBRE_AGENTE: { contains: texto } } },
          ],
        })
      }
      break
    case 'PROGRAMA':
      if (texto) {
        condiciones.push({
          DATOS_PERSONALES_AGENTE_JUBILA: { PROGRAMA: { contains: texto } },
        })
      }
      break
    case 'EXPEDIENTE':
      if (texto) condiciones.push({ EXPEDIENTE: { contains: texto } })
      break
    case 'CANCELACIONES':
      condiciones.push({ ESTADO: 'CANCELADO' })
      break
    case 'DEVOLUCIONES':
      condiciones.push({ RETENCION_EMBARGO: { some: { DEVOLUCION: { gt: 0 } } } })
      break
    case 'NO_IMPUTACIONES':
      condiciones.push({ ESTADO: 'NO_IMPUTACION' })
      break
    case 'ALTAS':
      condiciones.push({ FECHA_ALTA: { gte: hace30Dias } })
      break
    case 'BAJAS_COBRANDO':
    case 'BAJAS_REN_DEC':
      condiciones.push({ ESTADO: 'BAJA' })
      if (tipo === 'BAJAS_REN_DEC') {
        condiciones.push({
          OR: [
            { MOTIVO_BAJA: { contains: 'renuncia' } },
            { MOTIVO_BAJA: { contains: 'decreto' } },
          ],
        })
      }
      if (texto) {
        condiciones.push({
          OR: [
            { EXPEDIENTE: { contains: texto } },
            { AUTOS: { contains: texto } },
            { MOTIVO_BAJA: { contains: texto } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { APELLIDO_AGENTE: { contains: texto } } },
          ],
        })
      }
      break
    case 'ACTIVOS_SIN_RETENCION':
      condiciones.push({ ESTADO: 'ACTIVO' }, { RETENCION_EMBARGO: { none: {} } })
      break
    case 'PRIMER_MES':
      condiciones.push({ RETENCION_EMBARGO: { some: {} } })
      break
    default:
      if (texto) {
        condiciones.push({
          OR: [
            { EXPEDIENTE: { contains: texto } },
            { AUTOS: { contains: texto } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { DNI_AGENTE: { contains: texto.replace(/[.\s-]/g, '') } } },
            { DATOS_PERSONALES_AGENTE_JUBILA: { APELLIDO_AGENTE: { contains: texto } } },
          ],
        })
      }
      break
  }

  if (condiciones.length > 0) where.AND = condiciones
  return where
}

export async function consultarEmbargos(filtros: ConsultaEmbargosFiltros): Promise<Embargo[]> {
  const dnis = [...new Set((filtros.dnis ?? [])
    .map((dni) => dni.replace(/\D/g, ''))
    .filter((dni) => dni.length > 0))]
  filtros = { ...filtros, dnis }
  // Las consultas no deben devolver información personal ni embargos sin una búsqueda explícita por DNI.
  try {
    await requireAuthenticatedSession()
    if (dnis.length === 0) return []
    const filas = await prisma.eMBARGO.findMany({
      where: buildConsultaWhere(filtros),
      include: includeEmbargo,
      // Del más viejo al más nuevo.
      orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      take: 300,
    })
    const embargos = filas.map(mapEmbargo)

    // Filtros que dependen de importes calculados (saldo) se resuelven en memoria.
    const tipo = filtros.tipo ?? 'TODAS'
    if (tipo === 'BAJAS_COBRANDO') {
      return embargos.filter((item) => item.saldoActual > 0)
    }
    if (tipo === 'PRIMER_MES' && filtros.periodo && validarPeriodo(filtros.periodo)) {
      return embargos.filter((item) => item.primerPeriodo === filtros.periodo)
    }
    return embargos
  } catch (error) {
    logServerError('[consultarEmbargos] Error:', error)
    throw new Error('No se pudo ejecutar la consulta de embargos.')
  }
}

function buildFiltroFechaAlta(filtros: ConsultaRangoFiltros): Prisma.EMBARGOWhereInput {
  const condiciones: Prisma.EMBARGOWhereInput[] = []

  if (filtros.fechaDesde?.trim()) {
    const rango = rangoDiaBuenosAires(filtros.fechaDesde)
    if (rango) condiciones.push({ FECHA_ALTA: { gte: rango.desde } })
  }

  if (filtros.fechaHasta?.trim()) {
    const rango = rangoDiaBuenosAires(filtros.fechaHasta)
    if (rango) condiciones.push({ FECHA_ALTA: { lt: rango.hastaExclusivo } })
  }

  if (filtros.periodo && validarPeriodo(filtros.periodo)) {
    const rango = rangoPeriodoBuenosAires(filtros.periodo)
    if (rango) condiciones.push({ FECHA_ALTA: { gte: rango.desde, lt: rango.hastaExclusivo } })
  }

  return condiciones.length > 0 ? { AND: condiciones } : {}
}

/** Embargos cancelados con una cuota nueva pendiente de revisión. */
export async function listarEmbargosNoImputacion(): Promise<Embargo[]> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: {
        BIT_BORRADO: false,
        ESTADO: 'NO_IMPUTACION',
      },
      include: includeEmbargo,
      orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      take: 300,
    })
    return filas.map(mapEmbargo)
  } catch (error) {
    logServerError('[listarEmbargosNoImputacion] Error:', error)
    throw new Error('No se pudieron cargar los embargos sin imputación.')
  }
}

/** Altas de embargos filtradas por fecha de alta y/o período. */
export async function consultarAltas(filtros: ConsultaRangoFiltros): Promise<Embargo[]> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: {
        BIT_BORRADO: false,
        ...buildFiltroFechaAlta(filtros),
      },
      include: includeEmbargo,
      orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      take: 300,
    })
    return filas.map(mapEmbargo)
  } catch (error) {
    logServerError('[consultarAltas] Error:', error)
    throw new Error('No se pudieron cargar las altas de embargos.')
  }
}

/** Embargos activos sin ninguna retención, opcionalmente filtrados por fecha de alta. */
export async function listarActivosSinRetenciones(
  filtros: ConsultaRangoFiltros = {},
): Promise<Embargo[]> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: {
        BIT_BORRADO: false,
        ESTADO: 'ACTIVO',
        RETENCION_EMBARGO: { none: {} },
        ...buildFiltroFechaAlta(filtros),
      },
      include: includeEmbargo,
      orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      take: 300,
    })
    return filas.map(mapEmbargo)
  } catch (error) {
    logServerError('[listarActivosSinRetenciones] Error:', error)
    throw new Error('No se pudieron cargar los embargos activos sin retenciones.')
  }
}

/**
 * Embargos con saldo pendiente cero (o negativo) que no están en BAJA.
 * Son casos a revisar: lo normal es que una deuda saldada quede en BAJA.
 */
export async function listarEmbargosSaldoCeroNoBaja(): Promise<Embargo[]> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: {
        BIT_BORRADO: false,
        ESTADO: { not: 'BAJA' },
        SALDO_ACTUAL: { lte: 0 },
      },
      include: includeEmbargo,
      orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
      take: 300,
    })
    // Primero los estados que requieren revisión (ESPERA/ACTIVO), al final los cerrados.
    const prioridad = new Map(ESTADOS_EMBARGO.map((estado, indice) => [estado.value, indice]))
    return filas
      .map(mapEmbargo)
      .sort((a, b) => {
        const prioridadA = prioridad.get(a.estado) ?? 99
        const prioridadB = prioridad.get(b.estado) ?? 99
        if (prioridadA !== prioridadB) return prioridadA - prioridadB
        return a.agente.localeCompare(b.agente, 'es') || a.id - b.id
      })
  } catch (error) {
    logServerError('[listarEmbargosSaldoCeroNoBaja] Error:', error)
    throw new Error('No se pudieron cargar los embargos con saldo cero fuera de baja.')
  }
}

/**
 * Cuenta embargos activos y en espera por agente. Se usa en el informe de Altas
 * para indicar cuántos embargos tiene registrados cada persona.
 */
export async function contarEmbargosParaInforme(
  idsAgente: number[],
): Promise<Record<number, { activos: number; espera: number }>> {
  try {
    await requireAuthenticatedSession()
    const ids = [...new Set(idsAgente.filter((id) => Number.isInteger(id) && id > 0))]
    if (ids.length === 0) return {}

    const filas = await prisma.eMBARGO.groupBy({
      by: ['ID_AGENTE', 'ESTADO'],
      where: {
        ID_AGENTE: { in: ids },
        BIT_BORRADO: false,
        ESTADO: { in: ['ACTIVO', 'ESPERA'] },
      },
      _count: { _all: true },
    })

    const resultado: Record<number, { activos: number; espera: number }> = {}
    for (const fila of filas) {
      const actual = resultado[fila.ID_AGENTE] ?? { activos: 0, espera: 0 }
      if (fila.ESTADO === 'ACTIVO') actual.activos = fila._count._all
      if (fila.ESTADO === 'ESPERA') actual.espera = fila._count._all
      resultado[fila.ID_AGENTE] = actual
    }

    return resultado
  } catch (error) {
    logServerError('[contarEmbargosParaInforme] Error:', error)
    throw new Error('No se pudieron contar los embargos para el informe.')
  }
}

export interface ActualizacionMasivaResult {
  ok: boolean
  error?: string
  procesados: number
  activados: number
  cancelados: number
  ajustados: number
}

export const actualizarEsperas = conAuditoria(async (): Promise<ActualizacionMasivaResult> => {
  try {
    await requireAuthenticatedSession()
    const embargos = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false, ESTADO: { in: ['ESPERA', 'ACTIVO'] } },
      include: { RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } } },
    })

    let ajustados = 0
    const estadosAntes = new Map(embargos.map((embargo) => [embargo.ID_EMBARGO, embargo.ESTADO]))
    const agentes = new Set<number>()

    for (const embargo of embargos) {
      agentes.add(embargo.ID_AGENTE)
      const saldo = roundMoney(
        embargo.RETENCION_EMBARGO.reduce(
          (acc, item) => acc - montoRetenido(item) + Number(item.DEVOLUCION),
          Number(embargo.DEUDA),
        ),
      )
      const ultimaRetencion = embargo.RETENCION_EMBARGO[embargo.RETENCION_EMBARGO.length - 1]
      if (ultimaRetencion && Number(ultimaRetencion.SALDO) !== saldo) ajustados += 1

      // recalcularSaldos da de baja las deudas saldadas y activa la siguiente espera.
      await recalcularSaldos(embargo.ID_EMBARGO)
    }

    // Si un agente quedó sin embargo activo pero tiene esperas, activar la primera.
    for (const idAgente of agentes) {
      await activarSiguienteEmbargoEnEspera(idAgente)
    }

    const finales = await prisma.eMBARGO.findMany({
      where: { ID_EMBARGO: { in: [...estadosAntes.keys()] } },
      select: { ID_EMBARGO: true, ESTADO: true },
    })
    const activados = finales.filter(
      (item) => estadosAntes.get(item.ID_EMBARGO) === 'ESPERA' && item.ESTADO === 'ACTIVO',
    ).length
    const cancelados = finales.filter(
      (item) => estadosAntes.get(item.ID_EMBARGO) !== 'BAJA' && item.ESTADO === 'BAJA',
    ).length

    return { ok: true, procesados: embargos.length, activados, cancelados, ajustados }
  } catch (error) {
    logServerError('[actualizarEsperas] Error:', error)
    return {
      ok: false,
      error: 'No se pudieron actualizar las esperas.',
      procesados: 0,
      activados: 0,
      cancelados: 0,
      ajustados: 0,
    }
  }
})

export interface ImputacionResult {
  ok: boolean
  error?: string
  periodo?: string
  creadas: number
  omitidas: number
  importeTotal: number
}

export const imputarPeriodo = conAuditoria(async (periodo: string): Promise<ImputacionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    const per = periodo.trim()
    if (!validarPeriodo(per)) return { ok: false, error: 'Período inválido (usar aaaa-mm).', creadas: 0, omitidas: 0, importeTotal: 0 }

    const embargos = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false, ESTADO: 'ACTIVO' },
      include: { RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } } },
    })

    let creadas = 0
    let omitidas = 0
    let importeTotal = 0

    for (const embargo of embargos) {
      const yaExiste = embargo.RETENCION_EMBARGO.some((item) => item.PERIODO === per)
      const saldo = roundMoney(
        embargo.RETENCION_EMBARGO.reduce(
          (acc, item) => acc - montoRetenido(item) + Number(item.DEVOLUCION),
          Number(embargo.DEUDA),
        ),
      )
      if (yaExiste || saldo <= 0) {
        omitidas += 1
        continue
      }

      const importeMensual = Number(embargo.IMPORTE_MENSUAL)
      const porcentaje = Number(embargo.PORCENTAJE ?? 0)
      const base = importeMensual > 0 ? importeMensual : porcentaje > 0 ? (saldo * porcentaje) / 100 : saldo
      const retencion = roundMoney(Math.min(base, saldo))
      if (retencion <= 0) {
        omitidas += 1
        continue
      }

      await prisma.rETENCION_EMBARGO.create({
        data: {
          ID_EMBARGO: embargo.ID_EMBARGO,
          PERIODO: per,
          RETENCION_MENSUAL: decimal(retencion),
          SALDO: decimal(roundMoney(saldo - retencion)),
          USUARIO_CREACION: session.userId,
        },
      })
      await recalcularSaldos(embargo.ID_EMBARGO)
      creadas += 1
      importeTotal = roundMoney(importeTotal + retencion)
    }

    return { ok: true, periodo: per, creadas, omitidas, importeTotal }
  } catch (error) {
    logServerError('[imputarPeriodo] Error:', error)
    return {
      ok: false,
      error: 'No se pudo imputar el período.',
      creadas: 0,
      omitidas: 0,
      importeTotal: 0,
    }
  }
})

export async function generarResumen(periodo: string): Promise<{ ok: boolean; error?: string; filas: ResumenRetencion[] }> {
  try {
    await requireAuthenticatedSession()
    const per = periodo.trim()
    if (!validarPeriodo(per)) return { ok: false, error: 'Período inválido (usar aaaa-mm).', filas: [] }

    const filas = await prisma.rETENCION_EMBARGO.findMany({
      where: { PERIODO: per },
      include: {
        EMBARGO: {
          include: {
            DATOS_PERSONALES_AGENTE_JUBILA: {
              select: {
                DNI_AGENTE: true,
                APELLIDO_AGENTE: true,
                SEGUNDO_APELLIDO_AGENTE: true,
                NOMBRE_AGENTE: true,
                SEGUNDO_NOMBRE_AGENTE: true,
              },
            },
          },
        },
      },
      orderBy: { EMBARGO: { DATOS_PERSONALES_AGENTE_JUBILA: { APELLIDO_AGENTE: 'asc' } } },
    })

    return {
      ok: true,
      filas: filas.map((fila) => {
        const retencionMensualGuardada = Number(fila.RETENCION_MENSUAL)
        let retencionSueldo = Number(fila.RETENCION_SUELDO ?? 0)
        let retencionRefrigerio = Number(fila.RETENCION_REFRIGERIO ?? 0)
        if (retencionSueldo === 0 && retencionRefrigerio === 0 && retencionMensualGuardada > 0) {
          retencionSueldo = retencionMensualGuardada
        }
        const retencionMensual =
          retencionMensualGuardada > 0
            ? retencionMensualGuardada
            : roundMoney(retencionSueldo + retencionRefrigerio)
        return {
          idRetencion: fila.ID_RETENCION,
          periodo: fila.PERIODO,
          dni: fila.EMBARGO.DATOS_PERSONALES_AGENTE_JUBILA.DNI_AGENTE ?? '',
          agente: composeFullName({
            apellido: fila.EMBARGO.DATOS_PERSONALES_AGENTE_JUBILA.APELLIDO_AGENTE,
            segundoApellido: fila.EMBARGO.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_APELLIDO_AGENTE,
            nombre: fila.EMBARGO.DATOS_PERSONALES_AGENTE_JUBILA.NOMBRE_AGENTE,
            segundoNombre: fila.EMBARGO.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_NOMBRE_AGENTE,
          }),
          autos: fila.EMBARGO.AUTOS ?? '',
          expediente: fila.EMBARGO.EXPEDIENTE ?? '',
          retencionSueldo,
          retencionRefrigerio,
          retencionMensual,
          devolucion: Number(fila.DEVOLUCION),
          saldo: Number(fila.SALDO),
        }
      }),
    }
  } catch (error) {
    logServerError('[generarResumen] Error:', error)
    return { ok: false, error: 'No se pudo generar el resumen del período.', filas: [] }
  }
}

// ---------- Importación de retenciones desde la planilla de liquidación ----------

export interface ImportarPlanillaItem {
  dni: string
  retencionSueldo: number
  retencionRefrigerio: number
}

export interface ImportarPlanillaResult {
  ok: boolean
  error?: string
  periodo?: string
  creadas: number
  actualizadas: number
  omitidas: number
  /** Embargos cancelados que quedaron (o se mantuvieron) en No imputación. */
  marcadosNoImputacion: number
  importe: number
  errores: string[]
}

async function buscarAgentesPorDnis(dnis: string[]) {
  const select = {
    ID_DATOS_PERSONALES_AGENTE_JUBILA: true,
    DNI_AGENTE: true,
    APELLIDO_AGENTE: true,
    SEGUNDO_APELLIDO_AGENTE: true,
    NOMBRE_AGENTE: true,
    SEGUNDO_NOMBRE_AGENTE: true,
  } as const

  let agentes = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
    where: {
      DNI_AGENTE: { in: dnis },
      BIT_BORRADO: false,
    },
    select,
  })

  const encontrados = new Set(agentes.map((agente) => (agente.DNI_AGENTE ?? '').replace(/\D/g, '')))
  const faltantes = dnis.filter((dni) => !encontrados.has(dni))
  if (faltantes.length > 0) {
    // Algunos DNI pueden estar guardados con puntos o guiones.
    const extra = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
      where: {
        BIT_BORRADO: false,
        OR: faltantes.map((dni) => ({ DNI_AGENTE: { contains: dni } })), },
      select,
    })
    agentes = [...agentes, ...extra]
  }

  return agentes
}

async function buscarEmbargosActivos(idsAgente: number[]) {
  if (idsAgente.length === 0) return []
  return prisma.eMBARGO.findMany({
    where: {
      ID_AGENTE: { in: idsAgente },
      BIT_BORRADO: false,
      ESTADO: 'ACTIVO',
    },
    select: {
      ID_EMBARGO: true,
      ID_AGENTE: true,
      EXPEDIENTE: true,
      DEUDA: true,
    },
    orderBy: { ID_EMBARGO: 'asc' },
  })
}

type EmbargoPlanilla = Awaited<ReturnType<typeof buscarEmbargosActivos>>[number]

function agruparRetencionesPorEmbargo(
  retenciones: {
    ID_RETENCION: number
    ID_EMBARGO: number
    PERIODO: string
    RETENCION_MENSUAL: Prisma.Decimal | number | null
    RETENCION_SUELDO: Prisma.Decimal | number | null
    RETENCION_REFRIGERIO: Prisma.Decimal | number | null
    DEVOLUCION: Prisma.Decimal | number
  }[],
) {
  const porEmbargo = new Map<number, typeof retenciones>()
  for (const retencion of retenciones) {
    const lista = porEmbargo.get(retencion.ID_EMBARGO) ?? []
    lista.push(retencion)
    porEmbargo.set(retencion.ID_EMBARGO, lista)
  }
  return porEmbargo
}

function saldoPrevioEmbargo(
  embargo: EmbargoPlanilla,
  periodo: string,
  retenciones: ReturnType<typeof agruparRetencionesPorEmbargo>,
): number {
  const previas = (retenciones.get(embargo.ID_EMBARGO) ?? []).filter((retencion) => retencion.PERIODO < periodo)
  return roundMoney(
    previas.reduce(
      (acc, retencion) => acc - montoRetenido(retencion) + Number(retencion.DEVOLUCION),
      Number(embargo.DEUDA),
    ),
  )
}


/**
 * Confirma la importación: crea o actualiza las retenciones de los embargos
 * activos y marca como No imputación los embargos cancelados que tienen una
 * cuota nueva en la planilla.
 */
export const importarRetencionesPlanilla = conAuditoria(async (
  periodo: string,
  items: ImportarPlanillaItem[],
  noImputacionIds: number[] = [],
): Promise<ImportarPlanillaResult> => {
  const vacio: ImportarPlanillaResult = {
    ok: false,
    creadas: 0,
    actualizadas: 0,
    omitidas: 0,
    marcadosNoImputacion: 0,
    importe: 0,
    errores: [],
  }

  try {
    const session = await requireAuthenticatedSession()
    const per = periodo.trim()
    if (!validarPeriodo(per)) return { ...vacio, error: 'Período inválido (usar aaaa-mm).' }

    const idsNoImputacion = [
      ...new Set(
        (Array.isArray(noImputacionIds) ? noImputacionIds : []).filter(
          (id) => Number.isInteger(id) && id > 0,
        ),
      ),
    ]

    if ((!Array.isArray(items) || items.length === 0) && idsNoImputacion.length === 0) {
      return { ...vacio, error: 'No hay retenciones para importar.' }
    }

    const limpios = (Array.isArray(items) ? items : [])
      .map((item) => ({
        dni: String(item.dni ?? '').replace(/\D/g, ''),
        retencionSueldo: Math.max(0, roundMoney(Number(item.retencionSueldo) || 0)),
        retencionRefrigerio: Math.max(0, roundMoney(Number(item.retencionRefrigerio) || 0)),
      }))
      .filter((item) => item.dni && (item.retencionSueldo > 0 || item.retencionRefrigerio > 0))

    if (limpios.length === 0 && idsNoImputacion.length === 0) {
      return { ...vacio, error: 'No hay retenciones válidas para importar.' }
    }

    // Cada DNI genera una sola retención por período.
    const vistos = new Set<string>()
    const unicos = limpios.filter((item) => {
      if (vistos.has(item.dni)) return false
      vistos.add(item.dni)
      return true
    })

    const dnis = [...vistos]
    const agentes = await buscarAgentesPorDnis(dnis)
    const agentePorDni = new Map<string, (typeof agentes)[number]>()
    for (const agente of agentes) {
      agentePorDni.set((agente.DNI_AGENTE ?? '').replace(/\D/g, ''), agente)
    }

    const embargos = await buscarEmbargosActivos(
      agentes.map((agente) => agente.ID_DATOS_PERSONALES_AGENTE_JUBILA),
    )
    const embargoPorAgente = new Map<number, EmbargoPlanilla>()
    for (const embargo of embargos) {
      if (!embargoPorAgente.has(embargo.ID_AGENTE)) embargoPorAgente.set(embargo.ID_AGENTE, embargo)
    }

    const idsEmbargo = [...embargoPorAgente.values()].map((embargo) => embargo.ID_EMBARGO)
    const retenciones = idsEmbargo.length
      ? await prisma.rETENCION_EMBARGO.findMany({
          where: { ID_EMBARGO: { in: idsEmbargo } },
          select: {
            ID_RETENCION: true,
            ID_EMBARGO: true,
            PERIODO: true,
            RETENCION_MENSUAL: true,
            RETENCION_SUELDO: true,
            RETENCION_REFRIGERIO: true,
            DEVOLUCION: true,
          },
        })
      : []
    const retencionesPorEmbargo = agruparRetencionesPorEmbargo(retenciones)

    let creadas = 0
    let actualizadas = 0
    let omitidas = 0
    let importe = 0
    const errores: string[] = []
    const embargosTocados = new Set<number>()

    for (const item of unicos) {
      const agente = agentePorDni.get(item.dni)
      if (!agente) {
        omitidas += 1
        errores.push(`DNI ${item.dni}: agente no encontrado.`)
        continue
      }
      const embargo = embargoPorAgente.get(agente.ID_DATOS_PERSONALES_AGENTE_JUBILA)
      if (!embargo) {
        omitidas += 1
        errores.push(`DNI ${item.dni}: sin embargo activo.`)
        continue
      }

      const total = roundMoney(item.retencionSueldo + item.retencionRefrigerio)
      const saldoPrevio = saldoPrevioEmbargo(embargo, per, retencionesPorEmbargo)
      if (total > saldoPrevio) {
        omitidas += 1
        errores.push(
          `DNI ${item.dni}: la retención (${formatMoney(total)}) supera el saldo disponible (${formatMoney(Math.max(saldoPrevio, 0))}).`,
        )
        continue
      }

      const existente = (retencionesPorEmbargo.get(embargo.ID_EMBARGO) ?? []).find(
        (retencion) => retencion.PERIODO === per,
      )
      const saldo = roundMoney(saldoPrevio - total)

      try {
        if (existente) {
          await prisma.rETENCION_EMBARGO.update({
            where: { ID_RETENCION: existente.ID_RETENCION },
            data: {
              RETENCION_SUELDO: decimal(item.retencionSueldo),
              RETENCION_REFRIGERIO: decimal(item.retencionRefrigerio),
              RETENCION_MENSUAL: decimal(total),
              DEVOLUCION: decimal(0),
              SALDO: decimal(saldo),
            },
          })
          actualizadas += 1
        } else {
          await prisma.rETENCION_EMBARGO.create({
            data: {
              ID_EMBARGO: embargo.ID_EMBARGO,
              PERIODO: per,
              RETENCION_SUELDO: decimal(item.retencionSueldo),
              RETENCION_REFRIGERIO: decimal(item.retencionRefrigerio),
              RETENCION_MENSUAL: decimal(total),
              DEVOLUCION: decimal(0),
              SALDO: decimal(saldo),
              OBSERVACIONES: 'Importado desde planilla de liquidación.',
              USUARIO_CREACION: session.userId,
            },
          })
          creadas += 1
        }

        // Mantener el estado del embargo al día (deuda saldada / siguiente espera).
        embargosTocados.add(embargo.ID_EMBARGO)
        importe = roundMoney(importe + total)

        // Actualizar los saldos en memoria para la próxima fila del mismo mes.
        const lista = retencionesPorEmbargo.get(embargo.ID_EMBARGO) ?? []
        if (existente) {
          existente.RETENCION_MENSUAL = decimal(total)
          existente.RETENCION_SUELDO = decimal(item.retencionSueldo)
          existente.RETENCION_REFRIGERIO = decimal(item.retencionRefrigerio)
          existente.DEVOLUCION = decimal(0)
        } else {
          lista.push({
            ID_RETENCION: 0,
            ID_EMBARGO: embargo.ID_EMBARGO,
            PERIODO: per,
            RETENCION_MENSUAL: decimal(total),
            RETENCION_SUELDO: decimal(item.retencionSueldo),
            RETENCION_REFRIGERIO: decimal(item.retencionRefrigerio),
            DEVOLUCION: decimal(0),
          })
        }
        retencionesPorEmbargo.set(embargo.ID_EMBARGO, lista)
      } catch (error) {
        logServerError('[importarRetencionesPlanilla] Error al guardar:', error)
        omitidas += 1
        errores.push(`DNI ${item.dni}: no se pudo guardar la retención.`)
      }
    }

    for (const idEmbargo of embargosTocados) {
      await recalcularSaldos(idEmbargo)
    }

    // Embargos cancelados con una cuota nueva: pasan a No imputación para que
    // el operador los revise.
    let marcadosNoImputacion = 0
    if (idsNoImputacion.length > 0) {
      const embargosNoImputacion = await prisma.eMBARGO.findMany({
        where: {
          ID_EMBARGO: { in: idsNoImputacion },
          BIT_BORRADO: false,
          ESTADO: { in: ['CANCELADO', 'NO_IMPUTACION'] },
        },
        select: { ID_EMBARGO: true, ESTADO: true },
      })
      for (const embargo of embargosNoImputacion) {
        marcadosNoImputacion += 1
        if (embargo.ESTADO === 'NO_IMPUTACION') continue
        await prisma.eMBARGO.update({
          where: { ID_EMBARGO: embargo.ID_EMBARGO },
          data: {
            ESTADO: 'NO_IMPUTACION',
            FECHA_ULTIMA_MODIFICACION: new Date(),
            USUARIO_ULTIMA_MODIFICACION: session.userId,
          },
        })
      }
    }

    return {
      ok: true,
      periodo: per,
      creadas,
      actualizadas,
      omitidas,
      marcadosNoImputacion,
      importe,
      errores,
    }
  } catch (error) {
    logServerError('[importarRetencionesPlanilla] Error:', error)
    return { ...vacio, error: 'No se pudieron importar las retenciones.' }
  }
})

function resumenToCsv(filas: ResumenRetencion[]): string {
  return toCsv(
    [
      'PERIODO',
      'DNI',
      'AGENTE',
      'EXPEDIENTE',
      'AUTOS',
      'RETENCION_SUELDO',
      'RETENCION_REFRIGERIO',
      'RETENCION_MENSUAL',
      'DEVOLUCION',
      'SALDO',
    ],
    filas.map((fila) => [
      periodoLabel(fila.periodo),
      fila.dni,
      fila.agente,
      fila.expediente,
      fila.autos,
      fila.retencionSueldo.toFixed(2),
      fila.retencionRefrigerio.toFixed(2),
      fila.retencionMensual.toFixed(2),
      fila.devolucion.toFixed(2),
      fila.saldo.toFixed(2),
    ]),
  )
}

export async function exportarResumen(periodo: string): Promise<{ ok: boolean; error?: string; contenido?: string; nombre?: string }> {
  const resultado = await generarResumen(periodo)
  if (!resultado.ok) return { ok: false, error: resultado.error }
  return {
    ok: true,
    contenido: resumenToCsv(resultado.filas),
    nombre: `resumen-retenciones-${periodo}.csv`,
  }
}

export async function exportarDisquete(periodo: string): Promise<{ ok: boolean; error?: string; contenido?: string; nombre?: string }> {
  // El "disquete" legacy se reemplaza por un TXT delimitado listo para liquidación.
  const resultado = await exportarResumen(periodo)
  if (!resultado.ok || !resultado.contenido) return resultado
  return {
    ok: true,
    contenido: resultado.contenido,
    nombre: `disquete-retenciones-${periodo}.txt`,
  }
}

const MESES_LIQUIDACION = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

export interface LiquidacionVismaResult {
  ok: boolean
  error?: string
  contenidoBase64?: string
  nombre?: string
  filas?: number
  omitidos?: number
}

/**
 * Genera el Excel de interfaz para VISMA con el saldo pendiente actual de cada
 * embargo activo: deuda original menos todas las retenciones ya registradas.
 *
 * El saldo siempre es el de hoy; el mes recibido solo define la fecha del
 * archivo (día 1 del mes a liquidar) y su nombre.
 */
export async function exportarLiquidacionVisma(periodoLiquidacion?: string): Promise<LiquidacionVismaResult> {
  try {
    await requireAuthenticatedSession()
    const per = (periodoLiquidacion ?? periodoSiguiente(periodoActual())).trim()
    if (!validarPeriodo(per)) return { ok: false, error: 'Mes a liquidar inválido (usar aaaa-mm).' }
    const [year, month] = per.split('-')
    const fecha = `01/${month}/${year}`
    // Las retenciones de meses posteriores al actual pueden estar precargadas
    // desde el borrador; no se descuentan porque todavía no se aplicaron.
    const periodoHoy = periodoActual()

    const filas: FilaLiquidacionVisma[] = []
    let omitidos = 0

    const embargos = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false, ESTADO: 'ACTIVO' },
      include: {
        DATOS_PERSONALES_AGENTE_JUBILA: {
          select: { DNI_AGENTE: true },
        },
        RETENCION_EMBARGO: {
          where: { PERIODO: { lte: periodoHoy } },
          orderBy: { PERIODO: 'asc' },
        },
      },
    })

    for (const embargo of embargos) {
      const legajo = (embargo.DATOS_PERSONALES_AGENTE_JUBILA.DNI_AGENTE ?? '').replace(/\D/g, '')
      const saldo = roundMoney(
        embargo.RETENCION_EMBARGO.reduce(
          (acc, retencion) => acc - montoRetenido(retencion) + Number(retencion.DEVOLUCION),
          Number(embargo.DEUDA),
        ),
      )
      if (!legajo || saldo <= 0) {
        omitidos += 1
        continue
      }
      filas.push({
        legajo,
        monto: saldo,
        fecha,
      })
    }

    // Una fila por legajo: si hubiera más de un embargo activo, se suma el saldo.
    const porLegajo = new Map<string, FilaLiquidacionVisma>()
    for (const fila of filas) {
      const existente = porLegajo.get(fila.legajo)
      if (!existente) {
        porLegajo.set(fila.legajo, { ...fila })
        continue
      }
      existente.monto = roundMoney(existente.monto + fila.monto)
    }

    const filasFinales = [...porLegajo.values()].sort((a, b) =>
      a.legajo.localeCompare(b.legajo, 'es', { numeric: true }),
    )

    if (filasFinales.length === 0) {
      return {
        ok: false,
        error: 'No hay embargos activos con saldo pendiente para generar la interfaz de VISMA.',
      }
    }

    const { generarExcelLiquidacionVisma } = await import('@/lib/liquidacion-visma')
    const buffer = await generarExcelLiquidacionVisma(filasFinales)
    const nombreMes = MESES_LIQUIDACION[Number(month) - 1] ?? month
    const nombre = `interfaz embargos ${nombreMes} ${year}.xlsx`

    return {
      ok: true,
      contenidoBase64: buffer.toString('base64'),
      nombre,
      filas: filasFinales.length,
      omitidos,
    }
  } catch (error) {
    logServerError('[exportarLiquidacionVisma] Error:', error)
    return { ok: false, error: 'No se pudo generar la interfaz de liquidación para VISMA.' }
  }
}

export async function exportarActivos(): Promise<{ ok: boolean; error?: string; contenido?: string; nombre?: string }> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false, ESTADO: 'ACTIVO' },
      include: includeEmbargo,
      orderBy: { DATOS_PERSONALES_AGENTE_JUBILA: { APELLIDO_AGENTE: 'asc' } },
    })
    const embargos = filas.map(mapEmbargo)
    const contenido = toCsv(
      ['DNI', 'AGENTE', 'PROGRAMA', 'EXPEDIENTE', 'AUTOS', 'DEUDA', 'IMPORTE_MENSUAL', 'RETENIDO', 'SALDO'],
      embargos.map((item) => [
        item.dni,
        item.agente,
        item.programa,
        item.expediente,
        item.autos,
        item.deuda.toFixed(2),
        item.importeMensual.toFixed(2),
        item.totalRetenido.toFixed(2),
        item.saldoActual.toFixed(2),
      ]),
    )
    return { ok: true, contenido, nombre: `activos-retencion-${periodoActual()}.csv` }
  } catch (error) {
    logServerError('[exportarActivos] Error:', error)
    return { ok: false, error: 'No se pudo generar el archivo de activos.' }
  }
}

interface BackupRetencion {
  periodo: string
  sueldo: number
  refrigerio: number
  retencionSueldo?: number
  retencionRefrigerio?: number
  salarioMinimo?: number
  retencionMensual: number
  saldo: number
  devolucion: number
  observaciones: string
}

interface BackupEmbargo {
  dni: string
  agente: string
  estado: string
  autos: string
  expediente: string
  expedienteRetenciones: string
  fechaExpediente: string
  cuenta: string
  sucursal: string
  juez: string
  instancia: string
  nomenclatura: string
  tipoProceso: string
  secretaria: string
  deuda: number
  importeMensual: number
  porcentaje: number
  marcaEspecial: string
  observaciones: string
  fechaAlta: string
  retenciones: BackupRetencion[]
}

interface BackupArchivo {
  version: number
  generadoEl: string
  embargos: BackupEmbargo[]
}

export async function exportarBackup(): Promise<{ ok: boolean; error?: string; contenido?: string; nombre?: string }> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false },
      include: includeEmbargo,
      orderBy: { ID_EMBARGO: 'asc' },
    })

    const backup: BackupArchivo = {
      version: 1,
      generadoEl: new Date().toISOString(),
      embargos: filas.map((fila) => {
        const embargo = mapEmbargo(fila)
        return {
          dni: embargo.dni,
          agente: embargo.agente,
          estado: embargo.estado,
          autos: embargo.autos,
          expediente: embargo.expediente,
          expedienteRetenciones: embargo.expedienteRetenciones,
          fechaExpediente: embargo.fechaExpediente,
          cuenta: embargo.cuenta,
          sucursal: embargo.sucursal,
          juez: embargo.juez,
          instancia: embargo.instancia,
          nomenclatura: embargo.nomenclatura,
          tipoProceso: embargo.tipoProceso,
          secretaria: embargo.secretaria,
          deuda: embargo.deuda,
          importeMensual: embargo.importeMensual,
          porcentaje: embargo.porcentaje,
          marcaEspecial: embargo.marcaEspecial,
          observaciones: embargo.observaciones,
          fechaAlta: embargo.fechaAlta,
          retenciones: [...fila.RETENCION_EMBARGO]
            .sort((a, b) => a.PERIODO.localeCompare(b.PERIODO))
            .map((retencion) => ({
              periodo: retencion.PERIODO,
              sueldo: Number(retencion.SUELDO),
              refrigerio: Number(retencion.REFRIGERIO),
              retencionSueldo: Number(retencion.RETENCION_SUELDO),
              retencionRefrigerio: Number(retencion.RETENCION_REFRIGERIO),
              salarioMinimo: Number(retencion.SALARIO_MINIMO),
              retencionMensual: Number(retencion.RETENCION_MENSUAL),
              saldo: Number(retencion.SALDO),
              devolucion: Number(retencion.DEVOLUCION),
              observaciones: retencion.OBSERVACIONES ?? '',
            })),
        }
      }),
    }

    return {
      ok: true,
      contenido: JSON.stringify(backup, null, 2),
      nombre: `backup-embargos-${periodoActual()}.json`,
    }
  } catch (error) {
    logServerError('[exportarBackup] Error:', error)
    return { ok: false, error: 'No se pudo generar el backup.' }
  }
}

function esBackupRetencion(value: unknown): value is BackupRetencion {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.periodo === 'string' && validarPeriodo(item.periodo)
}

function esBackupEmbargo(value: unknown): value is BackupEmbargo {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.dni === 'string' && item.dni.trim().length > 0
}

export interface RestauracionResult {
  ok: boolean
  error?: string
  creados: number
  omitidos: number
  errores: string[]
}

export const restaurarBackup = conAuditoria(async (payload: string): Promise<RestauracionResult> => {
  try {
    const session = await requireAuthenticatedSession()
    let parsed: unknown
    try {
      parsed = JSON.parse(payload.replace(/^\uFEFF/, ''))
    } catch {
      return { ok: false, error: 'El archivo no es un JSON válido.', creados: 0, omitidos: 0, errores: [] }
    }

    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'El backup no tiene el formato esperado.', creados: 0, omitidos: 0, errores: [] }
    }

    const data = parsed as { version?: unknown; embargos?: unknown }
    if (data.version !== 1 || !Array.isArray(data.embargos)) {
      return { ok: false, error: 'Versión de backup no soportada.', creados: 0, omitidos: 0, errores: [] }
    }

    let creados = 0
    let omitidos = 0
    const errores: string[] = []

    for (const raw of data.embargos.slice(0, 1000)) {
      if (!esBackupEmbargo(raw)) {
        omitidos += 1
        continue
      }

      const agente = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findFirst({
        where: { DNI_AGENTE: raw.dni, BIT_BORRADO: false },
        select: { ID_DATOS_PERSONALES_AGENTE_JUBILA: true },
      })
      if (!agente) {
        omitidos += 1
        errores.push(`DNI ${raw.dni}: agente inexistente.`)
        continue
      }

      const existente = raw.expediente
        ? await prisma.eMBARGO.findFirst({
            where: {
              ID_AGENTE: agente.ID_DATOS_PERSONALES_AGENTE_JUBILA,
              EXPEDIENTE: raw.expediente,
              BIT_BORRADO: false,
            },
            select: { ID_EMBARGO: true },
          })
        : null
      if (existente) {
        omitidos += 1
        continue
      }

      const dataEmbargo = {
        ESTADO: validarEstado(raw.estado) ?? 'ESPERA',
        AUTOS: raw.autos?.trim() || null,
        EXPEDIENTE: raw.expediente?.trim() || null,
        FECHA_EXPEDIENTE: raw.fechaExpediente ? parseDate(raw.fechaExpediente) : null,
        CUENTA: raw.cuenta?.trim() || null,
        SUCURSAL: raw.sucursal?.trim() || null,
        JUEZ: raw.juez?.trim() || null,
        INSTANCIA: raw.instancia?.trim() || null,
        NOMENCLATURA: raw.nomenclatura?.trim() || null,
        TIPO_PROCESO: raw.tipoProceso?.trim() || null,
        SECRETARIA: raw.secretaria?.trim() || null,
        DEUDA: decimal(Number(raw.deuda) || 0),
        IMPORTE_MENSUAL: decimal(Number(raw.importeMensual) || 0),
        PORCENTAJE: raw.porcentaje ? decimal(Number(raw.porcentaje)) : null,
        MARCA_ESPECIAL: raw.marcaEspecial?.trim() || null,
        OBSERVACIONES: raw.observaciones?.trim() || null,
      }

      try {
        const creado = await prisma.eMBARGO.create({
          data: {
            ID_AGENTE: agente.ID_DATOS_PERSONALES_AGENTE_JUBILA,
            ...dataEmbargo,
            FECHA_ALTA: raw.fechaAlta ? parseDate(raw.fechaAlta) ?? new Date() : new Date(),
            USUARIO_CREACION: session.userId,
          },
          select: { ID_EMBARGO: true },
        })

        const retenciones = Array.isArray(raw.retenciones) ? raw.retenciones.filter(esBackupRetencion) : []
        for (const retencion of retenciones) {
          await prisma.rETENCION_EMBARGO.create({
            data: {
              ID_EMBARGO: creado.ID_EMBARGO,
              PERIODO: retencion.periodo,
              SUELDO: decimal(Number(retencion.sueldo) || 0),
              REFRIGERIO: decimal(Number(retencion.refrigerio) || 0),
              RETENCION_SUELDO: decimal(Number(retencion.retencionSueldo) || 0),
              RETENCION_REFRIGERIO: decimal(Number(retencion.retencionRefrigerio) || 0),
              SALARIO_MINIMO: decimal(Number(retencion.salarioMinimo) || SALARIO_MINIMO_DEFAULT),
              RETENCION_MENSUAL: decimal(Number(retencion.retencionMensual) || 0),
              SALDO: decimal(Number(retencion.saldo) || 0),
              DEVOLUCION: decimal(Number(retencion.devolucion) || 0),
              OBSERVACIONES: retencion.observaciones?.trim() || null,
              USUARIO_CREACION: session.userId,
            },
          })
        }
        await recalcularSaldos(creado.ID_EMBARGO)
        creados += 1
      } catch {
        omitidos += 1
        errores.push(`Expediente ${raw.expediente || 's/n'}: no se pudo restaurar.`)
      }
    }

    return { ok: true, creados, omitidos, errores: errores.slice(0, 20) }
  } catch (error) {
    logServerError('[restaurarBackup] Error:', error)
    return { ok: false, error: 'No se pudo restaurar el backup.', creados: 0, omitidos: 0, errores: [] }
  }
})

export interface Inconsistencia {
  idEmbargo: number
  dni: string
  agente: string
  expediente: string
  detalle: string
}

export async function verificarIntegridad(): Promise<{
  ok: boolean
  error?: string
  revisados: number
  inconsistencias: Inconsistencia[]
}> {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false },
      include: includeEmbargo,
    })

    const inconsistencias: Inconsistencia[] = []
    for (const fila of filas) {
      const embargo = mapEmbargo(fila)
      const saldoCalculado = roundMoney(
        [...fila.RETENCION_EMBARGO].reduce(
          (acc, item) => acc - montoRetenido(item) + Number(item.DEVOLUCION),
          Number(fila.DEUDA),
        ),
      )
      if (saldoCalculado !== embargo.saldoActual) {
        inconsistencias.push({
          idEmbargo: embargo.id,
          dni: embargo.dni,
          agente: embargo.agente,
          expediente: embargo.expediente,
          detalle: `Saldo registrado ${embargo.saldoActual.toFixed(2)} ≠ saldo calculado ${saldoCalculado.toFixed(2)}.`,
        })
      }
      if (embargo.saldoActual < 0) {
        inconsistencias.push({
          idEmbargo: embargo.id,
          dni: embargo.dni,
          agente: embargo.agente,
          expediente: embargo.expediente,
          detalle: `Saldo negativo (${embargo.saldoActual.toFixed(2)}).`,
        })
      }
      if (embargo.estado === 'ACTIVO' && embargo.cantidadRetenciones === 0) {
        inconsistencias.push({
          idEmbargo: embargo.id,
          dni: embargo.dni,
          agente: embargo.agente,
          expediente: embargo.expediente,
          detalle: 'Embargo activo sin retenciones imputadas.',
        })
      }
    }

    return { ok: true, revisados: filas.length, inconsistencias }
  } catch (error) {
    logServerError('[verificarIntegridad] Error:', error)
    return { ok: false, error: 'No se pudo verificar la integridad.', revisados: 0, inconsistencias: [] }
  }
}

export const reindexarSaldos = conAuditoria(async (): Promise<{ ok: boolean; error?: string; procesados: number }> => {
  try {
    await requireAuthenticatedSession()
    const filas = await prisma.eMBARGO.findMany({
      where: { BIT_BORRADO: false },
      select: { ID_EMBARGO: true },
    })
    for (const fila of filas) {
      await recalcularSaldos(fila.ID_EMBARGO)
    }
    return { ok: true, procesados: filas.length }
  } catch (error) {
    logServerError('[reindexarSaldos] Error:', error)
    return { ok: false, error: 'No se pudieron reindexar los saldos.', procesados: 0 }
  }
})
