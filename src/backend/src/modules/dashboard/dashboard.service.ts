import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UsuarioActual } from '../../common/usuario-actual.decorator';
import { organizacionDeAlcance } from '../../common/organizacion';

/** US-09 — indicadores del panel del administrador. */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async resumen(u: UsuarioActual) {
    const orgId = organizacionDeAlcance(u);
    const whereUsuarioOrg = orgId ? { usuario: { organizacionId: orgId } } : {};
    const whereJornadaOrg = orgId ? { organizacionId: orgId } : {};
    const whereActividadOrg = orgId ? { proyecto: { organizacionId: orgId } } : {};

    const [trabajando, enJornada, porEstado, tiempos] = await Promise.all([
      // Quien esta cronometrando en este momento.
      this.prisma.sesionTrabajo.findMany({
        where: { estado: { in: ['ACTIVA', 'PAUSADA'] }, ...whereUsuarioOrg },
        select: {
          id: true,
          estado: true,
          inicioEn: true,
          usuario: { select: { nombreCompleto: true } },
          actividad: { select: { titulo: true } },
        },
      }),
      this.prisma.jornada.count({ where: { terminoEn: null, ...whereJornadaOrg } }),
      this.prisma.actividad.groupBy({
        by: ['estado'],
        where: { eliminadoEn: null, ...whereActividadOrg },
        _count: { _all: true },
      }),
      this.segundosHoyYSemana(orgId),
    ]);

    return {
      trabajandoAhora: trabajando,
      jornadasAbiertas: enJornada,
      actividadesPorEstado: porEstado.map((p) => ({
        estado: p.estado,
        total: p._count._all,
      })),
      segundosHoy: tiempos.segundosHoy,
      segundosSemana: tiempos.segundosSemana,
    };
  }

  /**
   * Segundos trabajados por todo el equipo hoy y en los ultimos 7 dias (en una
   * sola pasada acotada por indice). "Hoy" es el hoy de cada trabajador en su zona.
   */
  private async segundosHoyYSemana(
    orgId?: string | null,
  ): Promise<{ segundosHoy: number; segundosSemana: number }> {
    const filas = await this.prisma.$queryRaw<{ segundosHoy: number; segundosSemana: number }[]>`
      SELECT
        COALESCE(SUM(CASE
          WHEN t."inicioEn" >= ((now() AT TIME ZONE u."zonaHoraria")::date::timestamp AT TIME ZONE u."zonaHoraria")
          THEN EXTRACT(EPOCH FROM (COALESCE(t."terminoEn", now()) - t."inicioEn"))
          ELSE 0
        END), 0)::int AS "segundosHoy",
        COALESCE(SUM(CASE
          WHEN t."inicioEn" >= (((now() AT TIME ZONE u."zonaHoraria")::date - 6)::timestamp AT TIME ZONE u."zonaHoraria")
          THEN EXTRACT(EPOCH FROM (COALESCE(t."terminoEn", now()) - t."inicioEn"))
          ELSE 0
        END), 0)::int AS "segundosSemana"
        FROM tramos_sesion t
        JOIN usuarios u ON u.id = t."usuarioId"
       WHERE t."inicioEn" >= now() - interval '8 days'
         AND (${orgId ?? null}::uuid IS NULL OR u."organizacionId" = ${orgId ?? null}::uuid)
    `;
    return {
      segundosHoy: Number(filas[0]?.segundosHoy ?? 0),
      segundosSemana: Number(filas[0]?.segundosSemana ?? 0),
    };
  }

  /**
   * Métricas individuales de rendimiento para la vista de Trabajador ("Mis Avances / Mi Progreso").
   */
  async progresoPersonal(usuarioId: string, zona: string) {
    // Semana, mes y dias se cuentan en la zona horaria del propio trabajador,
    // convirtiendo los limites a UTC para aprovechar los indices por (usuarioId, inicioEn).
    const [metricas, tareas] = await Promise.all([
      this.prisma.$queryRaw<
        { segundosSemana: number; segundosMes: number; diasLaborados: number; totalJornadas: number }[]
      >`
        WITH limites AS (
          SELECT (date_trunc('week', now() AT TIME ZONE ${zona}) AT TIME ZONE ${zona}) AS ini_semana,
                 (date_trunc('month', now() AT TIME ZONE ${zona}) AT TIME ZONE ${zona}) AS ini_mes
        ),
        tramos_rango AS (
          SELECT t."inicioEn",
                 EXTRACT(EPOCH FROM (COALESCE(t."terminoEn", now()) - t."inicioEn")) AS seg,
                 (t."inicioEn" AT TIME ZONE ${zona})::date AS dia,
                 l.ini_semana,
                 l.ini_mes
            FROM tramos_sesion t
            CROSS JOIN limites l
           WHERE t."usuarioId" = ${usuarioId}::uuid
             AND t."inicioEn" >= LEAST(l.ini_semana, l.ini_mes)
        ),
        jornadas_mes AS (
          SELECT (j."inicioEn" AT TIME ZONE ${zona})::date AS dia
            FROM jornadas j
            CROSS JOIN limites l
           WHERE j."usuarioId" = ${usuarioId}::uuid
             AND j."inicioEn" >= l.ini_mes
        )
        SELECT
          COALESCE((SELECT SUM(seg) FROM tramos_rango WHERE "inicioEn" >= ini_semana), 0)::int AS "segundosSemana",
          COALESCE((SELECT SUM(seg) FROM tramos_rango WHERE "inicioEn" >= ini_mes), 0)::int AS "segundosMes",
          (
            SELECT COUNT(DISTINCT dia)::int FROM (
              SELECT dia FROM tramos_rango WHERE "inicioEn" >= ini_mes
              UNION
              SELECT dia FROM jornadas_mes
            ) d
          ) AS "diasLaborados",
          (SELECT COUNT(*)::int FROM jornadas_mes) AS "totalJornadas"
      `,
      this.prisma.actividad.groupBy({
        by: ['estado'],
        where: {
          responsableId: usuarioId,
          eliminadoEn: null,
        },
        _count: { _all: true },
      }),
    ]);

    let tareasPendientes = 0;
    let tareasEnProgreso = 0;
    let tareasCompletadas = 0;

    for (const t of tareas) {
      if (t.estado === 'PENDIENTE') tareasPendientes += t._count._all;
      else if (t.estado === 'EN_PROGRESO') tareasEnProgreso += t._count._all;
      else if (t.estado === 'COMPLETADA') tareasCompletadas += t._count._all;
    }

    const m = metricas[0];
    return {
      segundosSemana: Number(m?.segundosSemana ?? 0),
      segundosMes: Number(m?.segundosMes ?? 0),
      diasLaborados: Number(m?.diasLaborados ?? 0),
      totalJornadas: Number(m?.totalJornadas ?? 0),
      tareasPendientes,
      tareasEnProgreso,
      tareasCompletadas,
    };
  }
}
