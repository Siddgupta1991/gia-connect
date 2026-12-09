import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { repo } from '../data';
import type { PublicUser } from '../domain/types';
import type { RegisterInput } from '../domain/validation';
import { registerPush, unregisterPush } from '../push/push';

interface AuthValue {
  ready: boolean;
  user: PublicUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  /** Sets a new password with the emailed code and signs in. */
  resetPassword: (email: string, code: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Reads the signed in person again (approval, role or profile may have changed). */
  refreshMe: () => Promise<void>;
  /** Replaces the signed in person after an edit. */
  setMe: (u: PublicUser) => void;
  resetDemo: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const userRef = useRef<PublicUser | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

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

  const refreshMe = useCallback(async () => {
    if (!userRef.current) return;
    try {
      const u = await repo.currentUser();
      // Keep the screen if the network failed; drop it if the account is gone.
      setUser((prev) => (prev ? u : prev));
    } catch {
      // offline: keep what we have
    }
  }, []);

  // Follow changes to the own account (approved, suspended, role changed) while the app is open.
  useEffect(() => {
    const unsub = repo.subscribe(() => {
      void refreshMe();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshMe();
    });
    return () => {
      unsub();
      sub.remove();
    };
  }, [refreshMe]);

  const signIn = useCallback(async (email: string, password: string) => {
    setUser(await repo.login(email, password));
  }, []);

  const signUp = useCallback(async (input: RegisterInput) => {
    setUser(await repo.register(input));
  }, []);

  const resetPassword = useCallback(async (email: string, code: string, newPassword: string) => {
    setUser(await repo.resetPassword(email, code, newPassword));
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

  // Ask for push permission once an approved person is signed in. Failures are silent: in-app alerts still work.
  const pushFor = user?.status === 'approved' ? user.id : null;
  useEffect(() => {
    if (pushFor) registerPush(pushFor).catch(() => {});
  }, [pushFor]);

  const value = useMemo(
    () => ({ ready, user, signIn, signUp, resetPassword, signOut, refreshMe, setMe: setUser, resetDemo }),
    [ready, user, signIn, signUp, resetPassword, signOut, refreshMe, resetDemo],
  );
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
