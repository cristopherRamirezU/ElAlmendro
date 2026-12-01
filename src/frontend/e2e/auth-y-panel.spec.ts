import { expect, test } from '@playwright/test';
import { instalarEntornoPrueba } from './helpers/mockApi';

test.describe('Panel principal y navegacion al mapa', () => {
  test('carga proyectos y navega a /nodos sin errores de consola ni 5xx', async ({ page }) => {
    const rastreo = await instalarEntornoPrueba(page);

    await page.goto('/panel');
    await expect(page.getByRole('group', { name: 'Modo de visualización de proyectos' })).toBeVisible();

    await page.getByRole('button', { name: 'Resumen' }).click();
    await expect(page.getByRole('heading', { name: 'Proyecto Alfa' }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Ir al mapa de nodos' }).click();
    await expect(page).toHaveURL(/\/nodos\?proyectoId=p-1/);
    await expect(page.getByRole('button', { name: /Proyecto Alfa/ })).toBeVisible();

    expect(rastreo.erroresPagina).toEqual([]);
    expect(rastreo.respuestas5xx).toEqual([]);
  });
});
