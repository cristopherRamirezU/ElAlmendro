import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UsuarioActual } from '../../common/usuario-actual.decorator';
import { filtroOrganizacion } from '../../common/organizacion';

/**
 * US-05 y US-06 — mapa de nodos y derivaciones.
 *
 * El arbol expresa composicion: que actividad forma parte de que agrupacion.
 * La derivacion es un hecho historico distinto: que actividad paso de un
 * responsable a otro, cuando y por que motivo.
 */
@Injectable()
export class NodosService {
  constructor(private readonly prisma: PrismaService) {}

  async arbol(u: UsuarioActual, proyectoId?: string) {
    const esTrabajador = u.rol === 'TRABAJADOR';

    // Si se consulta un proyecto especifico, validar organizacion y que el trabajador este asignado
    if (proyectoId) {
      const proyecto = await this.prisma.proyecto.findFirst({
        where: {
          id: proyectoId,
          eliminadoEn: null,
          ...filtroOrganizacion(u),
        },
        select: {
          id: true,
          propietarioId: true,
          ...(esTrabajador
            ? { miembros: { where: { usuarioId: u.id }, select: { usuarioId: true } } }
            : {}),
        },
      });

      if (!proyecto) {
        throw new NotFoundException('El proyecto no existe o no tienes acceso.');
      }

      if (esTrabajador) {
        const esPropietarioOMiembro =
          proyecto.propietarioId === u.id ||
          (proyecto.miembros?.some((m) => m.usuarioId === u.id) ?? false);

        if (!esPropietarioOMiembro) {
          const tieneTarea = await this.prisma.actividad.findFirst({
            where: { proyectoId, responsableId: u.id, eliminadoEn: null },
            select: { id: true },
          });
          if (!tieneTarea) {
            throw new ForbiddenException('No estás asignado a este proyecto.');
          }
        }
      }
    }

    const [actividades, derivaciones] = await Promise.all([
      this.prisma.actividad.findMany({
        where: {
          eliminadoEn: null,
          ...(proyectoId
            ? { proyectoId }
            : {
                proyecto: {
                  eliminadoEn: null,
                  ...filtroOrganizacion(u),
                  ...(esTrabajador
                    ? {
                        OR: [
                          { propietarioId: u.id },
                          { miembros: { some: { usuarioId: u.id } } },
                          { actividades: { some: { responsableId: u.id, eliminadoEn: null } } },
                        ],
                      }
                    : {}),
                },
              }),
        },
        orderBy: [{ actividadPadreId: 'asc' }, { orden: 'asc' }, { creadoEn: 'asc' }],
        select: {
          id: true,
          titulo: true,
          estado: true,
          prioridad: true,
          actividadPadreId: true,
          posicionNodo: true,
          ladosLinea: true,
          orden: true,
          bloquearOrdenHijas: true,
          responsableId: true,
          responsable: { select: { id: true, nombreCompleto: true } },
          // Fechas de la carta Gantt: nace, vence y se guarda en el cofre.
          creadoEn: true,
          fechaLimite: true,
          completadaEn: true,
        },
      }),
      this.prisma.derivacion.findMany({
        where: {
          actividad: {
            eliminadoEn: null,
            ...(proyectoId
              ? { proyectoId }
              : {
                  proyecto: {
                    ...filtroOrganizacion(u),
                    ...(esTrabajador
                      ? {
                          OR: [
                            { propietarioId: u.id },
                            { miembros: { some: { usuarioId: u.id } } },
                            { actividades: { some: { responsableId: u.id, eliminadoEn: null } } },
                          ],
                        }
                      : {}),
                  },
                }),
          },
        },
        orderBy: { ocurridoEn: 'desc' },
        take: 20,
        select: {
          id: true,
          motivo: true,
          ocurridoEn: true,
          actividad: { select: { titulo: true } },
          deUsuario: { select: { nombreCompleto: true } },
          aUsuario: { select: { nombreCompleto: true } },
        },
      }),
    ]);

    // Cuando se empezo a trabajar de verdad cada bolsa y conteo de monedas por tarea en paralelo.
    const actividadIds = actividades.map((a) => a.id);
    const [primerasSesiones, conteoSubtareas] = actividadIds.length
      ? await Promise.all([
          this.prisma.sesionTrabajo.groupBy({
            by: ['actividadId'],
            where: { actividadId: { in: actividadIds } },
            _min: { inicioEn: true },
          }),
          this.prisma.subtarea.groupBy({
            by: ['actividadId', 'completada'],
            where: { actividadId: { in: actividadIds } },
            _count: { _all: true },
          }),
        ])
      : [[], []];
    const inicioTrabajo = new Map(primerasSesiones.map((s) => [s.actividadId, s._min.inicioEn]));
    const monedasPorActividad = new Map<string, { total: number; listas: number }>();
    for (const row of conteoSubtareas) {
      const actual = monedasPorActividad.get(row.actividadId) ?? { total: 0, listas: 0 };
      const cant = row._count._all;
      actual.total += cant;
      if (row.completada) actual.listas += cant;
      monedasPorActividad.set(row.actividadId, actual);
    }

    // Padres con candado secuencial activado: sus hijas directas se desbloquean en orden.
    const padresBloqueados = new Set(
      actividades.filter((a) => a.bloquearOrdenHijas).map((a) => a.id),
    );
    const ordenHijasPorPadre = new Map<string, typeof actividades>();
    for (const a of actividades) {
      if (!a.actividadPadreId || !padresBloqueados.has(a.actividadPadreId)) continue;
      const lista = ordenHijasPorPadre.get(a.actividadPadreId) ?? [];
      lista.push(a);
      ordenHijasPorPadre.set(a.actividadPadreId, lista);
    }

    const estadoSecuencia = new Map<
      string,
      { ordenEnRama: number; bloqueadaPorOrden: boolean; prerequisitoTitulo: string | null }
    >();
    for (const hermanas of ordenHijasPorPadre.values()) {
      hermanas.sort((x, y) => x.orden - y.orden || x.creadoEn.getTime() - y.creadoEn.getTime());
      let previaPendiente: string | null = null;
      hermanas.forEach((h, idx) => {
        estadoSecuencia.set(h.id, {
          ordenEnRama: idx + 1,
          bloqueadaPorOrden: previaPendiente !== null,
          prerequisitoTitulo: previaPendiente,
        });
        if (previaPendiente === null && h.estado !== 'COMPLETADA') {
          previaPendiente = h.titulo;
        }
      });
    }

    return {
      actividades: actividades.map((a) => {
        const seq = estadoSecuencia.get(a.id);
        const monedas = monedasPorActividad.get(a.id);
        return {
          ...a,
          inicioTrabajoEn: inicioTrabajo.get(a.id) ?? null,
          monedas: monedas?.total ?? 0,
          monedasListas: monedas?.listas ?? 0,
          bloqueadaPorOrden: seq?.bloqueadaPorOrden ?? false,
          prerequisitoTitulo: seq?.prerequisitoTitulo ?? null,
          ordenEnRama: seq?.ordenEnRama ?? null,
        };
      }),
      derivaciones,
    };
  }
}
