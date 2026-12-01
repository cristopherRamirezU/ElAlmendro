'use client';

import { memo } from 'react';
import Selector from '@/components/ui/Selector';
import type { LadoLinea, LadosFijados } from '@/lib/mapaMental';

const OPCIONES_LADO: { valor: LadoLinea | ''; texto: string }[] = [
  { valor: '', texto: 'Automático' },
  { valor: 'top', texto: 'Arriba' },
  { valor: 'bottom', texto: 'Abajo' },
  { valor: 'left', texto: 'Izquierda' },
  { valor: 'right', texto: 'Derecha' },
];

interface PropsPanelEdicionArista {
  destinoId: string;
  tituloDestino?: string;
  lados: LadosFijados;
  onGuardarLados: (destinoId: string, lados: LadosFijados | null) => void;
}

/** Barra contextual para elegir manualmente los bordes de salida y llegada de una linea. */
const PanelEdicionArista = memo(function PanelEdicionArista({
  destinoId,
  tituloDestino,
  lados,
  onGuardarLados,
}: PropsPanelEdicionArista) {
  return (
    <div
      role="group"
      aria-label="Bordes de la línea seleccionada"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-[var(--tf-texto)]"
    >
      <span className="min-w-0 truncate font-semibold text-[var(--tf-acento-ambar)]">
        Línea hacia «{tituloDestino ?? ''}»
      </span>
      <span className="flex items-center gap-1.5">
        <span>Sale por</span>
        <Selector
          ariaLabel="Sale por"
          forma="compacto"
          minAnchoMenu={145}
          valor={lados.salida ?? ''}
          onChange={(v) =>
            onGuardarLados(destinoId, {
              ...lados,
              salida: (v || undefined) as LadoLinea | undefined,
              salidaPos: undefined,
            })
          }
          opciones={OPCIONES_LADO.map((o) => ({ valor: o.valor, etiqueta: o.texto }))}
        />
      </span>
      <span className="flex items-center gap-1.5">
        <span>Llega por</span>
        <Selector
          ariaLabel="Llega por"
          forma="compacto"
          minAnchoMenu={145}
          valor={lados.entrada ?? ''}
          onChange={(v) =>
            onGuardarLados(destinoId, {
              ...lados,
              entrada: (v || undefined) as LadoLinea | undefined,
              entradaPos: undefined,
            })
          }
          opciones={OPCIONES_LADO.map((o) => ({ valor: o.valor, etiqueta: o.texto }))}
        />
      </span>
      <button
        type="button"
        onClick={() => onGuardarLados(destinoId, null)}
        disabled={!lados.salida && !lados.entrada}
        title="Que el mapa vuelva a elegir solo por dónde sale y llega esta línea"
        className="rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-superficie-solida)] px-2.5 py-1 text-xs text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        Línea automática
      </button>
      <span className="text-[11px] text-[var(--tf-texto-tenue)]">
        También puedes arrastrar un extremo de la línea a cualquier punto de un borde del nodo: queda justo donde la sueltas.
      </span>
    </div>
  );
});

export default PanelEdicionArista;
