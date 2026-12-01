import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { CrearActividadDto } from './dto/crear-actividad.dto';
import { ActualizarActividadDto } from './dto/actualizar-actividad.dto';
import { ReasignarActividadDto } from './dto/reasignar-actividad.dto';
import { ActualizarInstruccionesDto } from './dto/actualizar-instrucciones.dto';
import { GuardarPosicionesDto, OrientacionMapa } from './dto/guardar-posiciones.dto';
import { GuardarLadosDto, LADOS_LINEA, LadoLinea } from './dto/guardar-lados.dto';
import {
  ActualizarBloqueoHijasDto,
  ActualizarSubtareaDto,
  CambiarEstadoActividadDto,
  CrearSubtareaDto,
} from './dto/subtarea.dto';
import { UsuarioActual } from '../../common/usuario-actual.decorator';
import { PERMISOS } from '../../common/rbac';
import { LimiteIntentosService, REGLAS } from '../../common/seguridad/limite-intentos.service';
import { puedeEliminarAudio, puedeGrabarAudio } from './audio-comentario.service';
import {
  exigirOrganizacion,
  filtroActividadOrganizacion,
  filtroOrganizacion,
} from '../../common/organizacion';
import { NotificacionesService } from '../notificaciones/notificaciones.service';

/**
 * Las instrucciones de una tarea (su descripcion) las agrega o edita quien la
 * creo, o el administrador de la organizacion.
 */
function puedeEditarInstrucciones(u: UsuarioActual, creadoPorId: string | null) {
  return (creadoPorId !== null && creadoPorId === u.id) || u.rol === 'ADMINISTRADOR';
}

/** US-03 y US-04 — consulta de actividades y su tiempo acumulado. */
@Injectable()
export class ActividadesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notificaciones?: NotificacionesService,
    @Optional() private readonly limites?: LimiteIntentosService,
  ) {}

  /**
   * Actividades del trabajador con el tiempo real acumulado.
   *
   * El tiempo no se almacena en ninguna columna: se calcula sumando los tramos
   * de todas las sesiones de la actividad. Es imposible que un total guardado
   * difiera del detalle, porque no hay total guardado.
   */
  async mias(u: UsuarioActual) {
    const actividades = await this.prisma.actividad.findMany({
      where: { responsableId: u.id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      orderBy: [{ estado: 'asc' }, { orden: 'asc' }, { creadoEn: 'asc' }],
      include: {
        proyecto: { select: { nombre: true } },
        subtareas: { orderBy: { orden: 'asc' } },
        responsable: { select: { nombreCompleto: true } },
      },
    });

    const tiempos = await this.segundosPorActividad(
      actividades.map((a) => a.id),
    );

    return actividades.map((a) => ({
      ...a,
      segundosTrabajados: tiempos.get(a.id) ?? 0,
    }));
  }

  /**
   * Busqueda global de tareas para el buscador unificado del Panel.
   * Respeta aislamiento Multi-SaaS (solo proyectos activos de la organizacion)
   * y alcance RBAC (trabajador solo ve sus tareas o proyectos donde participa).
   */
  async buscar(u: UsuarioActual, q?: string) {
    this.limites?.consumir(`buscar:${u.id}`, REGLAS.busquedaActividades);
    const termino = (q ?? '').trim().slice(0, 100);
    if (termino.length < 2) return [];

    const whereOrg = filtroOrganizacion(u);
    const filtroTexto: Prisma.ActividadWhereInput = {
      OR: [
        { titulo: { contains: termino, mode: 'insensitive' } },
        { descripcion: { contains: termino, mode: 'insensitive' } },
      ],
    };

    const whereRol: Prisma.ActividadWhereInput =
      u.rol === 'TRABAJADOR'
        ? {
            AND: [
              {
                OR: [
                  { responsableId: u.id },
                  { proyecto: { propietarioId: u.id } },
                  { proyecto: { miembros: { some: { usuarioId: u.id } } } },
                ],
              },
              filtroTexto,
            ],
          }
        : filtroTexto;

    const filas = await this.prisma.actividad.findMany({
      where: {
        eliminadoEn: null,
        proyecto: { eliminadoEn: null, ...whereOrg },
        ...whereRol,
      },
      orderBy: [{ actualizadoEn: 'desc' }, { creadoEn: 'desc' }],
      take: 15,
      select: {
        id: true,
        titulo: true,
        estado: true,
        proyectoId: true,
        proyecto: { select: { nombre: true } },
        responsable: { select: { nombreCompleto: true } },
      },
    });

    return filas.map((a) => ({
      id: a.id,
      titulo: a.titulo,
      estado: a.estado,
      proyectoId: a.proyectoId,
      proyectoNombre: a.proyecto.nombre,
      responsableNombre: a.responsable.nombreCompleto,
    }));
  }

  async detalle(id: string, u: UsuarioActual) {
    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      include: {
        proyecto: { select: { nombre: true } },
        actividadPadre: { select: { bloquearOrdenHijas: true } },
        subtareas: { orderBy: { orden: 'asc' } },
        responsable: { select: { id: true, nombreCompleto: true } },
        evidencias: {
          where: { eliminadaEn: null },
          orderBy: { subidaEn: 'desc' },
          select: {
            id: true,
            nombreArchivo: true,
            tipoMime: true,
            tamanoBytes: true,
            subidaEn: true,
            subidaPorId: true,
            subidaPor: { select: { nombreCompleto: true } },
          },
        },
        audiosComentario: {
          orderBy: { creadoEn: 'asc' },
          select: {
            id: true,
            segundos: true,
            creadoEn: true,
            autor: { select: { id: true, nombreCompleto: true } },
          },
        },
        _count: {
          select: {
            hijas: { where: { eliminadoEn: null } },
          },
        },
      },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');

    const [tiempos, bloqueo] = await Promise.all([
      this.segundosPorActividad([actividad.id]),
      this.estadoBloqueoPorSecuencia(
        actividad.id,
        actividad.actividadPadreId,
        actividad.actividadPadre?.bloquearOrdenHijas,
      ),
    ]);
    const { audiosComentario, evidencias, actividadPadre: _padre, _count, ...resto } =
      actividad as typeof actividad & {
        actividadPadre?: { bloquearOrdenHijas: boolean } | null;
        evidencias?: Array<{
          id: string;
          nombreArchivo: string;
          tipoMime: string;
          tamanoBytes: number;
          subidaEn: Date;
          subidaPorId: string;
          subidaPor: { nombreCompleto: string };
        }>;
        _count?: { hijas?: number };
      };
    return {
      ...resto,
      bloquearOrdenHijas: Boolean(actividad.bloquearOrdenHijas),
      totalHijas: _count?.hijas ?? 0,
      bloqueadaPorOrden: bloqueo.bloqueada,
      prerequisitoTitulo: bloqueo.prerequisitoTitulo,
      puedeGestionarBloqueo: u.permisos.includes(PERMISOS.NODOS_EDITAR),
      segundosTrabajados: tiempos.get(actividad.id) ?? 0,
      puedeEditarInstrucciones: puedeEditarInstrucciones(u, actividad.creadoPorId),
      // Comentarios de voz: cada quien graba los suyos y borra los propios.
      audios: (audiosComentario ?? []).map((a) => ({ ...a, puedeEliminar: puedeEliminarAudio(u, a.autor.id) })),
      evidencias: (evidencias ?? []).map(({ subidaPorId, ...ev }) => ({
        ...ev,
        puedeEliminar:
          actividad.estado !== 'COMPLETADA' &&
          (subidaPorId === u.id || u.rol === 'ADMINISTRADOR'),
      })),
      puedeGrabarAudio: puedeGrabarAudio(u, actividad),
    };
  }

  /**
   * Comprueba si una actividad hija esta bloqueada porque su nodo padre tiene
   * activado el candado secuencial (`bloquearOrdenHijas`) y existe una hermana
   * anterior que aun no esta COMPLETADA.
   */
  async estadoBloqueoPorSecuencia(
    actividadId: string,
    actividadPadreId?: string | null,
    bloquearPadre?: boolean,
  ): Promise<{
    bloqueada: boolean;
    prerequisitoId: string | null;
    prerequisitoTitulo: string | null;
  }> {
    if (!actividadPadreId) {
      return { bloqueada: false, prerequisitoId: null, prerequisitoTitulo: null };
    }

    let padreBloqueado = bloquearPadre;
    if (padreBloqueado === undefined) {
      const padre = await this.prisma.actividad.findFirst({
        where: { id: actividadPadreId, eliminadoEn: null },
        select: { id: true, bloquearOrdenHijas: true },
      });
      padreBloqueado = Boolean(padre?.bloquearOrdenHijas);
    }
    if (!padreBloqueado) {
      return { bloqueada: false, prerequisitoId: null, prerequisitoTitulo: null };
    }

    const hermanas = await this.prisma.actividad.findMany({
      where: { actividadPadreId, eliminadoEn: null },
      orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }],
      select: { id: true, titulo: true, estado: true },
    });

    const idx = hermanas.findIndex((h) => h.id === actividadId);
    if (idx <= 0) {
      return { bloqueada: false, prerequisitoId: null, prerequisitoTitulo: null };
    }

    for (let i = 0; i < idx; i++) {
      if (hermanas[i].estado !== 'COMPLETADA') {
        return {
          bloqueada: true,
          prerequisitoId: hermanas[i].id,
          prerequisitoTitulo: hermanas[i].titulo,
        };
      }
    }

    return { bloqueada: false, prerequisitoId: null, prerequisitoTitulo: null };
  }

  /** Lanza BadRequestException si la actividad sigue bloqueada por su hermana anterior. */
  async exigirDesbloqueadaPorSecuencia(
    actividadId: string,
    actividadPadreId?: string | null,
  ) {
    const res = await this.estadoBloqueoPorSecuencia(actividadId, actividadPadreId);
    if (res.bloqueada) {
      throw new BadRequestException(
        `Esta tarea está bloqueada por orden secuencial. Termina primero «${res.prerequisitoTitulo}».`,
      );
    }
  }

  /**
   * Suma de los tramos de cada actividad, en segundos.
   *
   * Se devuelve en segundos y no en minutos redondeados porque una sesion
   * breve —frecuente al probar el sistema— se veria como cero minutos, y el
   * trabajador concluiria que su tiempo no quedo registrado.
   */
  private async segundosPorActividad(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();

    const filas = await this.prisma.$queryRaw<
      { actividadId: string; segundos: number }[]
    >`
      SELECT s."actividadId" AS "actividadId",
             COALESCE(SUM(
               EXTRACT(EPOCH FROM (COALESCE(t."terminoEn", now()) - t."inicioEn"))
             ), 0) AS segundos
        FROM sesiones_trabajo s
        JOIN tramos_sesion t ON t."sesionId" = s.id
       WHERE s."actividadId" = ANY(${ids}::uuid[])
       GROUP BY s."actividadId"
    `;

    return new Map(
      filas.map((f) => [f.actividadId, Math.round(Number(f.segundos))]),
    );
  }

  /**
   * Crea una tarea del mapa de nodos, opcionalmente colgada de otra (US-05).
   * Con `responsableId` nace ya asignada a otra persona ("Tarea para
   * alguien"): eso es asignar trabajo, asi que exige el mismo permiso que
   * derivar, y la persona debe estar activa y ser de la misma empresa. Si no
   * era miembro del proyecto, se la agrega, igual que al derivar.
   */
  async crear(u: UsuarioActual, dto: CrearActividadDto) {
    const responsableId = dto.responsableId ?? u.id;
    const paraOtraPersona = responsableId !== u.id;
    if (paraOtraPersona && !u.permisos.includes(PERMISOS.ACTIVIDADES_GESTIONAR)) {
      throw new ForbiddenException('No tienes permiso para asignar tareas a otras personas.');
    }

    const [proyecto, persona, padre] = await Promise.all([
      this.prisma.proyecto.findFirst({
        where: { id: dto.proyectoId, eliminadoEn: null, ...filtroOrganizacion(u) },
        select: {
          id: true,
          organizacionId: true,
          propietarioId: true,
          ...(u.rol === 'TRABAJADOR'
            ? { miembros: { where: { usuarioId: u.id }, select: { usuarioId: true } } }
            : {}),
        },
      }),
      paraOtraPersona
        ? this.prisma.usuario.findFirst({
            where: u.organizacionId ? { id: responsableId, organizacionId: u.organizacionId } : { id: responsableId },
            select: { id: true, activo: true, organizacionId: true },
          })
        : Promise.resolve(null),
      dto.actividadPadreId
        ? this.prisma.actividad.findFirst({
            where: { id: dto.actividadPadreId, proyectoId: dto.proyectoId, eliminadoEn: null },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    if (!proyecto) throw new NotFoundException('El proyecto no existe o no pertenece a tu organizacion.');
    const organizacionId = proyecto.organizacionId ?? u.organizacionId;

    if (u.rol === 'TRABAJADOR') {
      const esPropietarioOMiembro =
        proyecto.propietarioId === u.id ||
        (proyecto.miembros?.some((m) => m.usuarioId === u.id) ?? false);
      if (!esPropietarioOMiembro) {
        const tieneTarea = await this.prisma.actividad.findFirst({
          where: { proyectoId: dto.proyectoId, responsableId: u.id, eliminadoEn: null },
          select: { id: true },
        });
        if (!tieneTarea) {
          throw new ForbiddenException('No estás asignado a este proyecto.');
        }
      }
    }

    if (paraOtraPersona) {
      if (!persona || (proyecto.organizacionId && persona.organizacionId && persona.organizacionId !== proyecto.organizacionId)) {
        throw new NotFoundException('La persona no existe o no pertenece a tu organizacion.');
      }
      if (!persona.activo) throw new BadRequestException('Esa persona esta desactivada.');
    }

    if (dto.actividadPadreId && !padre) {
      throw new BadRequestException('La tarea padre no pertenece a este proyecto.');
    }

    const creada = await this.prisma.$transaction(async (tx) => {
      // La tarea nueva queda al final de sus hermanas en el mapa (dentro de la transaccion).
      const ultimaHermana = await tx.actividad.findFirst({
        where: {
          proyectoId: dto.proyectoId,
          actividadPadreId: dto.actividadPadreId ?? null,
          eliminadoEn: null,
        },
        orderBy: { orden: 'desc' },
        select: { orden: true },
      });

      const nueva = await tx.actividad.create({
        data: {
          proyectoId: dto.proyectoId,
          titulo: dto.titulo,
          actividadPadreId: dto.actividadPadreId ?? null,
          responsableId,
          creadoPorId: u.id,
          orden: (ultimaHermana?.orden ?? -1) + 1,
        },
        select: {
          id: true,
          titulo: true,
          estado: true,
          prioridad: true,
          actividadPadreId: true,
          posicionNodo: true,
          responsable: { select: { nombreCompleto: true } },
        },
      });

      if (paraOtraPersona) {
        const yaMiembro = await tx.miembroProyecto.findUnique({
          where: { proyectoId_usuarioId: { proyectoId: dto.proyectoId, usuarioId: responsableId } },
          select: { usuarioId: true },
        });
        if (!yaMiembro) {
          await tx.miembroProyecto.create({
            data: { proyectoId: dto.proyectoId, usuarioId: responsableId },
          });
        }
      }
      return nueva;
    });

    if (paraOtraPersona && organizacionId) {
      await this.notificaciones?.crear({
        usuarioId: responsableId,
        organizacionId,
        tipo: 'TAREA_ASIGNADA',
        titulo: 'Nueva tarea asignada',
        mensaje: `${u.nombreCompleto} te asignó «${creada.titulo}».`,
        enlace: `/nodos?proyectoId=${dto.proyectoId}&tarea=${creada.id}&abrir=1`,
        entidadId: creada.id,
      });
    }

    return creada;
  }

  /**
   * Reasigna el padre de una tarea en el arbol de nodos (o la vuelve raiz con
   * `null`). Rechaza el cambio si crea un ciclo: una tarea no puede terminar
   * colgando de su propio descendiente.
   */
  async actualizarPadre(id: string, u: UsuarioActual, dto: ActualizarActividadDto) {
    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      select: { id: true, proyectoId: true },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');

    const nuevoPadreId = dto.actividadPadreId ?? null;

    if (nuevoPadreId) {
      if (nuevoPadreId === id) {
        throw new BadRequestException('Una tarea no puede ser padre de si misma.');
      }

      const [padre, delProyecto] = await Promise.all([
        this.prisma.actividad.findFirst({
          where: { id: nuevoPadreId, proyectoId: actividad.proyectoId, eliminadoEn: null },
          select: { id: true },
        }),
        this.prisma.actividad.findMany({
          where: { proyectoId: actividad.proyectoId, eliminadoEn: null },
          select: { id: true, actividadPadreId: true },
        }),
      ]);
      if (!padre) throw new BadRequestException('La tarea padre no pertenece a este proyecto.');

      // Camina hacia arriba desde el padre propuesto en memoria: si aparece
      // la propia tarea, el cambio la colgaria de su descendiente.
      const padrePorId = new Map(delProyecto.map((x) => [x.id, x.actividadPadreId]));
      const visitados = new Set<string>();
      let cursor: string | null = nuevoPadreId;
      while (cursor && !visitados.has(cursor)) {
        if (cursor === id) {
          throw new BadRequestException(
            'Ese cambio formaria un ciclo: la tarea no puede depender de su propia rama.',
          );
        }
        visitados.add(cursor);
        cursor = padrePorId.get(cursor) ?? null;
      }
    }

    const ultimaHermana = await this.prisma.actividad.findFirst({
      where: {
        proyectoId: actividad.proyectoId,
        actividadPadreId: nuevoPadreId,
        eliminadoEn: null,
        id: { not: id },
      },
      orderBy: { orden: 'desc' },
      select: { orden: true },
    });

    return this.prisma.actividad.update({
      where: { id },
      data: {
        actividadPadreId: nuevoPadreId,
        orden: (ultimaHermana?.orden ?? -1) + 1,
        posicionNodo: Prisma.DbNull,
        ladosLinea: Prisma.DbNull,
      },
      select: {
        id: true,
        titulo: true,
        estado: true,
        prioridad: true,
        actividadPadreId: true,
        posicionNodo: true,
        responsable: { select: { nombreCompleto: true } },
      },
    });
  }

  /**
   * Guarda donde dejo cada nodo quien edito el mapa (administrador o
   * supervisor): lo ve igual todo el equipo. La posicion es relativa al padre,
   * para que la rama completa acompane a su padre, y se guarda por separado
   * para cada orientacion del arbol. Una posicion `null` devuelve el nodo al
   * acomodo automatico; asi tambien se deshace un movimiento.
   */
  async guardarPosiciones(u: UsuarioActual, dto: GuardarPosicionesDto) {
    const ids = dto.cambios.map((c) => c.id);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Un mismo nodo aparece dos veces en el cambio.');
    }

    return this.prisma.$transaction(async (tx) => {
      const actividades = await tx.actividad.findMany({
        where: { id: { in: ids }, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
        select: { id: true, proyectoId: true, posicionNodo: true },
      });
      if (actividades.length !== ids.length) {
        throw new NotFoundException('Alguno de los nodos no existe.');
      }
      if (new Set(actividades.map((a) => a.proyectoId)).size > 1) {
        throw new BadRequestException('Solo se pueden mover nodos de un mismo proyecto.');
      }

      const porId = new Map(actividades.map((a) => [a.id, a]));
      const guardadas = [];
      for (let i = 0; i < dto.cambios.length; i += 25) {
        const lote = dto.cambios.slice(i, i + 25);
        const resLote = await Promise.all(
          lote.map((cambio) => {
            const posiciones = posicionesPorOrientacion(porId.get(cambio.id)!.posicionNodo);
            if (cambio.posicion) {
              posiciones[dto.orientacion] = { x: cambio.posicion.x, y: cambio.posicion.y };
            } else {
              delete posiciones[dto.orientacion];
            }
            return tx.actividad.update({
              where: { id: cambio.id },
              data: {
                posicionNodo: Object.keys(posiciones).length ? posiciones : Prisma.DbNull,
              },
              select: { id: true, posicionNodo: true },
            });
          }),
        );
        guardadas.push(...resLote);
      }
      return guardadas;
    });
  }

  /**
   * Guarda por que bordes sale y llega la linea de cada tarea, cuando alguien
   * que puede editar el mapa la fija a mano: lo ve igual todo el equipo, y se
   * guarda por separado para cada orientacion, como las posiciones. Un
   * extremo `null` vuelve a ser automatico; sin ninguno, la linea entera.
   */
  async guardarLados(u: UsuarioActual, dto: GuardarLadosDto) {
    const ids = dto.cambios.map((c) => c.id);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Una misma linea aparece dos veces en el cambio.');
    }

    return this.prisma.$transaction(async (tx) => {
      const actividades = await tx.actividad.findMany({
        where: { id: { in: ids }, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
        select: { id: true, proyectoId: true, ladosLinea: true },
      });
      if (actividades.length !== ids.length) {
        throw new NotFoundException('Alguna de las lineas no existe.');
      }
      if (new Set(actividades.map((a) => a.proyectoId)).size > 1) {
        throw new BadRequestException('Solo se pueden cambiar lineas de un mismo proyecto.');
      }

      const porId = new Map(actividades.map((a) => [a.id, a]));
      const guardadas = [];
      for (let i = 0; i < dto.cambios.length; i += 25) {
        const lote = dto.cambios.slice(i, i + 25);
        const resLote = await Promise.all(
          lote.map((cambio) => {
            const lados = ladosPorOrientacion(porId.get(cambio.id)!.ladosLinea);
            const nuevos: LadosFijados = {};
            if (cambio.lados?.salida) {
              nuevos.salida = cambio.lados.salida;
              if (typeof cambio.lados.salidaPos === 'number') nuevos.salidaPos = cambio.lados.salidaPos;
            }
            if (cambio.lados?.entrada) {
              nuevos.entrada = cambio.lados.entrada;
              if (typeof cambio.lados.entradaPos === 'number') nuevos.entradaPos = cambio.lados.entradaPos;
            }
            if (Object.keys(nuevos).length) lados[dto.orientacion] = nuevos;
            else delete lados[dto.orientacion];
            return tx.actividad.update({
              where: { id: cambio.id },
              data: { ladosLinea: Object.keys(lados).length ? lados : Prisma.DbNull },
              select: { id: true, ladosLinea: true },
            });
          }),
        );
        guardadas.push(...resLote);
      }
      return guardadas;
    });
  }

  /**
   * US-06 — derivar la tarea a otra persona. Queda el traspaso registrado
   * (quien, a quien, motivo) y la persona nueva pasa a ver la tarea en su
   * mapa y el proyecto en su panel. Si no era miembro del proyecto, se la
   * agrega, para que el equipo del proyecto refleje quien trabaja en el.
   */
  async reasignar(id: string, u: UsuarioActual, dto: ReasignarActividadDto) {
    const actorId = u.id;
    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      select: {
        id: true,
        titulo: true,
        proyectoId: true,
        responsableId: true,
        proyecto: { select: { organizacionId: true } },
      },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');
    if (actividad.responsableId === dto.usuarioId) {
      throw new BadRequestException('Esa persona ya es responsable de la tarea.');
    }

    // El nuevo responsable debe ser de la misma empresa que el proyecto: si no,
    // se lo haria miembro y veria un proyecto ajeno en su panel.
    const organizacionId = actividad.proyecto.organizacionId;
    const nuevo = await this.prisma.usuario.findFirst({
      where: { id: dto.usuarioId, organizacionId },
      select: { id: true, activo: true },
    });
    if (!nuevo) throw new NotFoundException('El usuario no existe o no pertenece a tu organizacion.');
    if (!nuevo.activo) throw new BadRequestException('El usuario esta desactivado.');

    await this.prisma.$transaction(async (tx) => {
      await tx.actividad.update({
        where: { id },
        data: { responsableId: dto.usuarioId },
      });
      await tx.derivacion.create({
        data: {
          actividadId: id,
          deUsuarioId: actividad.responsableId,
          aUsuarioId: dto.usuarioId,
          motivo: dto.motivo.trim(),
        },
      });
      const yaMiembro = await tx.miembroProyecto.findUnique({
        where: { proyectoId_usuarioId: { proyectoId: actividad.proyectoId, usuarioId: dto.usuarioId } },
        select: { usuarioId: true },
      });
      if (!yaMiembro) {
        await tx.miembroProyecto.create({
          data: { proyectoId: actividad.proyectoId, usuarioId: dto.usuarioId },
        });
      }
      await tx.registroAuditoria.create({
        data: {
          actorId,
          organizacionId,
          accion: 'ACTIVIDAD_REASIGNADA',
          tipoEntidad: 'Actividad',
          entidadId: id,
          valorAnterior: { responsableId: actividad.responsableId },
          valorNuevo: { responsableId: dto.usuarioId, motivo: dto.motivo.trim() },
        },
      });
    });

    if (dto.usuarioId !== u.id) {
      await this.notificaciones?.crear({
        usuarioId: dto.usuarioId,
        organizacionId,
        tipo: 'TAREA_DERIVADA',
        titulo: 'Tarea derivada',
        mensaje: `${u.nombreCompleto} te derivó «${actividad.titulo}»: ${dto.motivo.trim()}`,
        enlace: `/nodos?proyectoId=${actividad.proyectoId}&tarea=${id}&abrir=1`,
        entidadId: id,
      });
    }

    return this.detalle(id, u);
  }

  /** Agrega, cambia o quita (texto vacio) las instrucciones de la tarea. */
  async actualizarInstrucciones(id: string, u: UsuarioActual, dto: ActualizarInstruccionesDto) {
    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      select: {
        id: true,
        titulo: true,
        proyectoId: true,
        responsableId: true,
        descripcion: true,
        creadoPorId: true,
        proyecto: { select: { organizacionId: true } },
      },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');
    if (!puedeEditarInstrucciones(u, actividad.creadoPorId)) {
      throw new ForbiddenException(
        'Solo quien creo la tarea o un administrador pueden editar sus instrucciones.',
      );
    }

    const instrucciones = dto.instrucciones?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      await tx.actividad.update({ where: { id }, data: { descripcion: instrucciones } });
      await tx.registroAuditoria.create({
        data: {
          actorId: u.id,
          organizacionId: actividad.proyecto.organizacionId,
          accion: 'ACTIVIDAD_INSTRUCCIONES',
          tipoEntidad: 'Actividad',
          entidadId: id,
          valorAnterior: { descripcion: actividad.descripcion },
          valorNuevo: { descripcion: instrucciones },
        },
      });
    });

    if (actividad.responsableId !== u.id) {
      await this.notificaciones?.crear({
        usuarioId: actividad.responsableId,
        organizacionId: actividad.proyecto.organizacionId,
        tipo: 'MENSAJE_NODO',
        titulo: 'Instrucciones actualizadas',
        mensaje: `${u.nombreCompleto} actualizó las instrucciones en «${actividad.titulo}».`,
        enlace: `/nodos?proyectoId=${actividad.proyectoId}&tarea=${id}&abrir=1`,
        entidadId: id,
      });
    }

    return this.detalle(id, u);
  }

  // ------------------------------------------------------------- monedas
  //
  // Las subtareas son las monedas de la bolsa: la tarea se ve llena en la
  // medida en que sus monedas estan marcadas. Sin monedas, el llenado lo da
  // el estado de la propia tarea.

  /**
   * Solo el responsable de la tarea o alguien con permiso de gestion pueden
   * tocar sus monedas: de otro modo cualquiera podria dar por terminado el
   * trabajo de otra persona.
   */
  private async asegurarPuedeEditar(actividadId: string, u: UsuarioActual) {
    const actividad = await this.prisma.actividad.findFirst({
      where: { id: actividadId, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      select: {
        id: true,
        responsableId: true,
        actividadPadreId: true,
        proyecto: { select: { organizacionId: true } },
      },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');

    const puedeGestionar = u.permisos.includes('actividades:gestionar');
    if (actividad.responsableId !== u.id && !puedeGestionar) {
      throw new ForbiddenException('Esta tarea no esta asignada a ti.');
    }
    return actividad;
  }

  async crearSubtarea(actividadId: string, u: UsuarioActual, dto: CrearSubtareaDto) {
    await this.asegurarPuedeEditar(actividadId, u);

    const ultima = await this.prisma.subtarea.findFirst({
      where: { actividadId },
      orderBy: { orden: 'desc' },
      select: { orden: true },
    });

    return this.prisma.subtarea.create({
      data: {
        actividadId,
        titulo: dto.titulo.trim(),
        orden: (ultima?.orden ?? -1) + 1,
      },
      select: { id: true, titulo: true, completada: true, orden: true },
    });
  }

  async actualizarSubtarea(subtareaId: string, u: UsuarioActual, dto: ActualizarSubtareaDto) {
    const subtarea = await this.prisma.subtarea.findUnique({
      where: { id: subtareaId },
      select: { id: true, actividadId: true },
    });
    if (!subtarea) throw new NotFoundException('La microtarea no existe.');
    await this.asegurarPuedeEditar(subtarea.actividadId, u);

    return this.prisma.subtarea.update({
      where: { id: subtareaId },
      data: {
        ...(dto.completada !== undefined ? { completada: dto.completada } : {}),
        ...(dto.titulo !== undefined ? { titulo: dto.titulo.trim() } : {}),
      },
      select: { id: true, titulo: true, completada: true, orden: true },
    });
  }

  async eliminarSubtarea(subtareaId: string, u: UsuarioActual) {
    const subtarea = await this.prisma.subtarea.findUnique({
      where: { id: subtareaId },
      select: { id: true, actividadId: true },
    });
    if (!subtarea) throw new NotFoundException('La microtarea no existe.');
    await this.asegurarPuedeEditar(subtarea.actividadId, u);

    await this.prisma.subtarea.delete({ where: { id: subtareaId } });
    return { ok: true };
  }

  /**
   * Comprueba que la tarea tenga con que respaldar el trabajo hecho.
   *
   * La evidencia solo puede adjuntarse mientras la tarea sigue abierta —el
   * modulo de evidencias rechaza los archivos de una tarea completada—, de
   * modo que si se permitiera cerrarla sin ninguna, el respaldo quedaria
   * imposible para siempre.
   */
  async exigirEvidencia(actividadId: string) {
    // Los adjuntos quitados no cuentan como respaldo.
    const adjuntos = await this.prisma.evidencia.count({
      where: { actividadId, eliminadaEn: null },
    });
    if (adjuntos === 0) {
      throw new BadRequestException(
        'Adjunta al menos una evidencia del trabajo hecho antes de dar la tarea por terminada.',
      );
    }
  }

  /**
   * Guarda la bolsa en el cofre (COMPLETADA) o la saca de vuelta.
   *
   * No se puede dar por terminada una tarea con el cronometro corriendo: el
   * tiempo quedaria colgando en una sesion abierta de una tarea ya cerrada.
   */
  async cambiarEstado(id: string, u: UsuarioActual, dto: CambiarEstadoActividadDto) {
    const actividad = await this.asegurarPuedeEditar(id, u);

    if (dto.estado === 'COMPLETADA' || dto.estado === 'EN_PROGRESO') {
      await this.exigirDesbloqueadaPorSecuencia(
        id,
        (actividad as { actividadPadreId?: string | null }).actividadPadreId,
      );
    }

    if (dto.estado === 'COMPLETADA') {
      const [sesionViva, evidencias] = await Promise.all([
        this.prisma.sesionTrabajo.findFirst({
          where: { actividadId: id, estado: { in: ['ACTIVA', 'PAUSADA'] } },
          select: { id: true },
        }),
        this.prisma.evidencia.count({ where: { actividadId: id, eliminadaEn: null } }),
      ]);
      if (sesionViva) {
        throw new BadRequestException(
          'Cierra primero el cronometro de esta tarea para terminarla.',
        );
      }
      if (evidencias === 0) {
        throw new BadRequestException(
          'Adjunta al menos una evidencia del trabajo antes de dar la tarea por completada.',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      // Guardarla fija cuando termino; sacarla del cofre la reabre.
      await tx.actividad.update({
        where: { id },
        data: {
          estado: dto.estado,
          completadaEn: dto.estado === 'COMPLETADA' ? new Date() : null,
        },
      });
      await tx.registroAuditoria.create({
        data: {
          actorId: u.id,
          organizacionId: actividad.proyecto.organizacionId,
          accion: 'ACTIVIDAD_CAMBIO_ESTADO',
          tipoEntidad: 'Actividad',
          entidadId: id,
          valorNuevo: { estado: dto.estado, responsableId: actividad.responsableId },
        },
      });
    });

    return this.detalle(id, u);
  }

  /**
   * Activa o desactiva el candado secuencial sobre las tareas hijas directas
   * de este nodo (permiso `nodos:editar`).
   */
  async actualizarBloqueoHijas(
    id: string,
    u: UsuarioActual,
    dto: ActualizarBloqueoHijasDto,
  ) {
    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      select: {
        id: true,
        bloquearOrdenHijas: true,
        proyecto: { select: { organizacionId: true } },
      },
    });
    if (!actividad) throw new NotFoundException('La actividad no existe.');

    await this.prisma.$transaction(async (tx) => {
      await tx.actividad.update({
        where: { id },
        data: { bloquearOrdenHijas: dto.bloquearOrdenHijas },
      });
      await tx.registroAuditoria.create({
        data: {
          actorId: u.id,
          organizacionId: actividad.proyecto.organizacionId,
          accion: 'ACTIVIDAD_BLOQUEO_SECUENCIAL',
          tipoEntidad: 'Actividad',
          entidadId: id,
          valorAnterior: { bloquearOrdenHijas: actividad.bloquearOrdenHijas },
          valorNuevo: { bloquearOrdenHijas: dto.bloquearOrdenHijas },
        },
      });
    });

    return this.detalle(id, u);
  }

  /**
   * Elimina un nodo (actividad) y todos sus subnodos descendientes. Lo puede
   * hacer quien tenga el permiso de eliminar tareas (el administrador por su
   * rol, o un trabajador al que se lo dio) y el Super Admin.
   */
  async eliminar(id: string, u: UsuarioActual) {
    if (!u.permisos.includes(PERMISOS.ACTIVIDADES_ELIMINAR) && u.rol !== 'SUPER_ADMIN') {
      throw new ForbiddenException('No tienes permiso para eliminar tareas.');
    }

    const actividad = await this.prisma.actividad.findFirst({
      where: { id, eliminadoEn: null, ...filtroActividadOrganizacion(u) },
      include: {
        proyecto: { select: { id: true, organizacionId: true } },
      },
    });

    if (!actividad) {
      throw new NotFoundException('La actividad no existe o ya fue eliminada.');
    }

    // Obtener nodos activos del proyecto en una sola consulta y recolectar descendientes en memoria
    const delProyecto = await this.prisma.actividad.findMany({
      where: { proyectoId: actividad.proyecto.id, eliminadoEn: null },
      select: { id: true, actividadPadreId: true },
    });
    const hijasPorPadre = new Map<string, string[]>();
    for (const n of delProyecto) {
      if (!n.actividadPadreId) continue;
      const lista = hijasPorPadre.get(n.actividadPadreId);
      if (lista) lista.push(n.id);
      else hijasPorPadre.set(n.actividadPadreId, [n.id]);
    }
    const visitados = new Set<string>([id]);
    const cola = [id];
    while (cola.length > 0) {
      const actual = cola.pop()!;
      for (const hijaId of hijasPorPadre.get(actual) ?? []) {
        if (visitados.has(hijaId)) continue;
        visitados.add(hijaId);
        cola.push(hijaId);
      }
    }
    const todosDescendientesIds = Array.from(visitados);

    const ahora = new Date();

    await this.prisma.$transaction(async (tx) => {
      // 1. Cerrar cualquier sesión activa o pausada en estos nodos
      await tx.sesionTrabajo.updateMany({
        where: {
          actividadId: { in: todosDescendientesIds },
          estado: { in: ['ACTIVA', 'PAUSADA'] },
        },
        data: {
          estado: 'AUTOCERRADA',
          desenlace: 'INCONCLUSA',
          notaCierre: 'Sesión cerrada automáticamente por eliminación de la tarea.',
          terminoEn: ahora,
          actualizadoEn: ahora,
        },
      });

      // 2. Cerrar tramos de cronómetro abiertos
      await tx.tramoSesion.updateMany({
        where: {
          sesion: { actividadId: { in: todosDescendientesIds } },
          terminoEn: null,
        },
        data: { terminoEn: ahora },
      });

      // 3. Marcar borrado lógico de todas las actividades descendientes y la principal
      await tx.actividad.updateMany({
        where: { id: { in: todosDescendientesIds } },
        data: { eliminadoEn: ahora },
      });

      // 4. Registro de auditoría
      await tx.registroAuditoria.create({
        data: {
          actorId: u.id,
          organizacionId: actividad.proyecto.organizacionId,
          accion: 'ACTIVIDAD_ELIMINADA',
          tipoEntidad: 'Actividad',
          entidadId: id,
          valorAnterior: { titulo: actividad.titulo },
          valorNuevo: { eliminadoEn: ahora, descendientesEliminados: todosDescendientesIds.length - 1 },
        },
      });
    });

    return {
      ok: true,
      id,
      totalEliminados: todosDescendientesIds.length,
      mensaje: `Nodo "${actividad.titulo}" y ${todosDescendientesIds.length - 1} subnodo(s) eliminados exitosamente.`,
    };
  }
}

type PuntoMapa = { x: number; y: number };
type LadosFijados = { salida?: LadoLinea; entrada?: LadoLinea; salidaPos?: number; entradaPos?: number };

/** Lee los bordes fijados de una linea, por orientacion; lo que no calce se ignora. */
function ladosPorOrientacion(valor: Prisma.JsonValue): Partial<Record<OrientacionMapa, LadosFijados>> {
  const resultado: Partial<Record<OrientacionMapa, LadosFijados>> = {};
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return resultado;
  const esLado = (x: unknown): x is LadoLinea => LADOS_LINEA.includes(x as LadoLinea);
  for (const orientacion of ['horizontal', 'vertical'] as const) {
    const lados = (valor as Record<string, unknown>)[orientacion] as Record<string, unknown> | undefined;
    if (!lados || typeof lados !== 'object') continue;
    const fijados: LadosFijados = {};
    const esPos = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x <= 1;
    if (esLado(lados.salida)) {
      fijados.salida = lados.salida;
      if (esPos(lados.salidaPos)) fijados.salidaPos = lados.salidaPos;
    }
    if (esLado(lados.entrada)) {
      fijados.entrada = lados.entrada;
      if (esPos(lados.entradaPos)) fijados.entradaPos = lados.entradaPos;
    }
    if (Object.keys(fijados).length) resultado[orientacion] = fijados;
  }
  return resultado;
}

/**
 * Lee las posiciones guardadas de un nodo, una por orientacion. Cualquier otro
 * formato (como el `{ x, y }` suelto que dejaba el seed) cuenta como vacio.
 */
function posicionesPorOrientacion(valor: Prisma.JsonValue): Partial<Record<OrientacionMapa, PuntoMapa>> {
  const resultado: Partial<Record<OrientacionMapa, PuntoMapa>> = {};
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return resultado;
  for (const orientacion of ['horizontal', 'vertical'] as const) {
    const punto = (valor as Record<string, unknown>)[orientacion] as Partial<PuntoMapa> | undefined;
    if (punto && typeof punto.x === 'number' && typeof punto.y === 'number') {
      resultado[orientacion] = { x: punto.x, y: punto.y };
    }
  }
  return resultado;
}
