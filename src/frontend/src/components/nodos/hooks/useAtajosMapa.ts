'use client';

import { useEffect } from 'react';
import type { NodoActividad } from '@/lib/tipos';
import { NODO_RAIZ_ID } from './useReconexionAristas';

interface OpcionesUseAtajosMapa {
  editando: boolean;
  deshacer: () => void;
  rehacer: () => void;
  puedeEditarMapa: boolean;
  puedeEliminarNodo: boolean;
  nodoSeleccionadoId: string | null;
  actividades: NodoActividad[];
  bloqueadoPorModal: boolean;
  raizEnfocada: boolean;
  alAlternarEdicion: () => void;
  alEncuadrar: () => void;
  alPedirEliminar: (nodo: NodoActividad) => void;
}

/**
 * Atajos de teclado del mapa de nodos (`Ctrl+Z`, `Ctrl+Y`/`Ctrl+Shift+Z`,
 * `E`, `F`, `Delete`/`Backspace`) respetando inputs, menus `<Selector>` y modales.
 */
export function useAtajosMapa({
  editando,
  deshacer,
  rehacer,
  puedeEditarMapa,
  puedeEliminarNodo,
  nodoSeleccionadoId,
  actividades,
  bloqueadoPorModal,
  raizEnfocada,
  alAlternarEdicion,
  alEncuadrar,
  alPedirEliminar,
}: OpcionesUseAtajosMapa) {
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      const objetivo = e.target as HTMLElement | null;
      if (
        objetivo?.closest(
          'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"], [role="option"]',
        )
      ) {
        return;
      }
      if (bloqueadoPorModal || raizEnfocada) return;

      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (editando && mod && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        deshacer();
        return;
      }
      if (editando && ((mod && keyLower === 'y') || (mod && e.shiftKey && keyLower === 'z'))) {
        e.preventDefault();
        rehacer();
        return;
      }
      if (mod || e.altKey) return;

      if (keyLower === 'e' && puedeEditarMapa) {
        e.preventDefault();
        alAlternarEdicion();
      } else if (keyLower === 'f') {
        e.preventDefault();
        alEncuadrar();
      } else if (
        editando &&
        puedeEliminarNodo &&
        nodoSeleccionadoId &&
        nodoSeleccionadoId !== NODO_RAIZ_ID &&
        (e.key === 'Delete' || e.key === 'Backspace')
      ) {
        const encontrado = actividades.find((a) => a.id === nodoSeleccionadoId);
        if (encontrado) {
          e.preventDefault();
          alPedirEliminar(encontrado);
        }
      }
    }
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [
    editando,
    deshacer,
    rehacer,
    puedeEditarMapa,
    puedeEliminarNodo,
    nodoSeleccionadoId,
    actividades,
    bloqueadoPorModal,
    raizEnfocada,
    alAlternarEdicion,
    alEncuadrar,
    alPedirEliminar,
  ]);
}
