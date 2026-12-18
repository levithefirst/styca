import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Shift, Status } from "./api";

export function useStatus(intervalMs = 5000) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .status()
        .then((s) => alive && (setStatus(s), setError(null)))
        .catch((e) => alive && setError((e as Error).message));
    load();
    const t = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [intervalMs]);
  return { status, error };
}

/** Polls one shift while it is active. Keeps the last good copy on network errors. */
export function useShift(id: string | null) {
  const [shift, setShift] = useState<Shift | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchedAt = useRef(0);
  const load = useCallback(async () => {
    if (!id) return;
    try {
      const s = await api.shift(id);
      fetchedAt.current = performance.now();
      setShift(s);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    setShift(null);
    if (!id) return;
    void load();
  }, [id, load]);
  const active = !!shift && !shift.closed;
  useEffect(() => {
    if (!id || (shift && !active)) return;
    const t = setInterval(load, 350);
    return () => clearInterval(t);
  }, [id, active, shift, load]);
  return { shift, setShift, error, fetchedAt, reload: load };
}

/** Re-renders on every animation frame while `on` is true, for smooth clocks. */
export function useFrame(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let raf = 0;
    const tick = () => {
      setN((n) => n + 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]);
}

export function useTitle(title: string, description?: string) {
  useEffect(() => {
    document.title = title;
    if (description) document.querySelector('meta[name="description"]')?.setAttribute("content", description);
  }, [title, description]);
}
