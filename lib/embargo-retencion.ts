import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { roundMoney } from '@/lib/embargos'

type RetencionDb = Prisma.RETENCION_EMBARGOGetPayload<Record<string, never>>

export interface RetencionMonto {
  PERIODO?: string
  RETENCION_MENSUAL: Prisma.Decimal | number | null
  RETENCION_SUELDO?: Prisma.Decimal | number | null
  RETENCION_REFRIGERIO?: Prisma.Decimal | number | null
  DEVOLUCION: Prisma.Decimal | number
}

export interface CandidatoRetencion {
  idEmbargo: number
  idAgente: number
  estado: string
  fechaAlta: Date
  expediente: string
  deuda: number
  saldo: number
}

export interface ObjetivoRetencion extends CandidatoRetencion {
  activado: boolean
  importeMensual: number
  porcentaje: number
  retenciones: RetencionDb[]
}

export function montoRetenido(retencion: RetencionMonto): number {
  const mensual = Number(retencion.RETENCION_MENSUAL ?? 0)
  if (mensual > 0) return roundMoney(mensual)
  return roundMoney(Number(retencion.RETENCION_SUELDO ?? 0) + Number(retencion.RETENCION_REFRIGERIO ?? 0))
}

export function saldoEmbargo(deuda: number, retenciones: RetencionMonto[]): number {
  return roundMoney(
    retenciones.reduce(
      (acc, retencion) => acc - montoRetenido(retencion) + Number(retencion.DEVOLUCION),
      deuda,
    ),
  )
}

/**
 * Devuelve el activo si existe; si no, el embargo más antiguo en espera con
 * saldo pendiente. No escribe en la base: se usa para la vista previa.
 */
export function elegirCandidatoRetencion(candidatos: CandidatoRetencion[]): CandidatoRetencion | null {
  const activo = candidatos.find((candidato) => candidato.estado === 'ACTIVO')
  if (activo) return activo

  const espera = candidatos
    .filter((candidato) => candidato.estado === 'ESPERA')
    .sort(
      (a, b) => a.fechaAlta.getTime() - b.fechaAlta.getTime() || a.idEmbargo - b.idEmbargo,
    )

  return espera.find((candidato) => candidato.saldo > 0) ?? null
}

/**
 * Resuelve a qué embargo corresponde cargar una retención:
 *  - si el agente tiene un ACTIVO, ese;
 *  - si no, el ESPERA más antiguo con saldo > 0, que pasa a ACTIVO.
 * Los ESPERA con saldo <= 0 se pasan a BAJA y se saltean.
 */
export async function resolverEmbargoParaRetencion(
  idAgente: number,
  usuarioId?: number,
): Promise<ObjetivoRetencion | null> {
  const filas = await prisma.eMBARGO.findMany({
    where: {
      ID_AGENTE: idAgente,
      BIT_BORRADO: false,
      ESTADO_RETENCION: { NOMBRE: { in: ['ACTIVO', 'ESPERA'] } },
    },
    include: {
      ESTADO_RETENCION: { select: { NOMBRE: true } },
      RETENCION_EMBARGO: { orderBy: { PERIODO: 'asc' } },
    },
    orderBy: [{ FECHA_ALTA: 'asc' }, { ID_EMBARGO: 'asc' }],
  })

  if (filas.length === 0) return null

  const candidatos: (CandidatoRetencion & { fila: (typeof filas)[number] })[] = filas.map(
    (fila) => ({
      idEmbargo: fila.ID_EMBARGO,
      idAgente: fila.ID_AGENTE,
      estado: fila.ESTADO_RETENCION.NOMBRE,
      fechaAlta: fila.FECHA_ALTA,
      expediente: fila.EXPEDIENTE ?? '',
      deuda: Number(fila.DEUDA),
      saldo: saldoEmbargo(Number(fila.DEUDA), fila.RETENCION_EMBARGO),
      fila,
    }),
  )

  const activo = candidatos.find((candidato) => candidato.estado === 'ACTIVO')
  if (activo) {
    return {
      ...activo,
      activado: false,
      importeMensual: Number(activo.fila.IMPORTE_MENSUAL),
      porcentaje: Number(activo.fila.PORCENTAJE ?? 0),
      retenciones: activo.fila.RETENCION_EMBARGO,
    }
  }

  const espera = candidatos
    .filter((candidato) => candidato.estado === 'ESPERA')
    .sort(
      (a, b) => a.fechaAlta.getTime() - b.fechaAlta.getTime() || a.idEmbargo - b.idEmbargo,
    )

  for (const candidato of espera) {
    if (candidato.saldo <= 0) {
      await prisma.eMBARGO.update({
        where: { ID_EMBARGO: candidato.idEmbargo },
        data: {
          ESTADO_RETENCION: { connect: { NOMBRE: 'BAJA' } },
          SALDO_ACTUAL: new Prisma.Decimal(roundMoney(candidato.saldo).toFixed(2)),
          FECHA_BAJA: new Date(),
          MOTIVO_BAJA: 'Deuda cancelada',
          FECHA_ULTIMA_MODIFICACION: new Date(),
          ...(usuarioId ? { USUARIO_ULTIMA_MODIFICACION: usuarioId } : {}),
        },
      })
      continue
    }

    await prisma.eMBARGO.update({
      where: { ID_EMBARGO: candidato.idEmbargo },
      data: {
        ESTADO_RETENCION: { connect: { NOMBRE: 'ACTIVO' } },
        FECHA_BAJA: null,
        MOTIVO_BAJA: null,
        FECHA_ULTIMA_MODIFICACION: new Date(),
        ...(usuarioId ? { USUARIO_ULTIMA_MODIFICACION: usuarioId } : {}),
      },
    })

    return {
      ...candidato,
      activado: true,
      importeMensual: Number(candidato.fila.IMPORTE_MENSUAL),
      porcentaje: Number(candidato.fila.PORCENTAJE ?? 0),
      retenciones: candidato.fila.RETENCION_EMBARGO,
    }
  }

  return null
}
