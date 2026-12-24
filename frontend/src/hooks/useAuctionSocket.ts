import { useEffect, useRef, useState } from "react";

import { WS_BASE_URL } from "@/lib/api";
import { getAuthToken } from "@/lib/authToken";
import type { AuctionSocketEvent } from "@/types/api";

export type SocketStatus = "connecting" | "connected" | "reconnecting" | "offline";

interface UseAuctionSocketOptions {
  enabled?: boolean;
  onEvent?: (event: AuctionSocketEvent, info: { serverOffsetMs: number }) => void;
  onReconnect?: () => void;
}

export interface AuctionSocketState {
  status: SocketStatus;
  reconnectAttempt: number;
  offsetMs: number;
  lastServerTime: string | null;
}

/**
 * WebSocket hook with exponential backoff + jitter, heartbeat and server-clock
 * offset estimation. WebSocket events are optimisations only: after every
 * reconnect the caller must refetch authoritative state from the REST API.
 */
export function useAuctionSocket(auctionId: string | undefined, options: UseAuctionSocketOptions = {}): AuctionSocketState {
  const { enabled = true, onEvent, onReconnect } = options;
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  onEventRef.current = onEvent;
  onReconnectRef.current = onReconnect;

  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [lastServerTime, setLastServerTime] = useState<string | null>(null);
  const offsetRef = useRef(0);

  useEffect(() => {
    if (!enabled || !auctionId) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let everConnected = false;

    const clearTimers = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      reconnectTimer = null;
      pingTimer = null;
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      setReconnectAttempt(attempt);
      setStatus(navigator.onLine === false ? "offline" : "reconnecting");
      const base = Math.min(15_000, 1_000 * 2 ** Math.min(attempt - 1, 4));
      const jitter = Math.floor(Math.random() * 500);
      reconnectTimer = setTimeout(connect, base + jitter);
    };

    const connect = () => {
      if (disposed) return;
      try {
        const token = getAuthToken();
        const query = token ? `?token=${encodeURIComponent(token)}` : "";
        socket = new WebSocket(`${WS_BASE_URL}/ws/auctions/${auctionId}/${query}`);
      } catch {
        scheduleReconnect();
        return;
      }
      setStatus(everConnected ? "reconnecting" : "connecting");

      socket.onopen = () => {
        if (disposed) return;
        const wasReconnect = everConnected;
        everConnected = true;
        attempt = 0;
        setReconnectAttempt(0);
        setStatus("connected");
        pingTimer = setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "PING" }));
          }
        }, 25_000);
        if (wasReconnect) onReconnectRef.current?.();
      };

      socket.onmessage = (messageEvent) => {
        if (disposed) return;
        let parsed: AuctionSocketEvent;
        try {
          parsed = JSON.parse(String(messageEvent.data)) as AuctionSocketEvent;
        } catch {
          return;
        }
        const serverTime = "server_time" in parsed ? parsed.server_time : undefined;
        if (serverTime) {
          const serverMs = Date.parse(serverTime);
          if (!Number.isNaN(serverMs)) {
            offsetRef.current = serverMs - Date.now();
            setOffsetMs(offsetRef.current);
            setLastServerTime(serverTime);
          }
        }
        onEventRef.current?.(parsed, { serverOffsetMs: offsetRef.current });
      };

      socket.onerror = () => {
        socket?.close();
      };

      socket.onclose = () => {
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = null;
        if (disposed) return;
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (disposed) return;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        connect();
      }
    };
    const handleOffline = () => {
      if (!disposed) setStatus("offline");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearTimers();
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.close();
      }
    };
  }, [auctionId, enabled]);

  return { status, reconnectAttempt, offsetMs, lastServerTime };
}
