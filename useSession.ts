import { useAuth } from '../features/auth/AuthProvider';

/** Kept for existing callers. Reads the shared session from AuthProvider instead of opening its own listener. */
export function useSession() {
  const { session, loading } = useAuth();
  return { session, loading };
}
