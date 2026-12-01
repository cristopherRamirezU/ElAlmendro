-- Script de diagnostico manual para validar uso de indices tras aplicar
-- la migracion `20261201120000_indices_optimizacion`.
-- Ejecutar en psql o Adminer reemplazando los UUID y fechas por valores reales.

-- 1. Dashboard: sesiones abiertas o iniciadas en el rango UTC del dia/semana
EXPLAIN (ANALYZE, BUFFERS)
SELECT s.id, s."actividadId", s."usuarioId", s."inicioEn", s."terminoEn", s.estado
FROM sesiones_trabajo s
INNER JOIN usuarios u ON u.id = s."usuarioId"
WHERE u."organizacionId" = '00000000-0000-0000-0000-000000000000'::uuid
  AND s."inicioEn" >= NOW() - INTERVAL '7 days'
  AND s."inicioEn" < NOW();

-- 2. Mapa de nodos: actividades activas de un proyecto + orden de arbol
EXPLAIN (ANALYZE, BUFFERS)
SELECT a.id, a."actividadPadreId", a.titulo, a.estado, a.orden, a."posicionNodo", a."ladosLinea"
FROM actividades a
WHERE a."proyectoId" = '00000000-0000-0000-0000-000000000000'::uuid
  AND a."eliminadoEn" IS NULL
ORDER BY a."actividadPadreId", a.orden, a."creadoEn";

-- 3. Mapa de nodos: conteo agrupado de subtareas del proyecto
EXPLAIN (ANALYZE, BUFFERS)
SELECT st."actividadId", st.completada, COUNT(*)
FROM subtareas st
INNER JOIN actividades a ON a.id = st."actividadId"
WHERE a."proyectoId" = '00000000-0000-0000-0000-000000000000'::uuid
  AND a."eliminadoEn" IS NULL
GROUP BY st."actividadId", st.completada;

-- 4. Calendario y Reportes: jornadas y sesiones en ventana mensual
EXPLAIN (ANALYZE, BUFFERS)
SELECT j.id, j."usuarioId", j."inicioEn", j."terminoEn", j.estado
FROM jornadas j
WHERE j."organizacionId" = '00000000-0000-0000-0000-000000000000'::uuid
  AND j."inicioEn" >= NOW() - INTERVAL '31 days'
  AND j."inicioEn" < NOW();

EXPLAIN (ANALYZE, BUFFERS)
SELECT t."sesionId", SUM(t."duracionSegundos") AS segundos
FROM tramos_sesion t
INNER JOIN sesiones_trabajo s ON s.id = t."sesionId"
WHERE s."inicioEn" >= NOW() - INTERVAL '31 days'
  AND s."inicioEn" < NOW()
GROUP BY t."sesionId";
