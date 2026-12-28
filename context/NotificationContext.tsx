import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { registerPushIfPermitted } from '@/lib/push';
import type { NotificationRow } from '@/lib/types';

interface BannerData {
  id: string;
  title: string;
  body: string;
  match_id?: string;
  screen?: string;
}

interface NotificationContextValue {
  notifications: NotificationRow[];
  unreadCount: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  banner: BannerData | null;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<boolean>;
  dismissBanner: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<BannerData | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  const active = Boolean(profile && profile.status === 'active' && profile.role !== 'invited');

  const dismissBanner = useCallback(() => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    setBanner(null);
  }, []);

  const load = useCallback(async (showSpinner = false) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;
    if (showSpinner) setLoading(true);
    try {
      const { data, error: loadError } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(60);
      if (loadError) throw loadError;
      if (activeUserIdRef.current !== userId) return;
      const rows = (data ?? []) as NotificationRow[];
      setNotifications(rows);
      setUnreadCount(rows.filter((row) => !row.is_read).length);
      setError(null);
    } catch {
      if (activeUserIdRef.current === userId) setError('Bildirimler yüklenemedi. Lütfen tekrar deneyin.');
    } finally {
      if (activeUserIdRef.current === userId) setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(false);
    setRefreshing(false);
  }, [load]);

  useEffect(() => {
    if (!active || !profile) {
      activeUserIdRef.current = null;
      setNotifications([]);
      setUnreadCount(0);
      setBanner(null);
      return;
    }
    const userId = profile.id;
    activeUserIdRef.current = userId;
    load(true);
    registerPushIfPermitted();

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as NotificationRow;
          if (!row || row.user_id !== userId) return;
          setNotifications((prev) => (prev.some((item) => item.id === row.id) ? prev : [row, ...prev].slice(0, 60)));
          setUnreadCount((count) => count + 1);
          setBanner({
            id: row.id,
            title: row.title,
            body: row.body,
            match_id: row.match_id ?? undefined,
            screen: row.data?.screen,
          });
          if (bannerTimer.current) clearTimeout(bannerTimer.current);
          bannerTimer.current = setTimeout(() => setBanner(null), 6500);
        },
      )
      .subscribe();

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') load(false);
    });

    return () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      appStateSubscription.remove();
      supabase.removeChannel(channel);
    };
  }, [active, profile, load]);

  const markRead = useCallback(async (id: string) => {
    const target = notifications.find((item) => item.id === id);
    if (target && target.is_read) return;
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, is_read: true, read_at: new Date().toISOString() } : item)));
    setUnreadCount((count) => Math.max(0, count - 1));
    const { error: markError } = await supabase.rpc('mark_notification_read', { p_notification_id: id });
    if (markError) {
      await load(false);
    }
  }, [notifications, load]);

  const markAllRead = useCallback(async (): Promise<boolean> => {
    const { error: markError } = await supabase.rpc('mark_all_notifications_read');
    if (markError) {
      setError('Bildirimler okundu olarak işaretlenemedi.');
      return false;
    }
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true, read_at: item.read_at ?? now })));
    setUnreadCount(0);
    return true;
  }, []);

  const value = useMemo<NotificationContextValue>(
    () => ({ notifications, unreadCount, loading, refreshing, error, banner, refresh, markRead, markAllRead, dismissBanner }),
    [notifications, unreadCount, loading, refreshing, error, banner, refresh, markRead, markAllRead, dismissBanner],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications, NotificationProvider içinde kullanılmalıdır.');
  return context;
}
