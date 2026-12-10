import { Prisma, PrismaClient } from '@prisma/client'
import { contextoAuditoria } from '@/lib/auditoria'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

const databaseUrl = process.env.DATABASE_URL

const base =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  })

const OPERACIONES_DE_ESCRITURA = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
])

/**
 * Extiende Prisma para que cada escritura viaje en la misma conexión que el
 * `SESSION_CONTEXT` de auditoría. Sin esto, los triggers de SQL Server no saben
 * qué usuario hizo el cambio y guardan NULL en RETENCIONES_AUDITORIA.
 *
 * Se usa una transacción por lote (varias sentencias en una sola conexión) para
 * no pagar el costo de una transacción interactiva por cada operación.
 */
function crearCliente(base: PrismaClient) {
  return base.$extends({
    name: 'contextoAuditoria',
    query: {
      async $allOperations({ model, operation, args, query }) {
        const contexto = contextoAuditoria()
        if (
          !contexto ||
          contexto.usuarioId <= 0 ||
          !model ||
          !OPERACIONES_DE_ESCRITURA.has(operation)
        ) {
          return query(args)
        }

        const escritura = (base as unknown as Record<string, Record<string, (a: unknown) => Prisma.PrismaPromise<unknown>>>)[
          model
        ][operation](args)

        const sentencias: Prisma.PrismaPromise<number>[] = [
          base.$executeRaw`EXEC sys.sp_set_session_context @key = N'usuario_id', @value = ${contexto.usuarioId}, @read_only = 0`,
          base.$executeRaw`EXEC sys.sp_set_session_context @key = N'sistema', @value = ${contexto.sistema ?? 'RETENCIONES'}, @read_only = 0`,
        ]
        // Se setean siempre (incluso en null) para no heredar valores de una
        // operación anterior que usó la misma conexión del pool.
        sentencias.push(
          base.$executeRaw`EXEC sys.sp_set_session_context @key = N'ip', @value = ${contexto.ip ?? null}, @read_only = 0`,
        )
        sentencias.push(
          base.$executeRaw`EXEC sys.sp_set_session_context @key = N'motivo', @value = ${contexto.motivo ?? null}, @read_only = 0`,
        )

        const resultados = await base.$transaction([...sentencias, escritura])
        return resultados[resultados.length - 1]
      },
    },
  })
}

export const prisma = crearCliente(base)

globalForPrisma.prisma = base
