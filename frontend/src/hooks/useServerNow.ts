import { useEffect, useRef, useState } from "react";

/**
 * Returns the current time adjusted by the offset between the server's
 * `server_time` and the browser clock. Presentation only: the server remains
 * authoritative for every bid and finalization decision.
 */
export function useServerNow(serverTime: string | null | undefined, tickMs = 250): number {
  const offsetRef = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (serverTime) {
      const parsed = Date.parse(serverTime);
      if (!Number.isNaN(parsed)) {
        offsetRef.current = parsed - Date.now();
      }
    }
    setNow(Date.now() + offsetRef.current);
    const timer = setInterval(() => setNow(Date.now() + offsetRef.current), tickMs);
    return () => clearInterval(timer);
  }, [serverTime, tickMs]);

  return now;
}
