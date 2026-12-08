/**
 * Where the shared backend lives. The publishable key is meant to ship inside the app:
 * Row Level Security and the api function decide what each signed in person can do.
 * Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY to point a build elsewhere,
 * or set both to "local" to run fully offline with on-phone demo data (Stage 1).
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://ejehwmzmhbckasuwlgvo.supabase.co';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? 'sb_publishable_83g9ZIS4xayvQxht9CP9yQ_0u_FaAfr';

export const SUPABASE_URL = url === 'local' ? '' : url;
export const SUPABASE_KEY = key === 'local' ? '' : key;
