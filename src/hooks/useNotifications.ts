import { useState, useEffect, useCallback, useRef } from "react";
import { Client } from "@stomp/stompjs";
import { notificationApi, NotificationDto, WS_BASE } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { registerSessionCloser } from "@/lib/session";

export function useNotifications() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const clientRef = useRef<Client | null>(null);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [notifs, count] = await Promise.all([
        notificationApi.getAll(),
        notificationApi.getUnreadCount(),
      ]);
      setNotifications(notifs);
      setUnreadCount(count);
    } catch (e) {
      console.error("Erreur chargement notifications:", e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // WebSocket STOMP connection (best-effort, falls back to polling)
  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    const client = new Client({
      webSocketFactory: () => {
        const wsUrl = WS_BASE.replace(/^https/, "wss").replace(/^http/, "ws");
        return new WebSocket(wsUrl);
      },
      connectHeaders: {
        Authorization: `Bearer ${user.token}`,
      },
      reconnectDelay: 15000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      debug: () => {},
      onConnect: () => {
        console.info("WS notifications connecté (STOMP CONNECT OK)");
        client.subscribe(`/topic/notifications/user/${user.userId}`, (message) => {
          try {
            const notif: NotificationDto = JSON.parse(message.body);
            setNotifications((prev) => [notif, ...prev]);
            setUnreadCount((prev) => prev + 1);
            try {
              const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.connect(gain);
              gain.connect(audioCtx.destination);
              osc.type = "sine";
              osc.frequency.setValueAtTime(880, audioCtx.currentTime);
              osc.frequency.setValueAtTime(1100, audioCtx.currentTime + 0.1);
              gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
              gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
              osc.start(audioCtx.currentTime);
              osc.stop(audioCtx.currentTime + 0.4);
            } catch {}
          } catch (e) {
            console.error("Erreur parsing notification WS:", e);
          }
        });
      },
      onStompError: (frame) => {
        console.warn("STOMP error:", frame.headers?.message || frame.body || "unknown");
      },
      onWebSocketError: () => {
        // WS not available — silent, will use polling fallback
      },
    });

    client.activate();
    clientRef.current = client;
    // Fermé immédiatement à la déconnexion ou sur une réponse 401.
    const unregister = registerSessionCloser(() => { void client.deactivate(); });

    // Polling fallback: refresh every 30s in case WS is down
    const pollInterval = setInterval(() => {
      if (!cancelled) fetchNotifications();
    }, 30000);

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
      unregister();
      client.deactivate();
      clientRef.current = null;
    };
  }, [user, fetchNotifications]);

  // Initial fetch
  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const markRead = useCallback(async (id: number) => {
    try {
      await notificationApi.markRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (e) {
      console.error("Erreur markRead:", e);
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await notificationApi.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch (e) {
      console.error("Erreur markAllRead:", e);
    }
  }, []);

  const remove = useCallback(async (id: number) => {
    try {
      await notificationApi.remove(id);
      setNotifications((prev) => {
        const cible = prev.find((n) => n.id === id);
        if (cible && !cible.read) setUnreadCount((c) => Math.max(0, c - 1));
        return prev.filter((n) => n.id !== id);
      });
    } catch (e) {
      console.error("Erreur suppression notification:", e);
    }
  }, []);

  const removeRead = useCallback(async () => {
    try {
      await notificationApi.removeRead();
      setNotifications((prev) => prev.filter((n) => !n.read));
    } catch (e) {
      console.error("Erreur suppression des notifications lues:", e);
    }
  }, []);

  return { notifications, unreadCount, loading, markRead, markAllRead, remove, removeRead, refresh: fetchNotifications };
}
