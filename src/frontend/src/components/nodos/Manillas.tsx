'use client';

import { memo, useEffect, useMemo } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { type Ancla, idBorde, idManilla, LADOS } from './orientacion';

const ANCLAS_ESTANDAR: Ancla[] = LADOS.flatMap((lado) => [
  { tipo: 'salida' as const, lado, fraccion: 0.5 },
  { tipo: 'entrada' as const, lado, fraccion: 0.5 },
]);

/**
 * Manillas de una burbuja, todas invisibles: el mapa no muestra puntos ni deja
 * crear lineas nuevas arrastrando desde ellas (las relaciones nacen al crear
 * una tarea o subtarea).
 *
 * - Los 8 conectores centrales (entrada y salida en cada borde) se montan siempre
 *   de forma permanente para evitar errores `008` de React Flow al agregar tareas
 *   o girar/arrastrar aristas en caliente.
 * - Anclas adicionales fuera del centro (`fraccion !== 0.5`) cuando el usuario
 *   fija el extremo de una linea en un punto exacto del borde.
 * - Una franja por borde que, solo mientras se arrastra el extremo de una
 *   linea (`recibiendo`), recibe el extremo en cualquier punto de ese borde.
 */
function Manillas({
  nodoId,
  anclas,
  recibiendo,
}: {
  nodoId: string;
  anclas?: Ancla[];
  recibiendo?: boolean;
}) {
  // Solo las anclas personalizadas fuera del centro requieren re-medicion.
  const actualizar = useUpdateNodeInternals();
  const anclasExtra = useMemo(
    () => (anclas ?? []).filter((a) => a.fraccion !== 0.5),
    [anclas],
  );
  const claveExtra = anclasExtra.map((a) => idManilla(a.tipo, a.lado, a.fraccion)).join(',');
  useEffect(() => {
    if (!claveExtra) return;
    actualizar(nodoId);
  }, [claveExtra, nodoId, actualizar]);

  return (
    <>
      {LADOS.map((lado) => (
        <Handle
          key={`borde-${lado}`}
          id={idBorde(lado)}
          type="source"
          position={lado}
          isConnectable
          isConnectableStart={false}
          isConnectableEnd
          className="!border-0 !bg-transparent !opacity-0"
          style={{
            ...estiloFranja(lado),
            pointerEvents: recibiendo ? 'auto' : 'none',
            zIndex: 20,
          }}
        />
      ))}
      {ANCLAS_ESTANDAR.map((a) => (
        <Handle
          key={idManilla(a.tipo, a.lado, a.fraccion)}
          id={idManilla(a.tipo, a.lado, a.fraccion)}
          type={a.tipo === 'entrada' ? 'target' : 'source'}
          position={a.lado}
          isConnectable={false}
          className="!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent !opacity-0"
          style={{ ...estiloAncla(a), pointerEvents: 'none' }}
        />
      ))}
      {anclasExtra.map((a) => (
        <Handle
          key={idManilla(a.tipo, a.lado, a.fraccion)}
          id={idManilla(a.tipo, a.lado, a.fraccion)}
          type={a.tipo === 'entrada' ? 'target' : 'source'}
          position={a.lado}
          isConnectable={false}
          className="!h-1 !w-1 !min-h-0 !min-w-0 !border-0 !bg-transparent !opacity-0"
          style={{ ...estiloAncla(a), pointerEvents: 'none' }}
        />
      ))}
    </>
  );
}

export default memo(Manillas);

/** La franja cubre todo el borde, centrada exactamente sobre la arista del nodo. */
function estiloFranja(lado: Position): React.CSSProperties {
  const grosor = 18;
  switch (lado) {
    case Position.Top:
      return { width: '100%', height: grosor, left: 0, transform: 'translate(0, -50%)', borderRadius: 0 };
    case Position.Bottom:
      return { width: '100%', height: grosor, left: 0, transform: 'translate(0, 50%)', borderRadius: 0 };
    case Position.Left:
      return { height: '100%', width: grosor, top: 0, transform: 'translate(-50%, 0)', borderRadius: 0 };
    default:
      return { height: '100%', width: grosor, top: 0, transform: 'translate(50%, 0)', borderRadius: 0 };
  }
}

/** El ancla va en el punto exacto del borde (fraccion 0 a 1). */
function estiloAncla(a: Ancla): React.CSSProperties {
  const pct = `${a.fraccion * 100}%`;
  return a.lado === Position.Top || a.lado === Position.Bottom ? { left: pct } : { top: pct };
}
