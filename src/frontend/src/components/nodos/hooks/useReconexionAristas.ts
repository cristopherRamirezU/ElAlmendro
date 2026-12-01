'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Connection, Edge, Node, ReactFlowInstance } from '@xyflow/react';
import {
  ANCHO_NODO,
  ANCHO_RAIZ,
  ALTO_NODO,
  ALTO_RAIZ,
  type LadoLinea,
  type LadosFijados,
  ladosGuardados,
  type Orientacion,
  validarCambioPadre,
} from '@/lib/mapaMental';
import type { NodoActividad } from '@/lib/tipos';

export const NODO_RAIZ_ID = 'raiz-proyecto';

/** El borde de una manilla a partir de su id ("salida-top" -> "top"). */
export function ladoDeManilla(id: string | null | undefined): LadoLinea | undefined {
  const lado = id?.split('-')[1];
  return lado === 'top' || lado === 'right' || lado === 'bottom' || lado === 'left' ? lado : undefined;
}

interface OpcionesUseReconexionAristas {
  actividades: NodoActividad[];
  orientacion: Orientacion;
  nodosVisibles: Node[];
  instanciaMapa: React.RefObject<ReactFlowInstance | null>;
  guardarLados: (destinoId: string, lados: LadosFijados | null) => void;
  setAviso: (aviso: string | null) => void;
}

/**
 * Maneja la reconexion interactiva de extremos de aristas (mouse y tactil)
 * limpiando listeners globales al terminar o desmontar el mapa.
 */
export function useReconexionAristas({
  actividades,
  orientacion,
  nodosVisibles,
  instanciaMapa,
  guardarLados,
  setAviso,
}: OpcionesUseReconexionAristas) {
  const reconectando = useRef<Edge | null>(null);
  const [recibiendoExtremo, setRecibiendoExtremo] = useState(false);
  const ultimoPuntero = useRef<{ x: number; y: number } | null>(null);
  const limpiarReconexionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      limpiarReconexionRef.current?.();
    };
  }, []);

  const fraccionEnBorde = useCallback(
    (nodoId: string, lado: LadoLinea) => {
      const puntero = ultimoPuntero.current;
      const instancia = instanciaMapa.current;
      const nodo = nodosVisibles.find((n) => n.id === nodoId);
      if (!puntero || !instancia || !nodo) return 0.5;
      const p = instancia.screenToFlowPosition(puntero);
      const ancho = nodoId === NODO_RAIZ_ID ? ANCHO_RAIZ : ANCHO_NODO;
      const alto = nodoId === NODO_RAIZ_ID ? ALTO_RAIZ : ALTO_NODO;
      const crudo =
        lado === 'top' || lado === 'bottom' ? (p.x - nodo.position.x) / ancho : (p.y - nodo.position.y) / alto;
      if (!Number.isFinite(crudo)) return 0.5;
      return Math.round(Math.min(0.94, Math.max(0.06, crudo)) * 1000) / 1000;
    },
    [nodosVisibles, instanciaMapa],
  );

  const alIniciarReconexion = useCallback((evento: React.MouseEvent | React.TouchEvent, arista: Edge) => {
    limpiarReconexionRef.current?.();
    reconectando.current = arista;
    const puntoEvento = (ev: MouseEvent | TouchEvent | PointerEvent) => {
      if ('touches' in ev && ev.touches[0]) {
        return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
      }
      if ('changedTouches' in ev && ev.changedTouches[0]) {
        return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
      }
      const m = ev as MouseEvent;
      return Number.isFinite(m.clientX) && Number.isFinite(m.clientY)
        ? { x: m.clientX, y: m.clientY }
        : null;
    };
    const inicial = puntoEvento(evento.nativeEvent as MouseEvent | TouchEvent);
    if (inicial) ultimoPuntero.current = inicial;

    const anotarPuntero = (m: PointerEvent | MouseEvent | TouchEvent) => {
      const p = puntoEvento(m);
      if (p) ultimoPuntero.current = p;
    };
    const limpiar = () => {
      window.removeEventListener('pointermove', anotarPuntero);
      window.removeEventListener('mousemove', anotarPuntero);
      window.removeEventListener('touchmove', anotarPuntero);
      window.removeEventListener('pointerup', limpiar);
      window.removeEventListener('mouseup', limpiar);
      window.removeEventListener('touchend', limpiar);
      window.removeEventListener('pointercancel', limpiar);
      limpiarReconexionRef.current = null;
    };
    limpiarReconexionRef.current = limpiar;
    window.addEventListener('pointermove', anotarPuntero);
    window.addEventListener('mousemove', anotarPuntero);
    window.addEventListener('touchmove', anotarPuntero, { passive: true });
    window.addEventListener('pointerup', limpiar, { once: true });
    window.addEventListener('mouseup', limpiar, { once: true });
    window.addEventListener('touchend', limpiar, { once: true });
    window.addEventListener('pointercancel', limpiar, { once: true });
    setRecibiendoExtremo(true);
  }, []);

  const alTerminarReconexion = useCallback(() => {
    limpiarReconexionRef.current?.();
    reconectando.current = null;
    setRecibiendoExtremo(false);
  }, []);

  const alReconectar = useCallback(
    (vieja: Edge, nueva: Connection) => {
      if (nueva.source !== vieja.source || nueva.target !== vieja.target) {
        setAviso(
          'Suelta el extremo en otro borde del mismo nodo: aquí solo se elige por dónde sale o llega la línea.',
        );
        return;
      }
      const extremo = nueva.sourceHandle?.startsWith('borde-')
        ? 'salida'
        : nueva.targetHandle?.startsWith('borde-')
          ? 'entrada'
          : null;
      if (!extremo) return;
      const lado = ladoDeManilla(extremo === 'salida' ? nueva.sourceHandle : nueva.targetHandle);
      if (!lado) return;
      const nodoId = extremo === 'salida' ? vieja.source : vieja.target;
      const actuales = ladosGuardados(actividades.find((a) => a.id === vieja.target), orientacion);
      const lados: LadosFijados = { ...actuales };
      lados[extremo] = lado;
      const fraccion = fraccionEnBorde(nodoId, lado);
      if (extremo === 'salida') lados.salidaPos = fraccion;
      else lados.entradaPos = fraccion;
      setAviso(null);
      guardarLados(vieja.target, lados);
    },
    [actividades, orientacion, guardarLados, fraccionEnBorde, setAviso],
  );

  const esConexionValida = useCallback(
    (c: Edge | Connection) => {
      if (reconectando.current) {
        return c.source === reconectando.current.source && c.target === reconectando.current.target;
      }
      if (!c.target || c.source === c.target) return false;
      if (c.target === NODO_RAIZ_ID) return false;
      if (c.source === NODO_RAIZ_ID) return true;
      return validarCambioPadre(c.target, c.source, actividades).valido;
    },
    [actividades],
  );

  return {
    recibiendoExtremo,
    alIniciarReconexion,
    alTerminarReconexion,
    alReconectar,
    esConexionValida,
  };
}
