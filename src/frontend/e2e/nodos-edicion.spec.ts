import { expect, test } from '@playwright/test';
import { instalarEntornoPrueba } from './helpers/mockApi';

test.describe('Mapa de nodos — modo edicion y creacion de tareas', () => {
  test('evita abrir el menu del nodo raiz en modo edicion y evita doble creacion al agregar tareas', async ({
    page,
  }) => {
    const rastreo = await instalarEntornoPrueba(page);

    await page.goto('/nodos?proyectoId=p-1&nombre=Proyecto%20Alfa');
    const botonRaiz = page.getByRole('button', { name: /Proyecto Alfa/ });
    await expect(botonRaiz).toBeVisible();

    // 1. Activar modo edicion y validar que pasar el mouse sobre la raiz no abre el menu.
    await page.getByRole('button', { name: 'Editar mapa' }).click();
    await expect(page.getByRole('button', { name: 'Listo' })).toBeVisible();
    await botonRaiz.hover();
    await expect(page.getByRole('group', { name: 'Agregar al proyecto' })).toHaveCount(0);

    // 2. Salir de edicion y crear una tarea nueva desde el nodo raiz (1 sola llamada POST).
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page.getByRole('button', { name: 'Editar mapa' })).toBeVisible();

    await botonRaiz.click();
    await expect(page.getByRole('group', { name: 'Agregar al proyecto' })).toBeVisible();
    await page.getByRole('button', { name: /Nueva tarea/ }).click();

    const inputRaiz = page.getByLabel('Título de la nueva tarea');
    await expect(inputRaiz).toBeVisible();
    await inputRaiz.fill('Tarea desde raiz E2E');
    await page.getByRole('button', { name: 'Crear', exact: true }).click();

    await expect(page.locator('.react-flow__node-tarea', { hasText: 'Tarea desde raiz E2E' })).toBeVisible();
    expect(rastreo.llamadasPostActividad).toHaveLength(1);
    expect(rastreo.llamadasPostActividad[0]?.titulo).toBe('Tarea desde raiz E2E');

    // 3. Crear subtarea en nodo hijo: Escape cancela sin POST, Enter crea exactamente 1 vez.
    const nodoInicial = page.locator('.react-flow__node-tarea', { hasText: 'Tarea inicial' });
    await nodoInicial.hover();
    await nodoInicial.getByTitle('Agregar tarea hija').click();

    const inputHija = nodoInicial.getByPlaceholder('Nueva tarea…');
    await inputHija.fill('No debe crearse');
    await inputHija.press('Escape');
    await expect(inputHija).toHaveCount(0);
    expect(rastreo.llamadasPostActividad).toHaveLength(1);

    await nodoInicial.hover();
    await nodoInicial.getByTitle('Agregar tarea hija').click();
    await nodoInicial.getByPlaceholder('Nueva tarea…').fill('Subtarea hija E2E');
    await nodoInicial.getByPlaceholder('Nueva tarea…').press('Enter');

    await expect(page.locator('.react-flow__node-tarea', { hasText: 'Subtarea hija E2E' })).toBeVisible();
    expect(rastreo.llamadasPostActividad).toHaveLength(2);
    expect(rastreo.llamadasPostActividad[1]?.actividadPadreId).toBe('act-1');
  });

  test('permite arrastrar un nodo en modo edicion y deshacer/rehacer con Ctrl+Z / Ctrl+Y', async ({
    page,
  }) => {
    const rastreo = await instalarEntornoPrueba(page);

    await page.goto('/nodos?proyectoId=p-1&nombre=Proyecto%20Alfa');
    await page.getByRole('button', { name: 'Editar mapa' }).click();

    await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Rehacer' })).toBeDisabled();

    const nodoInicial = page.locator('.react-flow__node-tarea', { hasText: 'Tarea inicial' });
    await expect(nodoInicial).toBeVisible();
    const caja = await nodoInicial.boundingBox();
    expect(caja).not.toBeNull();

    await page.mouse.move(caja!.x + caja!.width / 2, caja!.y + caja!.height / 2);
    await page.mouse.down();
    await page.mouse.move(caja!.x + caja!.width / 2 + 120, caja!.y + caja!.height / 2 + 80, {
      steps: 10,
    });
    await page.mouse.up();

    await expect.poll(() => rastreo.llamadasPatchPosiciones.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Deshacer' })).toBeEnabled();

    await page.keyboard.press('Control+z');
    await expect.poll(() => rastreo.llamadasPatchPosiciones.length).toBe(2);
    await expect(page.getByRole('button', { name: 'Rehacer' })).toBeEnabled();

    await page.keyboard.press('Control+y');
    await expect.poll(() => rastreo.llamadasPatchPosiciones.length).toBe(3);

    expect(rastreo.erroresPagina).toEqual([]);
    expect(rastreo.respuestas5xx).toEqual([]);
  });
});
