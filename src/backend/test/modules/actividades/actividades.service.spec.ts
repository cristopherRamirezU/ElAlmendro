import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ActividadesService } from '../../../src/modules/actividades/actividades.service';
import { montarServicio } from '../../utilidades/modulo';
import { PrismaMock } from '../../utilidades/prisma-mock';
import { UsuarioActual } from '../../../src/common/usuario-actual.decorator';

const USUARIO = 'usuario-1';

// Los metodos reciben el usuario completo: el filtro Multi-SaaS necesita su
// organizacion para acotar las consultas a la empresa correcta.
const ACTOR = {
  id: USUARIO,
  email: 'ana@timeflow.cl',
  nombreCompleto: 'Ana',
  rol: 'TRABAJADOR',
  permisos: [],
  organizacionId: 'org-1',
  zonaHoraria: 'America/Santiago',
} as UsuarioActual;

describe('ActividadesService', () => {
  let servicio: ActividadesService;
  let prisma: PrismaMock;

  beforeEach(async () => {
    ({ servicio, prisma } = await montarServicio(ActividadesService));
  });

  describe('mias', () => {
    it('cruza el tiempo acumulado con cada actividad', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        { id: 'a1' },
        { id: 'a2' },
      ] as never);
      prisma.$queryRaw.mockResolvedValue([
        { actividadId: 'a1', segundos: 3600 },
      ] as never);

      const actividades = await servicio.mias(ACTOR);

      expect(actividades[0].segundosTrabajados).toBe(3600);
    });

    it('una actividad sin tramos reporta 0, no undefined', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        { id: 'a1' },
        { id: 'sin-sesiones' },
      ] as never);
      prisma.$queryRaw.mockResolvedValue([
        { actividadId: 'a1', segundos: 3600 },
      ] as never);

      const actividades = await servicio.mias(ACTOR);

      expect(actividades[1].segundosTrabajados).toBe(0);
    });

    it('redondea los segundos que Postgres devuelve como decimal', async () => {
      prisma.actividad.findMany.mockResolvedValue([{ id: 'a1' }] as never);
      prisma.$queryRaw.mockResolvedValue([
        { actividadId: 'a1', segundos: '1800.6' },
      ] as never);

      expect((await servicio.mias(ACTOR))[0].segundosTrabajados).toBe(1801);
    });

    it('sin actividades no consulta la base por los tiempos', async () => {
      prisma.actividad.findMany.mockResolvedValue([] as never);

      const actividades = await servicio.mias(ACTOR);

      // Evita lanzar un ANY('{}'::uuid[]) inutil contra Postgres.
      expect(actividades).toEqual([]);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('detalle', () => {
    it('rechaza una actividad inexistente o eliminada', async () => {
      prisma.actividad.findFirst.mockResolvedValue(null as never);

      await expect(servicio.detalle('fantasma', ACTOR)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('actualizarPadre', () => {
    const ACTIVIDAD = { id: 'A', proyectoId: 'p1' };

    beforeEach(() => {
      // 1er findFirst: la actividad. 2do: el padre propuesto.
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce({ id: 'padre' } as never);
    });

    it('rechaza que una tarea sea padre de si misma', async () => {
      await expect(
        servicio.actualizarPadre('A', ACTOR, { actividadPadreId: 'A' }),
      ).rejects.toThrow(/padre de si misma/i);
    });

    it('rechaza un padre de otro proyecto', async () => {
      prisma.actividad.findFirst.mockReset();
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce(null as never); // el padre no esta en el proyecto

      await expect(
        servicio.actualizarPadre('A', ACTOR, { actividadPadreId: 'ajena' }),
      ).rejects.toThrow(/no pertenece a este proyecto/i);
    });

    it('rechaza un ciclo indirecto: A -> B -> C, colgar A de C', async () => {
      prisma.actividad.findMany.mockResolvedValueOnce([
        { id: 'A', actividadPadreId: null },
        { id: 'B', actividadPadreId: 'A' },
        { id: 'C', actividadPadreId: 'B' },
      ] as never);

      await expect(
        servicio.actualizarPadre('A', ACTOR, { actividadPadreId: 'C' }),
      ).rejects.toThrow(/formaria un ciclo/i);

      expect(prisma.actividad.update).not.toHaveBeenCalled();
    });

    it('acepta un padre valido, limpia posicionNodo/ladosLinea y reasigna orden', async () => {
      prisma.actividad.findMany.mockResolvedValueOnce([
        { id: 'A', actividadPadreId: null },
        { id: 'B', actividadPadreId: null },
      ] as never);
      prisma.actividad.findFirst.mockResolvedValueOnce({ orden: 2 } as never);

      await servicio.actualizarPadre('A', ACTOR, { actividadPadreId: 'B' });

      expect(prisma.actividad.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'A' },
          data: {
            actividadPadreId: 'B',
            orden: 3,
            posicionNodo: Prisma.DbNull,
            ladosLinea: Prisma.DbNull,
          },
        }),
      );
    });

    it('con padre null la vuelve raiz sin consultar arbol y limpia posicion/lados', async () => {
      prisma.actividad.findFirst.mockReset();
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce(null as never);

      await servicio.actualizarPadre('A', ACTOR, { actividadPadreId: null });

      expect(prisma.actividad.findMany).not.toHaveBeenCalled();
      expect(prisma.actividad.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            actividadPadreId: null,
            orden: 0,
            posicionNodo: Prisma.DbNull,
            ladosLinea: Prisma.DbNull,
          },
        }),
      );
    });

    it('detecta ciclos profundos mas alla de 200 saltos en una sola lectura', async () => {
      const nodos = Array.from({ length: 205 }, (_, i) => ({
        id: i === 0 ? 'A' : `n-${i}`,
        actividadPadreId: i === 0 ? null : i === 1 ? 'A' : `n-${i - 1}`,
      }));
      prisma.actividad.findMany.mockResolvedValueOnce(nodos as never);

      await expect(
        servicio.actualizarPadre('A', ACTOR, { actividadPadreId: 'n-204' }),
      ).rejects.toThrow(/formaria un ciclo/i);
      expect(prisma.actividad.findMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('crear', () => {
    it('deja la tarea nueva al final de sus hermanas', async () => {
      prisma.proyecto.findFirst.mockResolvedValue({
        id: 'p1',
        organizacionId: 'org-1',
        propietarioId: USUARIO,
      } as never);
      prisma.actividad.findFirst
        .mockResolvedValueOnce({ id: 'padre' } as never) // el padre existe
        .mockResolvedValueOnce({ orden: 4 } as never); // ultima hermana

      await servicio.crear(ACTOR, {
        proyectoId: 'p1',
        titulo: 'Nueva',
        actividadPadreId: 'padre',
      });

      expect(prisma.actividad.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ orden: 5 }) }),
      );
    });

    it('la primera hija parte en orden 0', async () => {
      prisma.proyecto.findFirst.mockResolvedValue({
        id: 'p1',
        organizacionId: 'org-1',
        propietarioId: USUARIO,
      } as never);
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await servicio.crear(ACTOR, { proyectoId: 'p1', titulo: 'Primera' });

      expect(prisma.actividad.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ orden: 0 }) }),
      );
    });

    it('rechaza a un trabajador que no pertenece al proyecto', async () => {
      prisma.proyecto.findFirst.mockResolvedValue({
        id: 'p1',
        organizacionId: 'org-1',
        propietarioId: 'otro',
        miembros: [],
      } as never);
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await expect(
        servicio.crear(ACTOR, { proyectoId: 'p1', titulo: 'Ajena' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('permite a SUPER_ADMIN crear tarea tomando organizacionId del proyecto', async () => {
      const sa = { ...ACTOR, id: 'sa-1', rol: 'SUPER_ADMIN', organizacionId: null } as UsuarioActual;
      prisma.proyecto.findFirst.mockResolvedValue({
        id: 'p1',
        organizacionId: 'org-9',
        propietarioId: 'admin-9',
      } as never);
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await servicio.crear(sa, { proyectoId: 'p1', titulo: 'Desde SuperAdmin' });

      expect(prisma.actividad.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ proyectoId: 'p1', creadoPorId: 'sa-1' }) }),
      );
    });

    describe('tarea para alguien (responsableId)', () => {
      const GESTOR = { ...ACTOR, id: 'sup-1', permisos: ['actividades:gestionar'] } as UsuarioActual;

      beforeEach(() => {
        prisma.proyecto.findFirst.mockResolvedValue({
          id: 'p1',
          organizacionId: 'org-1',
          propietarioId: 'sup-1',
          miembros: [{ usuarioId: USUARIO }],
        } as never);
        prisma.actividad.findFirst.mockResolvedValueOnce(null as never);
      });

      it('quien puede asignar la crea ya con responsable y lo suma al proyecto', async () => {
        prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: true } as never);
        prisma.miembroProyecto.findUnique.mockResolvedValue(null as never);

        await servicio.crear(GESTOR, { proyectoId: 'p1', titulo: 'Para Ana', responsableId: 'u2' });

        expect(prisma.actividad.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ responsableId: 'u2', creadoPorId: 'sup-1' }),
          }),
        );
        expect(prisma.usuario.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: 'u2', organizacionId: 'org-1' } }),
        );
        expect(prisma.miembroProyecto.create).toHaveBeenCalledWith({
          data: { proyectoId: 'p1', usuarioId: 'u2' },
        });
      });

      it('no duplica la membresia si ya era del proyecto', async () => {
        prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: true } as never);
        prisma.miembroProyecto.findUnique.mockResolvedValue({ usuarioId: 'u2' } as never);

        await servicio.crear(GESTOR, { proyectoId: 'p1', titulo: 'Para Ana', responsableId: 'u2' });

        expect(prisma.miembroProyecto.create).not.toHaveBeenCalled();
      });

      it('sin permiso para asignar no puede crearla para otra persona', async () => {
        await expect(
          servicio.crear(ACTOR, { proyectoId: 'p1', titulo: 'X', responsableId: 'u2' }),
        ).rejects.toThrow(ForbiddenException);
        expect(prisma.actividad.create).not.toHaveBeenCalled();
      });

      it('indicarse a si mismo no requiere permiso', async () => {
        await servicio.crear(ACTOR, { proyectoId: 'p1', titulo: 'Mia', responsableId: USUARIO });

        expect(prisma.actividad.create).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ responsableId: USUARIO }) }),
        );
        expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
      });

      it('rechaza a una persona de otra organizacion', async () => {
        prisma.usuario.findFirst.mockResolvedValue(null as never);

        await expect(
          servicio.crear(GESTOR, { proyectoId: 'p1', titulo: 'X', responsableId: 'ajena' }),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.actividad.create).not.toHaveBeenCalled();
      });

      it('rechaza a una persona desactivada', async () => {
        prisma.usuario.findFirst.mockResolvedValue({ id: 'u3', activo: false } as never);

        await expect(
          servicio.crear(GESTOR, { proyectoId: 'p1', titulo: 'X', responsableId: 'u3' }),
        ).rejects.toThrow(/desactivada/);
        expect(prisma.actividad.create).not.toHaveBeenCalled();
      });
    });

    it('anota a quien la crea, que ademas queda como responsable', async () => {
      prisma.proyecto.findFirst.mockResolvedValue({
        id: 'p1',
        organizacionId: 'org-1',
        propietarioId: USUARIO,
      } as never);
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await servicio.crear(ACTOR, { proyectoId: 'p1', titulo: 'Mia' });

      expect(prisma.actividad.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ creadoPorId: USUARIO, responsableId: USUARIO }),
        }),
      );
    });
  });

  describe('eliminar (permiso actividades:eliminar)', () => {
    const tarea = { id: 'A', titulo: 'T', proyecto: { id: 'p1', organizacionId: 'org-1' } };

    it('un trabajador sin el permiso no puede', async () => {
      await expect(servicio.eliminar('A', ACTOR)).rejects.toThrow(ForbiddenException);
      expect(prisma.actividad.updateMany).not.toHaveBeenCalled();
    });

    it('un trabajador al que le dieron el permiso si puede', async () => {
      prisma.actividad.findFirst.mockResolvedValue(tarea as never);
      prisma.actividad.findMany.mockResolvedValue([] as never);
      const conPermiso = { ...ACTOR, permisos: ['actividades:eliminar'] } as UsuarioActual;

      const r = await servicio.eliminar('A', conPermiso);

      expect(r.ok).toBe(true);
      expect(prisma.actividad.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['A'] } },
        data: { eliminadoEn: expect.any(Date) },
      });
    });
  });

  describe('exigirEvidencia', () => {
    it('los adjuntos quitados no cuentan como respaldo', async () => {
      prisma.evidencia.count.mockResolvedValue(0 as never);

      await expect(servicio.exigirEvidencia('A')).rejects.toThrow(BadRequestException);
      expect(prisma.evidencia.count).toHaveBeenCalledWith({
        where: { actividadId: 'A', eliminadaEn: null },
      });
    });
  });

  describe('actualizarInstrucciones', () => {
    const tarea = (creadoPorId: string | null) => ({
      id: 'A',
      descripcion: 'antes',
      creadoPorId,
      proyecto: { organizacionId: 'org-1' },
    });
    const ADMIN = { ...ACTOR, id: 'admin-1', rol: 'ADMINISTRADOR' } as UsuarioActual;

    beforeEach(() => {
      prisma.$queryRaw.mockResolvedValue([] as never);
    });

    it('quien creo la tarea puede editarlas; se guardan sin espacios sobrantes', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(tarea(USUARIO) as never)
        .mockResolvedValueOnce({ id: 'A', creadoPorId: USUARIO } as never);

      const resultado = await servicio.actualizarInstrucciones('A', ACTOR, {
        instrucciones: '  Revisar el contrato  ',
      });

      expect(prisma.actividad.update).toHaveBeenCalledWith({
        where: { id: 'A' },
        data: { descripcion: 'Revisar el contrato' },
      });
      expect(resultado.puedeEditarInstrucciones).toBe(true);
    });

    it('el administrador tambien puede, aunque no la haya creado', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(tarea('otro') as never)
        .mockResolvedValueOnce({ id: 'A', creadoPorId: 'otro' } as never);

      await servicio.actualizarInstrucciones('A', ADMIN, { instrucciones: 'x' });

      expect(prisma.actividad.update).toHaveBeenCalled();
    });

    it('rechaza a quien no la creo ni es administrador', async () => {
      prisma.actividad.findFirst.mockResolvedValueOnce(tarea('otro') as never);

      await expect(
        servicio.actualizarInstrucciones('A', ACTOR, { instrucciones: 'x' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.actividad.update).not.toHaveBeenCalled();
    });

    it('una tarea sin creador conocido solo la edita el administrador', async () => {
      prisma.actividad.findFirst.mockResolvedValueOnce(tarea(null) as never);

      await expect(
        servicio.actualizarInstrucciones('A', ACTOR, { instrucciones: 'x' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('un texto vacio quita las instrucciones y queda auditado', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(tarea(USUARIO) as never)
        .mockResolvedValueOnce({ id: 'A', creadoPorId: USUARIO } as never);

      await servicio.actualizarInstrucciones('A', ACTOR, { instrucciones: '   ' });

      expect(prisma.actividad.update).toHaveBeenCalledWith({
        where: { id: 'A' },
        data: { descripcion: null },
      });
      expect(prisma.registroAuditoria.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          accion: 'ACTIVIDAD_INSTRUCCIONES',
          valorAnterior: { descripcion: 'antes' },
          valorNuevo: { descripcion: null },
        }),
      });
    });

    it('no encuentra tareas de otra organizacion', async () => {
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await expect(
        servicio.actualizarInstrucciones('A', ACTOR, { instrucciones: 'x' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.actividad.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ proyecto: { organizacionId: 'org-1' } }),
        }),
      );
    });
  });

  describe('guardarLados (bordes fijados de las lineas)', () => {
    const tarea = (id: string, ladosLinea: unknown = null, proyectoId = 'p1') => ({
      id,
      proyectoId,
      ladosLinea,
    });
    const guardado = () => prisma.actividad.update.mock.calls.map(([arg]) => arg.data.ladosLinea);

    it('fija la llegada en una orientacion sin tocar la otra', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        tarea('a', { horizontal: { salida: 'right' } }),
      ] as never);

      await servicio.guardarLados(ACTOR, {
        orientacion: 'vertical',
        cambios: [{ id: 'a', lados: { entrada: 'left' } }],
      });

      expect(guardado()).toEqual([{ horizontal: { salida: 'right' }, vertical: { entrada: 'left' } }]);
    });

    it('guarda el punto exacto del borde donde se solto el extremo', async () => {
      prisma.actividad.findMany.mockResolvedValue([tarea('a')] as never);

      await servicio.guardarLados(ACTOR, {
        orientacion: 'horizontal',
        cambios: [{ id: 'a', lados: { entrada: 'top', entradaPos: 0.25, salidaPos: 0.8 } }],
      });

      // Una posicion sin su borde no se guarda.
      expect(guardado()).toEqual([{ horizontal: { entrada: 'top', entradaPos: 0.25 } }]);
    });

    it('sin extremos la linea vuelve a ser automatica en esa orientacion', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        tarea('a', { horizontal: { salida: 'right' }, vertical: { entrada: 'top' } }),
      ] as never);

      await servicio.guardarLados(ACTOR, {
        orientacion: 'vertical',
        cambios: [{ id: 'a', lados: null }],
      });

      expect(guardado()).toEqual([{ horizontal: { salida: 'right' } }]);
    });

    it('si no queda nada fijado, la columna vuelve a quedar vacia', async () => {
      prisma.actividad.findMany.mockResolvedValue([tarea('a', { vertical: { salida: 'top' } })] as never);

      await servicio.guardarLados(ACTOR, {
        orientacion: 'vertical',
        cambios: [{ id: 'a', lados: { salida: null, entrada: null } }],
      });

      expect(guardado()).toEqual([Prisma.DbNull]);
    });

    it('ignora valores guardados que no son bordes validos', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        tarea('a', { horizontal: { salida: 'diagonal' }, vertical: 'basura' }),
      ] as never);

      await servicio.guardarLados(ACTOR, {
        orientacion: 'horizontal',
        cambios: [{ id: 'a', lados: { entrada: 'bottom' } }],
      });

      expect(guardado()).toEqual([{ horizontal: { entrada: 'bottom' } }]);
    });

    it('rechaza una linea repetida sin consultar la base', async () => {
      await expect(
        servicio.guardarLados(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'a', lados: null }, { id: 'a', lados: { salida: 'top' } }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.actividad.findMany).not.toHaveBeenCalled();
    });

    it('rechaza tareas de otra organizacion o inexistentes', async () => {
      prisma.actividad.findMany.mockResolvedValue([] as never);

      await expect(
        servicio.guardarLados(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'ajena', lados: { salida: 'top' } }],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.actividad.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ proyecto: { organizacionId: 'org-1' } }),
        }),
      );
      expect(prisma.actividad.update).not.toHaveBeenCalled();
    });

    it('rechaza mezclar lineas de distintos proyectos', async () => {
      prisma.actividad.findMany.mockResolvedValue([tarea('a'), tarea('b', null, 'p2')] as never);

      await expect(
        servicio.guardarLados(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'a', lados: null }, { id: 'b', lados: null }],
        }),
      ).rejects.toThrow(/mismo proyecto/i);
    });
  });

  describe('guardarPosiciones (mapa de nodos en modo edicion)', () => {
    const nodo = (id: string, posicionNodo: unknown = null, proyectoId = 'p1') => ({
      id,
      proyectoId,
      posicionNodo,
    });
    const datosGuardados = () =>
      prisma.actividad.update.mock.calls.map(([arg]) => [arg.where.id, arg.data.posicionNodo]);

    it('rechaza un nodo repetido sin consultar la base', async () => {
      await expect(
        servicio.guardarPosiciones(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'a', posicion: { x: 1, y: 2 } }, { id: 'a', posicion: null }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.actividad.findMany).not.toHaveBeenCalled();
    });

    it('rechaza un nodo inexistente o de otra organizacion', async () => {
      prisma.actividad.findMany.mockResolvedValue([nodo('a')] as never);

      await expect(
        servicio.guardarPosiciones(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'a', posicion: { x: 1, y: 2 } }, { id: 'b', posicion: { x: 3, y: 4 } }],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.actividad.update).not.toHaveBeenCalled();
    });

    it('rechaza mezclar nodos de distintos proyectos', async () => {
      prisma.actividad.findMany.mockResolvedValue([nodo('a'), nodo('b', null, 'p2')] as never);

      await expect(
        servicio.guardarPosiciones(ACTOR, {
          orientacion: 'vertical',
          cambios: [{ id: 'a', posicion: { x: 1, y: 2 } }, { id: 'b', posicion: { x: 3, y: 4 } }],
        }),
      ).rejects.toThrow(/mismo proyecto/i);
    });

    it('guarda la posicion de la orientacion sin tocar la de la otra', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        nodo('a', { horizontal: { x: 10, y: 20 } }),
      ] as never);

      await servicio.guardarPosiciones(ACTOR, {
        orientacion: 'vertical',
        cambios: [{ id: 'a', posicion: { x: -50, y: 120 } }],
      });

      expect(datosGuardados()).toEqual([
        ['a', { horizontal: { x: 10, y: 20 }, vertical: { x: -50, y: 120 } }],
      ]);
    });

    it('descarta el formato suelto { x, y } que dejaba el seed', async () => {
      prisma.actividad.findMany.mockResolvedValue([nodo('a', { x: 320, y: 140 })] as never);

      await servicio.guardarPosiciones(ACTOR, {
        orientacion: 'horizontal',
        cambios: [{ id: 'a', posicion: { x: 5, y: 6 } }],
      });

      expect(datosGuardados()).toEqual([['a', { horizontal: { x: 5, y: 6 } }]]);
    });

    it('con posicion null borra solo esa orientacion, y vacia el campo si no queda nada', async () => {
      prisma.actividad.findMany.mockResolvedValue([
        nodo('a', { horizontal: { x: 1, y: 1 }, vertical: { x: 2, y: 2 } }),
        nodo('b', { vertical: { x: 3, y: 3 } }),
      ] as never);

      await servicio.guardarPosiciones(ACTOR, {
        orientacion: 'vertical',
        cambios: [{ id: 'a', posicion: null }, { id: 'b', posicion: null }],
      });

      expect(datosGuardados()).toEqual([
        ['a', { horizontal: { x: 1, y: 1 } }],
        ['b', Prisma.DbNull],
      ]);
    });
  });

  describe('reasignar (US-06: derivaciones con motivo)', () => {
    // Ahora se lee tambien la organizacion del proyecto, para no derivar la
    // tarea a alguien de otra empresa.
    const ACTIVIDAD = {
      id: 'A',
      proyectoId: 'p1',
      responsableId: USUARIO,
      proyecto: { organizacionId: 'org-1' },
    };

    it('rechaza derivar a quien ya es responsable', async () => {
      prisma.actividad.findFirst.mockResolvedValue(ACTIVIDAD as never);

      await expect(
        servicio.reasignar('A', ACTOR, { usuarioId: USUARIO, motivo: 'x' }),
      ).rejects.toThrow(/ya es responsable/i);
    });

    it('rechaza derivar a un usuario desactivado', async () => {
      prisma.actividad.findFirst.mockResolvedValue(ACTIVIDAD as never);
      prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: false } as never);

      await expect(
        servicio.reasignar('A', ACTOR, { usuarioId: 'u2', motivo: 'x' }),
      ).rejects.toThrow(/desactivado/i);
    });

    it('registra la derivacion con su motivo recortado', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce({ id: 'A' } as never); // el detalle() final
      prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: true } as never);
      prisma.miembroProyecto.findUnique.mockResolvedValue(null as never);
      prisma.$queryRaw.mockResolvedValue([] as never);

      await servicio.reasignar('A', ACTOR, {
        usuarioId: 'u2',
        motivo: '  se va de vacaciones  ',
      });

      expect(prisma.derivacion.create).toHaveBeenCalledWith({
        data: {
          actividadId: 'A',
          deUsuarioId: USUARIO,
          aUsuarioId: 'u2',
          motivo: 'se va de vacaciones',
        },
      });
    });

    it('suma al proyecto a quien recibe la tarea y no era miembro', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce({ id: 'A' } as never);
      prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: true } as never);
      prisma.miembroProyecto.findUnique.mockResolvedValue(null as never);
      prisma.$queryRaw.mockResolvedValue([] as never);

      await servicio.reasignar('A', ACTOR, { usuarioId: 'u2', motivo: 'x' });

      expect(prisma.miembroProyecto.create).toHaveBeenCalledWith({
        data: { proyectoId: 'p1', usuarioId: 'u2' },
      });
    });

    it('no duplica la membresia si ya pertenecia al proyecto', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce(ACTIVIDAD as never)
        .mockResolvedValueOnce({ id: 'A' } as never);
      prisma.usuario.findFirst.mockResolvedValue({ id: 'u2', activo: true } as never);
      prisma.miembroProyecto.findUnique.mockResolvedValue({
        usuarioId: 'u2',
      } as never);
      prisma.$queryRaw.mockResolvedValue([] as never);

      await servicio.reasignar('A', ACTOR, { usuarioId: 'u2', motivo: 'x' });

      expect(prisma.miembroProyecto.create).not.toHaveBeenCalled();
    });
  });

  describe('bloqueo secuencial de tareas hijas', () => {
    const GESTOR = {
      ...ACTOR,
      id: 'sup-1',
      rol: 'SUPERVISOR',
      permisos: ['nodos:editar', 'actividades:gestionar'],
    } as UsuarioActual;

    it('activa el candado secuencial en el nodo padre y registra auditoría', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce({
          id: 'padre-1',
          bloquearOrdenHijas: false,
          proyecto: { organizacionId: 'org-1' },
        } as never)
        .mockResolvedValueOnce({
          id: 'padre-1',
          bloquearOrdenHijas: true,
          actividadPadreId: null,
          proyecto: { nombre: 'P' },
          subtareas: [],
          responsable: { id: 'sup-1', nombreCompleto: 'Sup' },
          comentarios: [],
          audiosComentario: [],
          _count: { hijas: 2 },
        } as never);
      prisma.$queryRaw.mockResolvedValue([] as never);

      const res = await servicio.actualizarBloqueoHijas('padre-1', GESTOR, {
        bloquearOrdenHijas: true,
      });

      expect(prisma.actividad.update).toHaveBeenCalledWith({
        where: { id: 'padre-1' },
        data: { bloquearOrdenHijas: true },
      });
      expect(prisma.registroAuditoria.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            accion: 'ACTIVIDAD_BLOQUEO_SECUENCIAL',
            entidadId: 'padre-1',
          }),
        }),
      );
      expect(res.bloquearOrdenHijas).toBe(true);
      expect(res.totalHijas).toBe(2);
    });

    it('bloquea iniciar o completar la segunda hija mientras la primera no está COMPLETADA', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce({ id: 'padre-1', bloquearOrdenHijas: true } as never);
      prisma.actividad.findMany.mockResolvedValueOnce([
        { id: 'hija-1', titulo: 'Paso 1', estado: 'PENDIENTE' },
        { id: 'hija-2', titulo: 'Paso 2', estado: 'PENDIENTE' },
      ] as never);

      await expect(
        servicio.exigirDesbloqueadaPorSecuencia('hija-2', 'padre-1'),
      ).rejects.toThrow(/Paso 1/);
    });

    it('desbloquea la segunda hija cuando la primera ya fue COMPLETADA', async () => {
      prisma.actividad.findFirst
        .mockResolvedValueOnce({ id: 'padre-1', bloquearOrdenHijas: true } as never);
      prisma.actividad.findMany.mockResolvedValueOnce([
        { id: 'hija-1', titulo: 'Paso 1', estado: 'COMPLETADA' },
        { id: 'hija-2', titulo: 'Paso 2', estado: 'PENDIENTE' },
      ] as never);

      await expect(
        servicio.exigirDesbloqueadaPorSecuencia('hija-2', 'padre-1'),
      ).resolves.toBeUndefined();
    });

    it('lanza NotFoundException en actualizarBloqueoHijas si no existe o es de otra organizacion', async () => {
      prisma.actividad.findFirst.mockResolvedValueOnce(null as never);

      await expect(
        servicio.actualizarBloqueoHijas('padre-ajeno', GESTOR, {
          bloquearOrdenHijas: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('estadoBloqueoPorSecuencia responde no bloqueada sin padre o sin candado activo', async () => {
      await expect(
        servicio.estadoBloqueoPorSecuencia('hija-1', null),
      ).resolves.toEqual({
        bloqueada: false,
        prerequisitoId: null,
        prerequisitoTitulo: null,
      });

      prisma.actividad.findFirst.mockResolvedValueOnce({
        id: 'padre-1',
        bloquearOrdenHijas: false,
      } as never);

      await expect(
        servicio.estadoBloqueoPorSecuencia('hija-1', 'padre-1'),
      ).resolves.toEqual({
        bloqueada: false,
        prerequisitoId: null,
        prerequisitoTitulo: null,
      });
    });
  });

  describe('buscar', () => {
    it('retorna [] sin consultar la base si el texto tiene menos de 2 caracteres', async () => {
      expect(await servicio.buscar(ACTOR, '')).toEqual([]);
      expect(await servicio.buscar(ACTOR, '   a  ')).toEqual([]);
      expect(prisma.actividad.findMany).not.toHaveBeenCalled();
    });

    it('filtra por organizacion, excluye eliminados y mapea el formato esperado para admin/supervisor', async () => {
      const supervisor = { ...ACTOR, id: 'sup-1', rol: 'SUPERVISOR' } as UsuarioActual;
      prisma.actividad.findMany.mockResolvedValueOnce([
        {
          id: 'act-1',
          titulo: 'Diseñar login',
          estado: 'EN_PROGRESO',
          proyectoId: 'proy-1',
          proyecto: { nombre: 'Portal Web' },
          responsable: { nombreCompleto: 'Ana Perez' },
        },
      ] as never);

      const res = await servicio.buscar(supervisor, '  login ');

      expect(prisma.actividad.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 15,
          where: expect.objectContaining({
            eliminadoEn: null,
            proyecto: { eliminadoEn: null, organizacionId: 'org-1' },
            OR: [
              { titulo: { contains: 'login', mode: 'insensitive' } },
              { descripcion: { contains: 'login', mode: 'insensitive' } },
            ],
          }),
        }),
      );
      expect(res).toEqual([
        {
          id: 'act-1',
          titulo: 'Diseñar login',
          estado: 'EN_PROGRESO',
          proyectoId: 'proy-1',
          proyectoNombre: 'Portal Web',
          responsableNombre: 'Ana Perez',
        },
      ]);
    });

    it('para ADMINISTRADOR busca en toda su organizacion y para SUPER_ADMIN omite filtro de organizacion', async () => {
      const admin = { ...ACTOR, id: 'adm-1', rol: 'ADMINISTRADOR' } as UsuarioActual;
      prisma.actividad.findMany.mockResolvedValueOnce([] as never);
      await servicio.buscar(admin, 'reporte');
      expect(prisma.actividad.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            eliminadoEn: null,
            proyecto: { eliminadoEn: null, organizacionId: 'org-1' },
          }),
        }),
      );

      const superAdmin = {
        ...ACTOR,
        id: 'sa-1',
        rol: 'SUPER_ADMIN',
        organizacionId: null,
      } as UsuarioActual;
      prisma.actividad.findMany.mockResolvedValueOnce([] as never);
      await servicio.buscar(superAdmin, 'reporte');
      expect(prisma.actividad.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            eliminadoEn: null,
            proyecto: { eliminadoEn: null },
          }),
        }),
      );
    });

    it('restringe la busqueda de un trabajador a sus tareas o proyectos donde participa', async () => {
      prisma.actividad.findMany.mockResolvedValueOnce([] as never);

      await servicio.buscar(ACTOR, 'factura');

      expect(prisma.actividad.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            eliminadoEn: null,
            proyecto: { eliminadoEn: null, organizacionId: 'org-1' },
            AND: [
              {
                OR: [
                  { responsableId: ACTOR.id },
                  { proyecto: { propietarioId: ACTOR.id } },
                  { proyecto: { miembros: { some: { usuarioId: ACTOR.id } } } },
                ],
              },
              {
                OR: [
                  { titulo: { contains: 'factura', mode: 'insensitive' } },
                  { descripcion: { contains: 'factura', mode: 'insensitive' } },
                ],
              },
            ],
          }),
        }),
      );
    });
  });
});
