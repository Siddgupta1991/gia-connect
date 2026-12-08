import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { repo } from '../data';
import type { PublicUser } from '../domain/types';
import type { RegisterInput } from '../domain/validation';
import { registerPush, unregisterPush } from '../push/push';

interface AuthValue {
  ready: boolean;
  user: PublicUser | null;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  resetDemo: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await repo.init();
        const u = await repo.currentUser();
        if (alive) setUser(u);
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const u = await repo.login(username, password);
    setUser(u);
  }, []);

  const signUp = useCallback(async (input: RegisterInput) => {
    const u = await repo.register(input);
    setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    await unregisterPush();
    await repo.logout();
    setUser(null);
  }, []);

  const resetDemo = useCallback(async () => {
    await repo.resetDemoData();
    setUser(null);
  }, []);

  // Ask for push permission once someone is signed in. Failures are silent: in-app alerts still work.
  useEffect(() => {
    if (user) registerPush(user.id).catch(() => {});
  }, [user]);

  const value = useMemo(() => ({ ready, user, signIn, signUp, signOut, resetDemo }), [ready, user, signIn, signUp, signOut, resetDemo]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

/** For screens that only render when signed in. */
export function useMe(): PublicUser {
  const { user } = useAuth();
  if (!user) throw new Error('Not signed in');
  return user;
}
