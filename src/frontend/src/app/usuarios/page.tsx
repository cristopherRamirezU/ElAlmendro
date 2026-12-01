'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  PermisoCodigo,
  PERMISOS,
  PERMISOS_EXTRA,
  Rol,
  ROLES_CATALOGO,
  ROLES_CON_PERMISOS_EXTRA,
} from '@/lib/rbac';
import Marco from '@/components/Marco';
import Selector, { type OpcionSelector } from '@/components/ui/Selector';
import SelectorZona from '@/components/ui/SelectorZona';
import Modal from '@/components/ui/Modal';
import ModalConfirmacion from '@/components/ui/ModalConfirmacion';
import { EsqueletoTabla } from '@/components/ui/Esqueleto';
import TooltipAyuda from '@/components/ui/TooltipAyuda';
import { useToast } from '@/components/ui/Toast';
import { api, ErrorApi, Paginado, RolCatalogoItem, UsuarioItem } from '@/lib/api';
import { iniciales } from '@/lib/formato';
import { useSesion } from '@/lib/sesion';
import { useColorPrimario } from '@/lib/color';
import { AYUDA_CONTRASENA, CONTRASENA_MAXIMO } from '@/lib/contrasena';

export default function UsuariosPage() {
  return (
    <Marco
      activo="/usuarios"
      titulo="Administración de Usuarios y Roles"
      subtitulo="Gestión del equipo de trabajo y control de permisos (RBAC)"
    >
      <ContenidoUsuarios />
    </Marco>
  );
}

function ContenidoUsuarios() {
  const router = useRouter();
  const sesionActual = useSesion();
  const colorPrimario = useColorPrimario();

  // Al estar dentro de Marco, sesionActual ya viene resuelto desde ContextoSesion.Provider
  const esAdmin = sesionActual?.rol === 'ADMINISTRADOR' || sesionActual?.rol === 'SUPER_ADMIN';
  const puedeVer = sesionActual?.permisos?.includes(PERMISOS.USUARIOS_VER) ?? false;
  const puedeGestionar = sesionActual?.permisos?.includes(PERMISOS.USUARIOS_GESTIONAR) ?? false;

  const [usuarios, setUsuarios] = useState<UsuarioItem[]>([]);
  const [rolesCatalogo, setRolesCatalogo] = useState<RolCatalogoItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [mensaje, setMensaje] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);

  // Filtros y paginación
  const [busqueda, setBusqueda] = useState('');
  const [busquedaDebounced, setBusquedaDebounced] = useState('');
  const [filtroRol, setFiltroRol] = useState<string>('TODOS');
  const [filtroEstado, setFiltroEstado] = useState<string>('TODOS');
  const [pagina, setPagina] = useState(1);
  const [totalUsuarios, setTotalUsuarios] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const seqRef = useRef(0);
  const rolesCargadosRef = useRef(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setBusquedaDebounced(busqueda);
      setPagina(1);
    }, 300);
    return () => window.clearTimeout(id);
  }, [busqueda]);

  // Modales y menu contextual
  const [modalCrearAbierto, setModalCrearAbierto] = useState(false);
  const [usuarioEditando, setUsuarioEditando] = useState<UsuarioItem | null>(null);
  const [menuAbiertoId, setMenuAbiertoId] = useState<string | null>(null);
  const [usuarioPorConfirmar, setUsuarioPorConfirmar] = useState<{
    usuario: UsuarioItem;
    accion: 'toggle' | 'eliminar';
  } | null>(null);
  const [procesandoConfirmacion, setProcesandoConfirmacion] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (!menuAbiertoId) return;
    const cerrar = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-menu-usuario]')) setMenuAbiertoId(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuAbiertoId(null);
    };
    document.addEventListener('mousedown', cerrar);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', cerrar);
      window.removeEventListener('keydown', esc);
    };
  }, [menuAbiertoId]);

  const cargarDatos = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      setCargando(true);
      const q = new URLSearchParams();
      q.set('pagina', String(pagina));
      q.set('limite', '25');
      if (filtroRol !== 'TODOS') q.set('rol', filtroRol);
      if (filtroEstado === 'ACTIVOS') q.set('activo', 'true');
      if (filtroEstado === 'INACTIVOS') q.set('activo', 'false');
      if (busquedaDebounced.trim()) q.set('q', busquedaDebounced.trim());

      const [resUsuarios, roles] = await Promise.all([
        api.get<Paginado<UsuarioItem>>(`/usuarios?${q.toString()}`),
        rolesCargadosRef.current
          ? Promise.resolve<RolCatalogoItem[] | null>(null)
          : api.get<RolCatalogoItem[]>('/usuarios/roles'),
      ]);
      if (seq !== seqRef.current) return;
      setUsuarios(resUsuarios.items);
      setTotalUsuarios(resUsuarios.total);
      setTotalPaginas(resUsuarios.totalPaginas);
      if (roles !== null) {
        rolesCargadosRef.current = true;
        setRolesCatalogo(roles.length ? roles : (ROLES_CATALOGO as any));
      }
    } catch (err) {
      if (seq !== seqRef.current) return;
      if (err instanceof ErrorApi && err.estado === 401) {
        router.replace('/login');
        return;
      }
      setMensaje({
        tipo: 'error',
        texto: err instanceof ErrorApi ? err.message : 'Error al conectar con la API de usuarios.',
      });
    } finally {
      if (seq === seqRef.current) setCargando(false);
    }
  }, [router, pagina, filtroRol, filtroEstado, busquedaDebounced]);

  useEffect(() => {
    if (puedeVer) {
      cargarDatos();
    }
  }, [puedeVer, cargarDatos]);

  // Si el usuario no tiene permisos para ver este módulo
  if (!puedeVer) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/30 bg-[var(--tf-superficie)] p-8 text-center shadow-sm backdrop-blur">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-rose-500/10 text-lg font-bold text-[var(--tf-acento-rojo)]">
          ✕
        </div>
        <h2 className="text-lg font-bold text-[var(--tf-texto)]">Acceso Restringido</h2>
        <p className="mt-1 text-sm text-[var(--tf-texto-tenue)]">
          No posees los permisos necesarios para administrar usuarios ni roles del sistema.
        </p>
        <button
          onClick={() => router.push('/panel')}
          className="mt-5 rounded-xl border border-[var(--tf-borde-fuerte)] bg-[var(--tf-hover)] px-5 py-2.5 text-sm font-semibold text-[var(--tf-texto)] transition hover:bg-[var(--tf-borde)]"
        >
          Volver a mis actividades
        </button>
      </div>
    );
  }

  // Listado filtrado y paginado desde el servidor
  const usuariosFiltrados = usuarios;
  const sinFiltros = filtroRol === 'TODOS' && filtroEstado === 'TODOS' && !busquedaDebounced.trim();
  const mostrarConteosRol = sinFiltros && totalPaginas === 1;

  // Métricas locales cuando todo el catálogo cabe en una página sin filtrar
  const metricas = {
    total: sinFiltros ? totalUsuarios : usuarios.length,
    admins: usuarios.filter((u) => u.rol === 'ADMINISTRADOR').length,
    supervisores: usuarios.filter((u) => u.rol === 'SUPERVISOR').length,
    trabajadores: usuarios.filter((u) => u.rol === 'TRABAJADOR').length,
    activos: usuarios.filter((u) => u.activo).length,
  };

  async function confirmarAccionUsuario() {
    if (!usuarioPorConfirmar) return;
    const { usuario: u, accion } = usuarioPorConfirmar;
    setProcesandoConfirmacion(true);
    try {
      if (accion === 'toggle') {
        const nuevoEstado = !u.activo;
        await api.patch(`/usuarios/${u.id}`, { activo: nuevoEstado });
        setUsuarioPorConfirmar(null);
        toast({
          tipo: 'exito',
          titulo: nuevoEstado ? 'Usuario reactivado' : 'Usuario desactivado',
          descripcion: `${u.nombreCompleto} ahora está ${nuevoEstado ? 'activo' : 'inactivo'}.`,
          duracionMs: 7000,
          accion: {
            etiqueta: 'Deshacer',
            alHacer: async () => {
              await api.patch(`/usuarios/${u.id}`, { activo: u.activo });
              await cargarDatos();
            },
          },
        });
        await cargarDatos();
      } else {
        const res = await api.delete<{ ok: boolean; mensaje?: string }>(`/usuarios/${u.id}`);
        setUsuarioPorConfirmar(null);
        setMensaje({
          tipo: 'exito',
          texto: res?.mensaje || `Usuario ${u.nombreCompleto} procesado exitosamente.`,
        });
        await cargarDatos();
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof ErrorApi
            ? err.message
            : accion === 'toggle'
              ? 'No se pudo actualizar el estado del usuario.'
              : 'No se pudo eliminar al usuario.',
      });
      setUsuarioPorConfirmar(null);
    } finally {
      setProcesandoConfirmacion(false);
    }
  }

  return (
    <>
      {mensaje && (
        <div
          role="alert"
          className={`mb-5 flex items-center justify-between rounded-xl border p-4 text-sm ${
            mensaje.tipo === 'exito'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-[var(--tf-acento-verde)]'
              : 'border-rose-500/30 bg-rose-500/10 text-[var(--tf-acento-rojo)]'
          }`}
        >
          <span>{mensaje.texto}</span>
          <button
            onClick={() => setMensaje(null)}
            className="text-xs font-bold uppercase opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {sesionActual?.rol === 'SUPERVISOR' && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-[var(--tf-acento-azul)]">
          <div className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-sky-500/20 font-bold text-[var(--tf-acento-azul)]">
            i
          </div>
          <div>
            <span className="font-semibold">Modo Supervisor:</span> Tienes autorización para supervisar las operaciones del área y gestionar a los trabajadores a tu cargo. Las cuentas de administradores y la configuración crítica del sistema están protegidas.
          </div>
        </div>
      )}

      {/* -------------------- Píldoras-filtro rápidas (reemplazan 5 tarjetas KPI) -------------------- */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              {
                id: 'TODOS',
                texto: 'Todos',
                conteo: sinFiltros ? totalUsuarios : undefined,
                activo: filtroRol === 'TODOS' && filtroEstado === 'TODOS',
                onClick: () => {
                  setFiltroRol('TODOS');
                  setFiltroEstado('TODOS');
                  setPagina(1);
                },
              },
              {
                id: 'ADMINISTRADOR',
                texto: 'Administradores',
                conteo: mostrarConteosRol ? metricas.admins : undefined,
                activo: filtroRol === 'ADMINISTRADOR',
                onClick: () => {
                  setFiltroRol('ADMINISTRADOR');
                  setFiltroEstado('TODOS');
                  setPagina(1);
                },
              },
              {
                id: 'SUPERVISOR',
                texto: 'Supervisores',
                conteo: mostrarConteosRol ? metricas.supervisores : undefined,
                activo: filtroRol === 'SUPERVISOR',
                onClick: () => {
                  setFiltroRol('SUPERVISOR');
                  setFiltroEstado('TODOS');
                  setPagina(1);
                },
              },
              {
                id: 'TRABAJADOR',
                texto: 'Trabajadores',
                conteo: mostrarConteosRol ? metricas.trabajadores : undefined,
                activo: filtroRol === 'TRABAJADOR',
                onClick: () => {
                  setFiltroRol('TRABAJADOR');
                  setFiltroEstado('TODOS');
                  setPagina(1);
                },
              },
              {
                id: 'INACTIVOS',
                texto: 'Inactivos',
                conteo: mostrarConteosRol ? metricas.total - metricas.activos : undefined,
                activo: filtroEstado === 'INACTIVOS',
                onClick: () => {
                  setFiltroRol('TODOS');
                  setFiltroEstado('INACTIVOS');
                  setPagina(1);
                },
              },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={p.onClick}
              style={
                p.activo
                  ? { borderColor: colorPrimario, backgroundColor: `${colorPrimario}1f` }
                  : undefined
              }
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-medium transition ${
                p.activo
                  ? 'text-[var(--tf-texto)]'
                  : 'border-[var(--tf-borde)] bg-[var(--tf-superficie)] text-[var(--tf-texto-tenue)] hover:text-[var(--tf-texto)]'
              }`}
            >
              <span>{p.texto}</span>
              {p.conteo !== undefined && (
                <span className="rounded-full bg-[var(--tf-hover)] px-1.5 py-0.5 font-mono text-[10px]">
                  {p.conteo}
                </span>
              )}
            </button>
          ))}
        </div>

        {puedeGestionar && (
          <button
            onClick={() => setModalCrearAbierto(true)}
            style={{ backgroundColor: colorPrimario }}
            className="tf-shimmer-cta flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110"
          >
            <span className="text-base leading-none">+</span>
            <span>Nuevo Usuario</span>
          </button>
        )}
      </div>

      {/* -------------------- Barra de búsqueda y tabla -------------------- */}
      <section className="tf-card-pro tf-enter overflow-visible rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--tf-borde)] p-3.5">
          <div className="flex min-w-[16rem] flex-1 items-center gap-2 rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-xs text-[var(--tf-texto)] focus-within:border-sky-400 sm:max-w-sm">
            <svg className="h-4 w-4 text-[var(--tf-texto-suave)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
            </svg>
            <input
              id="buscar-usuario"
              name="buscarUsuario"
              type="text"
              placeholder="Buscar por nombre o correo…"
              aria-label="Buscar usuario por nombre o correo"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full bg-transparent outline-none placeholder:text-[var(--tf-texto-suave)]"
            />
            {busqueda && (
              <button onClick={() => setBusqueda('')} className="text-xs text-[var(--tf-texto-tenue)] hover:text-[var(--tf-texto)]">
                ✕
              </button>
            )}
          </div>
          <span className="text-xs text-[var(--tf-texto-suave)]">
            {totalUsuarios} usuario(s)
          </span>
        </div>

        {cargando ? (
          <EsqueletoTabla filas={5} columnas={5} />
        ) : usuariosFiltrados.length === 0 ? (
          <div className="py-16 text-center text-sm text-[var(--tf-texto-suave)]">
            No se encontraron usuarios con los criterios de búsqueda especificados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-[var(--tf-texto-tenue)]">
              <thead className="border-b border-[var(--tf-borde)] bg-[var(--tf-hover)] text-[11px] font-semibold uppercase tracking-wider text-[var(--tf-texto-suave)]">
                <tr>
                  <th className="px-6 py-3">Usuario</th>
                  <th className="px-6 py-3">Rol y Permisos</th>
                  <th className="px-6 py-3">Estado</th>
                  <th className="px-6 py-3">Zona Horaria</th>
                  <th className="px-6 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--tf-borde)]">
                {usuariosFiltrados.map((u) => {
                  const esPropiaCuenta = sesionActual?.id === u.id;
                  const menuAbierto = menuAbiertoId === u.id;
                  return (
                    <tr key={u.id} className="transition hover:bg-[var(--tf-hover)]">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div
                            style={{ backgroundColor: `${colorPrimario}22`, color: colorPrimario }}
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-bold"
                          >
                            {iniciales(u.nombreCompleto)}
                          </div>
                          <div>
                            <p className="font-semibold text-[var(--tf-texto)]">
                              {u.nombreCompleto}
                              {esPropiaCuenta && (
                                <span className="ml-2 rounded-md bg-[var(--tf-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--tf-texto-tenue)]">
                                  Tú
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[var(--tf-texto-suave)]">{u.email}</p>
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <BadgeRol rol={u.rol} />
                        <p className="mt-1 font-mono text-[11px] text-[var(--tf-texto-suave)]">
                          {u.permisos?.length ?? 0} permiso(s)
                        </p>
                        {ROLES_CON_PERMISOS_EXTRA.includes(u.rol) && (u.permisosExtra?.length ?? 0) > 0 && (
                          <p
                            className="mt-1 inline-flex rounded-md border border-sky-500/30 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--tf-acento-azul)]"
                            title={PERMISOS_EXTRA.filter((p) => u.permisosExtra?.includes(p.codigo))
                              .map((p) => p.nombre)
                              .join(', ')}
                          >
                            +{u.permisosExtra!.length} extra
                          </p>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        {u.activo ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tf-acento-verde)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Activo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tf-texto-suave)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                            Inactivo
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 font-mono text-xs text-[var(--tf-texto-tenue)]">
                        {u.zonaHoraria || 'America/Santiago'}
                      </td>

                      <td className="px-6 py-4 text-right">
                        {puedeGestionar && (
                          <div className="flex items-center justify-end gap-1.5">
                            {esAdmin || u.rol === 'TRABAJADOR' ? (
                              <>
                                <button
                                  onClick={() => setUsuarioEditando(u)}
                                  className="rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-hover)] px-3 py-1.5 text-xs font-medium text-[var(--tf-texto)] transition hover:border-[var(--tf-borde-fuerte)]"
                                >
                                  Editar
                                </button>

                                {!esPropiaCuenta && (
                                  <div data-menu-usuario className="relative">
                                    <button
                                      type="button"
                                      aria-label={`Más acciones para ${u.nombreCompleto}`}
                                      aria-expanded={menuAbierto}
                                      onClick={() => setMenuAbiertoId(menuAbierto ? null : u.id)}
                                      className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--tf-borde)] text-sm text-[var(--tf-texto-tenue)] transition hover:bg-[var(--tf-hover)] hover:text-[var(--tf-texto)]"
                                    >
                                      ⋯
                                    </button>
                                    {menuAbierto && (
                                      <div className="absolute right-0 top-9 z-30 w-40 rounded-xl border border-[var(--tf-borde-fuerte)] bg-[var(--tf-superficie-solida)] p-1 text-left text-xs shadow-2xl">
                                        <button
                                          onClick={() => {
                                            setMenuAbiertoId(null);
                                            setUsuarioPorConfirmar({ usuario: u, accion: 'toggle' });
                                          }}
                                          className={`w-full rounded-lg px-3 py-2 font-medium transition hover:bg-[var(--tf-hover)] ${
                                            u.activo ? 'text-[var(--tf-acento-ambar)]' : 'text-[var(--tf-acento-verde)]'
                                          }`}
                                        >
                                          {u.activo ? 'Desactivar' : 'Activar'}
                                        </button>
                                        {esAdmin && (
                                          <button
                                            onClick={() => {
                                              setMenuAbiertoId(null);
                                              setUsuarioPorConfirmar({ usuario: u, accion: 'eliminar' });
                                            }}
                                            className="w-full rounded-lg px-3 py-2 font-medium text-[var(--tf-acento-rojo)] transition hover:bg-rose-500/10"
                                          >
                                            Eliminar
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span className="rounded-lg bg-[var(--tf-hover)] px-2.5 py-1 text-xs font-medium text-[var(--tf-texto-suave)]">
                                Protegido
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {totalPaginas > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tf-borde)] px-6 py-3 text-xs text-[var(--tf-texto-tenue)]">
                <span>
                  {totalUsuarios} usuario(s) · Página {pagina} de {totalPaginas}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pagina <= 1}
                    onClick={() => setPagina((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-superficie)] px-3 py-1.5 font-medium text-[var(--tf-texto)] transition hover:bg-[var(--tf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={pagina >= totalPaginas}
                    onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                    className="rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-superficie)] px-3 py-1.5 font-medium text-[var(--tf-texto)] transition hover:bg-[var(--tf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* -------------------- Modal: Crear Usuario -------------------- */}
      {modalCrearAbierto && (
        <ModalCrearUsuario
          roles={rolesCatalogo}
          rolOperador={sesionActual?.rol}
          onCerrar={() => setModalCrearAbierto(false)}
          onGuardado={async () => {
            setModalCrearAbierto(false);
            setMensaje({ tipo: 'exito', texto: 'Usuario creado exitosamente.' });
            await cargarDatos();
          }}
        />
      )}

      {/* -------------------- Modal: Editar Usuario -------------------- */}
      {usuarioEditando && (
        <ModalEditarUsuario
          usuario={usuarioEditando}
          roles={rolesCatalogo}
          rolOperador={sesionActual?.rol}
          onCerrar={() => setUsuarioEditando(null)}
          onGuardado={async () => {
            setUsuarioEditando(null);
            setMensaje({ tipo: 'exito', texto: 'Usuario actualizado exitosamente.' });
            await cargarDatos();
          }}
        />
      )}

      <ModalConfirmacion
        abierto={usuarioPorConfirmar !== null}
        variante={usuarioPorConfirmar?.accion === 'eliminar' ? 'peligro' : 'advertencia'}
        titulo={
          usuarioPorConfirmar?.accion === 'eliminar'
            ? 'Eliminar usuario'
            : usuarioPorConfirmar?.usuario.activo
              ? 'Desactivar usuario'
              : 'Reactivar usuario'
        }
        descripcion={
          usuarioPorConfirmar?.accion === 'eliminar'
            ? `¿Seguro que deseas eliminar al usuario «${usuarioPorConfirmar.usuario.nombreCompleto}»?`
            : usuarioPorConfirmar
              ? `¿Deseas ${usuarioPorConfirmar.usuario.activo ? 'desactivar' : 'reactivar'} el acceso de «${usuarioPorConfirmar.usuario.nombreCompleto}»?`
              : ''
        }
        detalles={
          usuarioPorConfirmar?.accion === 'eliminar'
            ? [
                'Si posee historial de registros o sesiones, su acceso será revocado de forma segura.',
                'Si no posee registros previos, será eliminado permanentemente.',
              ]
            : undefined
        }
        etiquetaConfirmar={
          usuarioPorConfirmar?.accion === 'eliminar'
            ? 'Sí, eliminar'
            : usuarioPorConfirmar?.usuario.activo
              ? 'Sí, desactivar'
              : 'Sí, reactivar'
        }
        ocupado={procesandoConfirmacion}
        onConfirmar={confirmarAccionUsuario}
        onCancelar={() => setUsuarioPorConfirmar(null)}
      />
    </>
  );
}

// ------------------------------------------------------------- Componentes Auxiliares

function BadgeRol({ rol }: { rol: Rol }) {
  switch (rol) {
    case 'ADMINISTRADOR':
      return (
        <span className="inline-flex items-center rounded-lg border border-indigo-500/30 bg-indigo-500/12 px-2.5 py-1 text-xs font-semibold text-[var(--tf-acento-violeta)]">
          Administrador
        </span>
      );
    case 'SUPERVISOR':
      return (
        <span className="inline-flex items-center rounded-lg border border-sky-500/30 bg-sky-500/12 px-2.5 py-1 text-xs font-semibold text-[var(--tf-acento-azul)]">
          Supervisor
        </span>
      );
    case 'TRABAJADOR':
    default:
      return (
        <span className="inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-xs font-semibold text-[var(--tf-acento-verde)]">
          Trabajador
        </span>
      );
  }
}

// ------------------------------------------------------------- Modal: Crear Usuario

function ModalCrearUsuario({
  roles,
  rolOperador,
  onCerrar,
  onGuardado,
}: {
  roles: RolCatalogoItem[];
  rolOperador?: Rol;
  onCerrar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const colorPrimario = useColorPrimario();
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [email, setEmail] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [rol, setRol] = useState<Rol>('TRABAJADOR');
  const [zonaHoraria, setZonaHoraria] = useState('America/Santiago');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);

    try {
      await api.post('/usuarios', {
        nombreCompleto,
        email,
        contrasena,
        rol,
        zonaHoraria,
      });
      await onGuardado();
    } catch (err) {
      setError(err instanceof ErrorApi ? err.message : 'No se pudo crear el usuario.');
    } finally {
      setEnviando(false);
    }
  }

  const rolSeleccionado = roles.find((r) => r.codigo === rol);

  return (
    <Modal titulo="Registrar Nuevo Trabajador" ancho="md" bloqueado={enviando} onCerrar={onCerrar}>
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-[var(--tf-acento-rojo)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Nombre Completo</label>
          <input
            type="text"
            required
            placeholder="Ej: Marcelo Morales"
            value={nombreCompleto}
            onChange={(e) => setNombreCompleto(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] placeholder:text-[var(--tf-texto-suave)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Correo Electrónico</label>
          <input
            type="email"
            required
            placeholder="nombre@timeflow.cl"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] placeholder:text-[var(--tf-texto-suave)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Contraseña Inicial</label>
          <input
            type="password"
            required
            minLength={8}
            maxLength={CONTRASENA_MAXIMO}
            autoComplete="new-password"
            placeholder={AYUDA_CONTRASENA}
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] placeholder:text-[var(--tf-texto-suave)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label htmlFor="crear-rol" className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Rol en el Sistema (RBAC)</label>
          <Selector
            id="crear-rol"
            ariaLabel="Rol en el Sistema (RBAC)"
            disabled={rolOperador === 'SUPERVISOR'}
            valor={rol}
            onChange={(v) => setRol(v as Rol)}
            opciones={[
              {
                valor: 'TRABAJADOR',
                etiqueta: 'Trabajador',
                subtitulo: 'Registro de tiempo y actividades',
              },
              ...(rolOperador !== 'SUPERVISOR'
                ? [
                    {
                      valor: 'SUPERVISOR' as Rol,
                      etiqueta: 'Supervisor',
                      subtitulo: 'Monitoreo de equipo y reportes',
                    },
                    {
                      valor: 'ADMINISTRADOR' as Rol,
                      etiqueta: 'Administrador',
                      subtitulo: 'Control total del sistema',
                    },
                  ]
                : []),
            ] satisfies OpcionSelector<Rol>[]}
          />
          {rolOperador === 'SUPERVISOR' && (
            <p className="mt-1 text-xs text-[var(--tf-acento-azul)]">
              Como supervisor, gestionas exclusivamente trabajadores a tu cargo.
            </p>
          )}
          {rolSeleccionado && (
            <p className="mt-1.5 rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-superficie-2)] p-2.5 text-xs text-[var(--tf-texto-tenue)]">
              {rolSeleccionado.descripcion}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="crear-zona" className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">
            Zona Horaria
          </label>
          <SelectorZona
            id="crear-zona"
            value={zonaHoraria}
            onChange={setZonaHoraria}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] outline-none focus:border-sky-400"
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-[var(--tf-borde)] pt-4">
          <button
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            className="rounded-xl border border-[var(--tf-borde)] px-4 py-2 text-sm font-medium text-[var(--tf-texto-tenue)] hover:bg-[var(--tf-hover)] hover:text-[var(--tf-texto)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando}
            style={{ backgroundColor: colorPrimario }}
            className="rounded-xl px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
          >
            {enviando ? 'Guardando…' : 'Crear Trabajador'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------- Modal: Editar Usuario

function ModalEditarUsuario({
  usuario,
  roles,
  rolOperador,
  onCerrar,
  onGuardado,
}: {
  usuario: UsuarioItem;
  roles: RolCatalogoItem[];
  rolOperador?: Rol;
  onCerrar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const colorPrimario = useColorPrimario();
  const [nombreCompleto, setNombreCompleto] = useState(usuario.nombreCompleto);
  const [email, setEmail] = useState(usuario.email);
  const [rol, setRol] = useState<Rol>(usuario.rol);
  const [activo, setActivo] = useState(usuario.activo);
  const [nuevaContrasena, setNuevaContrasena] = useState('');
  const [zonaHoraria, setZonaHoraria] = useState(usuario.zonaHoraria || 'America/Santiago');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Permisos extra: solo el administrador los asigna, y solo a trabajadores.
  const extrasOriginales = usuario.permisosExtra ?? [];
  const [extras, setExtras] = useState<PermisoCodigo[]>(extrasOriginales);
  const muestraExtras = rolOperador === 'ADMINISTRADOR' && ROLES_CON_PERMISOS_EXTRA.includes(rol);
  const extrasCambiaron =
    extras.length !== extrasOriginales.length || extras.some((p) => !extrasOriginales.includes(p));

  function alternarExtra(codigo: PermisoCodigo) {
    setExtras((prev) => (prev.includes(codigo) ? prev.filter((p) => p !== codigo) : [...prev, codigo]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);

    let datosGuardados = false;
    try {
      const cuerpo: any = {
        nombreCompleto,
        email: email.trim(),
        rol,
        activo,
        zonaHoraria,
      };

      if (nuevaContrasena.trim().length >= 8) {
        cuerpo.contrasena = nuevaContrasena.trim();
      }

      await api.patch(`/usuarios/${usuario.id}`, cuerpo);
      datosGuardados = true;
      if (muestraExtras && extrasCambiaron) {
        await api.patch(`/usuarios/${usuario.id}/permisos`, { permisos: extras });
      }
      await onGuardado();
    } catch (err) {
      const motivo = err instanceof ErrorApi ? err.message : 'No se pudo actualizar el usuario.';
      setError(
        datosGuardados ? `Los datos se guardaron, pero no los permisos extra: ${motivo}` : motivo,
      );
    } finally {
      setEnviando(false);
    }
  }

  const rolSeleccionado = roles.find((r) => r.codigo === rol);

  return (
    <Modal
      ancho="md"
      bloqueado={enviando}
      onCerrar={onCerrar}
      titulo={
        <div>
          <span className="block text-lg font-bold text-[var(--tf-texto)]">Editar Usuario</span>
          <span className="block text-xs font-normal text-[var(--tf-texto-tenue)]">{usuario.email}</span>
        </div>
      }
    >
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-[var(--tf-acento-rojo)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Nombre Completo</label>
          <input
            type="text"
            required
            value={nombreCompleto}
            onChange={(e) => setNombreCompleto(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Correo Electrónico (Ingreso)</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label htmlFor="editar-rol" className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">Rol Asignado (RBAC)</label>
          <Selector
            id="editar-rol"
            ariaLabel="Rol Asignado (RBAC)"
            disabled={rolOperador === 'SUPERVISOR'}
            valor={rol}
            onChange={(v) => setRol(v as Rol)}
            opciones={[
              {
                valor: 'TRABAJADOR',
                etiqueta: 'Trabajador',
                subtitulo: 'Registro de tiempo y actividades',
              },
              ...(rolOperador !== 'SUPERVISOR'
                ? [
                    {
                      valor: 'SUPERVISOR' as Rol,
                      etiqueta: 'Supervisor',
                      subtitulo: 'Monitoreo de equipo y reportes',
                    },
                    {
                      valor: 'ADMINISTRADOR' as Rol,
                      etiqueta: 'Administrador',
                      subtitulo: 'Control total del sistema',
                    },
                  ]
                : []),
            ] satisfies OpcionSelector<Rol>[]}
          />
          {rolOperador === 'SUPERVISOR' && (
            <p className="mt-1 text-xs text-[var(--tf-acento-azul)]">
              La asignación o modificación de roles superiores está reservada a administradores.
            </p>
          )}
          {rolSeleccionado && (
            <p className="mt-1.5 rounded-lg border border-[var(--tf-borde)] bg-[var(--tf-superficie-2)] p-2.5 text-xs text-[var(--tf-texto-tenue)]">
              {rolSeleccionado.descripcion}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-superficie-2)] p-3">
          <input
            type="checkbox"
            id="activo-check"
            checked={activo}
            onChange={(e) => setActivo(e.target.checked)}
            className="h-4 w-4 rounded-sm text-sky-500 focus:ring-sky-400"
          />
          <label htmlFor="activo-check" className="text-sm font-medium text-[var(--tf-texto)]">
            Usuario Activo (permite iniciar sesión en la plataforma)
          </label>
        </div>

        {muestraExtras && (
          <fieldset className="rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-superficie-2)] p-3">
            <legend className="inline-flex items-center gap-1 px-1 text-xs font-semibold text-[var(--tf-texto-tenue)]">
              <span>Permisos extra</span>
              <TooltipAyuda
                etiqueta="Ayuda sobre permisos extra RBAC"
                titulo="Privilegios excepcionales"
                texto="Otorga capacidades puntuales a un trabajador sin cambiar su rol base. Se aplican de inmediato en su próxima acción."
                tamano={13}
              />
            </legend>
            <p className="mb-2 text-[11px] leading-relaxed text-[var(--tf-texto-tenue)]">
              Además de los de su rol de trabajador. Rigen desde su próxima acción en la aplicación.
            </p>
            <div className="space-y-2">
              {PERMISOS_EXTRA.map((p) => (
                <label
                  key={p.codigo}
                  htmlFor={`extra-${p.codigo}`}
                  className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 transition hover:bg-[var(--tf-hover)]"
                >
                  <input
                    type="checkbox"
                    id={`extra-${p.codigo}`}
                    checked={extras.includes(p.codigo)}
                    onChange={() => alternarExtra(p.codigo)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded-sm text-sky-500 focus:ring-sky-400"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--tf-texto)]">
                      <span>{p.nombre}</span>
                      <TooltipAyuda
                        etiqueta={`Impacto de ${p.nombre}`}
                        texto={p.descripcion}
                        tamano={12}
                      />
                    </span>
                    <span className="block text-[11px] leading-relaxed text-[var(--tf-texto-tenue)]">{p.descripcion}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">
            Nueva Contraseña <span className="font-normal text-[var(--tf-texto-suave)]">(dejar en blanco para conservar la actual)</span>
          </label>
          <input
            type="password"
            minLength={8}
            maxLength={CONTRASENA_MAXIMO}
            autoComplete="new-password"
            placeholder={`Opcional. ${AYUDA_CONTRASENA}`}
            value={nuevaContrasena}
            onChange={(e) => setNuevaContrasena(e.target.value)}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] placeholder:text-[var(--tf-texto-suave)] outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label htmlFor="editar-zona" className="mb-1 block text-xs font-semibold text-[var(--tf-texto-tenue)]">
            Zona Horaria
          </label>
          <SelectorZona
            id="editar-zona"
            value={zonaHoraria}
            onChange={setZonaHoraria}
            className="w-full rounded-xl border border-[var(--tf-borde)] bg-[var(--tf-input)] px-3 py-2 text-sm text-[var(--tf-texto)] outline-none focus:border-sky-400"
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-[var(--tf-borde)] pt-4">
          <button
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            className="rounded-xl border border-[var(--tf-borde)] px-4 py-2 text-sm font-medium text-[var(--tf-texto-tenue)] hover:bg-[var(--tf-hover)] hover:text-[var(--tf-texto)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando}
            style={{ backgroundColor: colorPrimario }}
            className="rounded-xl px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
          >
            {enviando ? 'Guardando…' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
