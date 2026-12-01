'use client';

import { memo } from 'react';
import { AlertCircle, ArrowLeft, Check, Loader2, Maximize2, Redo2, Undo2 } from 'lucide-react';
import { ControlesUsuarioBarra } from '@/components/Marco';
import SelectorFondo from '@/components/nodos/SelectorFondo';
import { fuenteTitulo } from '@/lib/fuentes';
import type { FondoMapa } from '@/lib/fondosMapa';
import type { Orientacion } from '@/lib/mapaMental';

export type EstadoGuardadoMapa = 'inactivo' | 'guardando' | 'guardado' | 'error';

const ORIENTACIONES: { valor: Orientacion; texto: string; icono: string; titulo: string }[] = [
  { valor: 'horizontal', texto: 'Horizontal', icono: '→', titulo: 'De izquierda a derecha' },
  { valor: 'vertical', texto: 'Vertical', icono: '↓', titulo: 'De arriba a abajo' },
];

interface PropsBarraControlesMapa {
  nombreProyecto: string | null;
  rolVista: 'trabajador' | 'supervisor' | 'admin';
  estadoGuardado: EstadoGuardadoMapa;
  onReintentarGuardado?: (() => void) | null;
  derivacionesCount: number;
  fondo: FondoMapa;
  orientacion: Orientacion;
  editando: boolean;
  puedeEditarMapa: boolean;
  puedeDeshacer: boolean;
  puedeRehacer: boolean;
  hayMovidos: boolean;
  onVolver: () => void;
  onVerDerivaciones: () => void;
  onCambiarFondo: (fondo: FondoMapa) => void;
  onEncuadrar: () => void;
  onAlternarEdicion: () => void;
  onDeshacer: () => void;
  onRehacer: () => void;
  onRestablecer: () => void;
  onCambiarOrientacion: (o: Orientacion) => void;
}

/** Barra superior de controles del mapa de nodos (fuera del lienzo). */
const BarraControlesMapa = memo(function BarraControlesMapa({
  nombreProyecto,
  rolVista,
  estadoGuardado,
  onReintentarGuardado,
  derivacionesCount,
  fondo,
  orientacion,
  editando,
  puedeEditarMapa,
  puedeDeshacer,
  puedeRehacer,
  hayMovidos,
  onVolver,
  onVerDerivaciones,
  onCambiarFondo,
  onEncuadrar,
  onAlternarEdicion,
  onDeshacer,
  onRehacer,
  onRestablecer,
  onCambiarOrientacion,
}: PropsBarraControlesMapa) {
  return (
    <div className="relative z-30 flex flex-wrap items-center justify-between gap-2 transition-[padding] duration-200 md:flex-nowrap md:pl-[var(--tf-sangria-izq-barra,0px)]">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={onVolver}
          aria-label="Volver"
          title="Volver"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-[var(--tf-texto-tenue)] transition hover:border-[var(--tf-borde-fuerte)] hover:bg-[var(--tf-hover)] hover:text-[var(--tf-texto)]"
        >
          <ArrowLeft size={16} aria-hidden />
        </button>
        <h2
          className={`${fuenteTitulo.className} min-w-0 truncate text-lg font-bold tracking-[-0.02em] text-[var(--tf-texto)]`}
          title={nombreProyecto ?? undefined}
        >
          {nombreProyecto}
        </h2>
        <span
          className={`hidden shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold 2xl:inline-flex ${
            rolVista === 'trabajador'
              ? 'border-sky-500/30 bg-sky-500/12 text-[var(--tf-acento-azul)]'
              : rolVista === 'supervisor'
                ? 'border-purple-500/30 bg-purple-500/12 text-[var(--tf-acento-violeta)]'
                : 'border-amber-500/30 bg-amber-500/12 text-[var(--tf-acento-ambar)]'
          }`}
        >
          {rolVista === 'trabajador'
            ? 'Vista Colaborativa'
            : rolVista === 'supervisor'
              ? 'Vista Supervisor'
              : 'Vista Administrador'}
        </span>
        {estadoGuardado === 'guardando' && (
          <span
            role="status"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] px-2.5 py-1 text-[11px] font-medium text-[var(--tf-texto-tenue)]"
          >
            <Loader2 size={12} className="animate-spin text-[var(--tf-acento-azul)]" aria-hidden />
            Guardando cambios…
          </span>
        )}
        {estadoGuardado === 'guardado' && (
          <span
            role="status"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-verde)]"
          >
            <Check size={12} aria-hidden />
            Guardado ✓
          </span>
        )}
        {estadoGuardado === 'error' && (
          <span
            role="alert"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-rojo)]"
          >
            <AlertCircle size={12} aria-hidden />
            Error al guardar
            {onReintentarGuardado && (
              <button
                type="button"
                onClick={onReintentarGuardado}
                className="ml-1 underline underline-offset-2 hover:opacity-80"
              >
                Reintentar
              </button>
            )}
          </span>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 md:flex-nowrap xl:gap-2">
        {derivacionesCount > 0 && (
          <button
            type="button"
            onClick={onVerDerivaciones}
            aria-label={`Derivaciones (${derivacionesCount})`}
            title="Traspasos de responsable, con su motivo y su fecha"
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] px-3 text-xs font-medium text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)] hover:bg-[var(--tf-hover)]"
          >
            <span aria-hidden>⇄</span>
            <span className="hidden xl:inline">Derivaciones</span>
            <span className="rounded-full bg-sky-500/20 px-1.5 text-[10px] font-bold text-[var(--tf-acento-azul)]">
              {derivacionesCount}
            </span>
          </button>
        )}
        <SelectorFondo valor={fondo} onCambiar={onCambiarFondo} />
        <button
          type="button"
          onClick={onEncuadrar}
          title="Encuadrar mapa en pantalla (F)"
          aria-label="Encuadrar mapa en pantalla"
          className="flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-xs text-[var(--tf-texto-tenue)] transition hover:border-[var(--tf-borde-fuerte)] hover:text-[var(--tf-texto)] 2xl:w-auto 2xl:px-3"
        >
          <Maximize2 size={15} aria-hidden />
          <span className="hidden 2xl:inline">Encuadrar</span>
        </button>
        {puedeEditarMapa && (
          <button
            type="button"
            aria-pressed={editando}
            onClick={onAlternarEdicion}
            title="Arrastra las tareas y déjalas donde quieras (E)"
            className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs transition ${
              editando
                ? 'border-amber-500/50 bg-amber-500/20 font-semibold text-[var(--tf-acento-ambar)]'
                : 'border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-[var(--tf-texto-tenue)] hover:border-[var(--tf-borde-fuerte)] hover:text-[var(--tf-texto)]'
            }`}
          >
            <span aria-hidden>✥</span>
            {editando ? 'Listo' : 'Editar mapa'}
          </button>
        )}
        {editando && (
          <>
            <button
              type="button"
              onClick={onDeshacer}
              disabled={!puedeDeshacer}
              aria-label="Deshacer"
              title="Deshacer el último movimiento o borde (Ctrl+Z)"
              className="flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-xs text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)] disabled:cursor-not-allowed disabled:opacity-40 2xl:w-auto 2xl:px-3"
            >
              <Undo2 size={14} aria-hidden />
              <span className="hidden 2xl:inline">Deshacer</span>
            </button>
            <button
              type="button"
              onClick={onRehacer}
              disabled={!puedeRehacer}
              aria-label="Rehacer"
              title="Rehacer el cambio deshecho (Ctrl+Y / Ctrl+Shift+Z)"
              className="flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-xs text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)] disabled:cursor-not-allowed disabled:opacity-40 2xl:w-auto 2xl:px-3"
            >
              <Redo2 size={14} aria-hidden />
              <span className="hidden 2xl:inline">Rehacer</span>
            </button>
            <button
              type="button"
              onClick={onRestablecer}
              disabled={!hayMovidos}
              title="Devolver todos los nodos al acomodo automático en esta orientación"
              className="h-9 shrink-0 whitespace-nowrap rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] px-3 text-xs text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Restablecer
            </button>
          </>
        )}
        <div
          className="flex h-9 shrink-0 items-center rounded-full border border-[var(--tf-borde)] bg-[var(--tf-superficie)] p-0.5"
          role="radiogroup"
        >
          {ORIENTACIONES.map((o) => (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={orientacion === o.valor}
              aria-label={o.texto}
              title={o.titulo}
              onClick={() => onCambiarOrientacion(o.valor)}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs transition 2xl:px-3 ${
                orientacion === o.valor
                  ? 'bg-sky-500/20 font-semibold text-[var(--tf-acento-azul)]'
                  : 'text-[var(--tf-texto-tenue)] hover:text-[var(--tf-texto)]'
              }`}
            >
              <span aria-hidden>{o.icono}</span>
              <span className="hidden xl:inline">{o.texto}</span>
            </button>
          ))}
        </div>
        <span aria-hidden className="hidden h-5 w-px bg-[var(--tf-borde)] md:block" />
        <ControlesUsuarioBarra />
      </div>
    </div>
  );
});

export default BarraControlesMapa;
