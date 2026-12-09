import AsyncStorage from '@react-native-async-storage/async-storage';
import { deviceMediaStore } from './deviceMediaStore';
import { defaultCtx, LocalRepository, type KeyValueStore } from './localRepository';
import type { Repository } from './repository';
import { SUPABASE_KEY, SUPABASE_URL } from './supabase/config';
import { SupabaseRepository } from './supabase/supabaseRepository';

const asyncStore: KeyValueStore = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
  removeItem: (k) => AsyncStorage.removeItem(k),
};

/** The one repository the app uses: the shared Supabase backend when configured, otherwise on-phone data. */
export const repo: Repository =
  SUPABASE_URL && SUPABASE_KEY
    ? new SupabaseRepository(SUPABASE_URL, SUPABASE_KEY, asyncStore)
    : new LocalRepository(asyncStore, defaultCtx, deviceMediaStore);

// Development builds only: lets the browser console inspect the repository (for example `__giaRepo.liveConnected`).
if (__DEV__) (globalThis as { __giaRepo?: Repository }).__giaRepo = repo;
