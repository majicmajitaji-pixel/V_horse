import { useEffect, useState } from 'react';

const MIN_BLINK_INTERVAL_MS = 2500;
const MAX_BLINK_INTERVAL_MS = 5000;
const BLINK_DURATION_MS = 150;

export function useAutoBlink(enabled: boolean): boolean {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIsBlinking(false);
      return;
    }

    let nextTimer: number | undefined;
    let closeTimer: number | undefined;
    let cancelled = false;

    const scheduleNextBlink = () => {
      const delay =
        MIN_BLINK_INTERVAL_MS +
        Math.random() * (MAX_BLINK_INTERVAL_MS - MIN_BLINK_INTERVAL_MS);

      nextTimer = window.setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);

        closeTimer = window.setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          scheduleNextBlink();
        }, BLINK_DURATION_MS);
      }, delay);
    };

    scheduleNextBlink();

    return () => {
      cancelled = true;
      if (nextTimer !== undefined) window.clearTimeout(nextTimer);
      if (closeTimer !== undefined) window.clearTimeout(closeTimer);
    };
  }, [enabled]);

  return isBlinking;
}
