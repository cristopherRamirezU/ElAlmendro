import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

describe('queryKeys y QueryClient', () => {
  it('genera claves estables y segmentadas por dominio', () => {
    expect(queryKeys.proyectosMios).toEqual(['proyectos', 'mios']);
    expect(queryKeys.nodos('p-1')).toEqual(['nodos', 'p-1']);
    expect(queryKeys.reportes('7:org')).toEqual(['reportes', '7:org']);
    expect(queryKeys.usuarios('pagina=1')).toEqual(['usuarios', 'pagina=1']);
    expect(queryKeys.organizaciones('pagina=2')).toEqual(['organizaciones', 'pagina=2']);
  });

  it('deduplica peticiones concurrentes e invalida por clave y clear', async () => {
    const cliente = new QueryClient({
      defaultOptions: { queries: { staleTime: 15_000 } },
    });

    let llamadas = 0;
    const cargar = async () => {
      llamadas += 1;
      return { total: 4 };
    };

    const [r1, r2] = await Promise.all([
      cliente.fetchQuery({ queryKey: queryKeys.proyectosMios, queryFn: cargar }),
      cliente.fetchQuery({ queryKey: queryKeys.proyectosMios, queryFn: cargar }),
    ]);

    expect(llamadas).toBe(1);
    expect(r1).toEqual({ total: 4 });
    expect(r2).toEqual({ total: 4 });

    cliente.setQueryData(queryKeys.nodos('p1'), { actividades: [] });
    expect(cliente.getQueryData(queryKeys.nodos('p1'))).toEqual({ actividades: [] });

    await cliente.invalidateQueries({ queryKey: queryKeys.nodos('p1') });
    expect(cliente.getQueryState(queryKeys.nodos('p1'))?.isInvalidated).toBe(true);

    cliente.clear();
    expect(cliente.getQueryData(queryKeys.proyectosMios)).toBeUndefined();
    expect(cliente.getQueryData(queryKeys.nodos('p1'))).toBeUndefined();
  });
});
