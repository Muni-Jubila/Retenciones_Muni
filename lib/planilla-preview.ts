/**
 * Vista previa de la importación de la planilla de liquidación.
 *
 * Se ejecuta en el route handler (Node), no como Server Action, porque
 * ExcelJS necesita un stream de Node para leer planillas grandes.
 */

import { Readable } from 'node:stream'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { composeFullName } from '@/lib/empleados'
import { formatMoney, roundMoney } from '@/lib/embargos'
import {
  elegirCandidatoRetencion,
  montoRetenido,
  saldoEmbargo,
  type CandidatoRetencion,
} from '@/lib/embargo-retencion'
import { parsearPlanillaRetenciones } from '@/lib/planilla-retenciones'

export interface RetencionPlanillaItem {
  dni: string
  agente: string
  nombre: string
  retencionSueldo: number
  retencionRefrigerio: number
  total: number
  procesos: string[]
  conceptos: string[]
  periodo: string
  idEmbargo: number | null
  expediente: string
  saldoDisponible: number
  /** Estado actual del embargo elegido. */
  estadoEmbargo: string
  /** El embargo está en espera y pasará a activo al confirmar. */
  activara: boolean
  /**
   * crear / actualizar: se carga la retención.
   * no_imputacion: el embargo está cancelado (o ya marcado como no imputación);
   *   el importe no se imputa y el embargo queda/se mantiene en NO_IMPUTACION.
   * error: no se puede procesar (agente inexistente o sin embargo aplicable).
   */
  accion: 'crear' | 'actualizar' | 'no_imputacion' | 'error'
  error?: string
}

export interface AnalizarPlanillaResult {
  ok: boolean
  error?: string
  periodo?: string
  items: RetencionPlanillaItem[]
  resumen: {
    total: number
    crear: number
    actualizar: number
    noImputacion: number
    errores: number
    importe: number
    importeNoImputacion: number
  }
  advertencias: string[]
}

export function resumenPlanillaVacio(): AnalizarPlanillaResult {
  return {
    ok: false,
    items: [],
    resumen: {
      total: 0,
      crear: 0,
      actualizar: 0,
      noImputacion: 0,
      errores: 0,
      importe: 0,
      importeNoImputacion: 0,
    },
    advertencias: [],
  }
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
    where: { DNI_AGENTE: { in: dnis }, BIT_BORRADO: false },
    select,
  })

  const encontrados = new Set(agentes.map((agente) => (agente.DNI_AGENTE ?? '').replace(/\D/g, '')))
  const faltantes = dnis.filter((dni) => !encontrados.has(dni))
  if (faltantes.length > 0) {
    const extra = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
      where: {
        BIT_BORRADO: false,
        OR: faltantes.map((dni) => ({ DNI_AGENTE: { contains: dni } })),
      },
      select,
    })
    agentes = [...agentes, ...extra]
  }

  return agentes
}

async function buscarEmbargosAplicables(idsAgente: number[]) {
  if (idsAgente.length === 0) return []
  return prisma.eMBARGO.findMany({
    where: {
      ID_AGENTE: { in: idsAgente },
      BIT_BORRADO: false,
      ESTADO_RETENCION: { NOMBRE: { in: ['ACTIVO', 'ESPERA'] } },
    },
    select: {
      ID_EMBARGO: true,
      ID_AGENTE: true,
      EXPEDIENTE: true,
      DEUDA: true,
      FECHA_ALTA: true,
      ESTADO_RETENCION: { select: { NOMBRE: true } },
    },
    orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
  })
}

async function buscarEmbargosNoImputacion(idsAgente: number[]) {
  if (idsAgente.length === 0) return []
  return prisma.eMBARGO.findMany({
    where: {
      ID_AGENTE: { in: idsAgente },
      BIT_BORRADO: false,
      ESTADO_RETENCION: { NOMBRE: { in: ['CANCELADO', 'NO_IMPUTACION'] } },
    },
    select: { ID_EMBARGO: true, ID_AGENTE: true, EXPEDIENTE: true },
    orderBy: [{ FECHA_ALTA: 'desc' }, { ID_EMBARGO: 'desc' }],
  })
}

type RetencionPlanilla = {
  ID_RETENCION: number
  ID_EMBARGO: number
  PERIODO: string
  RETENCION_MENSUAL: Prisma.Decimal | number | null
  RETENCION_SUELDO: Prisma.Decimal | number | null
  RETENCION_REFRIGERIO: Prisma.Decimal | number | null
  DEVOLUCION: Prisma.Decimal | number
}

function agruparRetencionesPorEmbargo(retenciones: RetencionPlanilla[]) {
  const porEmbargo = new Map<number, RetencionPlanilla[]>()
  for (const retencion of retenciones) {
    const lista = porEmbargo.get(retencion.ID_EMBARGO) ?? []
    lista.push(retencion)
    porEmbargo.set(retencion.ID_EMBARGO, lista)
  }
  return porEmbargo
}

function saldoPrevioEmbargo(
  embargo: CandidatoRetencion,
  periodo: string,
  retenciones: ReturnType<typeof agruparRetencionesPorEmbargo>,
): number {
  const previas = (retenciones.get(embargo.idEmbargo) ?? []).filter(
    (retencion) => retencion.PERIODO < periodo,
  )
  return roundMoney(
    previas.reduce(
      (acc, retencion) => acc - montoRetenido(retencion) + Number(retencion.DEVOLUCION),
      embargo.deuda,
    ),
  )
}

export async function analizarPlanillaRetencionesArchivo(
  webStream: ReadableStream<Uint8Array>,
): Promise<AnalizarPlanillaResult> {
  const planilla = await parsearPlanillaRetenciones(Readable.fromWeb(webStream as never))

  if (planilla.filas.length === 0) {
    return {
      ...resumenPlanillaVacio(),
      ok: true,
      periodo: planilla.periodo,
      advertencias: planilla.advertencias,
    }
  }

  const dnis = planilla.filas.map((fila) => fila.dni)
  const agentes = await buscarAgentesPorDnis(dnis)
  const agentePorDni = new Map<string, (typeof agentes)[number]>()
  for (const agente of agentes) {
    agentePorDni.set((agente.DNI_AGENTE ?? '').replace(/\D/g, ''), agente)
  }

  const embargos = await buscarEmbargosAplicables(
    agentes.map((agente) => agente.ID_DATOS_PERSONALES_AGENTE_JUBILA),
  )
  const idsEmbargo = embargos.map((embargo) => embargo.ID_EMBARGO)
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

  const candidatosPorAgente = new Map<number, CandidatoRetencion[]>()
  for (const embargo of embargos) {
    const lista = candidatosPorAgente.get(embargo.ID_AGENTE) ?? []
    lista.push({
      idEmbargo: embargo.ID_EMBARGO,
      idAgente: embargo.ID_AGENTE,
      estado: embargo.ESTADO_RETENCION.NOMBRE,
      fechaAlta: embargo.FECHA_ALTA,
      expediente: embargo.EXPEDIENTE ?? '',
      deuda: Number(embargo.DEUDA),
      saldo: saldoEmbargo(
        Number(embargo.DEUDA),
        retencionesPorEmbargo.get(embargo.ID_EMBARGO) ?? [],
      ),
    })
    candidatosPorAgente.set(embargo.ID_AGENTE, lista)
  }

  const objetivoPorAgente = new Map<number, CandidatoRetencion>()
  for (const [idAgente, candidatos] of candidatosPorAgente) {
    const objetivo = elegirCandidatoRetencion(candidatos)
    if (objetivo) objetivoPorAgente.set(idAgente, objetivo)
  }

  const idsSinActivo = agentes
    .filter((agente) => !objetivoPorAgente.has(agente.ID_DATOS_PERSONALES_AGENTE_JUBILA))
    .map((agente) => agente.ID_DATOS_PERSONALES_AGENTE_JUBILA)
  const embargosNoImputacion = await buscarEmbargosNoImputacion(idsSinActivo)
  const noImputacionPorAgente = new Map<number, (typeof embargosNoImputacion)[number]>()
  for (const embargo of embargosNoImputacion) {
    if (!noImputacionPorAgente.has(embargo.ID_AGENTE)) noImputacionPorAgente.set(embargo.ID_AGENTE, embargo)
  }

  const advertencias = [...planilla.advertencias]
  const hayEsperaSinSaldo = [...candidatosPorAgente.values()].some((candidatos) =>
    candidatos.some((candidato) => candidato.estado === 'ESPERA' && candidato.saldo <= 0),
  )
  if (hayEsperaSinSaldo) {
    advertencias.push(
      'Hay embargos en espera con saldo <= 0; al confirmar se pasarán a BAJA y se buscará la siguiente espera.',
    )
  }

  const items: RetencionPlanillaItem[] = []
  for (const fila of planilla.filas) {
    const agente = agentePorDni.get(fila.dni)
    const base: RetencionPlanillaItem = {
      dni: fila.dni,
      agente: agente
        ? composeFullName({
            apellido: agente.APELLIDO_AGENTE,
            segundoApellido: agente.SEGUNDO_APELLIDO_AGENTE,
            nombre: agente.NOMBRE_AGENTE,
            segundoNombre: agente.SEGUNDO_NOMBRE_AGENTE,
          })
        : fila.nombre,
      nombre: fila.nombre,
      retencionSueldo: fila.retencionSueldo,
      retencionRefrigerio: fila.retencionRefrigerio,
      total: fila.total,
      procesos: fila.procesos,
      conceptos: fila.conceptos,
      periodo: planilla.periodo,
      idEmbargo: null,
      expediente: '',
      saldoDisponible: 0,
      estadoEmbargo: '',
      activara: false,
      accion: 'error',
    }

    if (!agente) {
      items.push({ ...base, error: 'No se encontró el agente por DNI.' })
      continue
    }

    const embargo = objetivoPorAgente.get(agente.ID_DATOS_PERSONALES_AGENTE_JUBILA)
    if (!embargo) {
      const noImputacion = noImputacionPorAgente.get(agente.ID_DATOS_PERSONALES_AGENTE_JUBILA)
      if (noImputacion) {
        // El embargo ya está cancelado (o marcado como no imputación) y la
        // planilla trae una cuota nueva: queda como No imputación para revisar.
        items.push({
          ...base,
          idEmbargo: noImputacion.ID_EMBARGO,
          expediente: noImputacion.EXPEDIENTE ?? '',
          estadoEmbargo: 'NO_IMPUTACION',
          accion: 'no_imputacion',
        })
        continue
      }
      items.push({ ...base, error: 'El agente no tiene un embargo activo ni en espera.' })
      continue
    }

    const saldoDisponible = saldoPrevioEmbargo(embargo, planilla.periodo, retencionesPorEmbargo)
    const existente = (retencionesPorEmbargo.get(embargo.idEmbargo) ?? []).find(
      (retencion) => retencion.PERIODO === planilla.periodo,
    )
    const item: RetencionPlanillaItem = {
      ...base,
      idEmbargo: embargo.idEmbargo,
      expediente: embargo.expediente,
      saldoDisponible: Math.max(saldoDisponible, 0),
      estadoEmbargo: embargo.estado,
      activara: embargo.estado === 'ESPERA',
    }

    if (fila.total > saldoDisponible) {
      items.push({
        ...item,
        error: `Supera el saldo disponible (${formatMoney(Math.max(saldoDisponible, 0))}).`,
      })
      continue
    }

    items.push({ ...item, accion: existente ? 'actualizar' : 'crear' })
  }

  const resumen = items.reduce(
    (acc, item) => {
      acc.total += 1
      if (item.accion === 'crear') {
        acc.crear += 1
        acc.importe = roundMoney(acc.importe + item.total)
      } else if (item.accion === 'actualizar') {
        acc.actualizar += 1
        acc.importe = roundMoney(acc.importe + item.total)
      } else if (item.accion === 'no_imputacion') {
        acc.noImputacion += 1
        acc.importeNoImputacion = roundMoney(acc.importeNoImputacion + item.total)
      } else {
        acc.errores += 1
      }
      return acc
    },
    {
      total: 0,
      crear: 0,
      actualizar: 0,
      noImputacion: 0,
      errores: 0,
      importe: 0,
      importeNoImputacion: 0,
    },
  )

  return {
    ok: true,
    periodo: planilla.periodo,
    items,
    resumen,
    advertencias,
  }
}
