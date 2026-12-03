import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Contexto de auditoría de la petición en curso.
 *
 * Los triggers de SQL Server (RETENCIONES_AUDITORIA / JUBILA_AUDITORIA) leen
 * `SESSION_CONTEXT(N'usuario_id')`, `SESSION_CONTEXT(N'ip')` y
 * `SESSION_CONTEXT(N'motivo')`. Como Prisma usa un pool de conexiones, el
 * contexto no se puede setear "una vez por request": hay que setearlo en la
 * misma conexión que ejecuta la escritura. Eso lo hace la extensión de Prisma
 * en `lib/prisma.ts` a partir de este contexto.
 */
export interface ContextoAuditoria {
  usuarioId: number
  ip?: string | null
  motivo?: string | null
  sistema?: 'RETENCIONES' | 'JUBILA'
}

const almacen = new AsyncLocalStorage<ContextoAuditoria>()

/**
 * Ejecuta una acción dentro de un contexto de auditoría propio. El usuario y la
 * IP se completan cuando la acción valida la sesión (ver `getAuthenticatedSession`).
 */
export function conAuditoria<Args extends unknown[], R>(
  accion: (...args: Args) => Promise<R>,
): (...args: Args) => Promise<R> {
  return (...args) => {
    const contexto: ContextoAuditoria = { usuarioId: 0 }
    return almacen.run(contexto, () => accion(...args))
  }
}

export function contextoAuditoria(): ContextoAuditoria | undefined {
  return almacen.getStore()
}

/** Completa el contexto cuando se resuelve la sesión autenticada. */
export function completarContextoAuditoria(datos: { usuarioId: number; ip?: string | null }): void {
  const contexto = almacen.getStore()
  if (!contexto) return
  contexto.usuarioId = datos.usuarioId
  contexto.ip = datos.ip ?? null
}

/** Motivo para los triggers que lo registran (por ejemplo, cambio de estado). */
export function establecerMotivoAuditoria(motivo: string | null | undefined): void {
  const contexto = almacen.getStore()
  if (!contexto) return
  contexto.motivo = motivo?.trim() || null
}

/** IP del cliente respetando el túnel/proxy (Cloudflare, Vercel, etc.). */
export function ipDesdeCabeceras(cabeceras: Headers): string | null {
  const reenviada = cabeceras.get('x-forwarded-for')
  if (reenviada) {
    const primera = reenviada.split(',')[0]?.trim()
    if (primera) return primera
  }
  const real = cabeceras.get('x-real-ip')?.trim()
  return real || null
}
