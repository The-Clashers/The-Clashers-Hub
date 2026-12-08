import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseClient, getSupabase, readSupabaseEnv } from './supabase';

// The supabase-js SDK is mocked so the client factory is exercised without a
// network or a project. readSupabaseEnv is pure and takes the env explicitly,
// so it needs no mocking; getSupabase reads import.meta.env, which in the test
// process carries no VITE_SUPABASE_* values, so it exercises the "degrade to
// null when not configured" path the AuthProvider relies on.
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ auth: { mocked: true } })),
}));

beforeEach(() => {
  vi.mocked(createClient).mockClear();
});

describe('readSupabaseEnv', () => {
  it('returns null when either value is missing', () => {
    expect(readSupabaseEnv({})).toBeNull();
    expect(readSupabaseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull();
    expect(readSupabaseEnv({ VITE_SUPABASE_ANON_KEY: 'anon' })).toBeNull();
  });

  it('returns the trimmed config when both values are present', () => {
    expect(
      readSupabaseEnv({
        VITE_SUPABASE_URL: '  https://x.supabase.co  ',
        VITE_SUPABASE_ANON_KEY: '  anon-key  ',
      }),
    ).toEqual({ url: 'https://x.supabase.co', anonKey: 'anon-key' });
  });
});

describe('createSupabaseClient', () => {
  it('creates a client configured for browser auth persistence', () => {
    createSupabaseClient({ url: 'https://x.supabase.co', anonKey: 'anon-key' });
    expect(createClient).toHaveBeenCalledWith('https://x.supabase.co', 'anon-key', {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  });
});

describe('getSupabase', () => {
  it('returns null and never creates a client when the env is not configured', () => {
    // The vitest process has no VITE_SUPABASE_* set, mirroring CI and a build
    // without a linked Supabase project: the app degrades instead of throwing.
    expect(getSupabase()).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });
});
