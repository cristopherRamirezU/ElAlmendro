import { compactarSql, debeRegistrarSqlLento, umbralSqlLentoMs } from '../../src/infra/prisma/prisma.service';

describe('prisma.service helpers', () => {
  describe('compactarSql', () => {
    it('normaliza saltos de linea y espacios multiples', () => {
      const entrada = '  SELECT   id,\n  titulo\n  FROM\tactividades  WHERE  "eliminadoEn" IS NULL ';
      expect(compactarSql(entrada)).toBe(
        'SELECT id, titulo FROM actividades WHERE "eliminadoEn" IS NULL',
      );
    });

    it('trunca consultas muy largas respetando el maximo', () => {
      const larga = 'SELECT '.padEnd(300, 'x');
      const res = compactarSql(larga, 60);
      expect(res).toHaveLength(60);
      expect(res.endsWith('...')).toBe(true);
    });
  });

  describe('umbralSqlLentoMs', () => {
    it('usa 120 ms por defecto o ante valores invalidos', () => {
      expect(umbralSqlLentoMs(undefined)).toBe(120);
      expect(umbralSqlLentoMs('')).toBe(120);
      expect(umbralSqlLentoMs('abc')).toBe(120);
      expect(umbralSqlLentoMs('-10')).toBe(120);
    });

    it('respeta valores positivos validos y impone minimo de 10 ms', () => {
      expect(umbralSqlLentoMs('350')).toBe(350);
      expect(umbralSqlLentoMs('3')).toBe(10);
    });
  });

  describe('debeRegistrarSqlLento', () => {
    it('desactiva por defecto en test y production salvo LOG_SQL_LENTO=si', () => {
      expect(debeRegistrarSqlLento({ NODE_ENV: 'test' })).toBe(false);
      expect(debeRegistrarSqlLento({ NODE_ENV: 'production' })).toBe(false);
      expect(debeRegistrarSqlLento({ NODE_ENV: 'production', LOG_SQL_LENTO: 'si' })).toBe(true);
    });

    it('activa en desarrollo salvo que LOG_SQL_LENTO=no', () => {
      expect(debeRegistrarSqlLento({ NODE_ENV: 'development' })).toBe(true);
      expect(debeRegistrarSqlLento({ NODE_ENV: 'development', LOG_SQL_LENTO: 'no' })).toBe(false);
    });
  });
});
