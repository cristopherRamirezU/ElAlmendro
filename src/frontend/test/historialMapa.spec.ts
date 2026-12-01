import {
  LIMITE_HISTORIAL,
  agregarAlHistorial,
  extraerParaDeshacer,
  extraerParaRehacer,
  podarHistorialPorNodos,
  type EntradaHistorial,
} from '@/components/nodos/hooks/useHistorialMapa';

function entradaPos(id: string, x: number): EntradaHistorial {
  return {
    tipo: 'posiciones',
    antes: { orientacion: 'horizontal', cambios: [{ id, posicion: { x: 0, y: 0 } }] },
    despues: { orientacion: 'horizontal', cambios: [{ id, posicion: { x, y: 10 } }] },
  };
}

function entradaLados(destinoId: string): EntradaHistorial {
  return {
    tipo: 'lados',
    orientacion: 'horizontal',
    destinoId,
    antes: null,
    despues: { salida: 'right', entrada: 'left' },
  };
}

describe('useHistorialMapa helpers', () => {
  it('mantiene un maximo de 50 entradas y limpia el futuro al registrar', () => {
    let hist: EntradaHistorial[] = [];
    let fut: EntradaHistorial[] = [entradaLados('f1')];

    for (let i = 0; i < LIMITE_HISTORIAL + 5; i += 1) {
      const res = agregarAlHistorial(hist, entradaPos(`n-${i}`, i));
      hist = res.historial;
      fut = res.futuro;
    }

    expect(hist).toHaveLength(LIMITE_HISTORIAL);
    expect(fut).toEqual([]);
    expect((hist[0] as Extract<EntradaHistorial, { tipo: 'posiciones' }>).despues.cambios[0].id).toBe('n-5');
  });

  it('deshacer y rehacer mueven la entrada entre pilas conservando orden LIFO', () => {
    const e1 = entradaPos('a1', 10);
    const e2 = entradaLados('a2');
    const h0 = [e1, e2];

    const u1 = extraerParaDeshacer(h0, []);
    expect(u1.entrada).toBe(e2);
    expect(u1.historial).toEqual([e1]);
    expect(u1.futuro).toEqual([e2]);

    const r1 = extraerParaRehacer(u1.historial, u1.futuro);
    expect(r1.entrada).toBe(e2);
    expect(r1.historial).toEqual([e1, e2]);
    expect(r1.futuro).toEqual([]);
  });

  it('podarHistorialPorNodos elimina entradas de posicion o lados que toquen nodos borrados', () => {
    const lista: EntradaHistorial[] = [
      entradaPos('n1', 10),
      entradaPos('n2', 20),
      entradaLados('n1'),
      entradaLados('n3'),
    ];
    const podado = podarHistorialPorNodos(lista, new Set(['n1']));
    expect(podado).toHaveLength(2);
    expect(podado[0].tipo).toBe('posiciones');
    expect(podado[1].tipo).toBe('lados');
  });
});
