-- Indices de rendimiento para consultas calientes en dashboard, nodos, chat, historial y notificaciones.

CREATE INDEX IF NOT EXISTS "actividades_actividadPadreId_eliminadoEn_orden_idx" ON "actividades"("actividadPadreId", "eliminadoEn", "orden");

CREATE INDEX IF NOT EXISTS "derivaciones_ocurridoEn_idx" ON "derivaciones"("ocurridoEn");
CREATE INDEX IF NOT EXISTS "derivaciones_deUsuarioId_idx" ON "derivaciones"("deUsuarioId");
CREATE INDEX IF NOT EXISTS "derivaciones_aUsuarioId_idx" ON "derivaciones"("aUsuarioId");

CREATE INDEX IF NOT EXISTS "sesiones_trabajo_estado_inicioEn_idx" ON "sesiones_trabajo"("estado", "inicioEn");
CREATE INDEX IF NOT EXISTS "sesiones_trabajo_actividadId_estado_idx" ON "sesiones_trabajo"("actividadId", "estado");
CREATE INDEX IF NOT EXISTS "sesiones_trabajo_actividadId_inicioEn_idx" ON "sesiones_trabajo"("actividadId", "inicioEn");

CREATE INDEX IF NOT EXISTS "tramos_sesion_inicioEn_idx" ON "tramos_sesion"("inicioEn");

CREATE INDEX IF NOT EXISTS "audios_comentario_autorId_idx" ON "audios_comentario"("autorId");

CREATE INDEX IF NOT EXISTS "evidencias_actividadId_eliminadaEn_subidaEn_idx" ON "evidencias"("actividadId", "eliminadaEn", "subidaEn");
CREATE INDEX IF NOT EXISTS "evidencias_subidaPorId_idx" ON "evidencias"("subidaPorId");

CREATE INDEX IF NOT EXISTS "comentarios_autorId_idx" ON "comentarios"("autorId");

CREATE INDEX IF NOT EXISTS "registros_auditoria_organizacionId_tipoEntidad_ocurridoEn_idx" ON "registros_auditoria"("organizacionId", "tipoEntidad", "ocurridoEn");
CREATE INDEX IF NOT EXISTS "registros_auditoria_ocurridoEn_idx" ON "registros_auditoria"("ocurridoEn");
CREATE INDEX IF NOT EXISTS "registros_auditoria_actorId_idx" ON "registros_auditoria"("actorId");

CREATE INDEX IF NOT EXISTS "mensajes_chat_receptorId_emisorId_creadoEn_idx" ON "mensajes_chat"("receptorId", "emisorId", "creadoEn");
CREATE INDEX IF NOT EXISTS "mensajes_chat_organizacionId_receptorId_creadoEn_idx" ON "mensajes_chat"("organizacionId", "receptorId", "creadoEn");

CREATE INDEX IF NOT EXISTS "notificaciones_usuarioId_creadoEn_idx" ON "notificaciones"("usuarioId", "creadoEn");
