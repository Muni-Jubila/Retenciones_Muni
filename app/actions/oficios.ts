'use server'

// pdf.js (incluido en unpdf) usa los iterator helpers de ES2025. Next.js soporta
// Node 20, que todavía no los trae, así que registramos el polyfill antes de
// cargar el extractor.
import 'core-js/proposals/iterator-helpers'
import { extractText } from 'unpdf'
import { requireAuthenticatedSession } from '@/lib/auth-session'
import { buscarEmpleados } from '@/app/actions/empleados'
import { prisma } from '@/lib/prisma'
import { eliminarCarga, leerCarga } from '@/lib/carga-archivos'
import { composeFullName } from '@/lib/empleados'
import { normalizarNumeroOficio } from '@/lib/embargos'
import { parseOficio, normalizarDni, type DatosOficio } from '@/lib/oficio-parser'
import type { Empleado } from '@/lib/empleados'
import { logServerError } from '@/lib/safe-error'

const MAX_PDF_BYTES = 6 * 1024 * 1024

export interface AnalizarOficioInput {
  nombreArchivo: string
  /** PDF en base64 (camino anterior, para archivos chicos). */
  contenidoBase64?: string
  /** Identificador de la carga por fragmentos (permite archivos grandes). */
  id?: string
}

export interface EmbargoExistenteOficio {
  id: number
  expediente: string
  estado: string
  numeroOficio?: string
  dni?: string
  agente?: string
}

export interface AnalizarOficioResult {
  ok: boolean
  error?: string
  datos?: DatosOficio
  agente?: Empleado | null
  /** Embargos ya cargados del agente, para avisar si el expediente se repite. */
  embargosExistentes?: EmbargoExistenteOficio[]
  /** Embargos de cualquier agente que ya tengan el mismo N° de oficio. */
  oficiosExistentes?: EmbargoExistenteOficio[]
  advertencias: string[]
}

function base64ToBuffer(base64: string): Buffer {
  // El navegador puede enviar "data:application/pdf;base64,..." o variantes con
  // otro MIME (por ejemplo application/octet-stream).
  const clean = base64.replace(/^data:[^;]*;base64,/, '').replace(/\s/g, '')
  return Buffer.from(clean, 'base64')
}

async function analizarContenido(
  buffer: Buffer,
  nombreArchivo: string,
): Promise<AnalizarOficioResult> {
  if (buffer.length === 0) {
    return { ok: false, error: 'El archivo PDF está vacío.', advertencias: [] }
  }
  if (!buffer.subarray(0, 5).toString('latin1').startsWith('%PDF')) {
    return { ok: false, error: 'El archivo no parece ser un PDF válido.', advertencias: [] }
  }

  let text = ''
  try {
    const extraido = await extractText(new Uint8Array(buffer), { mergePages: true })
    text = typeof extraido.text === 'string' ? extraido.text : ''
  } catch (error) {
    logServerError('[analizarOficioJudicial] Error al extraer texto:', error)
    return {
      ok: false,
      error: 'No se pudo leer el texto del PDF. Verificá que no esté protegido o que sea un PDF con texto (no una imagen escaneada).',
      advertencias: [],
    }
  }

  if (!text.trim()) {
    return {
      ok: false,
      error: 'El PDF no contiene texto seleccionable. Si es un escaneo, primero hay que pasarlo por OCR.',
      advertencias: [],
    }
  }

  const datos = parseOficio(text, nombreArchivo)
  const advertencias = [...datos.advertencias]

  let agente: Empleado | null = null
  if (datos.dni) {
    try {
      const encontrados = await buscarEmpleados(datos.dni)
      const dniBuscado = normalizarDni(datos.dni)
      agente = encontrados.find((empleado) => normalizarDni(empleado.dni) === dniBuscado) ?? null
    } catch (error) {
      logServerError('[analizarOficioJudicial] Error al buscar el agente:', error)
      advertencias.push('No se pudo consultar la base de agentes.')
    }

    if (!agente) {
      advertencias.push(
        `No se encontró un agente con DNI ${datos.dni}. Podés buscarlo manualmente por DNI, apellido o nombre.`,
      )
    }
  } else {
    advertencias.push('No se pudo detectar el DNI; buscá el agente manualmente.')
  }

  let embargosExistentes: EmbargoExistenteOficio[] = []
  if (agente) {
    try {
      const embargos = await prisma.eMBARGO.findMany({
        where: { ID_AGENTE: agente.id, BIT_BORRADO: false },
        select: {
          ID_EMBARGO: true,
          EXPEDIENTE: true,
          NRO_OFICIO: true,
          ESTADO_RETENCION: { select: { NOMBRE: true } },
        },
      })
      embargosExistentes = embargos.map((embargo) => ({
        id: embargo.ID_EMBARGO,
        expediente: embargo.EXPEDIENTE ?? '',
        numeroOficio: embargo.NRO_OFICIO ?? '',
        estado: embargo.ESTADO_RETENCION.NOMBRE,
      }))
    } catch (error) {
      logServerError('[analizarOficioJudicial] Error al consultar embargos:', error)
      advertencias.push('No se pudieron consultar los embargos ya cargados del agente.')
    }
  }

  let oficiosExistentes: EmbargoExistenteOficio[] = []
  if (datos.numeroOficio) {
    try {
      const candidatos = await prisma.eMBARGO.findMany({
        where: { BIT_BORRADO: false, NRO_OFICIO: { not: null } },
        select: {
          ID_EMBARGO: true,
          EXPEDIENTE: true,
          NRO_OFICIO: true,
          ESTADO_RETENCION: { select: { NOMBRE: true } },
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
      })
      const objetivo = normalizarNumeroOficio(datos.numeroOficio)
      oficiosExistentes = candidatos
        .filter((embargo) => normalizarNumeroOficio(embargo.NRO_OFICIO) === objetivo)
        .map((embargo) => ({
          id: embargo.ID_EMBARGO,
          expediente: embargo.EXPEDIENTE ?? '',
          numeroOficio: embargo.NRO_OFICIO ?? '',
          estado: embargo.ESTADO_RETENCION.NOMBRE,
          dni: embargo.DATOS_PERSONALES_AGENTE_JUBILA.DNI_AGENTE ?? '',
          agente: composeFullName({
            apellido: embargo.DATOS_PERSONALES_AGENTE_JUBILA.APELLIDO_AGENTE,
            segundoApellido: embargo.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_APELLIDO_AGENTE,
            nombre: embargo.DATOS_PERSONALES_AGENTE_JUBILA.NOMBRE_AGENTE,
            segundoNombre: embargo.DATOS_PERSONALES_AGENTE_JUBILA.SEGUNDO_NOMBRE_AGENTE,
          }),
        }))
    } catch (error) {
      logServerError('[analizarOficioJudicial] Error al consultar oficios repetidos:', error)
    }
  }

  return { ok: true, datos, agente, embargosExistentes, oficiosExistentes, advertencias }
}

export async function analizarOficioJudicial(input: AnalizarOficioInput): Promise<AnalizarOficioResult> {
  try {
    await requireAuthenticatedSession()

    if (!input) {
      return { ok: false, error: 'No se recibió el archivo PDF.', advertencias: [] }
    }

    // Archivo subido en fragmentos: no tiene límite práctico de tamaño.
    if (input.id) {
      const carga = await leerCarga(input.id)
      if (!carga) {
        return {
          ok: false,
          error: 'El archivo no se subió completo o la carga venció. Volvé a intentarlo.',
          advertencias: [],
        }
      }
      try {
        return await analizarContenido(carga.buffer, carga.nombre || input.nombreArchivo || '')
      } finally {
        await eliminarCarga(input.id)
      }
    }

    if (typeof input.contenidoBase64 !== 'string' || !input.contenidoBase64.trim()) {
      return { ok: false, error: 'No se recibió el archivo PDF.', advertencias: [] }
    }

    const buffer = base64ToBuffer(input.contenidoBase64)
    if (buffer.length > MAX_PDF_BYTES) {
      return { ok: false, error: 'El PDF supera el tamaño máximo permitido (6 MB).', advertencias: [] }
    }

    return await analizarContenido(buffer, input.nombreArchivo ?? '')
  } catch (error) {
    logServerError('[analizarOficioJudicial] Error:', error)
    return {
      ok: false,
      error: 'No se pudo procesar el oficio judicial. Verificá la conexión e intentá nuevamente.',
      advertencias: [],
    }
  }
}
