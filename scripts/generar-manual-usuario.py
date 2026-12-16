# -*- coding: utf-8 -*-
"""
Genera el manual de usuario del sistema de Retenciones y Embargos.

Uso:
    python scripts/generar-manual-usuario.py

Salida:
    docs/manual-usuario-retenciones.pdf
"""

from __future__ import annotations

import os
import sys

from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import (
    BaseDocTemplate,
    CondPageBreak,
    Flowable,
    Frame,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    XPreformatted,
)
from reportlab.platypus.flowables import HRFlowable
from reportlab.platypus.tableofcontents import TableOfContents

# ---------------------------------------------------------------------------
# Paleta y medidas
# ---------------------------------------------------------------------------

AZUL = HexColor("#1e3a8a")
AZUL_OSCURO = HexColor("#172554")
AZUL_CLARO = HexColor("#dbeafe")
GRIS = HexColor("#475569")
GRIS_MEDIO = HexColor("#64748b")
GRIS_CLARO = HexColor("#94a3b8")
BORDE = HexColor("#e2e8f0")
FONDO = HexColor("#f8fafc")
VERDE = HexColor("#047857")
AMBAR = HexColor("#b45309")
ROJO = HexColor("#be123c")
VIOLETA = HexColor("#6d28d9")
BLANCO = colors.white

PAGE_W, PAGE_H = A4
MARGEN = 20 * mm
ANCHO = PAGE_W - 2 * MARGEN  # 170 mm

SALIDA = os.path.join("docs", "manual-usuario-retenciones.pdf")
FECHA_TEXTO = "Diciembre de 2026"


# ---------------------------------------------------------------------------
# Estilos
# ---------------------------------------------------------------------------

def estilo(nombre, **kwargs):
    base = dict(
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.8,
        textColor=GRIS,
        spaceAfter=6,
    )
    base.update(kwargs)
    return ParagraphStyle(nombre, **base)


S = {
    "Body": estilo("Body", alignment=TA_JUSTIFY),
    "BodyLeft": estilo("BodyLeft", alignment=TA_LEFT),
    "Lead": estilo("Lead", fontSize=10.5, leading=15.5, textColor=GRIS, alignment=TA_LEFT),
    "H1": estilo(
        "H1",
        fontName="Helvetica-Bold",
        fontSize=17,
        leading=21,
        textColor=AZUL,
        spaceBefore=0,
        spaceAfter=2,
        keepWithNext=1,
        alignment=TA_LEFT,
    ),
    "H1TOC": estilo(
        "H1TOC",
        fontName="Helvetica-Bold",
        fontSize=20,
        leading=24,
        textColor=AZUL,
        spaceAfter=2,
        alignment=TA_LEFT,
    ),
    "H2": estilo(
        "H2",
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=15,
        textColor=AZUL_OSCURO,
        spaceBefore=15,
        spaceAfter=5,
        keepWithNext=1,
        alignment=TA_LEFT,
    ),
    "H3": estilo(
        "H3",
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=GRIS,
        spaceBefore=9,
        spaceAfter=3,
        keepWithNext=1,
        alignment=TA_LEFT,
    ),
    "Bullet": estilo(
        "Bullet",
        leftIndent=14,
        bulletIndent=2,
        spaceAfter=3.5,
        alignment=TA_LEFT,
    ),
    "Step": estilo(
        "Step",
        leftIndent=17,
        firstLineIndent=-17,
        spaceAfter=4.5,
        alignment=TA_LEFT,
    ),
    "Small": estilo("Small", fontSize=8.2, leading=11.2, textColor=GRIS_MEDIO, alignment=TA_LEFT),
    "TH": estilo(
        "TH",
        fontName="Helvetica-Bold",
        fontSize=8.1,
        leading=10,
        textColor=BLANCO,
        alignment=TA_LEFT,
        spaceAfter=0,
    ),
    "TD": estilo("TD", fontSize=8.1, leading=10.8, textColor=GRIS, alignment=TA_LEFT, spaceAfter=0),
    "TDRight": estilo("TDRight", fontSize=8.1, leading=10.8, textColor=GRIS, alignment=TA_RIGHT, spaceAfter=0),
    "TDCenter": estilo("TDCenter", fontSize=8.1, leading=10.8, textColor=GRIS, alignment=TA_CENTER, spaceAfter=0),
    "Note": estilo("Note", fontSize=8.6, leading=12.4, textColor=GRIS, alignment=TA_LEFT, spaceAfter=0),
    "Code": estilo(
        "Code",
        fontName="Courier",
        fontSize=7.6,
        leading=10.4,
        textColor=HexColor("#0f172a"),
        alignment=TA_LEFT,
        spaceAfter=0,
    ),
    "TOC0": estilo(
        "TOC0",
        fontName="Helvetica-Bold",
        fontSize=9.6,
        leading=13.4,
        textColor=AZUL,
        spaceBefore=2.8,
        spaceAfter=0,
        alignment=TA_LEFT,
    ),
    "TOC1": estilo(
        "TOC1",
        fontSize=8.3,
        leading=10.4,
        textColor=GRIS,
        leftIndent=16,
        spaceBefore=0,
        spaceAfter=0,
        alignment=TA_LEFT,
    ),
    "Caption": estilo(
        "Caption",
        fontSize=7.8,
        leading=10.4,
        textColor=GRIS_CLARO,
        alignment=TA_LEFT,
        spaceBefore=3,
        spaceAfter=10,
    ),
}


# ---------------------------------------------------------------------------
# Ayudantes de contenido
# ---------------------------------------------------------------------------

def p(texto, estilo_nombre="Body"):
    return Paragraph(texto, S[estilo_nombre])


def h1(texto):
    return Paragraph(texto, S["H1"])


def h2(texto):
    return Paragraph(texto, S["H2"])


def h3(texto):
    return Paragraph(texto, S["H3"])


def bullets(items):
    return [Paragraph(item, S["Bullet"], bulletText="•") for item in items]


def steps(items, inicio=1):
    salida = []
    for numero, item in enumerate(items, inicio):
        salida.append(
            Paragraph(
                '<b><font color="#1e3a8a">%d.</font></b>&nbsp;&nbsp;%s' % (numero, item),
                S["Step"],
            )
        )
    return salida


def regla(espacio_antes=0, espacio_despues=10, grosor=1.1, color=AZUL):
    return HRFlowable(
        width="100%",
        thickness=grosor,
        color=color,
        spaceBefore=espacio_antes,
        spaceAfter=espacio_despues,
    )


TONOS = {
    "info": (HexColor("#eff6ff"), HexColor("#bfdbfe"), AZUL),
    "warn": (HexColor("#fffbeb"), HexColor("#fde68a"), AMBAR),
    "danger": (HexColor("#fff1f2"), HexColor("#fecdd3"), ROJO),
    "success": (HexColor("#ecfdf5"), HexColor("#a7f3d0"), VERDE),
}


def nota(titulo, texto, tono="info"):
    fondo, borde, color_titulo = TONOS[tono]
    contenido = '<font color="%s"><b>%s</b></font><br/>%s' % (color_titulo.hexval(), titulo, texto)
    tabla = Table(
        [[Paragraph(contenido, S["Note"])]],
        colWidths=[ANCHO],
        hAlign="LEFT",
    )
    tabla.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), fondo),
                ("BOX", (0, 0), (-1, -1), 0.8, borde),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    return [Spacer(1, 3), tabla, Spacer(1, 9)]


def tabla(cabecera, filas, anchos, derecha=(), centro=(), tamaño=None):
    """anchos en milímetros; deben sumar 170."""
    datos = [[Paragraph(c, S["TH"]) for c in cabecera]]
    for fila in filas:
        linea = []
        for indice, celda in enumerate(fila):
            if isinstance(celda, str):
                clave = "TDRight" if indice in derecha else ("TDCenter" if indice in centro else "TD")
                linea.append(Paragraph(celda, S[clave]))
            else:
                linea.append(celda)
        datos.append(linea)

    t = Table(datos, colWidths=[a * mm for a in anchos], repeatRows=1, hAlign="LEFT")
    estilo_tabla = [
        ("BACKGROUND", (0, 0), (-1, 0), AZUL),
        ("TEXTCOLOR", (0, 0), (-1, 0), BLANCO),
        ("GRID", (0, 0), (-1, -1), 0.4, BORDE),
        ("LINEBELOW", (0, 0), (-1, 0), 0.9, AZUL),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [BLANCO, FONDO]),
    ]
    if tamaño:
        estilo_tabla.append(("FONTSIZE", (0, 0), (-1, -1), tamaño))
    t.setStyle(TableStyle(estilo_tabla))
    return t


def bloque_codigo(texto):
    interior = XPreformatted(texto, S["Code"])
    t = Table([[interior]], colWidths=[ANCHO], hAlign="LEFT")
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), HexColor("#f1f5f9")),
                ("BOX", (0, 0), (-1, -1), 0.6, BORDE),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    return [Spacer(1, 2), t, Spacer(1, 9)]


class FlujoLiquidacion(Flowable):
    """Diagrama vertical del circuito mensual de liquidación."""

    def __init__(self, pasos, ancho=ANCHO):
        Flowable.__init__(self)
        self.pasos = pasos
        self.ancho = ancho
        self.alto_caja = 30
        self.separacion = 15

    def wrap(self, disponible_ancho, disponible_alto):
        self.ancho = disponible_ancho
        self.height = len(self.pasos) * self.alto_caja + (len(self.pasos) - 1) * self.separacion
        return self.ancho, self.height

    def draw(self):
        c = self.canv
        y = self.height
        for indice, (titulo, detalle) in enumerate(self.pasos):
            y -= self.alto_caja
            c.setFillColor(HexColor("#f8fafc"))
            c.setStrokeColor(HexColor("#cbd5e1"))
            c.setLineWidth(0.8)
            c.roundRect(0, y, self.ancho, self.alto_caja, 5, stroke=1, fill=1)

            c.setFillColor(AZUL)
            c.circle(15, y + self.alto_caja / 2.0, 8.5, stroke=0, fill=1)
            c.setFillColor(BLANCO)
            c.setFont("Helvetica-Bold", 8.5)
            c.drawCentredString(15, y + self.alto_caja / 2.0 - 3, str(indice + 1))

            c.setFillColor(AZUL_OSCURO)
            c.setFont("Helvetica-Bold", 8.8)
            c.drawString(30, y + self.alto_caja - 12.5, titulo)

            c.setFillColor(GRIS_MEDIO)
            c.setFont("Helvetica", 7.7)
            c.drawString(30, y + 8, detalle)

            if indice < len(self.pasos) - 1:
                cx = 15
                c.setStrokeColor(HexColor("#94a3b8"))
                c.setLineWidth(0.9)
                c.line(cx, y, cx, y - self.separacion + 5)
                c.setFillColor(HexColor("#94a3b8"))
                camino = c.beginPath()
                camino.moveTo(cx, y - self.separacion + 1)
                camino.lineTo(cx - 3, y - self.separacion + 6)
                camino.lineTo(cx + 3, y - self.separacion + 6)
                camino.close()
                c.drawPath(camino, fill=1, stroke=0)
            y -= self.separacion


# ---------------------------------------------------------------------------
# Plantilla del documento
# ---------------------------------------------------------------------------

class ManualDoc(BaseDocTemplate):
    def __init__(self, filename, **kwargs):
        BaseDocTemplate.__init__(self, filename, **kwargs)
        self._clave = 0

    def handle_documentBegin(self):
        # Reiniciar en cada pasada de multiBuild para que las claves del índice
        # sean estables y el TOC converja.
        self._clave = 0
        BaseDocTemplate.handle_documentBegin(self)

    def afterFlowable(self, flowable):
        if isinstance(flowable, Paragraph) and flowable.style.name in ("H1", "H2"):
            estilo_nombre = flowable.style.name
            texto = flowable.getPlainText()
            self._clave += 1
            clave = "sec%d" % self._clave
            self.canv.bookmarkPage(clave)
            nivel = 0 if estilo_nombre == "H1" else 1
            self.canv.addOutlineEntry(texto, clave, level=nivel, closed=False)
            self.notify("TOCEntry", (nivel, texto, self.page, clave))


def dibujar_portada(canv, doc):
    canv.saveState()

    # Fondo
    canv.setFillColor(BLANCO)
    canv.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)

    # Banda superior
    banda = 300
    canv.setFillColor(AZUL_OSCURO)
    canv.rect(0, PAGE_H - banda, PAGE_W, banda, fill=1, stroke=0)
    canv.setFillColor(VERDE)
    canv.rect(0, PAGE_H - banda - 6, PAGE_W, 6, fill=1, stroke=0)

    # Encabezado institucional
    canv.setFillColor(HexColor("#bfdbfe"))
    canv.setFont("Helvetica-Bold", 9.5)
    canv.drawString(MARGEN, PAGE_H - 64, "MUNICIPALIDAD DE CÓRDOBA")
    canv.setFillColor(HexColor("#93c5fd"))
    canv.setFont("Helvetica", 8)
    canv.drawString(MARGEN, PAGE_H - 78, "Subsecretaría de Capital Humano  ·  Área Retenciones")

    # Título
    canv.setFillColor(BLANCO)
    canv.setFont("Helvetica-Bold", 33)
    canv.drawString(MARGEN, PAGE_H - 138, "Manual de usuario")
    canv.setFont("Helvetica-Bold", 16)
    canv.setFillColor(HexColor("#dbeafe"))
    canv.drawString(MARGEN, PAGE_H - 168, "Sistema de Retenciones y Embargos")

    canv.setStrokeColor(HexColor("#3b82f6"))
    canv.setLineWidth(1.6)
    canv.line(MARGEN, PAGE_H - 186, MARGEN + 46, PAGE_H - 186)

    canv.setFillColor(HexColor("#bfdbfe"))
    canv.setFont("Helvetica", 10)
    canv.drawString(MARGEN, PAGE_H - 210, "Circuito de embargos, Borrador crudo y liquidación mensual")

    # Texto de presentación
    y = PAGE_H - 345
    canv.setFillColor(AZUL)
    canv.setFont("Helvetica-Bold", 11.5)
    canv.drawString(MARGEN, y, "Guía práctica del circuito diario")

    canv.setFillColor(GRIS)
    canv.setFont("Helvetica", 9.4)
    lineas = [
        "Este manual explica cómo buscar agentes, cargar y modificar embargos, importar oficios",
        "judiciales, procesar el Borrador crudo y completar la liquidación mensual de retenciones.",
        "Está pensado para el personal que opera el sistema en el Área Retenciones.",
    ]
    for i, linea in enumerate(lineas):
        canv.drawString(MARGEN, y - 20 - i * 15, linea)

    # Índice de contenidos de la portada
    y2 = y - 92
    canv.setFillColor(AZUL_OSCURO)
    canv.setFont("Helvetica-Bold", 9)
    canv.drawString(MARGEN, y2, "QUÉ VAS A ENCONTRAR")
    items = [
        "Estados del embargo y ficha del agente",
        "Oficios judiciales y carga masiva",
        "Borrador crudo: formato e importación",
        "Circuito mensual de liquidación paso a paso",
        "Consultas, informes, archivos y usuarios",
    ]
    canv.setFont("Helvetica", 9)
    canv.setFillColor(GRIS)
    for i, item in enumerate(items):
        yy = y2 - 18 - i * 14
        canv.setFillColor(VERDE)
        canv.circle(MARGEN + 2.5, yy + 2.6, 1.7, stroke=0, fill=1)
        canv.setFillColor(GRIS)
        canv.drawString(MARGEN + 11, yy, item)

    # Tarjeta de datos
    tarjeta_y = 150
    tarjeta_alto = 92
    canv.setFillColor(HexColor("#f8fafc"))
    canv.setStrokeColor(BORDE)
    canv.setLineWidth(0.8)
    canv.roundRect(MARGEN, tarjeta_y, ANCHO, tarjeta_alto, 7, stroke=1, fill=1)

    canv.setFillColor(GRIS_CLARO)
    canv.setFont("Helvetica-Bold", 7.5)
    canv.drawString(MARGEN + 16, tarjeta_y + 68, "VERSIÓN")
    canv.drawString(MARGEN + 130, tarjeta_y + 68, "FECHA")
    canv.drawString(MARGEN + 280, tarjeta_y + 68, "ALCANCE")

    canv.setFillColor(AZUL_OSCURO)
    canv.setFont("Helvetica-Bold", 12)
    canv.drawString(MARGEN + 16, tarjeta_y + 46, "1.0")
    canv.setFont("Helvetica-Bold", 11)
    canv.drawString(MARGEN + 130, tarjeta_y + 46, FECHA_TEXTO)
    canv.setFont("Helvetica", 9.5)
    canv.drawString(MARGEN + 280, tarjeta_y + 46, "Uso interno del Área Retenciones")

    canv.setFillColor(GRIS_CLARO)
    canv.setFont("Helvetica", 7.8)
    canv.drawString(MARGEN + 16, tarjeta_y + 22, "Sistema web de Retenciones y Embargos  ·  Municipalidad de Córdoba")

    # Pie
    canv.setStrokeColor(BORDE)
    canv.setLineWidth(0.7)
    canv.line(MARGEN, 92, PAGE_W - MARGEN, 92)
    canv.setFillColor(GRIS_CLARO)
    canv.setFont("Helvetica", 7.6)
    canv.drawString(
        MARGEN,
        76,
        "Documento de uso interno. No contiene datos personales de agentes ni capturas con información sensible.",
    )
    canv.drawRightString(PAGE_W - MARGEN, 76, "Área Retenciones")

    canv.restoreState()


def dibujar_cuerpo(canv, doc):
    canv.saveState()

    canv.setStrokeColor(BORDE)
    canv.setLineWidth(0.6)
    canv.line(MARGEN, PAGE_H - 17.5 * mm, PAGE_W - MARGEN, PAGE_H - 17.5 * mm)

    canv.setFillColor(GRIS_CLARO)
    canv.setFont("Helvetica", 7.4)
    canv.drawString(MARGEN, PAGE_H - 14.5 * mm, "Sistema de Retenciones y Embargos  ·  Manual de usuario")
    canv.drawRightString(PAGE_W - MARGEN, PAGE_H - 14.5 * mm, "Municipalidad de Córdoba")

    canv.restoreState()


class CanvasNumerado(pdfcanvas.Canvas):
    def __init__(self, *args, **kwargs):
        pdfcanvas.Canvas.__init__(self, *args, **kwargs)
        self._estados = []

    def showPage(self):
        self._estados.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._estados)
        for estado in self._estados:
            self.__dict__.update(estado)
            self._pie(total)
            pdfcanvas.Canvas.showPage(self)
        pdfcanvas.Canvas.save(self)

    def _pie(self, total):
        if self._pageNumber == 1:
            return
        self.saveState()
        self.setStrokeColor(BORDE)
        self.setLineWidth(0.6)
        self.line(MARGEN, 15 * mm, PAGE_W - MARGEN, 15 * mm)

        self.setFillColor(GRIS_CLARO)
        self.setFont("Helvetica", 7.4)
        self.drawString(MARGEN, 10.5 * mm, "Área Retenciones  ·  Subsecretaría de Capital Humano")

        self.setFont("Helvetica-Bold", 7.6)
        self.setFillColor(GRIS_MEDIO)
        self.drawRightString(
            PAGE_W - MARGEN,
            10.5 * mm,
            "Página %d de %d" % (self._pageNumber, total),
        )
        self.restoreState()


# ---------------------------------------------------------------------------
# Contenido
# ---------------------------------------------------------------------------

def contenido(historia):
    # =====================================================================
    # 1. Introducción
    # =====================================================================
    historia.append(h1("1. Introducción"))
    historia.append(regla())
    historia.append(
        p(
            "El sistema de <b>Retenciones y Embargos</b> concentra en una sola aplicación web el circuito "
            "que antes se repartía entre planillas y el sistema heredado. Permite buscar un agente, cargar "
            "sus embargos, registrar lo retenido mes a mes, importar el Borrador crudo de la liquidación y "
            "generar los archivos de salida para el circuito de sueldos.",
            "Lead",
        )
    )

    historia.append(h2("1.1 Qué resuelve el sistema"))
    historia.extend(
        bullets(
            [
                "<b>Ficha única del agente:</b> datos personales, embargos, retenciones y saldo en una sola pantalla.",
                "<b>Estados controlados:</b> cada embargo pasa por espera, activo, no imputación, baja o cancelado, "
                "con el motivo y la fecha registrados.",
                "<b>Carga mensual:</b> el Borrador crudo se procesa y crea o actualiza las retenciones del período.",
                "<b>Oficios judiciales:</b> se pueden cargar de a uno o en lote desde archivos PDF, con revisión previa.",
                "<b>Liquidación:</b> resumen del período, archivo de liquidación, listado de activos e interfaz VISMA.",
                "<b>Control:</b> consultas de no imputación, altas, activos sin retención y saldos en cero.",
                "<b>Mantenimiento:</b> reindexación de saldos, backup, restauración y verificación de integridad.",
            ]
        )
    )

    historia.append(h2("1.2 Cómo está organizado"))
    historia.append(
        p(
            "La navegación principal está en la barra lateral izquierda. Según el rol del usuario se ven dos o "
            "tres secciones:"
        )
    )
    historia.append(
        tabla(
            ["Sección", "Para qué sirve"],
            [
                ["<b>EMBARGOS</b>", "Trabajo diario: ficha del agente, consultas, actualización de datos y archivos."],
                ["<b>INFORMES</b>", "Cierre mensual: saldos en curso, esperas, imputación, resumen y archivos de liquidación."],
                [
                    "<b>GESTIÓN DE USUARIOS</b>",
                    "Solo administradores: alta de usuarios, roles, reseteo de contraseña y baja de accesos.",
                ],
            ],
            [38, 132],
        )
    )
    historia.append(Spacer(1, 8))
    historia.append(p("Dentro de <b>EMBARGOS</b> hay cuatro pestañas internas:"))
    historia.append(
        tabla(
            ["Pestaña", "Contenido"],
            [
                ["<b>Ficha del agente</b>", "Búsqueda, resumen, alta y edición de embargos, retenciones y cambio de estado."],
                ["<b>Consultas</b>", "No imputación, altas, activos sin retención y embargos con saldo cero fuera de baja."],
                ["<b>Actualizar</b>", "Importación del Borrador crudo, carga masiva de oficios e interfaz VISMA."],
                ["<b>Archivos</b>", "Reindexar saldos, restaurar backup, descargar backup y verificar integridad."],
            ],
            [38, 132],
        )
    )

    historia.append(h2("1.3 Cómo leer este manual"))
    historia.extend(
        nota(
            "Nombres de pantalla y de archivo",
            "Los nombres de botones, campos y pestañas se escriben tal como aparecen en el sistema. "
            "Al archivo Excel de la liquidación que se sube lo llamamos <b>Borrador crudo</b> en todo el manual; "
            "en la pantalla el selector se rotula <b>Planilla</b> y el botón <b>Procesar planilla</b>. "
            "Son el mismo archivo.",
        )
    )
    historia.extend(
        nota(
            "Sobre las imágenes",
            "Este manual no incluye capturas de pantalla para no exponer datos personales de agentes. "
            "Las descripciones indican la ubicación exacta de cada control y el texto visible en la interfaz.",
            "info",
        )
    )
    historia.append(
        p(
            "Los avisos se muestran con recuadros de color: azul para información, ámbar para precauciones, "
            "verde para resultados correctos y rojo para errores o acciones destructivas. Las tablas resumen "
            "campos, estados y significados."
        )
    )

    historia.append(h2("1.4 Glosario"))
    historia.append(
        tabla(
            ["Término", "Significado"],
            [
                ["<b>Embargo</b>", "Expediente judicial que ordena retener parte del salario de un agente."],
                ["<b>Retención</b>", "Importe efectivamente descontado en un mes (sueldo y/o refrigerio)."],
                ["<b>Imputar</b>", "Registrar la retención de un período para los embargos activos."],
                ["<b>Deuda</b>", "Importe total ordenado por el juez al dar de alta el embargo."],
                ["<b>Saldo</b>", "Deuda menos lo retenido acumulado, más las devoluciones."],
                ["<b>Borrador crudo</b>", "Planilla Excel de la liquidación mensual que se sube al sistema."],
                ["<b>Oficio</b>", "Documento judicial en PDF del que se toman los datos del embargo."],
                ["<b>VISMA</b>", "Sistema de liquidación de sueldos que recibe el Excel de interfaz."],
                ["<b>Disquete</b>", "Nombre heredado del archivo TXT de liquidación que genera el sistema."],
                ["<b>Espera</b>", "Embargo cargado que todavía no se descuenta porque el agente ya tiene otro activo."],
            ],
            [40, 130],
        )
    )

    historia.append(h2("1.5 Alcance y límites"))
    historia.append(
        p(
            "Este manual está pensado para el <b>uso operativo diario</b> del módulo de Retenciones y Embargos. "
            "Explica qué hacer en cada pantalla y en qué orden, pero no reemplaza los procedimientos internos del "
            "Área ni la lectura de los oficios judiciales."
        )
    )
    historia.append(
        tabla(
            ["Cubre este manual", "Queda fuera de este manual"],
            [
                [
                    "Búsqueda de agentes, alta y edición de embargos, estados e historial.",
                    "Instalación del sistema, servidores, base de datos y tareas de infraestructura.",
                ],
                [
                    "Importación del Borrador crudo y carga masiva de oficios judiciales.",
                    "Migración inicial desde el sistema anterior y rutinas de sincronización.",
                ],
                [
                    "Circuito mensual de liquidación, resumen, disquete e interfaz VISMA.",
                    "Configuración de la VPN, de la red o de los equipos de trabajo.",
                ],
                [
                    "Consultas de control, archivos, backup y gestión de usuarios.",
                    "Normativa judicial, criterios legales y decisiones sobre cada expediente.",
                ],
            ],
            [85, 85],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "Datos personales",
            "El sistema muestra datos de agentes y expedientes. Tratá esa información como confidencial: no la "
            "reproduzcas en correos, mensajes ni documentos externos, y no generes capturas con datos identificables.",
            "warn",
        )
    )
    historia.append(
        p(
            "Las tareas de migración, sincronización con el sistema heredado y corrección masiva de datos las "
            "realiza el Área de Sistemas con scripts específicos. Si detectás registros faltantes o duplicados que "
            "no se resuelven desde la pantalla, reportalo en lugar de intentar corregirlos a mano."
        )
    )

    # =====================================================================
    # 2. Ingreso
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("2. Ingreso y navegación"))
    historia.append(regla())
    historia.append(
        p(
            "El acceso es con usuario y contraseña. Cada usuario tiene un rol y todas las acciones quedan "
            "registradas con el usuario, la fecha y la dirección IP desde la que se realizaron."
        )
    )

    historia.append(h2("2.1 Iniciar sesión"))
    historia.extend(
        steps(
            [
                "Abrir la dirección del sistema en el navegador (la que informe el Área de Sistemas).",
                "Escribir el <b>usuario</b> y la <b>contraseña</b> asignados.",
                "Hacer clic en <b>Ingresar</b>. Si los datos son correctos se abre la sección <b>EMBARGOS</b>.",
            ]
        )
    )
    historia.extend(
        nota(
            "Si el ingreso falla",
            "Verificá mayúsculas, minúsculas y que la sesión anterior se haya cerrado. Después de varios intentos "
            "fallidos, pedile al administrador que resetee la contraseña desde <b>Gestión de usuarios</b>.",
            "warn",
        )
    )

    historia.append(h2("2.2 Primer ingreso y cambio de contraseña"))
    historia.append(
        p(
            "Cuando un administrador crea un usuario, el sistema lo marca con <b>Debe cambiar = Sí</b>. En el primer "
            "ingreso la aplicación pide una contraseña nueva antes de dejar continuar. La contraseña debe tener entre "
            "5 y 25 caracteres."
        )
    )
    historia.append(
        p(
            "Para cambiarla en cualquier otro momento, abrir el menú del usuario en la barra superior y elegir "
            "<b>Cambiar contraseña</b>. La sesión se mantiene abierta después del cambio."
        )
    )

    historia.append(h2("2.3 Barra superior y cierre de sesión"))
    historia.extend(
        bullets(
            [
                "A la izquierda se muestra el nombre del usuario y el rol.",
                "En el centro se muestran la fecha y la hora del servidor.",
                "En el menú del usuario están <b>Cambiar contraseña</b> y <b>Cerrar sesión</b>.",
                "Cerrar sesión siempre al terminar, sobre todo en equipos compartidos.",
            ]
        )
    )

    historia.append(h2("2.4 Roles y permisos"))
    historia.append(
        tabla(
            ["Rol", "Puede hacer"],
            [
                ["<b>Administrador</b>", "Todo lo del rol operativo más la sección <b>Gestión de usuarios</b>: crear usuarios, cambiar roles, resetear contraseñas y quitar accesos."],
                ["<b>Operativo</b>", "Ficha del agente, consultas, actualización, importaciones, informes y archivos. No administra usuarios."],
            ],
            [38, 132],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "El rol se muestra como una etiqueta al lado del nombre. Si no ves la sección <b>Gestión de usuarios</b>, "
            "tu usuario no es administrador."
        )
    )

    # =====================================================================
    # 3. Estados
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("3. Estados de un embargo"))
    historia.append(regla())
    historia.append(
        p(
            "Cada embargo tiene un único estado actual. En las listas se muestra con una letra y un color, igual que "
            "en el sistema anterior. El estado determina si el embargo se descuenta, si admite retenciones y qué "
            "consultas lo incluyen."
        )
    )

    historia.append(h2("3.1 Las cinco marcas"))
    historia.append(
        tabla(
            ["Marca", "Estado", "Significado", "¿Retiene?"],
            [
                ["<b>E</b>", "En espera", "Embargo cargado, pendiente de activación. No se descuenta hasta que pase a activo.", "No"],
                ["<b>A</b>", "Activo", "Embargo con retención vigente. Es el único estado que admite agregar retenciones.", "Sí"],
                ["<b>N</b>", "No imputación", "Embargo cancelado con una cuota nueva detectada en el Borrador crudo, pendiente de revisión.", "No"],
                ["<b>B</b>", "Baja", "Embargo dado de baja por renuncia, decreto u otro motivo. Puede conservar saldo.", "No"],
                ["<b>C</b>", "Cancelado", "Deuda cancelada o embargo finalizado.", "No"],
            ],
            [16, 26, 104, 24],
            centro=(0, 3),
        )
    )

    historia.append(h2("3.2 Reglas automáticas"))
    historia.extend(
        bullets(
            [
                "<b>Un solo embargo activo por agente.</b> Si el agente no tiene ninguno, el alta queda <b>ACTIVO</b>; "
                "si ya tiene uno activo, el nuevo queda <b>EN ESPERA</b>.",
                "Cuando un embargo activo se da de baja o se cancela, el sistema activa automáticamente la primera "
                "espera del agente, si existe.",
                "Un embargo con saldo cero se pasa a <b>BAJA</b> al actualizar esperas y saldos.",
                "<b>No imputación</b> no se elige a mano: lo asigna la importación del Borrador crudo cuando aparece "
                "una cuota de un embargo cancelado.",
                "El estado <b>CANCELADO</b> se puede elegir desde el formulario de edición. Los demás estados se "
                "asignan automáticamente.",
            ]
        )
    )

    historia.extend(
        nota(
            "Antes de forzar un estado",
            "No cambies el estado para “destrabar” una carga. Si un embargo no se activa, primero actualizá esperas y "
            "saldos y revisá el saldo en la ficha. Un estado incorrecto altera la liquidación del mes.",
            "warn",
        )
    )

    historia.append(h2("3.3 Historial de estados"))
    historia.append(
        p(
            "El sistema guarda cada cambio de estado con su fecha y el usuario que lo hizo. El historial se consulta "
            "desde la base y sirve para auditar cuándo un embargo pasó a baja o cancelado y con qué motivo. "
            "El motivo de baja o cancelación se carga en el diálogo de cambio de estado y alimenta las consultas."
        )
    )

    # =====================================================================
    # 4. Ficha
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("4. Ficha del agente"))
    historia.append(regla())
    historia.append(
        p(
            "La ficha es el punto de partida del trabajo diario. Desde acá se busca al agente, se ven todos sus "
            "embargos, se cargan o modifican y se consulta el detalle mes a mes."
        )
    )

    historia.append(h2("4.1 Buscar un agente"))
    historia.extend(
        steps(
            [
                "Entrar a <b>EMBARGOS</b> y quedar en la pestaña <b>Ficha del agente</b>.",
                "Escribir en <b>Buscar agente</b>: DNI, apellido, nombre, N° de expediente judicial o expediente municipal.",
                "Presionar <b>Enter</b> o hacer clic en <b>Buscar</b>.",
                "Si hay varios resultados, aparece la lista de agentes encontrados con DNI, programa y cargo. "
                "Hacer clic en el agente correcto.",
            ]
        )
    )
    historia.extend(
        nota(
            "Búsqueda por expediente",
            "El expediente municipal se escribe con el formato <b>000.000/00</b>. Si no aparece, probá con el DNI "
            "completo o con parte del apellido, sin puntos ni comas.",
        )
    )

    historia.append(h2("4.2 Cabecera y resumen"))
    historia.append(
        p(
            "Al seleccionar un agente se muestra su nombre, DNI, CUIL, repartición, programa, cargo y si está activo "
            "o inactivo. Debajo aparecen seis indicadores:"
        )
    )
    historia.append(
        tabla(
            ["Indicador", "Qué muestra"],
            [
                ["<b>Embargos</b>", "Cantidad total de embargos cargados para el agente."],
                ["<b>Activos</b>", "Embargos que están descontando en la actualidad."],
                ["<b>En espera</b>", "Embargos cargados que se activarán cuando el activo actual termine."],
                ["<b>Deuda total</b>", "Suma de las deudas originales de todos los embargos."],
                ["<b>Total retenido</b>", "Suma de todo lo retenido y no devuelto."],
                ["<b>Saldo pendiente</b>", "Deuda total menos lo retenido, más las devoluciones."],
            ],
            [40, 130],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "En la cabecera están los botones <b>Consulta Embargo</b>, que abre una versión imprimible, y "
            "<b>Nuevo embargo</b>, que abre el formulario de alta sin salir de la ficha."
        )
    )

    historia.append(h2("4.3 Lista de embargos y filtros"))
    historia.append(
        p(
            "La lista muestra todos los embargos del agente con DNI, expediente judicial, expediente de retenciones, "
            "fecha, deuda, retenido, saldo y estado. Hacer clic en una fila abre el detalle completo."
        )
    )
    historia.extend(
        bullets(
            [
                "Los botones de filtro <b>Todos</b> y <b>E · En espera</b>, <b>A · Activo</b>, <b>N · No imputación</b>, "
                "<b>B · Baja</b> y <b>C · Cancelado</b> muestran la cantidad de embargos en cada estado.",
                "El filtro <b>Todos</b> vuelve a mostrar la lista completa.",
                "El botón <b>Modificar</b> aparece cuando hay un embargo seleccionado y permite editar sus datos.",
                "Si el agente no tiene embargos, la pantalla ofrece <b>Cargar primer embargo</b>.",
            ]
        )
    )

    historia.append(h2("4.4 Consulta Embargo (impresión)"))
    historia.append(
        p(
            "El botón <b>Consulta Embargo</b> genera una vista limpia de la ficha para imprimir o guardar en PDF. "
            "Incluye los datos del agente, el resumen y el detalle de los embargos con sus retenciones. "
            "La impresión no modifica ningún dato."
        )
    )

    historia.append(h2("4.5 Alta de un embargo"))
    historia.extend(
        steps(
            [
                "Buscar y seleccionar el agente.",
                "Hacer clic en <b>Nuevo embargo</b>.",
                "Completar los datos del expediente. Alcanza con <b>Autos</b> o <b>Expediente Judicial N°</b>; "
                "lo ideal es cargar ambos.",
                "Revisar el <b>Expediente Retenciones N°</b>. Si se deja vacío, el sistema asigna el correlativo siguiente.",
                "Cargar la <b>Deuda</b> total del embargo. Debe ser mayor a cero.",
                "Agregar observaciones si hacen falta y confirmar con <b>Guardar</b>.",
                "En el diálogo de confirmación, revisar los datos y elegir <b>Sí, guardar</b>.",
            ]
        )
    )
    historia.append(
        tabla(
            ["Campo", "Obligatorio", "Regla de carga"],
            [
                ["<b>Autos</b>", "Sí, o expediente", "Carátula del juicio. Hasta 500 caracteres."],
                ["<b>Expediente Judicial N°</b>", "Sí, o autos", "Solo números, hasta 8 dígitos. Es el dato que identifica el oficio."],
                ["<b>Expediente Retenciones N°</b>", "No", "Formato <b>000.000/00</b>. Si queda vacío, se asigna el correlativo siguiente."],
                ["<b>Fecha expediente</b>", "No", "Formato dd/mm/aaaa."],
                ["<b>Suc. / Cuenta N°</b>", "No", "Datos de la cuenta judicial. La cuenta admite hasta 8 dígitos."],
                ["<b>Juzgado / Juez</b>", "No", "El nombre del juez solo admite letras."],
                ["<b>Deuda</b>", "Sí", "Importe total ordenado por el juez."],
                ["<b>Estado</b>", "—", "Se asigna automáticamente: activo si es el primero; en espera si ya hay otro."],
                ["<b>Observaciones</b>", "No", "Notas internas, incidencias u oficios. Hasta 1000 caracteres."],
            ],
            [42, 26, 102],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "Antes de guardar",
            "Verificá el número de expediente y la deuda contra el oficio. Un error en la deuda o en el DNI arrastra "
            "diferencias en todos los meses siguientes. El saldo no se carga a mano: se calcula con las retenciones.",
            "warn",
        )
    )

    historia.append(h2("4.6 Modificar un embargo"))
    historia.append(
        p(
            "Seleccionar el embargo en la lista y hacer clic en <b>Modificar</b>. Se habilitan los mismos campos del "
            "alta. Al guardar, el sistema pide confirmación y deja registro del cambio en la auditoría. "
            "El expediente de retenciones se puede corregir, pero no puede quedar duplicado."
        )
    )

    historia.append(h2("4.7 Cancelar un embargo"))
    historia.extend(
        steps(
            [
                "Seleccionar el embargo activo.",
                "Entrar a la opción de cambio de estado y elegir <b>Cancelar embargo</b>.",
                "Escribir el <b>motivo</b> o elegir uno de los atajos: <b>Renuncia</b>, <b>Decreto</b> o <b>Deuda cancelada</b>.",
                "Confirmar en el primer diálogo y volver a confirmar en el segundo.",
            ]
        )
    )
    historia.append(
        p(
            "La cancelación es irreversible desde la pantalla. Si el agente tiene otro embargo en espera, el sistema "
            "lo pasa a activo automáticamente. El motivo queda guardado y se usa en las consultas de bajas."
        )
    )
    historia.extend(
        nota(
            "Diferencia entre baja y cancelación",
            "<b>BAJA</b> se usa cuando el descuento deja de corresponder (renuncia, decreto, cese). "
            "<b>CANCELADO</b> se usa cuando la deuda se extingue o el expediente se cierra. "
            "Ambos estados conservan el historial de retenciones.",
            "info",
        )
    )

    historia.append(h2("4.8 Retenciones del embargo"))
    historia.append(
        p(
            "El detalle muestra una fila por mes con <b>Retención Sueldo</b>, <b>Retención Refrigerio</b>, "
            "<b>Retención total</b> y <b>Saldo</b>. La letra <b>A</b> indica que el mes tiene retención; "
            "la letra <b>D</b>, que el movimiento fue una devolución. Al pie se muestran los totales."
        )
    )
    historia.extend(
        bullets(
            [
                "El botón <b>Agregar retención</b> solo aparece cuando el embargo está <b>ACTIVO</b>.",
                "Cada retención se carga por período, con importe de sueldo y de refrigerio.",
                "No se puede repetir el mismo período para el mismo embargo.",
                "Los íconos de lápiz y papelera permiten modificar o eliminar una retención. Al eliminar, se recalculan "
                "los saldos de los meses siguientes.",
                "El botón <b>Eliminar embargo</b> quita el registro de la ficha; usalo solo ante un alta equivocada.",
            ]
        )
    )
    historia.extend(
        nota(
            "Recálculo automático",
            "Cada alta, edición o eliminación de retención recalcula el saldo del embargo y de los meses posteriores. "
            "No es necesario corregir saldos a mano.",
            "success",
        )
    )

    historia.append(h2("4.9 Casos especiales"))
    historia.append(
        p(
            "Estas situaciones no son frecuentes, pero aparecen en el trabajo diario. En todos los casos, la "
            "ficha del agente es el lugar para revisarlas antes de tocar la liquidación."
        )
    )
    historia.append(
        tabla(
            ["Situación", "Qué hacer"],
            [
                [
                    "<b>El agente tiene varios embargos</b>",
                    "Solo uno puede estar <b>ACTIVO</b>. Los demás quedan en <b>ESPERA</b> y se activan cuando el "
                    "activo se da de baja o se cancela. No fuerces dos activos: la liquidación toma uno solo.",
                ],
                [
                    "<b>La retención supera el saldo</b>",
                    "El sistema ajusta el importe al saldo pendiente y lo avisa en la pantalla. Si la diferencia es "
                    "grande, revisá la deuda y las retenciones anteriores antes de guardar.",
                ],
                [
                    "<b>Hay una devolución</b>",
                    "El mes figura con la marca <b>D</b>. La devolución suma al saldo pendiente y se descuenta del "
                    "total retenido. No se carga como una retención negativa.",
                ],
                [
                    "<b>Activo sin retenciones</b>",
                    "Puede ser un alta nueva o una planilla que no incluyó al agente. Revisalo en "
                    "<b>Consultas → Activos sin Retenciones</b> y, si corresponde, cargá el mes desde la ficha.",
                ],
                [
                    "<b>Agente inactivo o jubilado</b>",
                    "La ficha lo muestra como inactivo y no se pueden cargar retenciones nuevas. Si el embargo "
                    "corresponde, revisá con el responsable del área antes de darlo de baja.",
                ],
                [
                    "<b>Saldo cero fuera de baja</b>",
                    "Aparece en la consulta del mismo nombre. Ejecutá <b>Actualizar esperas y saldos</b> para que el "
                    "sistema lo pase a <b>BAJA</b>; si persiste, verificá las devoluciones.",
                ],
            ],
            [48, 122],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "Un caso, una ficha",
            "Antes de modificar un embargo por una situación especial, abrí la ficha y leé el detalle completo de "
            "retenciones y el estado actual. La mayoría de los casos se explican por una retención faltante o un "
            "estado que quedó desactualizado.",
        )
    )

    # =====================================================================
    # 5. Oficios
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("5. Oficios judiciales"))
    historia.append(regla())
    historia.append(
        p(
            "El sistema puede leer un oficio judicial en PDF, detectar los datos principales y proponer el alta del "
            "embargo. Siempre hay una instancia de revisión: nada se guarda hasta que el operador lo confirma."
        )
    )

    historia.append(h2("5.1 Oficio individual desde la ficha"))
    historia.extend(
        steps(
            [
                "Buscar y seleccionar el agente en la ficha, o buscar el agente desde el bloque de importación.",
                "Adjuntar el PDF del oficio en el bloque de importación.",
                "Esperar el análisis. El sistema muestra el PDF y los datos detectados: expediente, autos, DNI, CUIL, "
                "monto, cuenta, sucursal, juzgado, juez, porcentaje, fecha y número de oficio.",
                "Corregir a mano cualquier dato mal leído.",
                "Confirmar la creación del embargo. El formulario se abre con los datos precargados.",
                "Revisar y guardar. El PDF queda asociado al embargo para consultarlo después.",
            ]
        )
    )

    historia.append(h2("5.2 Carga masiva de oficios"))
    historia.append(
        p(
            "La carga masiva está en <b>EMBARGOS → Actualizar</b>. Permite seleccionar varios PDF a la vez. "
            "Cada archivo se procesa por separado y se muestra en una pestaña con su vista previa."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>Actualizar</b> y ubicar el bloque de oficios judiciales.",
                "Seleccionar uno o varios PDF. Los archivos se suben en partes, por lo que no tienen el límite de 4,5 MB.",
                "Esperar a que cada oficio termine de analizarse.",
                "Revisar las pestañas. El color y la etiqueta indican el estado: <b>Analizando</b>, <b>Incompleto</b>, "
                "<b>Ya cargado</b>, <b>Revisar</b>, <b>Correcto para subir</b>, <b>Creando embargo</b>, <b>Embargo creado</b> o <b>Error</b>.",
                "Completar los datos faltantes y buscar el agente si no se detectó.",
                "Marcar cada oficio como revisado. El sistema pone en verde los que están listos.",
                "Crear los embargos en lote. Los duplicados por expediente se omiten.",
            ]
        )
    )
    historia.append(
        tabla(
            ["Estado visual", "Qué significa", "Qué hacer"],
            [
                ["<b>Analizando</b>", "El PDF se está procesando.", "Esperar."],
                ["<b>Incompleto</b>", "Falta el agente, el expediente/autos o el monto.", "Completar los campos marcados."],
                ["<b>Ya cargado</b>", "El agente ya tiene un embargo con ese expediente.", "Revisar la ficha; no volver a cargarlo."],
                ["<b>Revisar</b>", "Los datos están completos pero falta la revisión manual.", "Verificar y marcar como revisado."],
                ["<b>Correcto para subir</b>", "Listo para crear el embargo.", "Incluirlo en la creación en lote."],
                ["<b>Error</b>", "El PDF no se pudo leer o el archivo falló.", "Abrir el PDF, verificar que sea legible y reintentar."],
            ],
            [36, 74, 60],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "Revisión obligatoria",
            "La detección automática es una ayuda, no un reemplazo de la lectura del oficio. Verificá siempre el DNI, "
            "el monto y el número de expediente antes de crear el embargo.",
            "warn",
        )
    )

    # =====================================================================
    # 6. Borrador crudo
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("6. El Borrador crudo"))
    historia.append(regla())
    historia.append(
        p(
            "El <b>Borrador crudo</b> es la planilla Excel que exporta el circuito de liquidación con los conceptos "
            "del mes. El sistema la lee, se queda solo con las filas de embargos y prepara la retención de cada "
            "agente para el período. Es el único archivo que se sube para registrar lo retenido."
        )
    )
    historia.extend(
        nota(
            "Cómo se llama en la pantalla",
            "En <b>Actualizar</b>, el bloque se titula <b>Importar retenciones desde planilla (Excel)</b>. "
            "El selector de archivo dice <b>Planilla</b>. Ese archivo es el Borrador crudo.",
        )
    )

    historia.append(h2("6.1 Formato esperado"))
    historia.append(
        p(
            "El archivo debe ser <b>.xlsx</b> o <b>.xlsm</b> y tener una fila de encabezados con, al menos, estas "
            "columnas. El sistema reconoce los nombres sin distinguir mayúsculas, acentos ni espacios de más:"
        )
    )
    historia.append(
        tabla(
            ["Columna", "Contenido", "Ejemplo"],
            [
                ["<b>Empleado</b>", "DNI del agente, solo números.", "30656933"],
                ["<b>Período</b>", "Mes liquidado. Un solo período por archivo.", "2026-11 o noviembre 2026"],
                ["<b>Proceso</b>", "Sueldo o Refrigerio REM.", "Sueldo"],
                ["<b>Código</b>", "8500, Embargos Varios.", "8500"],
                ["<b>Concepto</b>", "Descripción del concepto.", "Embargos Varios"],
                ["<b>Monto</b>", "Importe retenido. Se toma el valor absoluto.", "125000,00"],
            ],
            [30, 80, 60],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "La columna <b>Apellido y Nombre</b> es opcional: se usa para mostrar el nombre cuando el DNI todavía no "
            "está asociado a un agente. Las columnas <b>Programa</b>, <b>Cargo</b> y <b>Secretaría</b> no se usan para "
            "la importación."
        )
    )
    historia.append(h3("Qué filas se toman"))
    historia.extend(
        bullets(
            [
                "Solo las filas con <b>Código 8500</b> (Embargos Varios).",
                "Solo los procesos cuyo nombre empieza con <b>Sueldo</b> o <b>Refrigerio REM</b>.",
                "Se excluyen <b>Refrigerio NOREM</b> y los procesos <b>TC</b> (tiempo completo) y <b>CD</b> (cargos directivos).",
                "Las filas de Sueldo se suman como retención de sueldo; las de Refrigerio REM, como retención de refrigerio.",
                "Las filas del mismo DNI se agrupan en una sola retención.",
                "El archivo debe tener <b>un único período</b>. Si detecta dos, no lo procesa.",
            ]
        )
    )
    historia.extend(
        nota(
            "No hace falta que el archivo venga “limpio”",
            "Podés subir el Borrador crudo completo, con todas las filas de la liquidación. El sistema filtra por código "
            "y proceso. No recortes ni reordenes las columnas: la primera fila con encabezados es la que se lee.",
        )
    )

    historia.append(h2("6.2 Importación paso a paso"))
    historia.extend(
        steps(
            [
                "Entrar a <b>EMBARGOS → Actualizar</b>.",
                "En <b>Importar retenciones desde planilla (Excel)</b>, hacer clic en el selector <b>Planilla</b> y elegir el Borrador crudo.",
                "Hacer clic en <b>Procesar planilla</b>. El archivo se sube por partes; la pantalla muestra el porcentaje.",
                "Esperar la vista previa. Los archivos grandes pueden tardar unos minutos.",
                "Revisar las tarjetas de resumen: <b>Período</b>, <b>DNI</b>, <b>A crear</b>, <b>A actualizar</b>, "
                "<b>No imputación</b>, <b>Con error</b> e <b>Importe a retener</b>.",
                "Leer las advertencias en ámbar y resolver los errores antes de continuar.",
                "Usar el buscador de la vista previa para revisar por DNI, agente o expediente.",
                "Hacer clic en <b>Confirmar importación</b>.",
                "Leer el resultado: creadas, actualizadas, marcadas como No imputación y omitidas.",
            ]
        )
    )
    historia.append(
        p(
            "Si el período detectado no es el correcto, no confirmes: revisá la columna <b>Período</b> del archivo. "
            "El sistema no permite corregir el período desde la vista previa."
        )
    )

    historia.append(h2("6.3 Interpretar la vista previa"))
    historia.append(
        tabla(
            ["Acción", "Cuándo aparece", "Qué hace al confirmar"],
            [
                ["<b>Crear</b>", "Agente con embargo activo, sin retención en ese período e importe dentro del saldo.", "Crea la retención del mes."],
                ["<b>Actualizar</b>", "Ya existe una retención del mismo período para ese embargo.", "Reemplaza los importes de sueldo y refrigerio."],
                [
                    "<b>No imputación</b>",
                    "El agente no tiene embargo activo, pero sí uno cancelado o en no imputación, y la planilla trae una cuota nueva.",
                    "Marca el embargo como <b>NO_IMPUTACION</b> para revisión. No carga el importe.",
                ],
                [
                    "<b>Error</b>",
                    "Agente inexistente, agente sin embargo activo, o importe mayor al saldo disponible.",
                    "No se importa. La fila queda en rojo con el motivo.",
                ],
            ],
            [30, 84, 56],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "La planilla agrupa por DNI. Si un agente tiene dos embargos activos, se toma uno solo; el sistema no "
            "reparte automáticamente el importe entre varios embargos. Esa situación se resuelve desde la ficha."
        )
    )

    historia.append(h2("6.4 Errores frecuentes del Borrador crudo"))
    historia.append(
        tabla(
            ["Mensaje o situación", "Causa probable", "Solución"],
            [
                [
                    "No se encontró el agente por DNI.",
                    "El DNI no existe o está mal escrito en la planilla.",
                    "Verificar el DNI en la ficha. Si el agente no existe, no se puede importar.",
                ],
                [
                    "El agente no tiene un embargo activo.",
                    "El embargo está en espera, en baja o no está cargado.",
                    "Actualizar esperas y saldos o revisar el estado en la ficha.",
                ],
                [
                    "Supera el saldo disponible.",
                    "El importe de la planilla es mayor que el saldo pendiente.",
                    "Revisar la deuda y las retenciones previas; corregir el monto en la planilla.",
                ],
                [
                    "La planilla contiene más de un período.",
                    "Se exportaron dos meses juntos.",
                    "Volver a exportar un solo período.",
                ],
                [
                    "No se encontró la fila de encabezados.",
                    "Se eliminaron o movieron los encabezados.",
                    "Usar el archivo original, sin editar la primera fila.",
                ],
                [
                    "No se pudo determinar el período.",
                    "La columna Período está vacía o con un formato no reconocido.",
                    "Completar la columna con <b>aaaa-mm</b> o <b>mes aaaa</b>.",
                ],
                [
                    "No hay filas válidas para importar.",
                    "Todas las filas quedaron en error o no imputación.",
                    "Revisar los motivos en la columna <b>Acción</b>.",
                ],
            ],
            [50, 55, 65],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "La importación no se deshace con un botón",
            "Si confirmaste un período equivocado, volvé a importar el período correcto: las filas se actualizan. "
            "Para corregir un mes puntual, editá o eliminá la retención desde la ficha del agente.",
            "warn",
        )
    )

    # =====================================================================
    # 7. Circuito mensual
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("7. Circuito mensual de liquidación"))
    historia.append(regla())
    historia.append(
        p(
            "Este es el orden recomendado para cerrar un mes. No todos los pasos se hacen siempre: la importación del "
            "Borrador crudo y la generación de archivos son obligatorias; la imputación manual es una alternativa "
            "para los meses que no vienen en la planilla."
        )
    )

    historia.append(h2("7.1 Orden recomendado"))
    historia.append(Spacer(1, 2))
    historia.append(
        FlujoLiquidacion(
            [
                ("Actualizar esperas y saldos", "Depura deudas saldadas y activa la próxima espera del agente."),
                ("Importar el Borrador crudo", "Registra las retenciones 8500 del período."),
                ("Revisar la ficha del agente", "Controlá importes, saldos y estados de los casos dudosos."),
                ("Emitir el resumen del período", "Verificá totales retenidos y saldos antes de generar archivos."),
                ("Generar disquete / archivo de liquidación", "TXT delimitado para el circuito de liquidación."),
                ("Generar interfaz VISMA", "Excel con el saldo pendiente para la liquidación de sueldos."),
            ]
        )
    )
    historia.append(Spacer(1, 10))
    historia.append(
        p(
            "La <b>imputación manual</b> del período se usa cuando no se va a importar el Borrador crudo o cuando hay "
            "que generar un mes completo con el importe configurado en cada embargo."
        )
    )

    historia.append(h2("7.2 Actualizar esperas y saldos"))
    historia.append(
        p(
            "Recalcula el saldo de todos los embargos desde la deuda original, pasa a <b>BAJA</b> los que quedaron en "
            "cero y activa la primera espera del agente cuando no tiene ningún embargo activo. Se ejecuta al comenzar "
            "el cierre y cada vez que se corrige una retención."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>INFORMES</b>.",
                "En la tarjeta <b>Actualizar esperas y saldos</b>, hacer clic en <b>Actualizar esperas</b>.",
                "Leer el resultado: revisados, activados, bajas y saldos ajustados.",
            ]
        )
    )
    historia.extend(
        nota(
            "No reemplaza la importación",
            "Actualizar esperas no carga las retenciones del mes. Solo ordena estados y saldos. "
            "El importe retenido se registra con el Borrador crudo o con la imputación manual.",
        )
    )

    historia.append(h2("7.3 Importar el Borrador crudo"))
    historia.append(
        p(
            "Es el paso central del cierre. Se realiza en <b>EMBARGOS → Actualizar</b> y está detallado en el "
            "capítulo 6. Antes de confirmar, verificá que el período de la vista previa sea el mes que estás liquidando."
        )
    )
    historia.extend(
        nota(
            "Un período por archivo",
            "Si la liquidación trae sueldo y refrigerio del mismo mes, van en el mismo Borrador crudo. "
            "Si trae dos meses, hay que separarlos en dos archivos.",
            "warn",
        )
    )

    historia.append(h2("7.4 Imputar período (alternativa manual)"))
    historia.append(
        p(
            "La tarjeta <b>Imputar sueldo / refrigerio</b> genera una retención para cada embargo activo en el período "
            "elegido. Usa el importe mensual configurado; si no hay, el porcentaje; y si tampoco, el saldo pendiente. "
            "Nunca retiene más que el saldo y omite los embargos que ya tienen ese mes."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>INFORMES</b>.",
                "En <b>Imputar sueldo / refrigerio</b>, elegir el período.",
                "Hacer clic en <b>Imputar período</b>.",
                "Revisar el resultado: retenciones creadas, omitidas e importe total.",
            ]
        )
    )
    historia.extend(
        nota(
            "No mezclar con el Borrador crudo",
            "Si vas a importar la planilla del mes, no imputes primero: la importación actualiza las retenciones "
            "existentes y podrías duplicar el trabajo. Elegí un solo camino por período.",
            "danger",
        )
    )

    historia.append(h2("7.5 Resumen del período"))
    historia.append(
        p(
            "El <b>Resumen</b> muestra, para el período elegido, el detalle de cada retención: agente, expediente "
            "judicial, retención de sueldo, retención de refrigerio, retención total y saldo. Se puede previsualizar "
            "en pantalla y descargar en CSV."
        )
    )
    historia.extend(
        steps(
            [
                "En <b>INFORMES</b>, tarjeta <b>Emisión resumen</b>, elegir el período.",
                "Hacer clic en <b>Generar resumen</b>.",
                "Controlar la cantidad de filas y los totales.",
                "Si está correcto, hacer clic en <b>CSV</b> para descargar el archivo.",
            ]
        )
    )

    historia.append(h2("7.6 Disquete / archivo de liquidación"))
    historia.append(
        p(
            "Reemplaza al antiguo “Generar Disquete”. Descarga un archivo <b>TXT delimitado</b> con las retenciones del "
            "período, listo para el circuito de liquidación. El nombre del archivo incluye el período."
        )
    )
    historia.extend(
        steps(
            [
                "En <b>INFORMES</b>, tarjeta <b>Generar disquete / archivo de liquidación</b>, elegir el período.",
                "Hacer clic en <b>Descargar archivo</b>.",
                "Guardar el TXT en la carpeta que use el circuito de sueldos.",
            ]
        )
    )

    historia.append(h2("7.7 Archivo de activos para refrigerio"))
    historia.append(
        p(
            "Descarga un CSV con los agentes que tienen embargos activos, su importe mensual, el total retenido y el "
            "saldo pendiente. Se usa para control y para el circuito de refrigerio."
        )
    )
    historia.extend(
        steps(
            [
                "En <b>INFORMES</b>, tarjeta <b>Archivo de ACTIVOS p/refrigerio</b>.",
                "Hacer clic en <b>Generar archivo de activos</b>.",
                "Guardar el CSV descargado.",
            ]
        )
    )

    historia.append(h2("7.8 Interfaz VISMA"))
    historia.append(
        p(
            "Genera el Excel que se envía a VISMA para liquidar los sueldos. Tiene una fila por legajo con el saldo "
            "pendiente actual del embargo activo, calculado con todas las retenciones ya registradas. El mes a "
            "liquidar solo define la fecha (día 1) y el nombre del archivo."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>EMBARGOS → Actualizar</b>.",
                "En <b>Interfaz VISMA · Embargos</b>, elegir el <b>Mes a liquidar</b>.",
                "Hacer clic en <b>Descargar Excel VISMA</b>.",
                "Verificar la cantidad de embargos y el nombre del archivo descargado.",
            ]
        )
    )
    historia.append(
        tabla(
            ["Columna del Excel", "Valor"],
            [
                ["<b>Legajo</b>", "Legajo del agente."],
                ["<b>Concepto</b>", "8500."],
                ["<b>Parámetros</b>", "51."],
                ["<b>Monto</b>", "Saldo pendiente del embargo activo."],
                ["<b>Fecha Desde / Hasta</b>", "Día 1 del mes a liquidar."],
                ["<b>Marca Retroactividad</b>", "NO."],
                ["<b>Período Desde / Hasta</b>", "Vacío."],
            ],
            [45, 125],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "El nombre del archivo",
            "Se descarga como <b>interfaz embargos aaaa-mm.xlsx</b>. No lo renombres si el circuito de sueldos lo "
            "valida por nombre.",
        )
    )

    historia.append(h2("7.9 Reporte de saldos en curso"))
    historia.append(
        p(
            "Muestra la evolución de los embargos al cierre de cada mes: vigentes, deuda, retenido y saldo. "
            "Se genera en Excel con dos hojas, <b>Resumen</b> y <b>Detalle</b>, y no requiere previsualización. "
            "Está disponible al inicio de <b>INFORMES</b> y se detalla en el capítulo 9."
        )
    )

    historia.append(h2("7.10 Checklist mensual"))
    historia.append(
        p("Antes de dar por cerrado el mes, verificá esta lista:")
    )

    checklist = [
        "Se actualizaron esperas y saldos.",
        "El Borrador crudo corresponde al período correcto.",
        "No quedaron filas con error sin revisar.",
        "Las filas de No imputación se revisaron en la ficha.",
        "El resumen del período coincide con la liquidación.",
        "Se generó y guardó el disquete / archivo de liquidación.",
        "Se generó la interfaz VISMA si corresponde.",
        "Se guardó una copia del Borrador crudo y de los archivos generados.",
    ]
    filas_check = [["[&nbsp;&nbsp;&nbsp;]", texto] for texto in checklist]
    historia.append(
        tabla(
            ["Hecho", "Control"],
            filas_check,
            [18, 152],
            centro=(0,),
        )
    )

    # =====================================================================
    # 8. Consultas
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("8. Consultas"))
    historia.append(regla())
    historia.append(
        p(
            "La pestaña <b>Consultas</b> reúne los controles que no dependen de un agente puntual. Cada opción se "
            "despliega al hacer clic y carga su grilla automáticamente."
        )
    )

    historia.append(h2("8.1 Opciones disponibles"))
    historia.append(
        tabla(
            ["Opción", "Qué muestra", "Cuándo usarla"],
            [
                [
                    "<b>Por No Imputación</b>",
                    "Embargos cancelados con una cuota nueva pendiente de revisión.",
                    "Después de importar el Borrador crudo, para resolver las cuotas que no se imputaron.",
                ],
                [
                    "<b>Consultas Altas</b>",
                    "Embargos dados de alta en un rango de fechas y/o en un período.",
                    "Para controlar las altas del mes. Por defecto trae los últimos 30 días.",
                ],
                [
                    "<b>Consultas Activos sin Retenciones</b>",
                    "Embargos activos que todavía no tienen ninguna retención.",
                    "Para detectar activos que no están descontando.",
                ],
                [
                    "<b>Saldo cero fuera de baja</b>",
                    "Embargos con saldo cero o negativo que no están en estado BAJA.",
                    "Para depurar estados antes del cierre.",
                ],
            ],
            [42, 66, 62],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "En todos los casos, hacer clic en una fila o en <b>Abrir</b> lleva a la ficha del agente con el embargo "
            "seleccionado. La grilla muestra DNI, nombre, expediente judicial, expediente de retenciones, deuda, saldo "
            "y estado cuando corresponde."
        )
    )

    historia.append(h2("8.2 Filtros y paginación"))
    historia.extend(
        bullets(
            [
                "<b>Fecha desde</b> y <b>Fecha hasta</b>: rango de alta del embargo, con formato dd/mm/aaaa.",
                "<b>Período</b>: mes y año de alta.",
                "El botón <b>Limpiar</b> borra los filtros y vuelve a consultar.",
                "La grilla muestra 25 filas por página, con botones <b>Anterior</b> y <b>Siguiente</b>.",
                "Cada consulta devuelve como máximo 300 resultados. Si se alcanza el máximo, la pantalla lo avisa y "
                "conviene acotar las fechas o el período.",
            ]
        )
    )
    historia.extend(
        nota(
            "La fecha de alta no es la fecha del oficio",
            "Los filtros de rango usan la fecha en que el embargo se cargó en el sistema. La fecha del expediente "
            "judicial se ve en el detalle de la ficha.",
        )
    )

    # =====================================================================
    # 9. Informes
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("9. Informes"))
    historia.append(regla())
    historia.append(
        p(
            "La sección <b>INFORMES</b> concentra el cierre del mes. Todas las acciones se ejecutan en la misma "
            "pantalla y muestran el resultado sin recargar la página."
        )
    )

    historia.append(h2("9.1 Panel de informes"))
    historia.append(
        tabla(
            ["Acción", "Qué hace", "Cuándo usarla"],
            [
                [
                    "<b>Actualizar esperas y saldos</b>",
                    "Recalcula saldos, da de baja las deudas saldadas y activa la siguiente espera.",
                    "Al inicio del cierre y después de corregir retenciones.",
                ],
                [
                    "<b>Imputar sueldo / refrigerio</b>",
                    "Genera la retención del período para los embargos activos.",
                    "Solo si no se importa el Borrador crudo.",
                ],
                [
                    "<b>Emisión resumen</b>",
                    "Previsualiza y descarga el resumen de retenciones del período en CSV.",
                    "Para controlar totales antes de generar archivos.",
                ],
                [
                    "<b>Generar disquete / archivo de liquidación</b>",
                    "Descarga el TXT delimitado del período.",
                    "Para enviar al circuito de liquidación.",
                ],
                [
                    "<b>Archivo de ACTIVOS p/refrigerio</b>",
                    "Descarga el CSV de agentes con embargos activos.",
                    "Para control y circuito de refrigerio.",
                ],
                [
                    "<b>Altas · Activar la siguiente espera</b>",
                    "Activa la primera espera cuando el agente no tiene ningún embargo activo.",
                    "Cuando se canceló un embargo y hay otro esperando.",
                ],
            ],
            [46, 66, 58],
        )
    )
    historia.append(Spacer(1, 6))
    historia.extend(
        nota(
            "Las esperas no se activan solas al cargar",
            "Un embargo nuevo queda en espera si el agente ya tiene uno activo. La activación se produce al dar de "
            "baja o cancelar el activo, o al ejecutar <b>Actualizar esperas</b>.",
        )
    )

    historia.append(h2("9.2 Saldos en curso por mes"))
    historia.append(
        p(
            "El reporte muestra la situación de los embargos al cierre de cada mes. Sirve para responder cuánto se "
            "debía, cuánto se retuvo y cuánto quedaba pendiente en un mes determinado, sin recalcular a mano."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>INFORMES</b>. El bloque está al inicio de la pantalla.",
                "Elegir el período de corte.",
                "Generar el reporte y descargar el Excel.",
                "Revisar la hoja <b>Resumen</b> para los totales y la hoja <b>Detalle</b> para el detalle por embargo.",
            ]
        )
    )
    historia.append(
        p(
            "La vigencia se calcula al cierre del mes elegido: un embargo que se dio de baja después de esa fecha "
            "sigue apareciendo en el reporte histórico. Por eso el reporte puede diferir de la ficha actual, que "
            "siempre muestra la situación de hoy."
        )
    )

    # =====================================================================
    # 10. Archivos
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("10. Archivos y mantenimiento"))
    historia.append(regla())
    historia.append(
        p(
            "La pestaña <b>Archivos</b> contiene las herramientas de mantenimiento. Ninguna de estas acciones es "
            "necesaria en el trabajo diario; se usan cuando hay inconsistencias o antes de una migración."
        )
    )

    historia.append(h2("10.1 Reindexar saldos"))
    historia.append(
        p(
            "Recalcula el saldo de cada retención en orden cronológico y actualiza el estado de los embargos saldados. "
            "Pide confirmación porque puede modificar estados."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>EMBARGOS → Archivos</b>.",
                "En la tarjeta <b>Indexar / recalcular</b>, hacer clic en <b>Reindexar saldos</b>.",
                "Confirmar en el diálogo.",
                "Leer la cantidad de embargos procesados.",
            ]
        )
    )
    historia.extend(
        nota(
            "Cuándo reindexar",
            "Solo si la verificación de integridad detectó diferencias o si se restauró un backup. "
            "No es un paso del cierre mensual.",
            "warn",
        )
    )

    historia.append(h2("10.2 Backup"))
    historia.append(
        p(
            "Descarga un archivo JSON con todos los embargos, los datos del agente y las retenciones mensuales. "
            "El formato es la versión 1 y es compatible con la restauración."
        )
    )
    historia.extend(
        steps(
            [
                "Entrar a <b>Archivos</b>.",
                "En la tarjeta <b>Backup</b>, hacer clic en <b>Descargar backup JSON</b>.",
                "Guardar el archivo con la fecha en el nombre, fuera del equipo si es posible.",
            ]
        )
    )

    historia.append(h2("10.3 Restaurar"))
    historia.append(
        p(
            "Importa un backup JSON generado por el sistema. Solo agrega embargos de agentes existentes y omite los "
            "expedientes que ya están cargados. No elimina ni reemplaza registros actuales."
        )
    )
    historia.extend(
        steps(
            [
                "En <b>Archivos</b>, tarjeta <b>Restaurar</b>, seleccionar el archivo JSON.",
                "Leer el resumen del archivo y confirmar la restauración.",
                "Revisar el resultado: creados, omitidos y errores.",
                "Si hubo errores, verificar que los agentes existan antes de reintentar.",
            ]
        )
    )
    historia.extend(
        nota(
            "Restaurar no es volver atrás",
            "La restauración agrega registros faltantes; no reemplaza los existentes ni borra los cambios posteriores. "
            "Para volver a un estado anterior hay que restaurar la base desde el backup del servidor.",
            "danger",
        )
    )

    historia.append(h2("10.4 Verificar integridad"))
    historia.append(
        p(
            "Detecta saldos inconsistentes, saldos negativos y embargos activos sin retenciones. Muestra DNI, agente, "
            "expediente y el detalle de cada inconsistencia. Si hay diferencias, ofrece <b>Reindexar saldos para corregir</b>."
        )
    )
    historia.extend(
        steps(
            [
                "En <b>Archivos</b>, hacer clic en <b>Verificar</b>.",
                "Leer el resultado. Si no hay inconsistencias, el mensaje es verde.",
                "Si hay inconsistencias, revisarlas en la ficha antes de reindexar y reindexar solo cuando la causa sea un saldo desactualizado.",
            ]
        )
    )

    # =====================================================================
    # 11. Usuarios
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("11. Gestión de usuarios"))
    historia.append(regla())
    historia.append(
        p(
            "La sección <b>Gestión de usuarios</b> solo aparece para administradores. Desde acá se crean usuarios, "
            "se cambian roles, se resetean contraseñas y se quita el acceso al módulo."
        )
    )

    historia.append(h2("11.1 Crear un usuario"))
    historia.extend(
        steps(
            [
                "Entrar a <b>Gestión de usuarios</b>.",
                "Completar <b>Nombre de usuario</b>, <b>Rol</b> y <b>Contraseña inicial</b> (entre 5 y 25 caracteres).",
                "Hacer clic en <b>Crear usuario</b>.",
                "Informar al usuario la contraseña temporal. En el primer ingreso deberá cambiarla.",
            ]
        )
    )
    historia.append(
        p(
            "El usuario se crea habilitado solo para Retenciones. Si el nombre ya existe, el sistema muestra el error "
            "y no crea el registro."
        )
    )

    historia.append(h2("11.2 Cambiar el rol"))
    historia.append(
        p(
            "En la grilla de usuarios, cada fila tiene un selector de rol. Al cambiar el valor, el sistema guarda el "
            "cambio y muestra el botón <b>Guardar</b>. El rol se aplica en el siguiente inicio de sesión del usuario."
        )
    )

    historia.append(h2("11.3 Resetear la contraseña"))
    historia.extend(
        steps(
            [
                "Ubicar el usuario en la grilla.",
                "Hacer clic en <b>Resetear clave</b>.",
                "Escribir una contraseña temporal de 5 a 25 caracteres.",
                "Hacer clic en <b>Asignar contraseña</b>.",
                "Informar la clave temporal al usuario. El sistema la marcará como “debe cambiar”.",
            ]
        )
    )

    historia.append(h2("11.4 Quitar acceso"))
    historia.append(
        p(
            "El botón <b>Quitar acceso</b> deshabilita el ingreso del usuario al módulo. No elimina los registros de "
            "auditoría ni los embargos que haya cargado. Antes de quitar un acceso, confirmá que la persona ya no "
            "necesita operar el sistema."
        )
    )

    historia.append(h2("11.5 Recomendaciones de acceso"))
    historia.extend(
        bullets(
            [
                "Asigná a cada persona su propio usuario. Los usuarios compartidos impiden saber quién hizo cada cambio.",
                "Entregá la contraseña temporal por un medio privado y pedile al usuario que la cambie en el primer ingreso.",
                "Usá el rol <b>Operativo</b> por defecto. El rol <b>Administrador</b> queda reservado para quien realmente "
                "gestiona usuarios y permisos.",
                "Cuando una persona deja el área, quitá el acceso el mismo día. No hace falta esperar a que venza la clave.",
                "Si un usuario olvida su clave, no la reemplaces por una genérica: usá <b>Resetear clave</b> y entregá una "
                "temporal.",
            ]
        )
    )
    historia.extend(
        nota(
            "Los usuarios no se eliminan",
            "El sistema conserva los usuarios para no perder la trazabilidad de la auditoría. Para dar de baja a una "
            "persona se usa <b>Quitar acceso</b>; el registro y su historial quedan intactos.",
            "info",
        )
    )

    # =====================================================================
    # 12. Buenas prácticas
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("12. Buenas prácticas y seguridad"))
    historia.append(regla())

    historia.append(h2("12.1 Durante la carga"))
    historia.extend(
        bullets(
            [
                "Verificá el DNI y el expediente antes de guardar un embargo: son los datos que vinculan el oficio con el agente.",
                "No cargues dos embargos para el mismo expediente. El sistema avisa si ya existe, pero conviene revisar la ficha.",
                "Respetá el formato de los importes: punto para miles y coma para decimales, o solo números.",
                "Revisá la vista previa del Borrador crudo antes de confirmar. Los errores se corrigen antes, no después.",
                "No imputes un período si ya vas a importar la planilla de ese mismo mes.",
            ]
        )
    )

    historia.append(h2("12.2 Durante el cierre"))
    historia.extend(
        bullets(
            [
                "Actualizá esperas y saldos al comenzar y después de cualquier corrección.",
                "Controlá el resumen contra la liquidación antes de generar el disquete.",
                "Guardá una copia del Borrador crudo, del TXT y del Excel VISMA en la carpeta del período.",
                "No cambies estados para “probar”: cada cambio queda en el historial y afecta la liquidación.",
            ]
        )
    )

    historia.append(h2("12.3 Seguridad"))
    historia.extend(
        bullets(
            [
                "No compartas tu usuario ni tu contraseña. Las acciones quedan registradas con tu usuario e IP.",
                "Cerrá sesión al alejarte del equipo, aunque sea por pocos minutos.",
                "No descargues backups ni planillas en equipos personales o públicos.",
                "Si sospechás que alguien conoce tu clave, cambiala y avisá al administrador.",
                "La conexión a la base requiere VPN. Si la VPN se corta, esperá a restablecerla antes de reintentar una importación.",
            ]
        )
    )

    historia.extend(
        nota(
            "Ante un error inesperado",
            "No repitas la operación en cadena. Anotá el mensaje, el período y el DNI involucrado, y verificá el estado "
            "en la ficha antes de volver a ejecutar. Si el error persiste, contactá al Área de Sistemas.",
            "warn",
        )
    )

    # =====================================================================
    # 13. Preguntas frecuentes
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("13. Preguntas frecuentes"))
    historia.append(regla())

    preguntas = [
        (
            "El agente no aparece en la búsqueda.",
            "Probá con el DNI completo, sin puntos, o con parte del apellido. Si tampoco aparece, el agente no está "
            "cargado en la base de datos personales: no se puede crear un embargo sin agente.",
        ),
        (
            "Cargué un embargo y quedó en espera.",
            "Es correcto si el agente ya tenía un embargo activo. Se activará cuando el activo se dé de baja o se "
            "cancele, o al ejecutar <b>Actualizar esperas y saldos</b> si el agente quedó sin activo.",
        ),
        (
            "No puedo agregar una retención.",
            "Solo los embargos en estado <b>ACTIVO</b> admiten retenciones. Revisá el estado en la ficha y actualizá "
            "las esperas si corresponde.",
        ),
        (
            "El Borrador crudo no procesa y dice que hay más de un período.",
            "El archivo debe contener un solo mes. Exportá o filtrá la planilla para dejar únicamente el período que "
            "estás liquidando.",
        ),
        (
            "Aparecen filas “No imputación” en la vista previa.",
            "Son agentes con un embargo cancelado que volvieron a aparecer en la planilla. Al confirmar, el embargo "
            "queda marcado como <b>NO_IMPUTACION</b> y el importe no se carga. Revisá el caso en la ficha antes de "
            "decidir si corresponde reactivar o regularizar la situación.",
        ),
        (
            "El sistema dice que el importe supera el saldo disponible.",
            "La retención no puede ser mayor que el saldo pendiente del embargo. Revisá la deuda, las retenciones "
            "anteriores y las devoluciones. Si la planilla está bien, corregí el importe del mes.",
        ),
        (
            "El saldo de la ficha no coincide con el resumen.",
            "La ficha muestra el saldo actual; el resumen, el del período elegido. Si la diferencia persiste, ejecutá "
            "<b>Actualizar esperas y saldos</b> y volvé a controlar.",
        ),
        (
            "¿Puedo borrar un embargo cargado por error?",
            "Sí, desde el detalle del embargo, con <b>Eliminar embargo</b>. Si ya tiene retenciones, conviene darlo de "
            "baja en lugar de eliminarlo para no perder el historial. Consultá con el responsable del área.",
        ),
        (
            "¿Dónde veo el historial de estados?",
            "El historial se guarda en la base de datos con fecha y usuario. En la ficha se ven la fecha de baja y el "
            "motivo. Para un detalle completo, solicitá el reporte al Área de Sistemas.",
        ),
        (
            "Se cortó la VPN durante una importación.",
            "Esperá a restablecer la conexión y volvé a procesar el archivo. La importación es idempotente por período: "
            "si algunas filas ya se guardaron, se actualizan en el segundo intento.",
        ),
    ]

    for pregunta, respuesta in preguntas:
        historia.append(
            Paragraph(
                '<font color="#1e3a8a"><b>%s</b></font>' % pregunta,
                S["BodyLeft"],
            )
        )
        historia.append(Paragraph(respuesta, S["Body"]))
        historia.append(Spacer(1, 3))

    # =====================================================================
    # Anexo A - Formatos
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("Anexo A. Formatos de archivo"))
    historia.append(regla())

    historia.append(h2("A.1 Borrador crudo"))
    historia.append(
        p(
            "Planilla Excel (.xlsx o .xlsm) con una fila de encabezados. Las columnas obligatorias son:"
        )
    )
    historia.extend(
        bloque_codigo(
            "Empleado | Período | Proceso | Código | Concepto | Monto\n"
            "30656933 | 2026-11 | Sueldo | 8500 | Embargos Varios | 125000,00"
        )
    )
    historia.append(
        tabla(
            ["Requisito", "Detalle"],
            [
                ["Formato", ".xlsx o .xlsm"],
                ["Encabezados", "Primera fila con los nombres de columna."],
                ["Código", "Solo se toman las filas 8500."],
                ["Procesos", "Sueldo y Refrigerio REM. Se excluyen TC, CD y Refrigerio NOREM."],
                ["Período", "Uno solo por archivo."],
                ["Monto", "Se toma el valor absoluto; los negativos se convierten a positivos."],
                ["Agrupación", "Una retención por DNI y período."],
            ],
            [38, 132],
        )
    )

    historia.append(h2("A.2 Interfaz VISMA"))
    historia.append(
        p(
            "Excel generado por el sistema con una fila por legajo. Estas son las nueve columnas y sus valores:"
        )
    )
    historia.append(
        tabla(
            ["#", "Columna", "Valor"],
            [
                ["1", "Legajo", "Legajo del agente."],
                ["2", "Concepto", "8500"],
                ["3", "Parámetros", "51"],
                ["4", "Monto", "Saldo pendiente."],
                ["5", "Fecha Desde", "Día 1 del mes a liquidar."],
                ["6", "Fecha Hasta", "Día 1 del mes a liquidar."],
                ["7", "Marca Retroactividad", "NO"],
                ["8", "Período Desde", "Vacío."],
                ["9", "Período Hasta", "Vacío."],
            ],
            [10, 55, 105],
            centro=(0,),
        )
    )

    historia.append(h2("A.3 Resumen y disquete"))
    historia.append(
        p(
            "El resumen y el disquete comparten las mismas columnas. El resumen se descarga en CSV para control; el "
            "disquete, en TXT delimitado para el circuito de liquidación:"
        )
    )
    historia.extend(
        bloque_codigo(
            "PERIODO | DNI | AGENTE | EXPEDIENTE | AUTOS | RETENCION_SUELDO |\n"
            "RETENCION_REFRIGERIO | RETENCION_MENSUAL | DEVOLUCION | SALDO"
        )
    )

    # =====================================================================
    # Anexo B - Glosario operativo / contactos
    # =====================================================================
    historia.append(PageBreak())
    historia.append(h1("Anexo B. Ayuda y soporte"))
    historia.append(regla())
    historia.append(
        p(
            "Ante una duda que no esté en este manual, seguí este orden:"
        )
    )
    historia.extend(
        steps(
            [
                "Revisá la ficha del agente y el estado del embargo.",
                "Verificá el período y el archivo usado en la importación.",
                "Consultá las preguntas frecuentes del capítulo 13.",
                "Anotá el mensaje exacto, el DNI, el período y la acción realizada.",
                "Contactá al responsable del Área Retenciones o al Área de Sistemas con esos datos.",
            ]
        )
    )
    historia.append(Spacer(1, 8))
    historia.extend(
        nota(
            "Datos para el reporte de incidentes",
            "Usuario, fecha y hora, sección del sistema, DNI o expediente involucrado, período, texto del error y, si "
            "es posible, una captura de pantalla sin datos sensibles.",
        )
    )

    historia.append(h2("B.1 Antes de contactar al soporte"))
    historia.append(
        p(
            "Muchos incidentes se resuelven con una verificación rápida. Antes de abrir un reporte, controlá estos "
            "puntos; si el problema continúa, adjuntá el resultado al mensaje."
        )
    )
    controles = [
        "La ficha del agente abre y muestra el embargo buscado.",
        "El embargo está en el estado que corresponde (activo, espera, baja, cancelado).",
        "El período del Borrador crudo es el mes que se está liquidando.",
        "Se ejecutó <b>Actualizar esperas y saldos</b> después de la última corrección.",
        "La VPN está conectada y el sistema responde en otras pantallas.",
        "El error se repite al reintentar la operación una vez.",
    ]
    historia.append(
        tabla(
            ["Verificación", "Resultado"],
            [[texto, "[&nbsp;&nbsp;&nbsp;] Sí&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;[&nbsp;&nbsp;&nbsp;] No"] for texto in controles],
            [118, 52],
        )
    )
    historia.append(Spacer(1, 6))
    historia.append(
        p(
            "Si el error persiste, no repitas la operación en cadena ni cambies estados para destrabarla. Anotá los "
            "datos del reporte y contactá al Área de Sistemas con la mayor información posible."
        )
    )

    historia.append(Spacer(1, 10))
    historia.append(h2("Control de versiones"))
    historia.append(
        tabla(
            ["Versión", "Fecha", "Cambios", "Responsable"],
            [
                ["1.0", "Diciembre de 2026", "Versión inicial del manual: circuito completo, Borrador crudo, liquidación y mantenimiento.", "Área Retenciones"],
            ],
            [18, 34, 92, 26],
            centro=(0,),
        )
    )
    historia.append(Spacer(1, 8))
    historia.append(
        p(
            "Este manual se actualiza cuando cambia una pantalla, un formato de archivo o el circuito de "
            "liquidación. Antes de imprimir, verificá que la versión coincida con la del sistema en uso.",
            "Small",
        )
    )
    historia.append(Spacer(1, 12))
    historia.append(
        Paragraph(
            "Manual de usuario · Sistema de Retenciones y Embargos · Versión 1.0 · " + FECHA_TEXTO,
            S["Caption"],
        )
    )


# ---------------------------------------------------------------------------
# Armado
# ---------------------------------------------------------------------------

def main():
    if not os.path.isdir("docs"):
        os.makedirs("docs", exist_ok=True)

    doc = ManualDoc(
        SALIDA,
        pagesize=A4,
        leftMargin=MARGEN,
        rightMargin=MARGEN,
        topMargin=26 * mm,
        bottomMargin=20 * mm,
        title="Manual de usuario - Sistema de Retenciones y Embargos",
        author="Área Retenciones - Subsecretaría de Capital Humano - Municipalidad de Córdoba",
        subject="Manual de usuario del sistema de Retenciones y Embargos",
        creator="ReportLab",
    )

    marco_portada = Frame(MARGEN, 20 * mm, ANCHO, PAGE_H - 40 * mm, id="portada")
    marco_cuerpo = Frame(
        MARGEN,
        20 * mm,
        ANCHO,
        PAGE_H - 46 * mm,
        id="cuerpo",
        leftPadding=0,
        rightPadding=0,
        topPadding=0,
        bottomPadding=0,
    )

    doc.addPageTemplates(
        [
            PageTemplate(id="Portada", frames=[marco_portada], onPage=dibujar_portada),
            PageTemplate(id="Cuerpo", frames=[marco_cuerpo], onPage=dibujar_cuerpo),
        ]
    )

    historia = []

    # Portada (se dibuja en onPage; el Spacer fuerza el inicio de la página)
    historia.append(NextPageTemplate("Cuerpo"))
    historia.append(Spacer(1, 1))
    historia.append(PageBreak())

    # Índice
    historia.append(Paragraph("Índice", S["H1TOC"]))
    historia.append(regla(espacio_despues=8))
    toc = TableOfContents()
    toc.levelStyles = [S["TOC0"], S["TOC1"]]
    toc.dotsMinLevel = 0
    historia.append(toc)
    historia.append(PageBreak())

    contenido(historia)

    doc.multiBuild(historia, canvasmaker=CanvasNumerado)

    print("PDF generado:", os.path.abspath(SALIDA))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # pragma: no cover
        print("Error al generar el manual:", exc, file=sys.stderr)
        raise
