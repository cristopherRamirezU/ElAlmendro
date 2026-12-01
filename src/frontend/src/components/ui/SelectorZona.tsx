'use client';

import { useMemo } from 'react';
import Selector, { type OpcionSelector } from '@/components/ui/Selector';
import { nombreZona, zonasDisponibles } from '@/lib/zona';

let cacheOpcionesBase: OpcionSelector[] | null = null;
let cacheConocidasBase: Set<string> | null = null;

function opcionesBase(): { lista: OpcionSelector[]; conocidas: Set<string> } {
  if (cacheOpcionesBase && cacheConocidasBase) {
    return { lista: cacheOpcionesBase, conocidas: cacheConocidasBase };
  }
  const z = zonasDisponibles();
  const conocidas = new Set([...z.frecuentes, ...z.resto]);
  const lista: OpcionSelector[] = [];
  for (const zona of z.frecuentes) {
    lista.push({ valor: zona, etiqueta: nombreZona(zona), grupo: 'Frecuentes' });
  }
  for (const zona of z.resto) {
    lista.push({ valor: zona, etiqueta: nombreZona(zona), grupo: 'Todas las zonas' });
  }
  cacheOpcionesBase = lista;
  cacheConocidasBase = conocidas;
  return { lista, conocidas };
}

/**
 * Lista de zonas horarias IANA: primero las frecuentes del equipo y luego
 * todas las demas. Cada opcion muestra la ciudad y su desfase actual.
 */
export default function SelectorZona({
  id,
  value,
  onChange,
  disabled,
  className = '',
}: {
  id?: string;
  value: string;
  onChange: (zona: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const opciones = useMemo<OpcionSelector[]>(() => {
    const { lista, conocidas } = opcionesBase();
    // Una zona guardada que este navegador no lista igual debe poder verse.
    if (value && !conocidas.has(value)) {
      return [{ valor: value, etiqueta: value, grupo: 'Actual' }, ...lista];
    }
    return lista;
  }, [value]);

  return (
    <Selector
      id={id}
      className={className}
      ariaLabel="Zona horaria"
      buscable
      placeholderBusqueda="Buscar ciudad o zona horaria…"
      mensajeVacio="No se encontraron zonas horarias"
      valor={value}
      onChange={onChange}
      disabled={disabled}
      opciones={opciones}
    />
  );
}
