export const queryKeys = {
  proyectosMios: ['proyectos', 'mios'] as const,
  nodos: (proyectoId: string) => ['nodos', proyectoId] as const,
  reportes: (clave: string) => ['reportes', clave] as const,
  usuarios: (params: string) => ['usuarios', params] as const,
  organizaciones: (params: string) => ['organizaciones', params] as const,
};
