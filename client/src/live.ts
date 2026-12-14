import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, serverNow } from './api';

// Loads data, then reloads it when the server says a matching RFQ changed, or when a deadline passes.
export function useLiveData<T>(
  load: () => Promise<T>,
  options: { matches: (rfqId: number) => boolean; deadlines?: (data: T) => string[] },
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const loadRef = useRef(load);
  const optionsRef = useRef(options);
  loadRef.current = load;
  optionsRef.current = options;

  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    }
  }, []);

  useEffect(() => {
    void reload();
    const source = new EventSource('/api/stream');
    source.onopen = () => {
      setConnected(true);
      void reload(); // catch up on anything missed while disconnected
    };
    source.onerror = () => setConnected(false);
    source.addEventListener('rfq', (e) => {
      const { id } = JSON.parse((e as MessageEvent<string>).data) as { id: number };
      if (optionsRef.current.matches(id)) void reload();
    });
    return () => source.close();
  }, [reload]);

  // Reload just after the next deadline, so status flips from Active to Closed without a click
  useEffect(() => {
    if (!data || !optionsRef.current.deadlines) return;
    const now = serverNow();
    const next = optionsRef.current
      .deadlines(data)
      .map(Date.parse)
      .filter((t) => t > now)
      .sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const timer = setTimeout(() => void reload(), Math.min(next - now + 300, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [data, reload]);

  return { data, error, connected, reload, setData };
}

// Re-renders every second, for countdowns
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
