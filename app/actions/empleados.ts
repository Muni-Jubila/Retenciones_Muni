'use server'

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireAuthenticatedSession } from '@/lib/auth-session'
import { logServerError } from '@/lib/safe-error'
import { mapEmpleado, type Empleado } from '@/lib/empleados'
import { getDateValidationError } from '@/lib/format-utils'
import { parseExpedienteRetenciones } from '@/lib/embargos'
import { conAuditoria } from '@/lib/auditoria'

const includeRegimen = { REGIMEN_JUBILATORIO: true } as const

const ordenApellidoNombre = [
  { APELLIDO_AGENTE: 'asc' as const },
  { NOMBRE_AGENTE: 'asc' as const },
]

/**
 * Hidrata los agentes respetando el orden de los ids recibidos.
 * Se usa cuando la búsqueda resuelve primero los ids con SQL crudo (más rápido
 * y predecible que un filtro de relación dentro de un OR de Prisma).
 */
async function hidratarEmpleados(ids: { id: number }[]): Promise<Empleado[]> {
  if (ids.length === 0) return []

  const filas = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
    where: {
      BIT_BORRADO: false,
      ID_DATOS_PERSONALES_AGENTE_JUBILA: { in: ids.map((fila) => fila.id) },
    },
    include: includeRegimen,
  })

  const porId = new Map(filas.map((fila) => [fila.ID_DATOS_PERSONALES_AGENTE_JUBILA, fila]))
  return ids
    .map((fila) => porId.get(fila.id))
    .filter((fila): fila is NonNullable<typeof fila> => Boolean(fila))
    .map(mapEmpleado)
}

export async function buscarEmpleados(query: string): Promise<Empleado[]> {
  await requireAuthenticatedSession()

  const q = query.trim()

  try {
    if (!q) {
      const filas = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
        where: { BIT_BORRADO: false },
        include: includeRegimen,
        orderBy: ordenApellidoNombre,
        take: 100,
      })
      return filas.map(mapEmpleado)
    }

    const digits = q.replace(/\D/g, '')
    const esBusquedaNumerica = /^[\d./\s-]+$/.test(q) && digits.length > 0
    const esFormatoMunicipal = /^\d{3}\.\d{3}\/\d{2}$/.test(q)

    if (esFormatoMunicipal) {
      const municipal = parseExpedienteRetenciones(q)
      if (municipal == null) return []
      const filas = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
        where: {
          BIT_BORRADO: false,
          EMBARGO: {
            some: {
              BIT_BORRADO: false,
              NRO_EXPEDIENTE_RETENCIONES: municipal,
            },
          },
        },
        include: includeRegimen,
        orderBy: ordenApellidoNombre,
        take: 50,
      })
      return filas.map(mapEmpleado)
    }

    if (esBusquedaNumerica) {
      // No usar `EMBARGO: { some: ... }` dentro de un OR de Prisma ni subconsultas
      // correlacionadas: en SQL Server el optimizador elige un plan con scans
      // anidados y la búsqueda numérica queda colgada durante minutos. Se buscan
      // los ids en cada tabla por separado y luego se hidratan los agentes.
      const patrones = q === digits ? [digits] : [digits, q]
      const likesExpediente = patrones.map(
        (patron) => Prisma.sql`[EXPEDIENTE] LIKE ${`%${patron}%`}`,
      )

      const [porDni, porExpediente] = await Promise.all([
        prisma.$queryRaw<{ id: number }[]>`
          SELECT TOP 50 [ID_DATOS_PERSONALES_AGENTE_JUBILA] AS id
          FROM [dbo].[COMUN_DATOS_PERSONALES_AGENTE_JUBILA]
          WHERE [BIT_BORRADO] = 0
            AND [DNI_AGENTE] LIKE ${`%${digits}%`}
        `,
        prisma.$queryRaw<{ id: number }[]>`
          SELECT DISTINCT TOP 50 [ID_AGENTE] AS id
          FROM [dbo].[RETENCIONES_EMBARGO]
          WHERE [BIT_BORRADO] = 0
            AND (${Prisma.join(likesExpediente, ' OR ')})
        `,
      ])

      const ids = Array.from(new Set([...porDni, ...porExpediente].map((fila) => fila.id)))
      if (ids.length === 0) return []

      const filas = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findMany({
        where: {
          BIT_BORRADO: false,
          ID_DATOS_PERSONALES_AGENTE_JUBILA: { in: ids },
        },
        include: includeRegimen,
        orderBy: ordenApellidoNombre,
        take: 50,
      })
      return filas.map(mapEmpleado)
    }

    const ids = await prisma.$queryRaw<{ id: number }[]>`
      SELECT TOP 50 [ID_DATOS_PERSONALES_AGENTE_JUBILA] AS id
      FROM [dbo].[COMUN_DATOS_PERSONALES_AGENTE_JUBILA]
      WHERE ([APELLIDO_AGENTE] COLLATE Latin1_General_CI_AI LIKE '%' + ${q} + '%'
         OR [NOMBRE_AGENTE] COLLATE Latin1_General_CI_AI LIKE '%' + ${q} + '%')
        AND [BIT_BORRADO] = 0
      ORDER BY [APELLIDO_AGENTE] ASC, [NOMBRE_AGENTE] ASC
    `

    return hidratarEmpleados(ids)
  } catch (error) {
    logServerError('[buscarEmpleados] Error:', error)
    throw new Error('Error al buscar empleados en la base de datos.')
  }
}

export async function getEmpleadoPorId(id: number): Promise<Empleado | null> {
  try {
    await requireAuthenticatedSession()
    if (!Number.isInteger(id) || id <= 0) return null
    const fila = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findFirst({
      where: { ID_DATOS_PERSONALES_AGENTE_JUBILA: id, BIT_BORRADO: false },
      include: includeRegimen,
    })
    return fila ? mapEmpleado(fila) : null
  } catch (error) {
    logServerError('[getEmpleadoPorId] Error:', error)
    return null
  }
}

export async function getUltimoEmpleado(): Promise<Empleado | null> {
  try {
    await requireAuthenticatedSession()
    const fila = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.findFirst({
      where: { BIT_BORRADO: false },
      include: includeRegimen,
      orderBy: [
        { FECHA_ULTIMA_MODIFICACION: { sort: 'desc', nulls: 'last' } },
        { ID_DATOS_PERSONALES_AGENTE_JUBILA: 'desc' },
      ],
    })
    return fila ? mapEmpleado(fila) : null
  } catch (error) {
    logServerError('[getUltimoEmpleado] Error:', error)
    return null
  }
}

export interface EmpleadoUpdateInput {
  apellido: string
  segundoApellido: string
  nombre: string
  segundoNombre: string
  telefono: string
  correo: string
  fechaNacimiento: string
}

export interface ActualizarEmpleadoResult {
  ok: boolean
  error?: string
  field?: string
  empleado?: Empleado
}

function parseDate(value: string): Date | null {
  const parts = value.trim().split('/')
  if (parts.length !== 3) return null
  const [day, month, year] = parts.map(Number)
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) return null
  return new Date(Date.UTC(year, month - 1, day))
}

export const actualizarEmpleado = conAuditoria(async (
  id: number,
  input: EmpleadoUpdateInput,
): Promise<ActualizarEmpleadoResult> => {
  try {
    const session = await requireAuthenticatedSession()

    if (!Number.isInteger(id) || id <= 0) {
      return { ok: false, error: 'Empleado inválido.' }
    }

    const apellido = input.apellido.trim()
    const segundoApellido = input.segundoApellido.trim()
    const nombre = input.nombre.trim()
    const segundoNombre = input.segundoNombre.trim()
    const telefono = input.telefono.trim()
    const correo = input.correo.trim()

    if (!apellido) return { ok: false, error: 'El apellido es obligatorio.', field: 'apellido' }
    if (!nombre) return { ok: false, error: 'El nombre es obligatorio.', field: 'nombre' }
    if (apellido.length > 255) return { ok: false, error: 'El apellido es demasiado largo.', field: 'apellido' }
    if (nombre.length > 255) return { ok: false, error: 'El nombre es demasiado largo.', field: 'nombre' }
    if (telefono.length > 50) return { ok: false, error: 'El teléfono es demasiado largo.', field: 'telefono' }
    if (correo.length > 255) return { ok: false, error: 'El correo es demasiado largo.', field: 'correo' }

    const dateError = getDateValidationError(input.fechaNacimiento, true)
    if (dateError) {
      return { ok: false, error: dateError, field: 'fechaNacimiento' }
    }
    const fechaNacimiento = parseDate(input.fechaNacimiento)
    if (!fechaNacimiento) {
      return { ok: false, error: 'La fecha de nacimiento es obligatoria.', field: 'fechaNacimiento' }
    }

    const fila = await prisma.dATOS_PERSONALES_AGENTE_JUBILA.update({
      where: { ID_DATOS_PERSONALES_AGENTE_JUBILA: id },
      data: {
        APELLIDO_AGENTE: apellido,
        SEGUNDO_APELLIDO_AGENTE: segundoApellido || null,
        NOMBRE_AGENTE: nombre,
        SEGUNDO_NOMBRE_AGENTE: segundoNombre || null,
        NUMERO_TELEFONO: telefono || null,
        CORREO_ELECTRONICO: correo || null,
        FECHA_NACIMIENTO: fechaNacimiento,
        FECHA_ULTIMA_MODIFICACION: new Date(),
        USUARIO_ULTIMA_MODIFICACION: session.userId,
        ORIGEN: 'RETENCIONES',
      },
      include: includeRegimen,
    })

    return { ok: true, empleado: mapEmpleado(fila) }
  } catch (error) {
    logServerError('[actualizarEmpleado] Error:', error)
    return { ok: false, error: 'No se pudieron guardar los cambios del empleado.' }
  }
})
