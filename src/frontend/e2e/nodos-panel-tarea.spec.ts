import { expect, test } from '@playwright/test';
import { instalarEntornoPrueba } from './helpers/mockApi';

test.describe('Panel de detalle de tarea en mapa de nodos', () => {
  test('abre el detalle usando las evidencias del endpoint unificado sin llamar GET /evidencias', async ({
    page,
  }) => {
    const rastreo = await instalarEntornoPrueba(page);

    await page.goto('/nodos?proyectoId=p-1&nombre=Proyecto%20Alfa');
    const nodoInicial = page.locator('.react-flow__node-tarea', { hasText: 'Tarea inicial' });
    await expect(nodoInicial).toBeVisible();

    await nodoInicial.click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Preparar arquitectura base del mapa')).toBeVisible();
    await expect(page.getByText('captura-inicial.png')).toBeVisible();

    // Evita llamada duplicada al abrir el detalle de tarea.
    expect(rastreo.llamadasGetEvidencias).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    expect(rastreo.erroresPagina).toEqual([]);
    expect(rastreo.respuestas5xx).toEqual([]);
  });
});
