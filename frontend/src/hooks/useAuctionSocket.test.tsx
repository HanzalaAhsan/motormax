import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuctionSocket } from "@/hooks/useAuctionSocket";
import { makeAuctionState } from "@/test/fixtures";
import type { AuctionSocketEvent } from "@/types/api";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  url: string;
  readyState = MockWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    if (this.readyState === MockWebSocket.CLOSED) return;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  simulateOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  simulateMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  simulateServerClose() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

describe("useAuctionSocket", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("appends the auth token to the WebSocket URL when one is stored", () => {
    window.localStorage.setItem("motormax_auth_token", "tok-abc");
    renderHook(() => useAuctionSocket("auction-1"));
    expect(MockWebSocket.instances[0].url).toContain("/ws/auctions/auction-1/?token=tok-abc");
  });

  it("connects to the auction room, estimates server clock offset and forwards events", () => {
    const received: AuctionSocketEvent[] = [];
    const onEvent = vi.fn((event: AuctionSocketEvent) => received.push(event));
    const { result } = renderHook(() => useAuctionSocket("auction-1", { onEvent }));

    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];
    expect(socket.url).toMatch(/\/ws\/auctions\/auction-1\/$/);
    expect(result.current.status).toBe("connecting");

    act(() => socket.simulateOpen());
    expect(result.current.status).toBe("connected");

    const serverTime = new Date(Date.now() + 5_000).toISOString();
    const state = makeAuctionState({ server_time: serverTime, current_price: "5250000.00" });
    act(() => socket.simulateMessage(state));

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(received[0]).toMatchObject({ type: "AUCTION_STATE", current_price: "5250000.00" });
    expect(result.current.lastServerTime).toBe(serverTime);
    expect(result.current.offsetMs).toBeGreaterThan(3_500);
    expect(result.current.offsetMs).toBeLessThan(6_500);

    // Heartbeat keeps the connection alive
    act(() => {
      vi.advanceTimersByTime(25_000);
    });
    expect(socket.sent).toContain(JSON.stringify({ type: "PING" }));
  });

  it("reconnects with backoff after a dropped connection and signals recovery", async () => {
    const onReconnect = vi.fn();
    const { result } = renderHook(() => useAuctionSocket("auction-1", { onReconnect }));
    const first = MockWebSocket.instances[0];
    act(() => first.simulateOpen());
    expect(result.current.status).toBe("connected");

    act(() => first.simulateServerClose());
    expect(result.current.status).toBe("reconnecting");
    expect(result.current.reconnectAttempt).toBe(1);
    expect(MockWebSocket.instances).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_600);
    });
    expect(MockWebSocket.instances).toHaveLength(2);
    const second = MockWebSocket.instances[1];
    expect(second.url).toBe(first.url);

    act(() => second.simulateOpen());
    expect(result.current.status).toBe("connected");
    expect(result.current.reconnectAttempt).toBe(0);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("does not reconnect after unmount", async () => {
    const { unmount } = renderHook(() => useAuctionSocket("auction-1"));
    const socket = MockWebSocket.instances[0];
    act(() => socket.simulateOpen());
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(MockWebSocket.instances).toHaveLength(1);
  });
});
