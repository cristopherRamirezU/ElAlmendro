'use client';

import { useCallback, useRef, useState } from 'react';
import type { LadosFijados, Orientacion, Punto } from '@/lib/mapaMental';

/** Un movimiento del mapa: que posicion queda en cada nodo (`null` = automatica). */
export interface CambioPosiciones {
  orientacion: Orientacion;
  cambios: { id: string; posicion: Punto | null }[];
}

export type EntradaHistorial =
  | { tipo: 'posiciones'; antes: CambioPosiciones; despues: CambioPosiciones }
  | {
      tipo: 'lados';
      orientacion: Orientacion;
      destinoId: string;
      antes: LadosFijados | null;
      despues: LadosFijados | null;
    };

export const LIMITE_HISTORIAL = 50;

export function agregarAlHistorial(
  historial: EntradaHistorial[],
  entrada: EntradaHistorial,
): { historial: EntradaHistorial[]; futuro: EntradaHistorial[] } {
  return {
    historial: [...historial.slice(-(LIMITE_HISTORIAL - 1)), entrada],
    futuro: [],
  };
}

export function extraerParaDeshacer(
  historial: EntradaHistorial[],
  futuro: EntradaHistorial[],
): { entrada: EntradaHistorial | null; historial: EntradaHistorial[]; futuro: EntradaHistorial[] } {
  const entrada = historial[historial.length - 1];
  if (!entrada) return { entrada: null, historial, futuro };
  return {
    entrada,
    historial: historial.slice(0, -1),
    futuro: [...futuro.slice(-(LIMITE_HISTORIAL - 1)), entrada],
  };
}

export function extraerParaRehacer(
  historial: EntradaHistorial[],
  futuro: EntradaHistorial[],
): { entrada: EntradaHistorial | null; historial: EntradaHistorial[]; futuro: EntradaHistorial[] } {
  const entrada = futuro[futuro.length - 1];
  if (!entrada) return { entrada: null, historial, futuro };
  return {
    entrada,
    historial: [...historial.slice(-(LIMITE_HISTORIAL - 1)), entrada],
    futuro: futuro.slice(0, -1),
  };
}

export function podarHistorialPorNodos(
  lista: EntradaHistorial[],
  idsEliminados: Set<string>,
): EntradaHistorial[] {
  if (idsEliminados.size === 0) return lista;
  return lista.filter((item) => {
    if (item.tipo === 'lados') return !idsEliminados.has(item.destinoId);
    return !item.despues.cambios.some((c) => idsEliminados.has(c.id));
  });
}

/**
 * Pilas de Deshacer / Rehacer para movimientos y bordes de aristas del mapa.
 * Si el servidor rechaza la persistencia al registrar, deshacer o rehacer,
 * revierte automaticamente la pila local.
 */
export function useHistorialMapa(
  ejecutarEntrada: (entrada: EntradaHistorial, direccion: 'deshacer' | 'rehacer') => Promise<unknown>,
) {
  const [historial, setHistorial] = useState<EntradaHistorial[]>([]);
  const [futuro, setFuturo] = useState<EntradaHistorial[]>([]);

  const registrar = useCallback((entrada: EntradaHistorial) => {
    setHistorial((h) => [...h.slice(-(LIMITE_HISTORIAL - 1)), entrada]);
    setFuturo([]);
  }, []);

  const revertirRegistro = useCallback((entrada: EntradaHistorial) => {
    setHistorial((h) => h.filter((x) => x !== entrada));
  }, []);

  const deshacer = useCallback(() => {
    const ultimo = historial[historial.length - 1];
    if (!ultimo) return;
    setHistorial((h) => h.slice(0, -1));
    setFuturo((f) => [...f.slice(-(LIMITE_HISTORIAL - 1)), ultimo]);
    ejecutarEntrada(ultimo, 'deshacer').catch(() => {
      setFuturo((f) => f.filter((x) => x !== ultimo));
      setHistorial((h) => [...h.slice(-(LIMITE_HISTORIAL - 1)), ultimo]);
    });
  }, [historial, ejecutarEntrada]);

  const rehacer = useCallback(() => {
    const siguiente = futuro[futuro.length - 1];
    if (!siguiente) return;
    setFuturo((f) => f.slice(0, -1));
    setHistorial((h) => [...h.slice(-(LIMITE_HISTORIAL - 1)), siguiente]);
    ejecutarEntrada(siguiente, 'rehacer').catch(() => {
      setHistorial((h) => h.filter((x) => x !== siguiente));
      setFuturo((f) => [...f.slice(-(LIMITE_HISTORIAL - 1)), siguiente]);
    });
  }, [futuro, ejecutarEntrada]);

  const deshacerRef = useRef(deshacer);
  deshacerRef.current = deshacer;

  const podarNodos = useCallback((idsEliminados: Set<string>) => {
    setHistorial((h) => podarHistorialPorNodos(h, idsEliminados));
    setFuturo((f) => podarHistorialPorNodos(f, idsEliminados));
  }, []);

  const limpiarHistorial = useCallback(() => {
    setHistorial([]);
    setFuturo([]);
  }, []);

  return {
    historial,
    futuro,
    registrar,
    revertirRegistro,
    deshacer,
    rehacer,
    deshacerRef,
    podarNodos,
    limpiarHistorial,
  };
}
