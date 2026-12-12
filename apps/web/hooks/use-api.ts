'use client';

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { adminCall, apiCall, type ApiResult } from '@/app/actions';

export class ApiError extends Error {
  constructor(public status: number, public data: { error?: string; message?: string; issues?: { path: string; message: string }[] } & Record<string, unknown>) {
    super(data?.message ?? data?.error ?? `HTTP ${status}`);
  }
}

function unwrap<T>(r: ApiResult): T {
  if (r.status >= 200 && r.status < 300) return r.data as T;
  throw new ApiError(r.status, (r.data ?? {}) as ApiError['data']);
}

export function useGet<T = any>(path: string | null, opts: Partial<UseQueryOptions<T>> = {}) {
  return useQuery<T>({
    queryKey: ['api', path],
    queryFn: async () => unwrap<T>(await apiCall('GET', path!)),
    enabled: !!path,
    retry: false,
    ...opts,
  });
}

export function useAdminGet<T = any>(path: string | null) {
  return useQuery<T>({
    queryKey: ['admin', path],
    queryFn: async () => unwrap<T>(await adminCall('GET', path!)),
    enabled: !!path,
    retry: false,
  });
}

/** Mutação que invalida as consultas informadas (prefixos de path). */
export function useSend<TBody = unknown, TRes = any>(method: string, path: string | ((b: TBody) => string), invalidate: string[] = [], admin = false) {
  const qc = useQueryClient();
  return useMutation<TRes, ApiError, TBody>({
    mutationFn: async (body) => {
      const p = typeof path === 'function' ? path(body) : path;
      return unwrap<TRes>(await (admin ? adminCall : apiCall)(method, p, body));
    },
    onSuccess: () => {
      for (const p of invalidate) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[1] ?? '').startsWith(p) });
    },
  });
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 402) return 'Assinatura necessária. Abra o menu Assinatura.';
    if (e.data.issues?.length) return e.data.issues.map((i) => i.message).join('; ');
    return e.data.message ?? e.message;
  }
  return 'Erro inesperado.';
}
