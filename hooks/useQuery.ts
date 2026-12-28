import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { getErrorMessage } from '@/lib/errors';

const CACHE_PREFIX = 'baklava:cache:v1:';

interface UseQueryOptions {
  enabled?: boolean;
  refetchOnFocus?: boolean;
  cache?: boolean;
}

export interface UseQueryResult<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  stale: boolean;
  refresh: () => Promise<void>;
}

/**
 * Small data hook: shows cached data immediately, then refreshes from Supabase.
 * If the network fails, cached read-only data stays visible with `stale = true`.
 */
export function useQuery<T>(
  key: string | null,
  loader: () => Promise<T>,
  options: UseQueryOptions = {},
): UseQueryResult<T> {
  const { enabled = true, refetchOnFocus = true, cache = true } = options;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(key && enabled));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const requestRef = useRef(0);
  const hasFocusedRef = useRef(false);

  useEffect(() => {
    requestRef.current += 1;
    const requestId = requestRef.current;
    let cancelled = false;

    if (!key || !enabled) {
      setLoading(false);
      setRefreshing(false);
      setError(null);
      setStale(false);
      setData(null);
      return () => {
        cancelled = true;
      };
    }

    const run = async () => {
      setLoading(true);
      setError(null);
      let hadCache = false;

      if (cache) {
        try {
          const cached = await AsyncStorage.getItem(CACHE_PREFIX + key);
          if (cached && !cancelled && requestRef.current === requestId) {
            setData(JSON.parse(cached) as T);
            hadCache = true;
            setLoading(false);
          }
        } catch {
          // ignore corrupt cache
        }
      }

      try {
        const fresh = await loaderRef.current();
        if (cancelled || requestRef.current !== requestId) return;
        setData(fresh);
        setStale(false);
        setError(null);
        if (cache) {
          AsyncStorage.setItem(CACHE_PREFIX + key, JSON.stringify(fresh)).catch(() => undefined);
        }
      } catch (err) {
        if (cancelled || requestRef.current !== requestId) return;
        setError(getErrorMessage(err));
        if (hadCache) setStale(true);
      } finally {
        if (!cancelled && requestRef.current === requestId) setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [key, enabled, cache]);

  const refresh = useCallback(async () => {
    if (!key || !enabled) return;
    requestRef.current += 1;
    const requestId = requestRef.current;
    setRefreshing(true);
    try {
      const fresh = await loaderRef.current();
      if (requestRef.current !== requestId) return;
      setData(fresh);
      setError(null);
      setStale(false);
      if (cache) {
        AsyncStorage.setItem(CACHE_PREFIX + key, JSON.stringify(fresh)).catch(() => undefined);
      }
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(getErrorMessage(err));
      setStale(true);
    } finally {
      if (requestRef.current === requestId) setRefreshing(false);
    }
  }, [key, enabled, cache]);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useFocusEffect(
    useCallback(() => {
      if (!refetchOnFocus || !key || !enabled) return;
      if (hasFocusedRef.current) {
        refreshRef.current().catch(() => undefined);
      } else {
        hasFocusedRef.current = true;
      }
    }, [refetchOnFocus, key, enabled]),
  );

  return { data, loading, refreshing, error, stale, refresh };
}

export async function clearQueryCache(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const cacheKeys = keys.filter((k) => k.startsWith(CACHE_PREFIX));
    if (cacheKeys.length > 0) await AsyncStorage.multiRemove(cacheKeys);
  } catch {
    // ignore
  }
}
