import type { Page, Route } from '@playwright/test';

export interface RastreoApi {
  llamadasPostActividad: Array<Record<string, unknown>>;
  llamadasPatchPosiciones: Array<Record<string, unknown>>;
  llamadasPatchLados: Array<Record<string, unknown>>;
  llamadasGetEvidencias: string[];
  erroresConsola: string[];
  erroresPagina: string[];
  respuestas5xx: string[];
}

interface ActividadMock {
  id: string;
  proyectoId: string;
  actividadPadreId: string | null;
  titulo: string;
  descripcion: string | null;
  estado: 'PENDIENTE' | 'EN_PROGRESO' | 'PAUSADA' | 'COMPLETADA';
  prioridad: string;
  minutosEstimados: number | null;
  posicionNodo: Record<string, { x: number; y: number }> | null;
  ladosLinea: Record<string, unknown> | null;
  orden: number;
  bloquearOrdenHijas: boolean;
  responsableId: string;
  responsable: { id: string; nombreCompleto: string };
  subtareas: Array<{ id: string; titulo: string; completada: boolean }>;
  evidencias: Array<{
    id: string;
    nombreArchivo: string;
    tipoMime: string;
    tamanoBytes: number;
    subidaEn: string;
    subidaPor: { nombreCompleto: string };
    puedeEliminar: boolean;
  }>;
  creadoEn: string;
}

/**
 * Configura captura de errores en la pagina y, salvo que `E2E_REAL=si`,
 * intercepta `/api/**` con estado mutable en memoria por prueba.
 */
export async function instalarEntornoPrueba(page: Page): Promise<RastreoApi> {
  const rastreo: RastreoApi = {
    llamadasPostActividad: [],
    llamadasPatchPosiciones: [],
    llamadasPatchLados: [],
    llamadasGetEvidencias: [],
    erroresConsola: [],
    erroresPagina: [],
    respuestas5xx: [],
  };

  page.on('pageerror', (err) => {
    rastreo.erroresPagina.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      rastreo.erroresConsola.push(msg.text());
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      rastreo.respuestas5xx.push(`${res.status()} ${res.url()}`);
    }
  });

  if (process.env.E2E_REAL === 'si') {
    return rastreo;
  }

  const usuario = {
    id: 'u-admin-1',
    email: 'admin@timeflow.test',
    nombreCompleto: 'Admin Prueba',
    rol: 'ADMINISTRADOR',
    permisos: [
      'jornada:registrar',
      'sesion:cronometrar',
      'actividades:ver_propias',
      'actividades:ver_todas',
      'actividades:gestionar',
      'actividades:eliminar',
      'calendario:ver_propio',
      'calendario:ver_equipo',
      'reportes:ver_equipo',
      'historial:ver',
      'dashboard:ver_resumen',
      'nodos:ver_mapa',
      'nodos:editar',
      'usuarios:ver',
      'usuarios:gestionar',
      'chat:usar',
      'configuracion:gestionar',
    ],
    organizacionId: 'org-1',
    organizacionNombre: 'Empresa Demo',
    organizacionSlug: 'empresa-demo',
    organizacionColor: '#38bdf8',
    organizacionTema: null,
    fondoMapa: null,
    zonaHoraria: 'America/Santiago',
    fotoPerfil: null,
    politicasPendientes: false,
    versionPoliticas: '2026-01',
  };

  const actividades: ActividadMock[] = [
    {
      id: 'act-1',
      proyectoId: 'p-1',
      actividadPadreId: null,
      titulo: 'Tarea inicial',
      descripcion: 'Preparar arquitectura base del mapa',
      estado: 'PENDIENTE',
      prioridad: 'MEDIA',
      minutosEstimados: 60,
      posicionNodo: null,
      ladosLinea: null,
      orden: 0,
      bloquearOrdenHijas: false,
      responsableId: usuario.id,
      responsable: { id: usuario.id, nombreCompleto: usuario.nombreCompleto },
      subtareas: [
        { id: 'sub-1', titulo: 'Revisar requisitos', completada: true },
        { id: 'sub-2', titulo: 'Validar nodos', completada: false },
      ],
      evidencias: [
        {
          id: 'ev-1',
          nombreArchivo: 'captura-inicial.png',
          tipoMime: 'image/png',
          tamanoBytes: 24576,
          subidaEn: '2026-11-30T12:00:00.000Z',
          subidaPor: { nombreCompleto: usuario.nombreCompleto },
          puedeEliminar: true,
        },
      ],
      creadoEn: '2026-11-30T10:00:00.000Z',
    },
  ];

  let contadorNuevas = 1;

  const responderJson = (route: Route, datos: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(datos),
    });

  await page.route('**/socket.io/**', (route) => route.abort());
  await page.route('**/version.json', (route) => responderJson(route, { version: 'e2e' }));

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const ruta = url.pathname.replace(/^\/api/, '');
    const metodo = req.method();

    if (ruta === '/auth/yo' && metodo === 'GET') {
      return responderJson(route, usuario);
    }
    if (ruta === '/jornadas/actual' && metodo === 'GET') {
      return responderJson(route, null);
    }
    if (ruta === '/sesiones/activa' && metodo === 'GET') {
      return responderJson(route, null);
    }
    if (ruta === '/notificaciones' && metodo === 'GET') {
      return responderJson(route, { items: [], noLeidas: 0 });
    }
    if (ruta === '/chat/no-leidos' && metodo === 'GET') {
      return responderJson(route, { total: 0 });
    }
    if (ruta === '/proyectos/mios' && metodo === 'GET') {
      return responderJson(route, [
        {
          id: 'p-1',
          nombre: 'Proyecto Alfa',
          descripcion: 'Proyecto de validacion E2E',
          estado: 'ACTIVO',
          creadoEn: '2026-11-01T10:00:00.000Z',
          totalTareas: actividades.length,
          tareasCompletadas: actividades.filter((a) => a.estado === 'COMPLETADA').length,
        },
      ]);
    }
    if (ruta === '/nodos' && metodo === 'GET') {
      return responderJson(route, { actividades, derivaciones: [] });
    }
    if (/^\/proyectos\/[^/]+\/miembros$/.test(ruta) && metodo === 'GET') {
      return responderJson(route, [
        {
          id: usuario.id,
          nombre: usuario.nombreCompleto,
          rol: usuario.rol,
          activo: true,
          rolEnProyecto: 'LIDER',
          agregadoEn: '2026-11-01T10:00:00.000Z',
        },
      ]);
    }
    if (ruta === '/usuarios/trabajadores' && metodo === 'GET') {
      return responderJson(route, [{ id: usuario.id, nombre: usuario.nombreCompleto }]);
    }
    if (ruta === '/actividades' && metodo === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      rastreo.llamadasPostActividad.push(body);
      contadorNuevas += 1;
      const nueva: ActividadMock = {
        id: `act-${contadorNuevas}`,
        proyectoId: String(body.proyectoId ?? 'p-1'),
        actividadPadreId: body.actividadPadreId ? String(body.actividadPadreId) : null,
        titulo: String(body.titulo ?? 'Nueva tarea'),
        descripcion: null,
        estado: 'PENDIENTE',
        prioridad: 'MEDIA',
        minutosEstimados: null,
        posicionNodo: null,
        ladosLinea: null,
        orden: actividades.length,
        bloquearOrdenHijas: false,
        responsableId: String(body.responsableId ?? usuario.id),
        responsable: { id: usuario.id, nombreCompleto: usuario.nombreCompleto },
        subtareas: [],
        evidencias: [],
        creadoEn: new Date().toISOString(),
      };
      actividades.push(nueva);
      return responderJson(route, nueva, 201);
    }
    if (ruta === '/actividades/posiciones' && metodo === 'PATCH') {
      const body = (req.postDataJSON() ?? {}) as {
        orientacion: string;
        cambios: Array<{ id: string; posicion: { x: number; y: number } | null }>;
      };
      rastreo.llamadasPatchPosiciones.push(body as unknown as Record<string, unknown>);
      for (const c of body.cambios ?? []) {
        const act = actividades.find((a) => a.id === c.id);
        if (!act) continue;
        const actual = act.posicionNodo ?? {};
        if (c.posicion === null) {
          delete actual[body.orientacion];
          act.posicionNodo = Object.keys(actual).length ? { ...actual } : null;
        } else {
          act.posicionNodo = { ...actual, [body.orientacion]: c.posicion };
        }
      }
      return responderJson(route, { ok: true });
    }
    if (ruta === '/actividades/lados' && metodo === 'PATCH') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      rastreo.llamadasPatchLados.push(body);
      return responderJson(route, { ok: true });
    }
    if (ruta === '/evidencias' && metodo === 'GET') {
      rastreo.llamadasGetEvidencias.push(url.toString());
      return responderJson(route, []);
    }
    const matchDetalle = ruta.match(/^\/actividades\/([^/]+)$/);
    if (matchDetalle && metodo === 'GET') {
      const act = actividades.find((a) => a.id === matchDetalle[1]);
      if (!act) return responderJson(route, { message: 'No encontrada' }, 404);
      return responderJson(route, {
        ...act,
        segundosTrabajados: 0,
        proyecto: { nombre: 'Proyecto Alfa' },
        audios: [],
        puedeEditarInstrucciones: true,
        puedeGrabarAudio: true,
        puedeGestionarBloqueo: true,
      });
    }
    if (matchDetalle && metodo === 'DELETE') {
      const idx = actividades.findIndex((a) => a.id === matchDetalle[1]);
      if (idx >= 0) actividades.splice(idx, 1);
      return responderJson(route, { ok: true });
    }

    return responderJson(route, {});
  });

  return rastreo;
}
