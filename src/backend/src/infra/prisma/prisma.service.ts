import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const UMBRAL_SQL_DEFECTO_MS = 120;

/** Limpia saltos y espacios de una sentencia SQL antes de registrarla en logs. */
export function compactarSql(sql: string, maxLen = 220): string {
  const limpia = sql.replace(/\s+/g, ' ').trim();
  if (limpia.length <= maxLen) return limpia;
  return `${limpia.slice(0, Math.max(0, maxLen - 3))}...`;
}

/** Resuelve el umbral (ms) a partir de variable de entorno, con tope minimo seguro. */
export function umbralSqlLentoMs(valor?: string): number {
  if (!valor) return UMBRAL_SQL_DEFECTO_MS;
  const parsed = Number(valor);
  if (!Number.isFinite(parsed) || parsed <= 0) return UMBRAL_SQL_DEFECTO_MS;
  return Math.max(10, Math.round(parsed));
}

/**
 * Habilita captura de eventos `query` de Prisma en desarrollo/staging o cuando
 * `LOG_SQL_LENTO=si` se activa explicitamente en produccion.
 */
export function debeRegistrarSqlLento(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.LOG_SQL_LENTO === 'si') return true;
  if (env.LOG_SQL_LENTO === 'no') return false;
  return env.NODE_ENV !== 'production' && env.NODE_ENV !== 'test';
}

interface EventoQueryPrisma {
  duration: number;
  query: string;
}

/** Cliente unico de la capa de persistencia con trazado opcional de SQL lento. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly registroSql = new Logger('PrismaSQL');
  private readonly umbralSqlMs = umbralSqlLentoMs(process.env.UMBRAL_SQL_LENTO_MS);

  constructor() {
    const habilitarLogSql = debeRegistrarSqlLento(process.env);
    super(habilitarLogSql ? { log: [{ emit: 'event', level: 'query' }] } : undefined);

    if (habilitarLogSql) {
      // No se imprimen parametros (`e.params`) para no exponer tokens ni datos sensibles.
      this.$on('query' as never, (evento: EventoQueryPrisma) => {
        if (evento.duration >= this.umbralSqlMs) {
          this.registroSql.warn(
            `Consulta SQL lenta (${evento.duration} ms): ${compactarSql(evento.query)}`,
          );
        }
      });
    }
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
