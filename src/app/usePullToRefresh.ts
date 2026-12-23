import { useCallback, useRef, useState, type TouchEvent } from "react";
import { tap } from "./ui";

const THRESHOLD = 72;

/**
 * Adds a smooth native-feeling pull-to-refresh gesture to a scrollable `.page` container.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown> | void) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef<number | null>(null);

  const onTouchStart = useCallback((e: TouchEvent<HTMLElement>) => {
    if (refreshing) return;
    if (e.currentTarget.scrollTop <= 0 && e.touches.length === 1) {
      startY.current = e.touches[0]!.clientY;
    } else {
      startY.current = null;
    }
  }, [refreshing]);

  const onTouchMove = useCallback((e: TouchEvent<HTMLElement>) => {
    if (startY.current === null || refreshing) return;
    if (e.currentTarget.scrollTop > 0) {
      startY.current = null;
      setPull(0);
      return;
    }
    const delta = e.touches[0]!.clientY - startY.current;
    if (delta > 0) {
      setPull(Math.min(THRESHOLD * 1.4, delta * 0.5));
    } else {
      setPull(0);
    }
  }, [refreshing]);

  const onTouchEnd = useCallback(() => {
    if (startY.current === null) return;
    startY.current = null;
    if (pull >= THRESHOLD && !refreshing) {
      tap();
      setRefreshing(true);
      setPull(0);
      Promise.resolve(onRefresh()).finally(() => {
        setTimeout(() => setRefreshing(false), 350);
      });
    } else {
      setPull(0);
    }
  }, [pull, refreshing, onRefresh]);

  return {
    pull,
    ready: pull >= THRESHOLD,
    refreshing,
    bind: { onTouchStart, onTouchMove, onTouchEnd },
  };
}
