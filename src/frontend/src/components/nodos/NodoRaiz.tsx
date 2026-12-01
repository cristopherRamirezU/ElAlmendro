'use client';

import { memo, useEffect, useId, useRef, useState } from 'react';
import { useReactFlow, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import Selector from '@/components/ui/Selector';
import { ALTO_RAIZ, ANCHO_RAIZ, type Orientacion } from '@/lib/mapaMental';
import { api, PersonaRef } from '@/lib/api';
import { colorAvatarDe, etiquetaRol, iniciales } from '@/lib/formato';
import type { ContextoEquipoUsuario } from '@/lib/tipos';
import { disposicionNodo, type Ancla } from './orientacion';
import Manillas from './Manillas';
import { fuenteTitulo } from '@/lib/fuentes';

export interface DatosNodoRaiz {
  nombre: string;
  /** Tareas del proyecto (todos los niveles) y cuantas estan completadas. */
  totalTareas: number;
  completadas: number;
  /** Durante la entrada al mapa la insignia aparece primero. */
  entrando?: boolean;
  /** Modo edicion: sus manillas reciben el extremo de una linea. */
  editando?: boolean;
  tieneHijos: boolean;
  expandido: boolean;
  orientacion: Orientacion;
  /** Puntos de sus bordes donde nacen sus lineas (los elige el mapa). */
  anclas?: Ancla[];
  /** Se esta arrastrando el extremo de una linea: sus bordes lo reciben. */
  recibiendoExtremo?: boolean;
  esMapaClaro?: boolean;
  contextoEquipo?: Record<string, ContextoEquipoUsuario>;
  onAlternar: () => void;
  onAgregarHija?: (titulo: string) => void | Promise<unknown>;
  /**
   * "Tarea para alguien": crea la tarea ya con responsable. Solo llega si
   * quien mira puede asignar tareas. Devuelve el motivo si el servidor la
   * rechaza, o null si se creo.
   */
  onAgregarParaAlguien?: (titulo: string, responsableId: string) => Promise<string | null>;
  /** Avisa al mapa que el menu esta abierto, para desenfocar el resto. */
  onEnfoque?: (activo: boolean) => void;
  [clave: string]: unknown;
}

type Modo = 'menu' | 'nueva' | 'para-alguien' | null;

/**
 * Insignia del proyecto: el nodo central del que cuelgan las tareas. Lleva la
 * etiqueta "PROYECTO", el nombre, cuantas tareas tiene y cuantas estan
 * completadas, un anillo con el % de avance y una barra con un segmento por
 * tarea (los hechos con el degradado de la marca y el siguiente con rayas
 * que avanzan). Es mas grande que una tarea; el
 * mapa la dibuja centrada en el lugar que el acomodo reserva para ella.
 *
 * Al pasar el mouse, al enfocarla con el teclado o al tocarla se abre un menu
 * para agregar tareas ("Nueva tarea" y, a quien puede asignar, "Tarea para
 * alguien"); mientras esta abierto el resto del mapa se desenfoca. Se cierra
 * con Escape o al salir del nodo.
 */
function NodoRaiz({ id, data }: NodeProps) {
  const d = data as DatosNodoRaiz;
  const actualizarManillas = useUpdateNodeInternals();
  const disposicion = disposicionNodo(d.orientacion);
  const [modo, setModo] = useState<Modo>(null);
  const [texto, setTexto] = useState('');
  const [personas, setPersonas] = useState<PersonaRef[] | null>(null);
  const [responsableId, setResponsableId] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const botonNodo = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { getViewport, setViewport } = useReactFlow();
  // Al devolver el foco al nodo tras cerrar, ese foco no debe reabrir el menu.
  const sinReabrir = useRef(false);
  // Tras Enter o Escape el campo desaparece; si el navegador igual avisa su
  // blur, no debe crear la tarea otra vez (ni crearla al cancelar).
  const campoResuelto = useRef(false);
  const puedeAgregar = Boolean(d.onAgregarHija || d.onAgregarParaAlguien);
  const abierto = modo !== null;
  const avance = d.totalTareas > 0 ? Math.round((d.completadas / d.totalTareas) * 100) : 0;
  // Un nombre corto va grande como en el diseno; uno largo baja de tamano y
  // usa hasta dos lineas antes de cortarse.
  const nombreCorto = d.nombre.length <= 10;
  const tamanoNombre = nombreCorto ? 28 : d.nombre.length <= 22 ? 19 : 16;

  // El mapa se desenfoca mientras el menu (o uno de sus formularios) esta abierto.
  const { onEnfoque } = d;
  useEffect(() => {
    onEnfoque?.(abierto);
  }, [abierto, onEnfoque]);
  useEffect(() => () => onEnfoque?.(false), [onEnfoque]);

  // Un formulario abierto cerca del borde inferior del mapa quedaria cortado:
  // se desplaza el mapa lo justo para verlo entero. (El menu no: moverlo bajo
  // el mouse haria salir del nodo y lo cerraria.)
  useEffect(() => {
    if (modo !== 'nueva' && modo !== 'para-alguien') return;
    const id = requestAnimationFrame(() => {
      const caja = panel.current?.getBoundingClientRect();
      const lienzo = panel.current?.closest('.react-flow')?.getBoundingClientRect();
      if (!caja || !lienzo) return;
      const sobra = caja.bottom + 12 - lienzo.bottom;
      if (sobra <= 0) return;
      const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const vista = getViewport();
      setViewport({ ...vista, y: vista.y - sobra }, { duration: quieto ? 0 : 200 });
    });
    return () => cancelAnimationFrame(id);
  }, [modo, getViewport, setViewport]);

  // Si se esta reconectando una arista en modo edicion, cerrar cualquier menu abierto.
  useEffect(() => {
    if (d.recibiendoExtremo && modo !== null) {
      setModo(null);
      setTexto('');
      setResponsableId('');
      setAviso(null);
    }
  }, [d.recibiendoExtremo, modo]);

  // Cerrar el menu o formulario al hacer clic fuera del nodo (sin usar onBlur,
  // que destruia el formulario cuando disabled={enviando} desenfocaba el boton).
  useEffect(() => {
    if (!abierto) return;
    const alPresionar = (e: PointerEvent) => {
      if (enviando) return;
      if (contenedor.current?.contains(e.target as Node)) return;
      setModo(null);
      setTexto('');
      setResponsableId('');
      setAviso(null);
    };
    document.addEventListener('pointerdown', alPresionar);
    return () => document.removeEventListener('pointerdown', alPresionar);
  }, [abierto, enviando]);

  // Las personas a quien asignar se cargan la primera vez que se pide.
  useEffect(() => {
    if (modo !== 'para-alguien' || personas) return;
    api
      .get<PersonaRef[]>('/usuarios/trabajadores')
      .then(setPersonas)
      .catch(() => setAviso('No se pudo cargar el equipo.'));
  }, [modo, personas]);

  function cerrar(devolverFoco = false) {
    campoResuelto.current = true;
    setModo(null);
    setTexto('');
    setResponsableId('');
    setAviso(null);
    if (devolverFoco) {
      sinReabrir.current = true;
      requestAnimationFrame(() => botonNodo.current?.focus());
    }
  }

  function abrirMenu() {
    if (puedeAgregar && !d.recibiendoExtremo && modo === null) setModo('menu');
  }

  function elegir(siguiente: Exclude<Modo, null | 'menu'>) {
    campoResuelto.current = false;
    setAviso(null);
    setModo(siguiente);
  }

  /** Crea la tarea con lo escrito. Con Enter o clic en Crear el foco vuelve al nodo. */
  async function confirmarNueva(e?: React.FormEvent) {
    e?.preventDefault();
    if (enviando || campoResuelto.current) return;
    const limpio = texto.trim();
    if (!limpio || !d.onAgregarHija) {
      cerrar(true);
      return;
    }
    campoResuelto.current = true;
    setEnviando(true);
    try {
      await Promise.resolve(d.onAgregarHija(limpio));
    } finally {
      setEnviando(false);
    }
    cerrar(true);
  }

  async function crearParaAlguien(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    const limpio = texto.trim();
    if (!limpio || !responsableId || !d.onAgregarParaAlguien) return;
    setAviso(null);
    setEnviando(true);
    try {
      const motivo = await d.onAgregarParaAlguien(limpio, responsableId);
      if (motivo) setAviso(motivo);
      else cerrar(true);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div
      ref={contenedor}
      className={`relative ${d.entrando ? 'tf-entra-raiz' : ''}`}
      style={{ width: ANCHO_RAIZ, height: ALTO_RAIZ }}
      // Al terminar de aparecer (venia achicada), se vuelven a medir sus manillas.
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) actualizarManillas(id);
      }}
      onMouseEnter={() => {
        if (!d.editando && !d.recibiendoExtremo) abrirMenu();
      }}
      // Con el mouse, salir del nodo cierra el menu; un formulario a medio
      // escribir se queda hasta que se envie, se cancele o se haga clic fuera.
      onMouseLeave={() => {
        if (modo === 'menu') cerrar();
      }}
      onFocus={() => {
        if (sinReabrir.current) {
          sinReabrir.current = false;
          return;
        }
        if (!d.editando && !d.recibiendoExtremo) abrirMenu();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && abierto && !enviando) {
          e.stopPropagation();
          cerrar(true);
        }
      }}
    >
      <div
        className="tf-insignia-marco h-full w-full"
        style={abierto ? { boxShadow: '0 0 0 3px rgba(56,189,248,.35), 0 20px 50px -14px rgba(56,189,248,.7)' } : undefined}
      >
        <div className="tf-insignia-cuerpo flex h-full items-center gap-3.5 px-[18px]">
          <AnilloAvance avance={avance} />
          <div className="min-w-0 flex-1">
            <p className="tf-raiz-etiqueta text-[10px] font-bold uppercase tracking-[0.24em] text-sky-300">Proyecto</p>
            <p
              className={`tf-raiz-nombre ${fuenteTitulo.className} mt-0.5 font-bold leading-[1.05] tracking-[-0.03em] text-white ${
                nombreCorto ? 'truncate' : 'line-clamp-2 break-words'
              }`}
              style={{ fontSize: tamanoNombre }}
              title={d.nombre}
            >
              {d.nombre}
            </p>
            {d.totalTareas > 0 && <SegmentosAvance total={d.totalTareas} hechas={d.completadas} />}
            <p className="tf-raiz-meta mt-1.5 truncate text-[11px] font-medium text-[#93a3c4]">
              {d.totalTareas === 0
                ? 'Sin tareas todavía'
                : `${d.totalTareas} ${d.totalTareas === 1 ? 'tarea' : 'tareas'} · ${d.completadas} ${
                    d.completadas === 1 ? 'completada' : 'completadas'
                  }`}
            </p>
          </div>
        </div>
      </div>

      {/* La insignia completa es el boton que abre el menu: con Tab, Enter o un toque. */}
      <button
        ref={botonNodo}
        type="button"
        aria-haspopup={puedeAgregar ? 'true' : undefined}
        aria-expanded={puedeAgregar ? abierto : undefined}
        aria-label={puedeAgregar ? `Proyecto ${d.nombre}: agregar tareas` : `Proyecto ${d.nombre}`}
        // Abre (con un toque en pantallas sin mouse); cerrar es con Escape o al salir.
        onClick={(e) => {
          e.stopPropagation();
          abrirMenu();
        }}
        className="absolute inset-0 rounded-[20px] outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      />
      <Manillas nodoId={id} anclas={d.anclas} recibiendo={d.recibiendoExtremo} />

      {d.tieneHijos && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            d.onAlternar();
          }}
          title={d.expandido ? 'Contraer' : 'Desplegar'}
          aria-label={d.expandido ? 'Contraer las tareas del proyecto' : 'Desplegar las tareas del proyecto'}
          className={`tf-nodo-btn absolute ${disposicion.claseBoton} z-10 grid h-6 w-6 place-items-center rounded-full bg-slate-800 text-white ring-1 ring-white/25 hover:bg-slate-700`}
        >
          <svg
            viewBox="0 0 24 24"
            className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${d.expandido ? disposicion.claseFlechaExpandida : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d={disposicion.trazoFlecha} />
          </svg>
        </button>
      )}

      {/* pt-2 (y no mt-2): el espacio entre el nodo y el menu sigue siendo parte
          del nodo, asi el mouse puede bajar al menu sin que se cierre. */}
      {modo === 'menu' && (
        <div
          role="group"
          aria-label="Agregar al proyecto"
          className="tf-menu-raiz nodrag absolute left-0 top-full flex flex-col items-start gap-2 pt-2"
        >
          {d.onAgregarHija && (
            <OpcionMenu
              color="#38bdf8"
              titulo="Nueva tarea"
              detalle="Una tarea suelta del proyecto"
              claro={d.esMapaClaro}
              onElegir={() => elegir('nueva')}
            />
          )}
          {d.onAgregarParaAlguien && (
            <OpcionMenu
              color="#f59e0b"
              titulo="Tarea para alguien"
              detalle="Créala ya con responsable"
              claro={d.esMapaClaro}
              onElegir={() => elegir('para-alguien')}
            />
          )}
        </div>
      )}

      {modo === 'nueva' && (
        <form
          onSubmit={confirmarNueva}
          onClick={(e) => e.stopPropagation()}
          className="nodrag absolute left-0 top-full z-10 flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-900/95 p-1.5 shadow-xl"
          style={d.esMapaClaro ? { borderColor: 'rgba(15,23,42,0.16)', background: '#ffffff' } : undefined}
        >
          <input
            ref={panel as React.RefObject<HTMLInputElement>}
            autoFocus
            value={texto}
            disabled={enviando}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Título de la nueva tarea"
            placeholder="Nueva tarea…"
            maxLength={160}
            className="tf-nodo-input w-48 rounded-lg border border-white/20 bg-slate-900 px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={enviando || !texto.trim()}
            className="rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {enviando ? '…' : 'Crear'}
          </button>
        </form>
      )}

      {modo === 'para-alguien' && (
        <form
          onSubmit={crearParaAlguien}
          onClick={(e) => e.stopPropagation()}
          className="nodrag absolute left-0 top-full z-10 pt-2"
        >
          <div
            ref={panel}
            className={`w-64 rounded-xl border p-3 shadow-2xl ${
              d.esMapaClaro
                ? 'border-amber-500/40 bg-white text-slate-900'
                : 'border-amber-400/30 bg-slate-900/95 text-white'
            }`}
          >
            <p className={`mb-2 text-[11px] font-semibold ${d.esMapaClaro ? 'text-amber-700' : 'text-amber-200'}`}>
              Tarea para alguien
            </p>
            <input
              autoFocus
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              aria-label="Título de la tarea"
              placeholder="Qué hay que hacer…"
              maxLength={160}
              className={`mb-2 w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none focus:border-amber-400 ${
                d.esMapaClaro
                  ? 'border-slate-200 bg-slate-50 text-slate-900 placeholder-slate-400'
                  : 'border-white/15 bg-white/5 text-white placeholder-slate-500'
              }`}
            />
            <Selector
              ariaLabel="Responsable de la tarea"
              enPortal={false}
              forzarTema={d.esMapaClaro ? 'claro' : 'oscuro'}
              forma="compacto"
              buscable={(personas?.length ?? 0) > 6}
              placeholderBusqueda="Buscar persona…"
              disabled={!personas}
              placeholder={personas ? 'Elige a la persona…' : 'Cargando equipo…'}
              valor={responsableId}
              onChange={setResponsableId}
              className="mb-2 w-full"
              opciones={(personas ?? []).map((p) => {
                const ctx = d.contextoEquipo?.[p.id];
                const rolTexto = ctx?.rol ? etiquetaRol(ctx.rol) : undefined;
                const cargaTexto = ctx
                  ? ctx.activas > 0
                    ? `${ctx.activas} en curso`
                    : ctx.total > 0
                      ? `${ctx.total} asignada(s)`
                      : 'Disponible'
                  : undefined;
                return {
                  valor: p.id,
                  etiqueta: p.nombre,
                  inicialesAvatar: iniciales(p.nombre),
                  colorAvatar: colorAvatarDe(p.id),
                  subtitulo: [rolTexto, cargaTexto].filter(Boolean).join(' · ') || undefined,
                  badge: ctx
                    ? ctx.activas > 0
                      ? `${ctx.activas} activas`
                      : 'Libre'
                    : undefined,
                };
              })}
            />
            {aviso && (
              <p role="alert" className="mb-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-500">
                {aviso}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={enviando || !texto.trim() || !responsableId}
                className="flex-1 rounded-lg bg-amber-500 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
              >
                {enviando ? 'Creando…' : 'Crear'}
              </button>
              <button
                type="button"
                onClick={() => cerrar(true)}
                disabled={enviando}
                className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold transition disabled:opacity-40 motion-reduce:transition-none ${
                  d.esMapaClaro
                    ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                    : 'border-white/15 text-slate-300 hover:bg-white/5'
                }`}
              >
                Cancelar
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

/** Una opcion del menu del nodo principal, con el estilo del diseño. */
function OpcionMenu({
  color,
  titulo,
  detalle,
  claro,
  onElegir,
}: {
  color: string;
  titulo: string;
  detalle: string;
  claro?: boolean;
  onElegir: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onElegir();
      }}
      className={`flex items-center gap-2 whitespace-nowrap rounded-full py-2 pl-2 pr-3.5 text-left text-xs font-bold outline-none transition motion-reduce:transition-none ${
        claro
          ? 'bg-white text-slate-900 shadow-[inset_0_0_0_1px_rgba(15,23,42,.15),0_10px_24px_-10px_rgba(15,23,42,.28)] hover:bg-slate-50 hover:shadow-[inset_0_0_0_1px_rgba(14,165,233,.7),0_10px_24px_-10px_rgba(14,165,233,.28)]'
          : 'bg-slate-900/95 text-slate-100 shadow-[inset_0_0_0_1px_rgba(148,163,184,.25),0_10px_24px_-10px_rgba(0,0,0,.8)] hover:bg-[#10213f] hover:shadow-[inset_0_0_0_1px_rgba(56,189,248,.7),0_10px_24px_-10px_rgba(56,189,248,.5)] focus-visible:bg-[#10213f] focus-visible:shadow-[inset_0_0_0_1px_rgba(56,189,248,.7),0_10px_24px_-10px_rgba(56,189,248,.5)]'
      }`}
    >
      <span
        aria-hidden
        className="grid h-[22px] w-[22px] place-items-center rounded-full text-[15px] font-extrabold leading-none text-[#04121f]"
        style={{ background: color }}
      >
        +
      </span>
      <span>
        {titulo}
        <small className={`block text-[10px] font-medium ${claro ? 'text-slate-500' : 'text-slate-400'}`}>
          {detalle}
        </small>
      </span>
    </button>
  );
}

/** Con mas tareas que esto, cada segmento de la barra del nodo junta varias. */
const MAX_SEGMENTOS_NODO = 20;

/** Anillo con el % de avance del proyecto, con el degradado de la marca. */
function AnilloAvance({ avance }: { avance: number }) {
  const id = useId();
  const radio = 22;
  const largo = 2 * Math.PI * radio;
  return (
    <svg width="56" height="56" viewBox="-28 -28 56 56" className="shrink-0" role="img" aria-label={`Avance del proyecto: ${avance}%`}>
      <defs>
        <linearGradient id={id} x1="0" x2="1">
          <stop offset="0" stopColor="var(--color-primario, #0ea5e9)" />
          <stop offset="1" stopColor="var(--color-primario-2, #06b6d4)" />
        </linearGradient>
      </defs>
      <circle r={radio} fill="none" stroke="rgba(110,150,255,.15)" strokeWidth="5" className="tf-raiz-anillo-pista" />
      <circle
        r={radio}
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${(largo * avance) / 100} ${largo}`}
        transform="rotate(-90)"
        className="transition-[stroke-dasharray] duration-700 motion-reduce:transition-none"
      />
      <text y="4" fill="#fff" fontSize="12" fontWeight="400" textAnchor="middle" className="tf-raiz-anillo-texto tabular-nums">
        {avance}%
      </text>
    </svg>
  );
}

/** Barra del nodo: un segmento por tarea; el siguiente por terminar tiene rayas que avanzan. */
function SegmentosAvance({ total, hechas }: { total: number; hechas: number }) {
  const segmentos = Math.min(total, MAX_SEGMENTOS_NODO);
  const llenos = hechas >= total ? segmentos : Math.floor((hechas / total) * segmentos);
  const activo = hechas < total ? llenos : -1;
  return (
    <div aria-hidden className="mt-2 flex gap-[3px]">
      {Array.from({ length: segmentos }, (_, i) => (
        <div
          key={i}
          className={`tf-segmento tf-segmento-fino ${i < llenos ? 'tf-segmento-hecho' : i === activo ? 'tf-segmento-activo' : ''}`}
        />
      ))}
    </div>
  );
}

export default memo(NodoRaiz);
