'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Loader2,
  Scale,
  UserX,
} from 'lucide-react'
import {
  consultarAltas,
  listarActivosSinRetenciones,
  listarEmbargosNoImputacion,
  listarEmbargosSaldoCeroNoBaja,
} from '@/app/actions/embargos'
import { formatDate, getDateValidationError } from '@/lib/format-utils'
import { formatMoney, type ConsultaRangoFiltros, type Embargo } from '@/lib/embargos'
import { fechaInputBuenosAires } from '@/lib/timezone'
import { Banner, EmptyState, EstadoBadge, Money, TextField } from '@/components/embargos/ui'

const BotonInformeAltas = dynamic(() => import('@/components/embargos/informe-altas'), { ssr: false })

interface ConsultasEmbargosProps {
  onOpenEmbargo: (agenteId: number, embargoId: number) => void
}

type OpcionId = 'NO_IMPUTACION' | 'ALTAS' | 'ACTIVOS' | 'SALDO_CERO'

interface OpcionConfig {
  id: OpcionId
  title: string
  description: string
  icon: React.ElementType
}

const OPCIONES: OpcionConfig[] = [
  {
    id: 'NO_IMPUTACION',
    title: 'Por No Imputación',
    description: 'Embargos cancelados con una cuota nueva pendiente de revisión.',
    icon: UserX,
  },
  {
    id: 'ALTAS',
    title: 'Consultas Altas',
    description: 'Embargos dados de alta en un rango de fechas y/o en un período.',
    icon: CalendarDays,
  },
  {
    id: 'ACTIVOS',
    title: 'Consultas Activos sin Retenciones',
    description: 'Embargos activos que todavía no tienen ninguna retención.',
    icon: Activity,
  },
  {
    id: 'SALDO_CERO',
    title: 'Saldo cero fuera de baja',
    description: 'Embargos con saldo pendiente cero (o negativo) que no están en estado BAJA.',
    icon: AlertTriangle,
  },
]

const FILTROS_VACIOS: ConsultaRangoFiltros = {
  fechaDesde: '',
  fechaHasta: '',
  periodo: '',
}

/** Por defecto, Altas muestra los embargos cargados en los últimos 30 días. */
function filtrosAltasPorDefecto(): ConsultaRangoFiltros {
  const hasta = new Date()
  const desde = new Date()
  desde.setDate(desde.getDate() - 30)
  return {
    fechaDesde: fechaInputBuenosAires(desde),
    fechaHasta: fechaInputBuenosAires(hasta),
    periodo: '',
  }
}

function fechaComparable(value: string | undefined): number | null {
  if (!value?.trim()) return null
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim())
  if (!match) return null
  const fecha = new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
  return Number.isNaN(fecha.getTime()) ? null : fecha.getTime()
}

function validarFiltros(
  filtros: ConsultaRangoFiltros,
  setErrores: React.Dispatch<React.SetStateAction<Record<string, string>>>,
): boolean {
  const errores: Record<string, string> = {}

  const errorDesde = getDateValidationError(filtros.fechaDesde, true)
  if (errorDesde) errores.fechaDesde = errorDesde

  const errorHasta = getDateValidationError(filtros.fechaHasta, true)
  if (errorHasta) errores.fechaHasta = errorHasta

  if (!errorDesde && !errorHasta && filtros.fechaDesde && filtros.fechaHasta) {
    const desde = fechaComparable(filtros.fechaDesde)
    const hasta = fechaComparable(filtros.fechaHasta)
    if (desde != null && hasta != null && desde > hasta) {
      errores.fechaHasta = 'La fecha hasta no puede ser anterior a la fecha desde.'
    }
  }

  setErrores(errores)
  return Object.keys(errores).length === 0
}

function GrillaEmbargos({
  filas,
  loading,
  consultado,
  mostrarEstado,
  onOpenEmbargo,
}: {
  filas: Embargo[]
  loading: boolean
  consultado: boolean
  mostrarEstado: boolean
  onOpenEmbargo: (agenteId: number, embargoId: number) => void
}) {
  const POR_PAGINA = 25
  const [pagina, setPagina] = useState(0)

  useEffect(() => {
    setPagina(0)
  }, [filas])

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-8 text-xs font-semibold text-blue-700">
        <Loader2 className="h-4 w-4 animate-spin" />
        Cargando embargos...
      </div>
    )
  }

  if (!consultado) {
    return (
      <EmptyState
        icon={<Scale className="h-6 w-6" />}
        title="Esperando consulta"
        description="La grilla se carga automáticamente al abrir la opción."
      />
    )
  }

  if (filas.length === 0) {
    return (
      <EmptyState
        icon={<Scale className="h-6 w-6" />}
        title="Sin resultados"
        description="No hay embargos que coincidan con los filtros seleccionados."
      />
    )
  }

  const totalPaginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA))
  const paginaActual = Math.min(pagina, totalPaginas - 1)
  const inicio = paginaActual * POR_PAGINA
  const visibles = filas.slice(inicio, inicio + POR_PAGINA)

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead className="bg-slate-100 text-[9px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2 text-left">DNI</th>
              <th className="px-3 py-2 text-left">Nombre completo</th>
              <th className="px-3 py-2 text-left">Exp. Judicial</th>
              <th className="px-3 py-2 text-left">Exp. Retenciones</th>
              <th className="px-3 py-2 text-right">Deuda</th>
              <th className="px-3 py-2 text-right">Saldo</th>
              {mostrarEstado && <th className="px-3 py-2 text-left">Estado</th>}
              <th className="px-3 py-2 text-center">Ficha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibles.map((embargo) => (
              <tr
                key={embargo.id}
                tabIndex={0}
                role="button"
                aria-label={`Abrir ficha de ${embargo.agente}`}
                onClick={() => onOpenEmbargo(embargo.idAgente, embargo.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpenEmbargo(embargo.idAgente, embargo.id)
                  }
                }}
                className="cursor-pointer transition hover:bg-blue-50/70 focus:bg-blue-50/70 focus:outline-none"
              >
                <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-600">{embargo.dni || '—'}</td>
                <td className="max-w-[240px] truncate px-3 py-2 font-semibold text-slate-800" title={embargo.agente}>
                  {embargo.agente}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-600">{embargo.expediente || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-500">
                  {embargo.expedienteRetenciones || '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <Money value={embargo.deuda} className="text-slate-700" />
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-bold">
                  <Money
                    value={embargo.saldoActual}
                    className={embargo.saldoActual > 0 ? 'text-rose-600' : 'text-emerald-600'}
                  />
                </td>
                {mostrarEstado && (
                  <td className="whitespace-nowrap px-3 py-2">
                    <EstadoBadge estado={embargo.estado} compact />
                  </td>
                )}
                <td className="px-3 py-2 text-center">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenEmbargo(embargo.idAgente, embargo.id)
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-[#1e3a8a] transition hover:bg-blue-100"
                  >
                    Abrir
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        <span>
          Mostrando {inicio + 1}-{Math.min(inicio + POR_PAGINA, filas.length)} de {filas.length}
          {filas.length >= 300 ? ' (máximo devuelto por la consulta)' : ''}
        </span>
        {totalPaginas > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPagina((valor) => Math.max(0, valor - 1))}
              disabled={paginaActual === 0}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Anterior
            </button>
            <span className="font-semibold">
              Página {paginaActual + 1} de {totalPaginas}
            </span>
            <button
              type="button"
              onClick={() => setPagina((valor) => Math.min(totalPaginas - 1, valor + 1))}
              disabled={paginaActual >= totalPaginas - 1}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Siguiente
            </button>
          </div>
        )}
      </div>
      {filas.length >= 300 && (
        <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          La consulta devolvió el máximo de 300 resultados. Acotá las fechas o el período para ver el resto.
        </p>
      )}
    </div>
  )
}

function FiltrosRango({
  filtros,
  errores,
  loading,
  etiquetaBoton,
  onChange,
  onAplicar,
  onLimpiar,
}: {
  filtros: ConsultaRangoFiltros
  errores: Record<string, string>
  loading: boolean
  etiquetaBoton: string
  onChange: (campo: keyof ConsultaRangoFiltros, valor: string) => void
  onAplicar: () => void
  onLimpiar: () => void
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
      <TextField
        label="Fecha desde"
        value={filtros.fechaDesde ?? ''}
        onChange={(value) => onChange('fechaDesde', formatDate(value))}
        placeholder="dd/mm/aaaa"
        maxLength={10}
        hint="Fecha de alta del embargo."
        error={errores.fechaDesde ?? null}
      />
      <TextField
        label="Fecha hasta"
        value={filtros.fechaHasta ?? ''}
        onChange={(value) => onChange('fechaHasta', formatDate(value))}
        placeholder="dd/mm/aaaa"
        maxLength={10}
        hint="Fecha de alta del embargo."
        error={errores.fechaHasta ?? null}
      />
      <TextField
        label="Período"
        value={filtros.periodo ?? ''}
        onChange={(value) => onChange('periodo', value)}
        type="month"
        hint="Mes y año de alta."
      />
      <div className="flex items-end gap-2">
        <button
          type="button"
          onClick={onAplicar}
          disabled={loading}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#1e3a8a] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#172554] disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
          {etiquetaBoton}
        </button>
        <button
          type="button"
          onClick={onLimpiar}
          disabled={loading}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
        >
          Limpiar
        </button>
      </div>
    </div>
  )
}

export default function ConsultasEmbargos({ onOpenEmbargo }: ConsultasEmbargosProps) {
  const [opcionAbierta, setOpcionAbierta] = useState<OpcionId | null>(null)
  const [resultados, setResultados] = useState<Record<OpcionId, Embargo[]>>({
    NO_IMPUTACION: [],
    ALTAS: [],
    ACTIVOS: [],
    SALDO_CERO: [],
  })
  const [consultado, setConsultado] = useState<Record<OpcionId, boolean>>({
    NO_IMPUTACION: false,
    ALTAS: false,
    ACTIVOS: false,
    SALDO_CERO: false,
  })
  const [cargando, setCargando] = useState<OpcionId | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [filtrosAltas, setFiltrosAltas] = useState<ConsultaRangoFiltros>(() => filtrosAltasPorDefecto())
  const [erroresAltas, setErroresAltas] = useState<Record<string, string>>({})
  const [filtrosActivos, setFiltrosActivos] = useState<ConsultaRangoFiltros>({ ...FILTROS_VACIOS })
  const [erroresActivos, setErroresActivos] = useState<Record<string, string>>({})

  const cargar = async (opcion: OpcionId, filtros: ConsultaRangoFiltros) => {
    setCargando(opcion)
    setError(null)
    try {
      const filas =
        opcion === 'NO_IMPUTACION'
          ? await listarEmbargosNoImputacion()
          : opcion === 'ALTAS'
            ? await consultarAltas(filtros)
            : opcion === 'SALDO_CERO'
              ? await listarEmbargosSaldoCeroNoBaja()
              : await listarActivosSinRetenciones(filtros)

      setResultados((prev) => ({ ...prev, [opcion]: filas }))
      setConsultado((prev) => ({ ...prev, [opcion]: true }))
    } catch {
      setError('No se pudo cargar la consulta. Verificá la conexión con la base de datos.')
    } finally {
      setCargando(null)
    }
  }

  const toggleOpcion = (opcion: OpcionId) => {
    if (opcionAbierta === opcion) {
      setOpcionAbierta(null)
      return
    }

    setOpcionAbierta(opcion)
    setError(null)
    if (!consultado[opcion]) {
      const filtros = opcion === 'ALTAS' ? filtrosAltas : opcion === 'ACTIVOS' ? filtrosActivos : {}
      void cargar(opcion, filtros)
    }
  }

  const actualizarFiltro = (
    opcion: 'ALTAS' | 'ACTIVOS',
    campo: keyof ConsultaRangoFiltros,
    valor: string,
  ) => {
    if (opcion === 'ALTAS') {
      setFiltrosAltas((prev) => ({ ...prev, [campo]: valor }))
      setErroresAltas((prev) => {
        if (!prev[campo]) return prev
        const next = { ...prev }
        delete next[campo]
        return next
      })
    } else {
      setFiltrosActivos((prev) => ({ ...prev, [campo]: valor }))
      setErroresActivos((prev) => {
        if (!prev[campo]) return prev
        const next = { ...prev }
        delete next[campo]
        return next
      })
    }
  }

  const aplicarFiltros = (opcion: 'ALTAS' | 'ACTIVOS') => {
    const filtros = opcion === 'ALTAS' ? filtrosAltas : filtrosActivos
    const setErrores = opcion === 'ALTAS' ? setErroresAltas : setErroresActivos
    if (!validarFiltros(filtros, setErrores)) return
    void cargar(opcion, filtros)
  }

  const limpiarFiltros = (opcion: 'ALTAS' | 'ACTIVOS') => {
    if (opcion === 'ALTAS') {
      // "Limpiar" vuelve al rango por defecto: últimos 30 días.
      const iniciales = filtrosAltasPorDefecto()
      setFiltrosAltas(iniciales)
      setErroresAltas({})
      void cargar('ALTAS', iniciales)
      return
    }
    setFiltrosActivos({ ...FILTROS_VACIOS })
    setErroresActivos({})
    void cargar('ACTIVOS', { ...FILTROS_VACIOS })
  }

  const opcionActual = OPCIONES.find((opcion) => opcion.id === opcionAbierta) ?? null
  const filasActuales = opcionAbierta ? resultados[opcionAbierta] : []

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <FileSearch className="h-4 w-4 text-[#1e3a8a]" />
            Consultas de embargos
          </h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Elegí una opción para desplegar los filtros y la grilla correspondiente.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {OPCIONES.map((opcion) => {
            const Icon = opcion.icon
            const activa = opcionAbierta === opcion.id
            return (
              <button
                key={opcion.id}
                type="button"
                onClick={() => toggleOpcion(opcion.id)}
                aria-expanded={activa}
                className={`flex min-h-[110px] w-full flex-col items-start gap-3 rounded-xl border p-4 text-left transition ${
                  activa
                    ? 'border-[#1e3a8a] bg-blue-50 ring-1 ring-[#1e3a8a]/20'
                    : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-blue-50/40'
                }`}
              >
                <div className="flex w-full items-start justify-between gap-3">
                  <div
                    className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${
                      activa ? 'bg-[#1e3a8a] text-white' : 'bg-blue-50 text-[#1e3a8a]'
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  {activa ? (
                    <ChevronUp className="h-4 w-4 flex-shrink-0 text-[#1e3a8a]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 flex-shrink-0 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-800">{opcion.title}</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{opcion.description}</p>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {opcionAbierta && opcionActual && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#1e3a8a]">
                <opcionActual.icon className="h-3.5 w-3.5" />
                {opcionActual.title}
                <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[9px] text-slate-600">
                  {resultados[opcionAbierta].length}
                </span>
              </h3>
              <p className="mt-0.5 text-[10px] text-slate-500">{opcionActual.description}</p>
            </div>
            {opcionAbierta === 'ALTAS' && (
              <BotonInformeAltas filas={filasActuales} loading={cargando === opcionAbierta} />
            )}
          </div>

          <div className="space-y-4 p-4">
            {opcionAbierta === 'ALTAS' && (
              <Banner tone="info">
                Por defecto se muestran los embargos cargados en los últimos 30 días. Podés ajustar las
                fechas o el período para acotar la búsqueda.
              </Banner>
            )}
            {opcionAbierta === 'SALDO_CERO' && (
              <Banner tone="warning">
                Embargos con saldo pendiente cero o negativo que no están en BAJA. Los CANCELADO pueden
                ser correctos; revisá especialmente los que siguen en ESPERA o ACTIVO para definir si
                corresponde darlos de baja o corregir su saldo.
              </Banner>
            )}
            {(opcionAbierta === 'ALTAS' || opcionAbierta === 'ACTIVOS') && (
              <FiltrosRango
                filtros={opcionAbierta === 'ALTAS' ? filtrosAltas : filtrosActivos}
                errores={opcionAbierta === 'ALTAS' ? erroresAltas : erroresActivos}
                loading={cargando === opcionAbierta}
                etiquetaBoton={opcionAbierta === 'ALTAS' ? 'Consultar' : 'Filtrar'}
                onChange={(campo, valor) =>
                  actualizarFiltro(opcionAbierta === 'ALTAS' ? 'ALTAS' : 'ACTIVOS', campo, valor)
                }
                onAplicar={() => aplicarFiltros(opcionAbierta === 'ALTAS' ? 'ALTAS' : 'ACTIVOS')}
                onLimpiar={() => limpiarFiltros(opcionAbierta === 'ALTAS' ? 'ALTAS' : 'ACTIVOS')}
              />
            )}

            {error && <Banner tone="error" onClose={() => setError(null)}>{error}</Banner>}

            <GrillaEmbargos
              filas={filasActuales}
              loading={cargando === opcionAbierta}
              consultado={consultado[opcionAbierta]}
              mostrarEstado={opcionAbierta === 'NO_IMPUTACION' || opcionAbierta === 'SALDO_CERO'}
              onOpenEmbargo={onOpenEmbargo}
            />
          </div>
        </div>
      )}
    </div>
  )
}
