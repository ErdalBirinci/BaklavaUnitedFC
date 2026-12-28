import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import type { EmailOtpType, Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { clearQueryCache } from '@/hooks/useQuery';
import type { Profile } from '@/lib/types';

const PROFILE_CACHE_PREFIX = 'baklava:profile:';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string | null;
  refreshProfile: () => Promise<Profile | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Establishes a session from an auth deep link (email confirmation, recovery, OTP). */
async function establishSessionFromUrl(url: string): Promise<boolean> {
  if (!url || !/access_token|refresh_token|token_hash|code=/.test(url)) return false;
  const parsed = Linking.parse(url);
  const query = (parsed.queryParams ?? {}) as Record<string, string | string[] | undefined>;
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  const hashParams = new URLSearchParams(hash);
  const pick = (key: string): string | null => {
    const fromQuery = query[key];
    if (typeof fromQuery === 'string') return fromQuery;
    if (Array.isArray(fromQuery) && fromQuery.length > 0) return fromQuery[0];
    return hashParams.get(key);
  };
  try {
    const code = pick('code');
    const tokenHash = pick('token_hash');
    const type = pick('type');
    const accessToken = pick('access_token');
    const refreshToken = pick('refresh_token');
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      return !error;
    }
    if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType });
      return !error;
    }
    if (accessToken && refreshToken) {
      const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      return !error;
    }
  } catch {
    return false;
  }
  return false;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadProfile = useCallback(async (userId: string, allowCache = true): Promise<Profile | null> => {
    let lastNetworkError = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
        if (!mountedRef.current) return null;
        if (error) throw error;
        if (data) {
          const fresh = data as Profile;
          setProfile(fresh);
          setProfileError(null);
          AsyncStorage.setItem(PROFILE_CACHE_PREFIX + userId, JSON.stringify(fresh)).catch(() => undefined);
          return fresh;
        }
      } catch (error) {
        if (isNetworkError(error)) {
          lastNetworkError = true;
        }
        if (!isNetworkError(error) && attempt >= 1) {
          if (mountedRef.current) setProfileError(getErrorMessage(error, 'Profil bilgisi yüklenemedi.'));
          return null;
        }
      }
      await delay(300 * (attempt + 1));
    }

    if (lastNetworkError && allowCache) {
      try {
        const cached = await AsyncStorage.getItem(PROFILE_CACHE_PREFIX + userId);
        if (cached && mountedRef.current) {
          const parsed = JSON.parse(cached) as Profile;
          setProfile(parsed);
          setProfileError(null);
          return parsed;
        }
      } catch {
        // ignore cache problems
      }
    }
    if (mountedRef.current) setProfileError('Profil bilgisi yüklenemedi. Lütfen tekrar deneyin.');
    return null;
  }, []);

  const handleSession = useCallback(
    async (nextSession: Session | null) => {
      const nextUserId = nextSession?.user.id ?? null;
      const changedUser = nextUserId !== currentUserIdRef.current;
      currentUserIdRef.current = nextUserId;
      setSession(nextSession);

      if (!nextSession || !nextUserId) {
        setProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }

      if (changedUser) {
        setLoading(true);
        setProfile(null);
        setProfileError(null);
      }
      await loadProfile(nextUserId);
      if (!mountedRef.current) return;
      if (changedUser) setLoading(false);
    },
    [loadProfile],
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    Linking.getInitialURL()
      .then((url) => {
        if (active && url) return establishSessionFromUrl(url);
        return false;
      })
      .catch(() => undefined);
    const linkSubscription = Linking.addEventListener('url', ({ url }) => {
      establishSessionFromUrl(url).catch(() => undefined);
    });
    return () => {
      active = false;
      linkSubscription.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        handleSession(data.session);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Keep callback synchronous; async work is fired without awaiting.
      handleSession(nextSession);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    const userId = currentUserIdRef.current;
    if (!userId) return null;
    return loadProfile(userId, false);
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    const userId = currentUserIdRef.current;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        // A deleted or offline account may fail the server sign-out; force a local clear.
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
    } catch {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Local state is cleared below even if the storage removal fails.
      }
    }
    try {
      const keys = ['baklava:push-token', 'baklava:pending_invite'];
      if (userId) keys.push(PROFILE_CACHE_PREFIX + userId);
      await AsyncStorage.multiRemove(keys);
    } catch {
      // ignore
    }
    await clearQueryCache();
    currentUserIdRef.current = null;
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setLoading(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ session, profile, loading, profileError, refreshProfile, signOut }),
    [session, profile, loading, profileError, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth, AuthProvider içinde kullanılmalıdır.');
  return context;
}
