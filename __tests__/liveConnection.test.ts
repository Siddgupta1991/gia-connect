import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stand-ins for React Native's AppState and the Supabase client, so the test controls
// when the app goes to the background and can see what the repository does.
const appState = vi.hoisted(() => ({
  currentState: 'active' as string,
  listener: null as null | ((s: string) => void),
}));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return appState.currentState;
    },
    addEventListener: (_: string, fn: (s: string) => void) => {
      appState.listener = fn;
      return { remove: () => undefined };
    },
  },
}));
vi.mock('../src/data/supabase/readUpload', () => ({ prepareUpload: async () => ({ bytes: new ArrayBuffer(0), mime: 'image/jpeg' }) }));

const fake = vi.hoisted(() => {
  const state = { channels: [] as object[], opened: 0, disconnects: 0, refreshOn: 0, refreshOff: 0 };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
      startAutoRefresh: () => void state.refreshOn++,
      stopAutoRefresh: () => void state.refreshOff++,
      signOut: async () => ({ error: null }),
    },
    channel: () => {
      const ch = { on: () => ch, subscribe: () => (state.opened++, state.channels.push(ch), ch) };
      return ch;
    },
    removeChannel: async (ch: object) => {
      state.channels = state.channels.filter((c) => c !== ch);
      return 'ok';
    },
    getChannels: () => state.channels,
    realtime: { disconnect: async () => void state.disconnects++ },
  };
  return { state, client };
});
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fake.client, FunctionsHttpError: class {} }));

import { SupabaseRepository } from '../src/data/supabase/supabaseRepository';

const memory = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('live connection follows the app being on screen', () => {
  beforeEach(() => {
    appState.currentState = 'active';
    Object.assign(fake.state, { channels: [], opened: 0, disconnects: 0, refreshOn: 0, refreshOff: 0 });
  });

  it('connects when signed in and the app is open', async () => {
    const repo = new SupabaseRepository('http://x', 'k', memory);
    await repo.init();
    expect(repo.liveConnected).toBe(true);
    expect(fake.state.channels).toHaveLength(1);
  });

  it('disconnects in the background, then reconnects and refreshes on return', async () => {
    const repo = new SupabaseRepository('http://x', 'k', memory);
    await repo.init();
    const refreshed = vi.fn();
    repo.subscribe(refreshed);

    appState.listener!('background');
    await tick();
    expect(repo.liveConnected).toBe(false);
    expect(fake.state.channels).toHaveLength(0);
    expect(fake.state.disconnects).toBe(1);
    expect(fake.state.refreshOff).toBe(1);

    appState.listener!('active');
    expect(repo.liveConnected).toBe(true);
    expect(fake.state.opened).toBe(2);
    expect(fake.state.refreshOn).toBe(1);
    expect(refreshed).toHaveBeenCalledTimes(1); // catches up on changes made while away
  });

  it('ignores the brief "inactive" state (notification shade, app switcher)', async () => {
    const repo = new SupabaseRepository('http://x', 'k', memory);
    await repo.init();
    appState.listener!('inactive');
    await tick();
    expect(repo.liveConnected).toBe(true);
    expect(fake.state.opened).toBe(1);
  });

  it('does not connect at start when the app was opened in the background (for example by a push)', async () => {
    appState.currentState = 'background';
    const repo = new SupabaseRepository('http://x', 'k', memory);
    await repo.init();
    expect(repo.liveConnected).toBe(false);
    appState.listener!('active');
    expect(repo.liveConnected).toBe(true);
  });

  it('stays disconnected after sign out, even when the app comes back', async () => {
    const repo = new SupabaseRepository('http://x', 'k', memory);
    await repo.init();
    await repo.logout();
    expect(repo.liveConnected).toBe(false);
    appState.listener!('background');
    appState.listener!('active');
    expect(repo.liveConnected).toBe(false);
  });
});
