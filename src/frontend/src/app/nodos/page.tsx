'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ReactFlow, Controls, ConnectionMode, Edge, Node, NodeMouseHandler, OnEdgesChange, OnNodeDrag,
  OnNodesChange, Position, ReactFlowInstance, useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Trash2 } from 'lucide-react';
import Marco from '@/components/Marco';
import NodoTarea, { DatosNodoTarea } from '@/components/nodos/NodoTarea';
import NodoRaiz, { DatosNodoRaiz } from '@/components/nodos/NodoRaiz';
import AristaMapa, { DatosAristaMapa } from '@/components/nodos/AristaMapa';
import BarraControlesMapa, { EstadoGuardadoMapa } from '@/components/nodos/BarraControlesMapa';
import PanelEdicionArista from '@/components/nodos/PanelEdicionArista';
import {
  CambioPosiciones,
  EntradaHistorial,
  useHistorialMapa,
} from '@/components/nodos/hooks/useHistorialMapa';
import { NODO_RAIZ_ID, useReconexionAristas } from '@/components/nodos/hooks/useReconexionAristas';
import { useAtajosMapa } from '@/components/nodos/hooks/useAtajosMapa';
import { type Ancla, idManilla } from '@/components/nodos/orientacion';
import PanelTarea from '@/components/nodos/PanelTarea';
import Modal from '@/components/ui/Modal';
import ModalConfirmacion from '@/components/ui/ModalConfirmacion';
import { EsqueletoMapa, EsqueletoPagina } from '@/components/ui/Esqueleto';
import { useToast } from '@/components/ui/Toast';
import { llenadoDeBolsa } from '@/components/tesoro/llenado';
import { api, ErrorApi, MiembroProyecto, ProyectoItem, Sesion } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/lib/queryKeys';
import { tiempoRelativo } from '@/lib/formato';
import { ContextoEquipoUsuario, Derivacion, NodoActividad } from '@/lib/tipos';
import {
  ALTO_NODO,
  ALTO_RAIZ,
  ANCHO_NODO,
  ANCHO_RAIZ,
  aplicarPosicionesGuardadas,
  calcularArbol,
  conLados,
  conPosicion,
  desplazamientoRespectoDelPadre,
  LadosFijados,
  ladosGuardados,
  obtenerDescendientes,
  Orientacion,
  posicionGuardada,
  posicionInsignia,
} from '@/lib/mapaMental';
import { Caja, ladosEnfrentados } from '@/lib/rutasAristas';
import { useSesion, useTienePermiso } from '@/lib/sesion';
import { PERMISOS } from '@/lib/rbac';
import { useTesoro } from '@/lib/tesoro';
import { useColorPrimario } from '@/lib/color';
import { useTemaFondo } from '@/lib/tema';
import { leerCacheSesion, guardarCacheSesion } from '@/lib/cacheSesion';
import { esFondoMapaClaro, FondoMapa, fondoMapaValido } from '@/lib/fondosMapa';
import { DecoracionFondo, estiloFondoMapa, PuntosFondo } from '@/components/nodos/FondoMapa';

const RAIZ = NODO_RAIZ_ID;

interface CacheMapaNodos {
  actividades: NodoActividad[];
  derivaciones: Derivacion[];
  miembros: MiembroProyecto[];
}

/**
 * Reencuadra el mapa cuando cambia su forma (expandir, colapsar, recargar,
 * girar). Antes se lograba remontando ReactFlow entero con `key`, lo que
 * destruia y volvia a crear todos los nodos en cada clic.
 */
function AjustarVista({ clave }: { clave: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => fitView({ ...ENCUADRE, duration: 250 }));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [clave, fitView]);
  return null;
}
const TIPOS_NODO = { raiz: NodoRaiz, tarea: NodoTarea };
/**
 * Ritmo de la entrada (segundos, como en el diseno): cada linea empieza a
 * dibujarse en RETRASO_LINEA, cada tarea brota en RETRASO_TAREA, y la
 * siguiente espera PASO_ENTRADA mas que la anterior.
 */
const RETRASO_LINEA = 0.45;
const RETRASO_TAREA = 0.75;
const PASO_ENTRADA = 0.18;
/**
 * Encuadre automatico. Con pocos nodos (o solo el principal) React Flow
 * acercaba hasta el doble, y el menu del nodo principal quedaba cortado por
 * el borde del mapa; mas alla de 1,25x no se acerca solo.
 */
const ENCUADRE = { padding: 0.25, maxZoom: 1.15, minZoom: 0.35 };
const TIPOS_ARISTA = { mapa: AristaMapa };
const ESTILO_LIENZO: React.CSSProperties = { background: 'transparent' };
const PRO_OPTIONS = { hideAttribution: true };
const CLAVE_ORIENTACION = 'tf_nodos_orientacion';

/**
 * Textos de accesibilidad del mapa en espanol (React Flow los trae en ingles):
 * los leen los lectores de pantalla al recorrer nodos y lineas con el teclado.
 */
const DIRECCIONES: Record<string, string> = { up: 'arriba', down: 'abajo', left: 'la izquierda', right: 'la derecha' };
const TEXTOS_ACCESIBLES = {
  'node.a11yDescription.default':
    'Presiona Enter o Espacio para seleccionar un nodo. En modo edición puedes moverlo con las flechas; Escape cancela.',
  'node.a11yDescription.keyboardDisabled': 'Presiona Enter o Espacio para seleccionar un nodo.',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }: { direction: string; x: number; y: number }) =>
    `Nodo movido hacia ${DIRECCIONES[direction] ?? direction}, a la posición x ${x}, y ${y}.`,
  'edge.a11yDescription.default':
    'Presiona Enter o Espacio para seleccionar una línea. En modo edición puedes elegir por dónde sale y por dónde llega.',
  'controls.ariaLabel': 'Controles del mapa',
  'controls.zoomIn.ariaLabel': 'Acercar',
  'controls.zoomOut.ariaLabel': 'Alejar',
  'controls.fitView.ariaLabel': 'Encuadrar el mapa',
  'controls.interactive.ariaLabel': 'Bloquear o desbloquear el mapa',
  'handle.ariaLabel': 'Punto de conexión',
};

/** Margen que se deja bajo el mapa para aprovechar al máximo la pantalla. */
const MARGEN_BAJO_MAPA = 12;
/** Alto minimo del mapa en pantallas bajas: debajo de esto la pagina se desplaza. */
const ALTO_MINIMO_MAPA = 512;

/**
 * Caja del mapa: se estira hasta el borde inferior de la ventana (menos el
 * margen del marco), mida lo que mida lo de arriba (cabecera, barra de
 * edicion). Se vuelve a medir al cambiar el tamano de la ventana o lo de arriba.
 */
function CajaMapa({
  className,
  style,
  children,
}: {
  className: string;
  style: React.CSSProperties;
  children: React.ReactNode;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number | null>(null);
  useEffect(() => {
    const medir = () => {
      const el = caja.current;
      if (!el) return;
      const arriba = el.getBoundingClientRect().top + window.scrollY;
      // Se resta 1 px por el borde de la tarjeta del mapa, para que la pagina no se desplace.
      setAlto(Math.max(ALTO_MINIMO_MAPA, Math.floor(window.innerHeight - arriba - MARGEN_BAJO_MAPA - 1)));
    };
    medir();
    window.addEventListener('resize', medir);
    // Lo de arriba puede crecer (p. ej. la barra de edicion del mapa): se vuelve a medir.
    const ro = new ResizeObserver(medir);
    if (caja.current?.parentElement) ro.observe(caja.current.parentElement);
    return () => {
      window.removeEventListener('resize', medir);
      ro.disconnect();
    };
  }, []);
  return (
    <div
      ref={caja}
      className={className}
      style={{ height: alto ?? 'max(32rem, calc(100vh - 15rem))', ...style }}
    >
      {children}
    </div>
  );
}

/** US-05 y US-06 — mapa mental de tareas del proyecto y sus derivaciones. */
export default function Pagina() {
  return (
    <Suspense fallback={<EsqueletoPagina />}>
      <Nodos />
    </Suspense>
  );
}

function Nodos() {
  const router = useRouter();
  const { toast } = useToast();
  const sesionActual = useSesion();

  const temaEsClaro = useTemaFondo() === 'claro-nube';
  // Fondo del mapa: preferencia de cada usuario, guardada en su cuenta. Mientras
  // se guarda se muestra ya el elegido; si el servidor lo rechaza, vuelve atras.
  const [fondoElegido, setFondoElegido] = useState<FondoMapa | null>(null);
  const fondo = fondoElegido ?? fondoMapaValido(sesionActual?.fondoMapa, temaEsClaro);
  const esClaro = esFondoMapaClaro(fondo);
  async function cambiarFondo(nuevo: FondoMapa) {
    const anterior = fondo;
    setFondoElegido(nuevo);
    try {
      await api.patch('/auth/yo/preferencias', { fondoMapa: nuevo });
      const cache = leerCacheSesion();
      if (cache?.usuario) guardarCacheSesion({ ...cache, usuario: { ...cache.usuario, fondoMapa: nuevo } });
    } catch (err) {
      setFondoElegido(anterior);
      setAviso(err instanceof ErrorApi ? err.message : 'No se pudo guardar el fondo del mapa.');
    }
  }
  const colorPrimario = useColorPrimario();
  const esTrabajador = sesionActual?.rol === 'TRABAJADOR';
  const esSupervisor = sesionActual?.rol === 'SUPERVISOR';
  const esAdmin = sesionActual?.rol === 'ADMINISTRADOR';
  // "Tarea para alguien" asigna trabajo: lo ofrece solo a quien puede asignar.
  const puedeAsignar = useTienePermiso(PERMISOS.ACTIVIDADES_GESTIONAR);
  // Mientras el menu del nodo principal esta abierto, el resto del mapa se desenfoca.
  const [raizEnfocada, setRaizEnfocada] = useState(false);
  // Editar el mapa lo da el rol (administrador, supervisor) o un permiso extra
  // que el administrador le dio a un trabajador.
  const puedeEditarMapa = useTienePermiso(PERMISOS.NODOS_EDITAR);
  const tienePermisoEliminar = useTienePermiso(PERMISOS.ACTIVIDADES_ELIMINAR);
  const puedeEliminarNodo = tienePermisoEliminar || sesionActual?.rol === 'SUPER_ADMIN';

  const parametros = useSearchParams();
  const proyectoId = parametros.get('proyectoId');
  const nombreProyecto = parametros.get('nombre');
  const tareaParam = parametros.get('tarea');
  const abrirParam = parametros.get('abrir');

  const [actividades, setActividades] = useState<NodoActividad[]>([]);
  const [derivaciones, setDerivaciones] = useState<Derivacion[]>([]);
  const [miembros, setMiembros] = useState<MiembroProyecto[]>([]);
  const miembrosRef = useRef<MiembroProyecto[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargas, setCargas] = useState(0);
  const [encuadreVersion, setEncuadreVersion] = useState(0);
  const primerEncuadreProyectoRef = useRef<string | null>(null);
  const [buscandoProyecto, setBuscandoProyecto] = useState(!proyectoId);

  // Indicador discreto en tiempo real del autoguardado en el editor.
  const [estadoGuardado, setEstadoGuardado] = useState<EstadoGuardadoMapa>('inactivo');
  const timerGuardadoRef = useRef<number | null>(null);
  const reintentoGuardadoRef = useRef<(() => void) | null>(null);
  const notificarGuardado = useCallback(
    (estado: 'guardando' | 'guardado' | 'error', reintentar?: () => void) => {
      if (timerGuardadoRef.current) {
        window.clearTimeout(timerGuardadoRef.current);
        timerGuardadoRef.current = null;
      }
      setEstadoGuardado(estado);
      reintentoGuardadoRef.current = estado === 'error' ? reintentar ?? null : null;
      if (estado === 'guardado') {
        timerGuardadoRef.current = window.setTimeout(() => {
          setEstadoGuardado('inactivo');
        }, 3200);
      }
    },
    [],
  );
  useEffect(() => {
    return () => {
      if (timerGuardadoRef.current) window.clearTimeout(timerGuardadoRef.current);
    };
  }, []);

  // Al abrir el proyecto se despliegan solas las tareas de primer nivel (las
  // subtareas no: cada rama parte colapsada).
  const [expandidoRaiz, setExpandidoRaiz] = useState(true);
  const [expandido, setExpandido] = useState<Set<string>>(new Set());
  const [tareaSeleccionada, setTareaSeleccionada] = useState<string | null>(tareaParam);
  // Las derivaciones se consultan en una ventana emergente: el mapa usa todo el ancho.
  const [verDerivaciones, setVerDerivaciones] = useState(false);

  // Modo edicion: cada burbuja se deja donde se suelta y queda asi para todo
  // el equipo. Mientras se arrastra, `arrastre` lleva su posicion provisional;
  // `historial` y `futuro` permiten Deshacer (Ctrl+Z) y Rehacer (Ctrl+Y / Ctrl+Shift+Z).
  const [editando, setEditando] = useState(false);
  const [nodoSeleccionadoId, setNodoSeleccionadoId] = useState<string | null>(null);
  const [nodoPorEliminar, setNodoPorEliminar] = useState<NodoActividad | null>(null);
  const [eliminandoNodo, setEliminandoNodo] = useState(false);

  // Linea seleccionada en modo edicion: su panel deja elegir sus bordes.
  const [aristaSeleccionada, setAristaSeleccionada] = useState<string | null>(null);
  const guardadoEnVueloRef = useRef<Promise<unknown>>(Promise.resolve());
  const rafArrastreRef = useRef<number | null>(null);
  const arrastrePendienteRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const nodosArrastrePunteroRef = useRef<Set<string>>(new Set());
  const instanciaMapa = useRef<ReactFlowInstance | null>(null);
  const [arrastre, setArrastre] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (rafArrastreRef.current !== null) cancelAnimationFrame(rafArrastreRef.current);
    };
  }, []);

  // Si entra a /nodos sin proyectoId, redirigir automáticamente a la tarea activa o su primer proyecto
  useEffect(() => {
    if (!proyectoId) {
      setBuscandoProyecto(true);
      let vigente = true;
      Promise.all([
        api.get<Sesion | null>('/sesiones/activa').catch(() => null),
        api.get<ProyectoItem[]>('/proyectos/mios').catch(() => [] as ProyectoItem[]),
      ])
        .then(([s, projs]) => {
          if (!vigente) return;
          if (s?.actividad?.proyectoId) {
            const nom = s.actividad.proyecto?.nombre || 'Proyecto';
            router.replace(
              `/nodos?proyectoId=${s.actividad.proyectoId}&nombre=${encodeURIComponent(
                nom,
              )}&tarea=${s.actividad.id}`,
            );
          } else if (projs && projs.length > 0) {
            router.replace(
              `/nodos?proyectoId=${projs[0].id}&nombre=${encodeURIComponent(projs[0].nombre)}`,
            );
          } else {
            setBuscandoProyecto(false);
          }
        })
        .catch(() => {
          if (vigente) setBuscandoProyecto(false);
        });
      return () => {
        vigente = false;
      };
    }
  }, [proyectoId, router]);

  // Sentido del arbol. Se recuerda en el navegador para no tener que elegirlo
  // en cada visita; parte horizontal, que es como estaba antes.
  const [orientacion, setOrientacion] = useState<Orientacion>('horizontal');
  useEffect(() => {
    try {
      const guardada = window.localStorage.getItem(CLAVE_ORIENTACION);
      if (guardada === 'vertical' || guardada === 'horizontal') setOrientacion(guardada);
    } catch {
      /* almacenamiento bloqueado: queda la orientacion por defecto */
    }
  }, []);
  function cambiarOrientacion(valor: Orientacion) {
    setOrientacion(valor);
    setArrastre(null);
    try {
      window.localStorage.setItem(CLAVE_ORIENTACION, valor);
    } catch {
      /* sin persistencia, pero el cambio aplica igual en esta visita */
    }
  }

  const alHacerClicEnNodo: NodeMouseHandler = useCallback(
    (_evento, nodo) => {
      if (nodo.id === RAIZ) {
        if (editando) setNodoSeleccionadoId(null);
        return;
      }
      if (editando) {
        setNodoSeleccionadoId(nodo.id);
        return;
      }
      setTareaSeleccionada(nodo.id);
    },
    [editando],
  );

  const alHacerDobleClicEnNodo: NodeMouseHandler = useCallback((_evento, nodo) => {
    if (nodo.id === RAIZ) return;
    setTareaSeleccionada(nodo.id);
  }, []);

  // Pedido explicito de abrir la tarea de la URL (por ejemplo desde "Ir a la
  // tarea" del aviso de jornada): reabre su popup aunque ya se hubiera cerrado.
  useEffect(() => {
    if (abrirParam && tareaParam) setTareaSeleccionada(tareaParam);
  }, [abrirParam, tareaParam]);

  // La tarea de la URL se enfoca una sola vez: si se repitiera en cada recarga
  // del mapa, el panel saltaria de vuelta a ella cada vez que algo cambia.
  const tareaEnfocada = useRef<string | null>(null);

  const aplicarDatosMapa = useCallback(
    (datosMapa: CacheMapaNodos) => {
      miembrosRef.current = datosMapa.miembros;
      setActividades(datosMapa.actividades);
      setDerivaciones(datosMapa.derivaciones);
      setMiembros(datosMapa.miembros);
      setArrastre(null);
      setCargas((c) => c + 1);
      if (proyectoId && primerEncuadreProyectoRef.current !== proyectoId) {
        primerEncuadreProyectoRef.current = proyectoId;
        setEncuadreVersion((v) => v + 1);
      }
      setAviso(null);

      // Si hay una tarea en el parametro de la URL, seleccionarla y expandir su linaje
      if (tareaParam && tareaEnfocada.current !== tareaParam) {
        tareaEnfocada.current = tareaParam;
        const encontrada = datosMapa.actividades.find((a) => a.id === tareaParam);
        if (encontrada) {
          setTareaSeleccionada(encontrada.id);
          setExpandidoRaiz(true);
          const ancestros = new Set<string>();
          let padreId = encontrada.actividadPadreId;
          while (padreId) {
            ancestros.add(padreId);
            const p = datosMapa.actividades.find((a) => a.id === padreId);
            padreId = p?.actividadPadreId ?? null;
          }
          if (ancestros.size > 0) {
            setExpandido((prev) => new Set([...prev, ...ancestros]));
          }
        }
      }
    },
    [proyectoId, tareaParam],
  );

  const cargar = useCallback(
    async (opciones?: { conMiembros?: boolean }) => {
      if (!proyectoId) return;
      const pedirMiembros = opciones?.conMiembros ?? miembrosRef.current.length === 0;
      const [d, listaMiembros] = await Promise.all([
        api.get<{ actividades: NodoActividad[]; derivaciones: Derivacion[] }>(
          `/nodos?proyectoId=${proyectoId}`,
        ),
        pedirMiembros
          ? api.get<MiembroProyecto[]>(`/proyectos/${proyectoId}/miembros`).catch(() => [] as MiembroProyecto[])
          : Promise.resolve(miembrosRef.current),
      ]);
      const snapshot: CacheMapaNodos = {
        actividades: d.actividades,
        derivaciones: d.derivaciones,
        miembros: listaMiembros,
      };
      queryClient.setQueryData(queryKeys.nodos(proyectoId), snapshot);
      aplicarDatosMapa(snapshot);
    },
    [proyectoId, aplicarDatosMapa],
  );

  const proyectoAnteriorRef = useRef<string | null>(proyectoId);
  const limpiarHistorialRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!proyectoId) return;

    // Solo reinicia el estado del mapa anterior si realmente cambio el proyecto
    // (y SIEMPRE antes de leer la cache o cargar el nuevo proyecto).
    if (proyectoAnteriorRef.current !== proyectoId) {
      proyectoAnteriorRef.current = proyectoId;
      limpiarHistorialRef.current();
      setEditando(false);
      setNodoSeleccionadoId(null);
      setAristaSeleccionada(null);
      setArrastre(null);
      setExpandido(new Set());
      setExpandidoRaiz(true);
      setMedidas({});
      setCargas(0);
      setEncuadreVersion(0);
      setEstadoGuardado('inactivo');
      setEntrada(null);
      miembrosRef.current = [];
      proyectoAnimado.current = null;
      tareaEnfocada.current = null;
      primerEncuadreProyectoRef.current = null;
    }

    const clave = queryKeys.nodos(proyectoId);
    const enCache = queryClient.getQueryData<CacheMapaNodos>(clave);
    const estado = queryClient.getQueryState(clave);
    const actualizadaEn = estado?.dataUpdatedAt ?? 0;
    if (enCache) {
      aplicarDatosMapa(enCache);
      if (!estado?.isInvalidated && actualizadaEn && Date.now() - actualizadaEn < 10_000) return;
    }
    cargar().catch((err) => {
      if (err instanceof ErrorApi && err.estado === 401) router.replace('/login');
      else if (!enCache) setAviso(err instanceof ErrorApi ? err.message : 'No se pudo conectar con el servidor.');
    });
  }, [proyectoId, aplicarDatosMapa, cargar, router]);

  const contextoEquipo = useMemo(() => {
    const mapa: Record<string, ContextoEquipoUsuario> = {};
    for (const m of miembros) {
      mapa[m.id] = { rol: m.rol, rolEnProyecto: m.rolEnProyecto, activas: 0, pendientes: 0, total: 0 };
    }
    for (const a of actividades) {
      const uid = a.responsableId ?? a.responsable?.id;
      if (!uid) continue;
      if (!mapa[uid]) mapa[uid] = { activas: 0, pendientes: 0, total: 0 };
      mapa[uid].total += 1;
      if (a.estado === 'EN_PROGRESO') mapa[uid].activas += 1;
      else if (a.estado === 'PENDIENTE' || a.estado === 'BLOQUEADA' || a.estado === 'INCONCLUSA') {
        mapa[uid].pendientes += 1;
      }
    }
    return mapa;
  }, [miembros, actividades]);

  // Las monedas se marcan en la bolsa flotante (u otra ventana), que no pasa
  // por el panel: sin esto el porcentaje del nodo quedaba desfasado hasta
  // recargar la pagina.
  const { version: versionTesoro } = useTesoro();
  const versionTesoroVista = useRef(versionTesoro);
  useEffect(() => {
    if (versionTesoro === versionTesoroVista.current) return;
    versionTesoroVista.current = versionTesoro;
    cargar({ conMiembros: false }).catch(() => undefined);
  }, [versionTesoro, cargar]);

  const agregarTarea = useCallback(
    async (titulo: string, actividadPadreId?: string) => {
      if (!proyectoId) return;
      try {
        await api.post('/actividades', { proyectoId, titulo, actividadPadreId });
        // Espera a que cualquier guardado de posicion/lados en vuelo termine
        // antes de recargar, evitando pisar cambios recien hechos en edicion.
        await guardadoEnVueloRef.current.catch(() => undefined);
        // Al agregar una hija se despliega su padre, para que la tarea nueva
        // quede visible de inmediato en vez de perderse en una rama cerrada.
        if (actividadPadreId) {
          setExpandido((prev) => new Set(prev).add(actividadPadreId));
        } else {
          setExpandidoRaiz(true);
        }
        await cargar({ conMiembros: false });
      } catch (err) {
        setAviso(err instanceof ErrorApi ? err.message : 'No se pudo crear la tarea.');
      }
    },
    [proyectoId, cargar],
  );

  /**
   * "Tarea para alguien" desde el nodo principal: la crea ya con responsable.
   * Devuelve el motivo si el servidor la rechaza, para mostrarlo ahi mismo.
   */
  const agregarTareaPara = useCallback(
    async (titulo: string, responsableId: string): Promise<string | null> => {
      if (!proyectoId) return 'No hay un proyecto abierto.';
      try {
        await api.post('/actividades', { proyectoId, titulo, responsableId });
        await guardadoEnVueloRef.current.catch(() => undefined);
        setExpandidoRaiz(true);
        await cargar({ conMiembros: false });
        return null;
      } catch (err) {
        return err instanceof ErrorApi ? err.message : 'No se pudo crear la tarea.';
      }
    },
    [proyectoId, cargar],
  );

  function alternarRaiz() {
    setExpandidoRaiz((v) => !v);
  }

  function alternarNodo(id: string) {
    setExpandido((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  // Acomodo automatico y, encima, lo que se movio a mano en esta orientacion.
  const arbol = useMemo(
    () => calcularArbol(actividades, expandidoRaiz, expandido, orientacion),
    [actividades, expandidoRaiz, expandido, orientacion],
  );
  const finales = useMemo(
    () => aplicarPosicionesGuardadas(arbol, actividades, orientacion),
    [arbol, actividades, orientacion],
  );

  /*
   * Entrada al mapa: primero aparece la insignia y despues, una por una, cada
   * tarea de primer nivel con su linea. Ocurre una vez al abrir el proyecto,
   * no cada vez que se despliega algo. `entrada` da el turno de cada tarea.
   */
  const [entrada, setEntrada] = useState<Map<string, number> | null>(null);
  const proyectoAnimado = useRef<string | null>(null);
  useEffect(() => {
    if (!proyectoId || cargas === 0 || proyectoAnimado.current === proyectoId) return;
    proyectoAnimado.current = proyectoId;
    setEntrada(new Map(arbol.raicesProyecto.map((a, i) => [a.id, i])));
  }, [proyectoId, cargas, arbol.raicesProyecto]);
  useEffect(() => {
    if (!entrada) return;
    const id = window.setTimeout(() => setEntrada(null), (RETRASO_TAREA + entrada.size * PASO_ENTRADA + 0.8) * 1000);
    return () => window.clearTimeout(id);
  }, [entrada]);

  const { nodos, aristas } = useMemo(() => {
    const { posicionRaiz, raicesProyecto } = arbol;
    const porId = new Map(actividades.map((a) => [a.id, a]));
    const nodos: Node[] = [];
    const aristas: Edge[] = [];
    /** Segundos que espera una tarea de primer nivel (o su linea) en la entrada. */
    const turnoEntrada = (id: string, base: number) => {
      const turno = entrada?.get(id);
      return turno === undefined ? undefined : base + turno * PASO_ENTRADA;
    };

    if (nombreProyecto) {
      const datosRaiz: DatosNodoRaiz = {
        nombre: nombreProyecto,
        totalTareas: actividades.length,
        completadas: actividades.filter((a) => a.estado === 'COMPLETADA').length,
        entrando: entrada !== null,
        tieneHijos: raicesProyecto.length > 0,
        expandido: expandidoRaiz,
        orientacion,
        editando,
        esMapaClaro: esClaro,
        contextoEquipo,
        onAlternar: alternarRaiz,
        onAgregarHija: (titulo: string) => agregarTarea(titulo),
        onAgregarParaAlguien: puedeAsignar ? agregarTareaPara : undefined,
        onEnfoque: setRaizEnfocada,
      };
      // Siempre por encima de las tareas, para que su menu no quede tapado. No
      // es enfocable como nodo: el foco lo toma el boton de su nombre.
      nodos.push({
        id: RAIZ,
        type: 'raiz',
        position: posicionInsignia(posicionRaiz),
        data: datosRaiz,
        draggable: false,
        focusable: false,
        zIndex: 2000,
      });
    }

    for (const pos of finales.values()) {
      const a = porId.get(pos.id)!;
      const datos: DatosNodoTarea = {
        titulo: a.titulo,
        estado: a.estado,
        color: pos.color,
        llenado: llenadoDeBolsa(a),
        tieneHijos: pos.tieneHijos,
        expandido: expandido.has(a.id),
        orientacion,
        responsableNombre: a.responsable?.nombreCompleto,
        esMiTarea: a.responsableId === sesionActual?.id,
        editando,
        bloquearOrdenHijas: a.bloquearOrdenHijas,
        bloqueadaPorOrden: a.bloqueadaPorOrden,
        prerequisitoTitulo: a.prerequisitoTitulo,
        ordenEnRama: a.ordenEnRama,
        esMapaClaro: esClaro,
        seleccionadoEdicion: editando && nodoSeleccionadoId === a.id,
        retrasoEntrada: turnoEntrada(a.id, RETRASO_TAREA),
        onAlternar: () => alternarNodo(a.id),
        onAgregarHija: (titulo: string) => agregarTarea(titulo, a.id),
      };
      nodos.push({ id: a.id, type: 'tarea', position: { x: pos.x, y: pos.y }, data: datos });

      const padreId = a.actividadPadreId && finales.has(a.actividadPadreId) ? a.actividadPadreId : null;
      if (padreId) {
        aristas.push({
          id: `${padreId}-${a.id}`,
          source: padreId,
          target: a.id,
          type: 'mapa',
          ariaLabel: `Línea hacia «${a.titulo}»`,
          style: { stroke: pos.color, strokeWidth: 2, opacity: 0.55 },
        });
      } else if (pos.profundidad === 1 && nombreProyecto) {
        const retrasoLinea = turnoEntrada(a.id, RETRASO_LINEA);
        aristas.push({
          id: `${RAIZ}-${a.id}`,
          source: RAIZ,
          target: a.id,
          type: 'mapa',
          ariaLabel: `Línea hacia «${a.titulo}»`,
          className: retrasoLinea !== undefined ? 'tf-arista-entra' : undefined,
          style: {
            stroke: pos.color,
            strokeWidth: 2.5,
            opacity: 0.7,
            ...(retrasoLinea !== undefined ? { '--tf-retraso': `${retrasoLinea}s` } : {}),
          } as React.CSSProperties,
        });
      }
    }

    return { nodos, aristas };
  }, [
    actividades, arbol, finales, nombreProyecto, expandidoRaiz, expandido, orientacion,
    agregarTarea, agregarTareaPara, puedeAsignar, sesionActual, editando, entrada, esClaro,
    contextoEquipo, nodoSeleccionadoId,
  ]);

  /** Ramas de cada tarea: al arrastrar un padre lo acompanan sus descendientes. */
  const hijosPorPadre = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const a of actividades) {
      if (!a.actividadPadreId) continue;
      const lista = mapa.get(a.actividadPadreId);
      if (lista) lista.push(a.id);
      else mapa.set(a.actividadPadreId, [a.id]);
    }
    return mapa;
  }, [actividades]);

  const descendientes = useCallback(
    (id: string) => {
      const resultado = new Set<string>();
      const pendientes = [...(hijosPorPadre.get(id) ?? [])];
      while (pendientes.length) {
        const actual = pendientes.pop()!;
        if (resultado.has(actual)) continue;
        resultado.add(actual);
        const hijos = hijosPorPadre.get(actual);
        if (hijos) pendientes.push(...hijos);
      }
      return resultado;
    },
    [hijosPorPadre],
  );

  // La burbuja arrastrada sigue al puntero y su rama visible la acompana.
  const nodosVisibles = useMemo(() => {
    if (!arrastre) return nodos;
    const origen = finales.get(arrastre.id);
    if (!origen) return nodos;
    const dx = arrastre.x - origen.x;
    const dy = arrastre.y - origen.y;
    const rama = descendientes(arrastre.id);
    return nodos.map((n) =>
      n.id === arrastre.id || rama.has(n.id)
        ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }
        : n,
    );
  }, [nodos, arrastre, finales, descendientes]);

  /*
   * Cada linea sale y llega por los bordes enfrentados de sus dos burbujas,
   * segun donde estan en pantalla (tambien mientras se arrastra), y conoce
   * todas las burbujas para rodear las que le queden en medio. De paso se
   * anota que bordes usa cada nodo, para mostrar ahi su manilla.
   */
  const enArrastre = arrastre !== null;
  const { aristasVisibles, anclasPorNodo } = useMemo(() => {
    const cajas: Caja[] = nodosVisibles.map((n) => ({
      id: n.id,
      x: n.position.x,
      y: n.position.y,
      ancho: n.id === RAIZ ? ANCHO_RAIZ : ANCHO_NODO,
      alto: n.id === RAIZ ? ALTO_RAIZ : ALTO_NODO,
    }));
    const porId = new Map(cajas.map((c) => [c.id, c]));
    const actividadPorId = new Map(actividades.map((a) => [a.id, a]));
    const datos: DatosAristaMapa = { cajas, enArrastre };
    const anclasPorNodo = new Map<string, Ancla[]>();
    const anotar = (id: string, ancla: Ancla) => {
      const lista = anclasPorNodo.get(id) ?? [];
      const clave = idManilla(ancla.tipo, ancla.lado, ancla.fraccion);
      if (!lista.some((a) => idManilla(a.tipo, a.lado, a.fraccion) === clave)) lista.push(ancla);
      anclasPorNodo.set(id, lista);
    };

    const aristasVisibles = aristas.map((arista) => {
      const origen = porId.get(arista.source);
      const destino = porId.get(arista.target);
      if (!origen || !destino) return arista;
      // Lo que alguien fijo a mano manda; el extremo que no, lo elige el mapa.
      const automaticos = ladosEnfrentados(origen, destino, orientacion);
      const fijados = ladosGuardados(actividadPorId.get(arista.target), orientacion);
      const salida = (fijados.salida as Position | undefined) ?? automaticos.salida;
      const entrada = (fijados.entrada as Position | undefined) ?? automaticos.entrada;
      // Un extremo fijado puede ir en cualquier punto de su borde; si no, al centro.
      const fraccionSalida = fijados.salida ? fijados.salidaPos ?? 0.5 : 0.5;
      const fraccionEntrada = fijados.entrada ? fijados.entradaPos ?? 0.5 : 0.5;
      anotar(arista.source, { tipo: 'salida', lado: salida, fraccion: fraccionSalida });
      anotar(arista.target, { tipo: 'entrada', lado: entrada, fraccion: fraccionEntrada });
      const seleccionada = arista.id === aristaSeleccionada;
      return {
        ...arista,
        sourceHandle: idManilla('salida', salida, fraccionSalida),
        targetHandle: idManilla('entrada', entrada, fraccionEntrada),
        data: { ...datos, fraccionSalida, fraccionEntrada },
        selected: seleccionada,
        style: seleccionada
          ? { ...arista.style, stroke: '#fbbf24', strokeWidth: 4, opacity: 1 }
          : arista.style,
      };
    });
    return { aristasVisibles, anclasPorNodo };
  }, [aristas, nodosVisibles, orientacion, actividades, aristaSeleccionada, enArrastre]);

  /**
   * Persiste los bordes fijados de la linea que llega a `destinoId` con indicador
   * de autoguardado en tiempo real.
   */
  const persistirLados = useCallback(
    (destinoId: string, orientacionObjetivo: Orientacion, lados: LadosFijados | null) => {
      const limpios = lados && (lados.salida || lados.entrada) ? lados : null;
      const anterior = actividades.find((a) => a.id === destinoId)?.ladosLinea ?? null;
      const conLadosLinea = (ladosLinea: NodoActividad['ladosLinea']) =>
        setActividades((prev) => prev.map((a) => (a.id === destinoId ? { ...a, ladosLinea } : a)));
      const actual = actividades.find((a) => a.id === destinoId);
      if (actual) conLadosLinea(conLados(actual, orientacionObjetivo, limpios));
      notificarGuardado('guardando');
      const peticion = guardadoEnVueloRef.current
        .catch(() => undefined)
        .then(() =>
          api.patch('/actividades/lados', {
            orientacion: orientacionObjetivo,
            cambios: [{ id: destinoId, lados: limpios }],
          }),
        )
        .then(() => {
          if (proyectoId) void queryClient.invalidateQueries({ queryKey: queryKeys.nodos(proyectoId) });
          notificarGuardado('guardado');
        })
        .catch((err) => {
          conLadosLinea(anterior);
          notificarGuardado('error', () => {
            persistirLados(destinoId, orientacionObjetivo, limpios).catch(() => undefined);
          });
          setAviso(err instanceof ErrorApi ? err.message : 'No se pudo guardar el borde de la línea.');
          cargar({ conMiembros: false }).catch(() => undefined);
          throw err;
        });
      guardadoEnVueloRef.current = peticion;
      return peticion;
    },
    [actividades, proyectoId, cargar, notificarGuardado],
  );

  /**
   * Aplica un movimiento al instante y lo guarda para todo el equipo. Si el
   * servidor lo rechaza, se recarga el mapa tal como quedo guardado.
   */
  const aplicarCambios = useCallback(
    (cambio: CambioPosiciones) => {
      const porId = new Map(cambio.cambios.map((c) => [c.id, c.posicion]));
      setActividades((prev) =>
        prev.map((a) =>
          porId.has(a.id)
            ? { ...a, posicionNodo: conPosicion(a, cambio.orientacion, porId.get(a.id)!) }
            : a,
        ),
      );
      notificarGuardado('guardando');
      const peticion = guardadoEnVueloRef.current
        .catch(() => undefined)
        .then(() => api.patch('/actividades/posiciones', cambio))
        .then(() => {
          if (proyectoId) void queryClient.invalidateQueries({ queryKey: queryKeys.nodos(proyectoId) });
          notificarGuardado('guardado');
        })
        .catch((err) => {
          notificarGuardado('error', () => {
            aplicarCambios(cambio).catch(() => undefined);
          });
          setAviso(err instanceof ErrorApi ? err.message : 'No se pudo guardar la posición.');
          cargar({ conMiembros: false }).catch(() => undefined);
          throw err;
        });
      guardadoEnVueloRef.current = peticion;
      return peticion;
    },
    [proyectoId, cargar, notificarGuardado],
  );

  const ejecutarEntrada = useCallback(
    (entradaHist: EntradaHistorial, direccion: 'deshacer' | 'rehacer') => {
      if (entradaHist.tipo === 'posiciones') {
        const cambio = direccion === 'deshacer' ? entradaHist.antes : entradaHist.despues;
        return aplicarCambios(cambio);
      }
      const lados = direccion === 'deshacer' ? entradaHist.antes : entradaHist.despues;
      return persistirLados(entradaHist.destinoId, entradaHist.orientacion, lados);
    },
    [aplicarCambios, persistirLados],
  );

  const {
    historial,
    futuro,
    registrar: registrarHistorial,
    revertirRegistro,
    deshacer,
    rehacer,
    deshacerRef,
    podarNodos,
    limpiarHistorial,
  } = useHistorialMapa(ejecutarEntrada);

  const guardarLados = useCallback(
    (destinoId: string, lados: LadosFijados | null) => {
      const actuales = ladosGuardados(actividades.find((a) => a.id === destinoId), orientacion);
      const antes: LadosFijados | null = actuales.salida || actuales.entrada ? actuales : null;
      const despues = lados && (lados.salida || lados.entrada) ? lados : null;
      const entradaHist: EntradaHistorial = {
        tipo: 'lados',
        orientacion,
        destinoId,
        antes,
        despues,
      };
      registrarHistorial(entradaHist);
      persistirLados(destinoId, orientacion, despues).catch(() => revertirRegistro(entradaHist));
    },
    [actividades, orientacion, persistirLados, registrarHistorial, revertirRegistro],
  );

  const {
    recibiendoExtremo,
    alIniciarReconexion,
    alTerminarReconexion,
    alReconectar,
    esConexionValida,
  } = useReconexionAristas({
    actividades,
    orientacion,
    nodosVisibles,
    instanciaMapa,
    guardarLados,
    setAviso,
  });

  /** La seleccion de lineas (clic o teclado) vive aqui: el mapa no guarda la suya. */
  const alCambiarAristas: OnEdgesChange = useCallback((cambios) => {
    for (const c of cambios) {
      if (c.type !== 'select') continue;
      setAristaSeleccionada((prev) => (c.selected ? c.id : prev === c.id ? null : prev));
    }
  }, []);

  // Fuera del modo edicion, o al girar el arbol, no queda ninguna linea ni nodo elegido.
  useEffect(() => {
    if (!editando) {
      setAristaSeleccionada(null);
      setNodoSeleccionadoId(null);
    }
  }, [editando]);
  useEffect(() => setAristaSeleccionada(null), [orientacion]);

  const lineaSeleccionada = editando ? aristasVisibles.find((a) => a.id === aristaSeleccionada) : undefined;
  const ladosLineaSeleccionada = lineaSeleccionada
    ? ladosGuardados(actividades.find((a) => a.id === lineaSeleccionada.target), orientacion)
    : {};

  /** Mueve nodos dejando anotado como deshacer y rehacer. */
  const mover = useCallback(
    (cambios: CambioPosiciones['cambios']): Promise<boolean> => {
      const porId = new Map(actividades.map((a) => [a.id, a]));
      const antes: CambioPosiciones = {
        orientacion,
        cambios: cambios.map((c) => ({
          id: c.id,
          posicion: porId.has(c.id) ? posicionGuardada(porId.get(c.id)!, orientacion) : null,
        })),
      };
      const despues: CambioPosiciones = { orientacion, cambios };
      const entradaHist: EntradaHistorial = { tipo: 'posiciones', antes, despues };
      registrarHistorial(entradaHist);
      return aplicarCambios(despues)
        .then(() => true)
        .catch(() => {
          revertirRegistro(entradaHist);
          return false;
        });
    },
    [actividades, orientacion, aplicarCambios, registrarHistorial, revertirRegistro],
  );

  /** Devuelve todos los nodos de esta orientacion al acomodo automatico. */
  const hayMovidos = actividades.some((a) => posicionGuardada(a, orientacion));
  const restablecer = useCallback(() => {
    const movidos = actividades.filter((a) => posicionGuardada(a, orientacion));
    if (!movidos.length) return;
    mover(movidos.map((a) => ({ id: a.id, posicion: null }))).then((ok) => {
      if (!ok) return;
      toast({
        tipo: 'info',
        titulo: 'Posiciones restablecidas',
        descripcion: 'Todos los nodos volvieron al acomodo automático.',
        duracionMs: 7000,
        accion: {
          etiqueta: 'Deshacer',
          alHacer: () => deshacerRef.current(),
        },
      });
    });
  }, [actividades, orientacion, mover, toast, deshacerRef]);

  const confirmarEliminarSeleccionado = useCallback(async () => {
    if (!nodoPorEliminar || !puedeEliminarNodo) return;
    setEliminandoNodo(true);
    try {
      await api.delete(`/actividades/${nodoPorEliminar.id}`);
      const eliminado = nodoPorEliminar;
      const borrados = obtenerDescendientes(eliminado.id, actividades);
      borrados.add(eliminado.id);
      podarNodos(borrados);
      setNodoPorEliminar(null);
      setNodoSeleccionadoId(null);
      toast({
        tipo: 'info',
        titulo: 'Nodo eliminado',
        descripcion: `Se eliminó «${eliminado.titulo}» y sus subtareas.`,
      });
      await cargar({ conMiembros: false });
    } catch (err) {
      setAviso(err instanceof ErrorApi ? err.message : 'No se pudo eliminar el nodo.');
      setNodoPorEliminar(null);
    } finally {
      setEliminandoNodo(false);
    }
  }, [nodoPorEliminar, puedeEliminarNodo, actividades, podarNodos, toast, cargar]);

  const alternarEdicion = useCallback(() => {
    setEditando((v) => !v);
    setArrastre(null);
  }, []);

  const encuadrarMapa = useCallback(() => {
    instanciaMapa.current?.fitView({ ...ENCUADRE, duration: 250 });
  }, []);

  useAtajosMapa({
    editando,
    deshacer,
    rehacer,
    puedeEditarMapa,
    puedeEliminarNodo,
    nodoSeleccionadoId,
    actividades,
    bloqueadoPorModal: Boolean(tareaSeleccionada || verDerivaciones || nodoPorEliminar),
    raizEnfocada,
    alAlternarEdicion: alternarEdicion,
    alEncuadrar: encuadrarMapa,
    alPedirEliminar: setNodoPorEliminar,
  });

  limpiarHistorialRef.current = limpiarHistorial;

  /*
   * Medidas de cada burbuja segun React Flow. Como los nodos se rearman en cada
   * cambio, sin devolverle sus medidas React Flow los oculta hasta volver a
   * medirlos, y el encuadre puede dejar fuera a los que aun no se midieron.
   */
  const [medidas, setMedidas] = useState<Record<string, { width: number; height: number }>>({});
  const alCambiarNodos: OnNodesChange = useCallback(
    (cambios) => {
      setMedidas((prev) => {
        let siguiente = prev;
        for (const c of cambios) {
          if (c.type !== 'dimensions' || !c.dimensions) continue;
          const actual = prev[c.id];
          if (actual?.width === c.dimensions.width && actual?.height === c.dimensions.height) continue;
          if (siguiente === prev) siguiente = { ...prev };
          siguiente[c.id] = c.dimensions;
        }
        return siguiente;
      });
      if (!editando) return;
      const movimientos: CambioPosiciones['cambios'] = [];
      for (const c of cambios) {
        if (c.type !== 'position' || c.id === RAIZ) continue;
        if (c.dragging) {
          nodosArrastrePunteroRef.current.add(c.id);
          continue;
        }
        // Los arrastres con puntero se guardan en `alSoltar` (`onNodeDragStop`),
        // no aqui, evitando duplicar peticiones y entradas de Deshacer.
        if (nodosArrastrePunteroRef.current.has(c.id)) {
          nodosArrastrePunteroRef.current.delete(c.id);
          continue;
        }
        if (!c.position) continue;
        const a = actividades.find((x) => x.id === c.id);
        const origen = finales.get(c.id);
        if (!a || !origen) continue;
        if (Math.abs(c.position.x - origen.x) < 1 && Math.abs(c.position.y - origen.y) < 1) continue;
        movimientos.push({
          id: a.id,
          posicion: desplazamientoRespectoDelPadre(a, c.position, finales, arbol.posicionRaiz),
        });
      }
      if (movimientos.length > 0) void mover(movimientos);
    },
    [editando, actividades, finales, arbol.posicionRaiz, mover],
  );
  const nodosFlow = useMemo<Node[]>(
    () =>
      nodosVisibles.map((n) => {
        const conLados = {
          ...n,
          data: { ...n.data, anclas: anclasPorNodo.get(n.id), recibiendoExtremo },
        };
        return medidas[n.id] ? { ...conLados, measured: medidas[n.id] } : conLados;
      }),
    [nodosVisibles, anclasPorNodo, medidas, recibiendoExtremo],
  );

  const alArrastrar: OnNodeDrag = useCallback((_evento, nodo) => {
    nodosArrastrePunteroRef.current.add(nodo.id);
    arrastrePendienteRef.current = { id: nodo.id, x: nodo.position.x, y: nodo.position.y };
    if (rafArrastreRef.current !== null) return;
    rafArrastreRef.current = requestAnimationFrame(() => {
      rafArrastreRef.current = null;
      if (arrastrePendienteRef.current) setArrastre(arrastrePendienteRef.current);
    });
  }, []);

  /** Al soltar una burbuja queda exactamente donde se dejo. */
  const alSoltar: OnNodeDrag = useCallback(
    (_evento, nodo) => {
      if (rafArrastreRef.current !== null) {
        cancelAnimationFrame(rafArrastreRef.current);
        rafArrastreRef.current = null;
      }
      arrastrePendienteRef.current = null;
      setArrastre(null);
      queueMicrotask(() => nodosArrastrePunteroRef.current.delete(nodo.id));
      const a = actividades.find((x) => x.id === nodo.id);
      const origen = finales.get(nodo.id);
      if (!a || !origen) return;
      if (Math.abs(nodo.position.x - origen.x) < 1 && Math.abs(nodo.position.y - origen.y) < 1) return;
      mover([{ id: a.id, posicion: desplazamientoRespectoDelPadre(a, nodo.position, finales, arbol.posicionRaiz) }]);
    },
    [actividades, finales, arbol, mover],
  );

  const alIniciarMapa = useCallback((instancia: ReactFlowInstance) => {
    instanciaMapa.current = instancia;
  }, []);

  const alClicEnLienzo = useCallback(() => {
    setNodoSeleccionadoId(null);
    setAristaSeleccionada(null);
  }, []);

  const volverAtras = useCallback(() => {
    if (window.history.length > 1) router.back();
    else router.push('/panel');
  }, [router]);

  const abrirDerivaciones = useCallback(() => setVerDerivaciones(true), []);
  const reintentarGuardado = useCallback(() => reintentoGuardadoRef.current?.(), []);


  if (!proyectoId) {
    if (buscandoProyecto) {
      return (
        <Marco activo="/nodos" titulo="Mapa de nodos" subtitulo="Localizando tu tarea en curso...">
          <div className="grid place-items-center rounded-2xl border border-[var(--tf-borde)] bg-[var(--tf-superficie-solida)] p-16 text-center backdrop-blur">
            <div className="flex flex-col items-center gap-3">
              <span className="relative flex h-5 w-5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-5 w-5 rounded-full bg-emerald-500" />
              </span>
              <p className="text-sm font-semibold text-[var(--tf-texto)]">Abriendo tu tarea activa...</p>
              <p className="text-xs text-[var(--tf-texto-tenue)]">Te estamos llevando directo al cronómetro de tu proyecto.</p>
            </div>
          </div>
        </Marco>
      );
    }

    return (
      <Marco activo="/nodos" titulo="Mapa de nodos" subtitulo="Flujo de tareas y derivaciones">
        <div className="grid place-items-center rounded-2xl border border-dashed border-[var(--tf-borde-fuerte)] p-16 text-center">
          <p className="mb-4 max-w-sm text-sm text-[var(--tf-texto-tenue)]">
            No tienes proyectos o tareas asignadas por el momento. Entra a Proyectos para explorar o crear un nuevo proyecto.
          </p>
          <Link
            href="/panel"
            style={{ backgroundColor: colorPrimario, color: 'var(--tf-texto-primario)' }}
            className="rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition hover:brightness-110"
          >
            Ir a Proyectos
          </Link>
        </div>
      </Marco>
    );
  }

  return (
    <Marco
      activo="/nodos"
      titulo="Mapa de nodos"
      subtitulo={`Tareas de "${nombreProyecto}"`}
      controlesEnSidebar
      compacto
      acciones={
        <div className="flex items-center gap-2">
          {esTrabajador ? (
            <span className="whitespace-nowrap rounded-full border border-sky-500/30 bg-sky-500/12 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-azul)]">
              Vista Colaborativa
            </span>
          ) : esSupervisor ? (
            <span className="whitespace-nowrap rounded-full border border-purple-500/30 bg-purple-500/12 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-violeta)]">
              Vista Supervisor
            </span>
          ) : (
            <span className="whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-ambar)]">
              Vista Administrador
            </span>
          )}
        </div>
      }
    >
      {aviso && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-[var(--tf-acento-rojo)]"
        >
          <span>{aviso}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAviso(null);
                cargar().catch((err) =>
                  setAviso(err instanceof ErrorApi ? err.message : 'No se pudo conectar con el servidor.'),
                );
              }}
              className="rounded-lg border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold hover:bg-rose-500/25"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => setAviso(null)}
              aria-label="Descartar aviso"
              className="text-xs font-bold opacity-70 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <BarraControlesMapa
          nombreProyecto={nombreProyecto}
          rolVista={esTrabajador ? 'trabajador' : esSupervisor ? 'supervisor' : 'admin'}
          estadoGuardado={estadoGuardado}
          onReintentarGuardado={estadoGuardado === 'error' && reintentoGuardadoRef.current ? reintentarGuardado : null}
          derivacionesCount={derivaciones.length}
          fondo={fondo}
          orientacion={orientacion}
          editando={editando}
          puedeEditarMapa={puedeEditarMapa}
          puedeDeshacer={historial.length > 0}
          puedeRehacer={futuro.length > 0}
          hayMovidos={hayMovidos}
          onVolver={volverAtras}
          onVerDerivaciones={abrirDerivaciones}
          onCambiarFondo={cambiarFondo}
          onEncuadrar={encuadrarMapa}
          onAlternarEdicion={alternarEdicion}
          onDeshacer={deshacer}
          onRehacer={rehacer}
          onRestablecer={restablecer}
          onCambiarOrientacion={cambiarOrientacion}
        />

        {editando && nodoSeleccionadoId && (() => {
          const sel = actividades.find((a) => a.id === nodoSeleccionadoId);
          if (!sel) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs">
              <span className="min-w-0 truncate text-[var(--tf-texto)]">
                Nodo seleccionado: <strong className="text-[var(--tf-acento-ambar)]">«{sel.titulo}»</strong>
                <span className="ml-2 hidden text-[11px] text-[var(--tf-texto-tenue)] sm:inline">
                  Doble clic para abrir detalle
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTareaSeleccionada(sel.id)}
                  className="rounded-lg border border-[var(--tf-borde-fuerte)] bg-[var(--tf-superficie-solida)] px-2.5 py-1 text-[11px] font-medium text-[var(--tf-texto)] transition hover:bg-[var(--tf-hover)]"
                >
                  Abrir detalle
                </button>
                {puedeEliminarNodo && (
                  <button
                    type="button"
                    onClick={() => setNodoPorEliminar(sel)}
                    title="Eliminar nodo seleccionado (Supr)"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-[var(--tf-acento-rojo)] transition hover:bg-rose-500/25"
                  >
                    <Trash2 size={12} aria-hidden />
                    Eliminar (Supr)
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {cargas === 0 && !aviso ? (
          <EsqueletoMapa />
        ) : (
        <section className="overflow-hidden rounded-2xl border border-[var(--tf-borde)] bg-[var(--tf-superficie-solida)]">
          {lineaSeleccionada && (
            <PanelEdicionArista
              destinoId={lineaSeleccionada.target}
              tituloDestino={actividades.find((a) => a.id === lineaSeleccionada.target)?.titulo}
              lados={ladosLineaSeleccionada}
              onGuardarLados={guardarLados}
            />
          )}
        <CajaMapa
          className={`tf-mapa relative ${esClaro ? 'tf-mapa-claro' : ''} ${raizEnfocada ? 'raiz-enfocada' : ''}`}
          style={estiloFondoMapa(fondo)}
        >
          <DecoracionFondo fondo={fondo} />
          <ReactFlow
            style={ESTILO_LIENZO}
            nodes={nodosFlow}
            edges={aristasVisibles}
            onNodesChange={alCambiarNodos}
            onEdgesChange={alCambiarAristas}
            edgesReconnectable={editando && puedeEditarMapa}
            // En cada borde hay una manilla de entrada y otra de salida, una
            // encima de la otra: en modo flexible vale soltar en cualquiera de
            // las dos (de ella solo se usa el borde).
            connectionMode={ConnectionMode.Loose}
            onReconnect={alReconectar}
            onInit={alIniciarMapa}
            onReconnectStart={alIniciarReconexion}
            onReconnectEnd={alTerminarReconexion}
            // Mientras se arrastra el extremo de una linea, solo valen sus mismos nodos,
            // rechazando autoconexiones y dependencias circulares.
            isValidConnection={esConexionValida}
            nodeTypes={TIPOS_NODO}
            edgeTypes={TIPOS_ARISTA}
            onNodeClick={alHacerClicEnNodo}
            onNodeDoubleClick={alHacerDobleClicEnNodo}
            onPaneClick={alClicEnLienzo}
            nodesDraggable={editando}
            onNodeDrag={alArrastrar}
            onNodeDragStop={alSoltar}
            fitView
            fitViewOptions={ENCUADRE}
            proOptions={PRO_OPTIONS}
            ariaLabelConfig={TEXTOS_ACCESIBLES}
            colorMode={esClaro ? 'light' : 'dark'}
          >
            <AjustarVista
              clave={`${proyectoId}-${orientacion}-${encuadreVersion}-${expandidoRaiz}-${[...expandido].sort().join(',')}`}
            />
            <PuntosFondo fondo={fondo} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </CajaMapa>
        </section>
        )}
      </div>

      {/* Detalle de la tarea elegida, en una ventana emergente sobre el mapa. */}
      {tareaSeleccionada && (
        <PanelTarea
          key={tareaSeleccionada}
          actividadId={tareaSeleccionada}
          actividadesProyecto={actividades}
          contextoEquipo={contextoEquipo}
          onEstadoGuardado={notificarGuardado}
          onCerrar={() => setTareaSeleccionada(null)}
          onCambio={() => cargar({ conMiembros: false })}
          onReparentado={(nuevoPadreId) => {
            if (nuevoPadreId) {
              setExpandido((prev) => new Set(prev).add(nuevoPadreId));
            } else {
              setExpandidoRaiz(true);
            }
          }}
        />
      )}

      <ModalConfirmacion
        abierto={nodoPorEliminar !== null}
        titulo="Eliminar nodo y subtareas"
        descripcion={
          nodoPorEliminar
            ? `¿Seguro que deseas eliminar «${nodoPorEliminar.titulo}»?`
            : ''
        }
        detalles={[
          'Se eliminará este nodo junto con todas sus subtareas dependientes.',
          'Cualquier cronómetro activo en estas tareas se cerrará.',
          'Esta acción no se puede deshacer.',
        ]}
        etiquetaConfirmar="Sí, eliminar nodo"
        ocupado={eliminandoNodo}
        onConfirmar={confirmarEliminarSeleccionado}
        onCancelar={() => setNodoPorEliminar(null)}
      />

      {verDerivaciones && (
        <Modal titulo="Derivaciones" onCerrar={() => setVerDerivaciones(false)}>
          <p className="mb-4 text-xs text-[var(--tf-texto-tenue)]">Traspasos de responsable, con su motivo y su fecha.</p>
          {derivaciones.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--tf-borde-fuerte)] p-6 text-center text-xs text-[var(--tf-texto-suave)]">
              Sin derivaciones registradas.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {derivaciones.map((d) => (
                <div key={d.id} className="rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-superficie-2)] p-3">
                  <p className="text-sm font-semibold leading-snug text-[var(--tf-texto)]">{d.actividad.titulo}</p>
                  <p className="mt-1 text-xs text-[var(--tf-texto-tenue)]">
                    {d.deUsuario.nombreCompleto} → {d.aUsuario.nombreCompleto}
                  </p>
                  <p className="mt-1.5 rounded-lg bg-[var(--tf-hover)] px-2 py-1 text-[11px] text-[var(--tf-texto)]">{d.motivo}</p>
                  <p
                    title={new Date(d.ocurridoEn).toLocaleString('es-CL')}
                    className="mt-1 text-[10px] text-[var(--tf-texto-suave)]"
                  >
                    {tiempoRelativo(d.ocurridoEn)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </Marco>
  );
}
