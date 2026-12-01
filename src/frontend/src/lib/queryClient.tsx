'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Instancia compartida de TanStack Query para deduplicacion de peticiones,
 * revalidacion inteligente y limpieza centralizada al cerrar sesion.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function limpiarCacheConsultas(): void {
  queryClient.clear();
}

export function ProveedorConsultas({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
