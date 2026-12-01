'use client';

import dynamic from 'next/dynamic';
import { useTesoro } from '@/lib/tesoro';

const VentanaBolsa = dynamic(() => import('./VentanaBolsa'), { ssr: false });

/** Carga el bundle de la bolsa flotante solo cuando hay una tarea abierta. */
export default function VentanaBolsaDinamica() {
  const { bolsa } = useTesoro();
  if (!bolsa) return null;
  return <VentanaBolsa />;
}
