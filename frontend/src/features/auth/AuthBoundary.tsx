import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet } from 'react-router-dom';
import { api, ApiError, clearCsrf } from '../../api/client';
import type { User } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/States';
import { SessionContext } from './session';
export function AuthBoundary() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: async ({ signal }) => {
      try {
        return await api<User>('/auth/me', { signal });
      } catch (error) {
        if (error instanceof ApiError && error.problem.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
  useEffect(() => {
    const expired = () => {
      clearCsrf();
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
      client.getMutationCache().clear();
      client.setQueryData(['session'], null);
    };
    window.addEventListener('fts:unauthorized', expired);
    return () => window.removeEventListener('fts:unauthorized', expired);
  }, [client]);
  if (session.isPending)
    return (
      <div style={{ padding: 40 }}>
        <LoadingState />
      </div>
    );
  if (session.error)
    return (
      <div style={{ padding: 40 }}>
        <ErrorState error={session.error} retry={() => session.refetch()} />
      </div>
    );
  if (!session.data) return <Navigate to="/login" replace />;
  return (
    <SessionContext.Provider value={session.data}>
      <Outlet />
    </SessionContext.Provider>
  );
}
