/**
 * hooks/usePreprocessing.js
 * --------------------------
 * Custom hook that manages a preprocessing SSE stream.
 *
 * Usage:
 *   const { run, logs, isRunning, results } = usePreprocessing(agentId);
 *   await run(eventIds);   // starts stream
 *
 * State:
 *   isRunning  {bool}     — stream is active
 *   logs       {Array}    — list of {status, message, event_name, event_id, data}
 *   results    {Object}   — map of eventId → latest status/data
 *   error      {string}   — top-level error if stream couldn't start
 */

import { useState, useCallback, useRef } from 'react';
import { streamPreprocessing } from '../api/preprocessing';

export function usePreprocessing(agentId) {
  const [isRunning, setIsRunning] = useState(false);
  const [logs,      setLogs]      = useState([]);
  const [results,   setResults]   = useState({});   // eventId → {status, data, ...}
  const [error,     setError]     = useState(null);
  const readerRef = useRef(null);

  const run = useCallback(async (eventIds = null) => {
    setIsRunning(true);
    setError(null);
    setLogs([]);
    setResults({});

    try {
      const response = await streamPreprocessing(agentId, eventIds);

      const reader = response.body.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = '';

      // Read chunks from the SSE stream
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // SSE lines end with \n\n — split and process complete messages
        const parts = buffer.split('\n\n');
        buffer = parts.pop(); // keep incomplete chunk in buffer

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;

          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const msg = JSON.parse(jsonStr);

            // Append to log list
            setLogs((prev) => [...prev, { ...msg, ts: Date.now() }]);

            // Update per-event result map
            if (msg.event_id) {
              setResults((prev) => ({
                ...prev,
                [msg.event_id]: {
                  status:     msg.status,
                  message:    msg.message,
                  event_name: msg.event_name,
                  data:       msg.data ?? prev[msg.event_id]?.data,
                },
              }));
            }
          } catch {
            // Non-JSON line — ignore
          }
        }
      }
    } catch (err) {
      setError(err.message);
      setLogs((prev) => [
        ...prev,
        { status: 'error', message: err.message, ts: Date.now() },
      ]);
    } finally {
      setIsRunning(false);
    }
  }, [agentId]);

  const cancel = useCallback(() => {
    readerRef.current?.cancel();
    setIsRunning(false);
  }, []);

  const reset = useCallback(() => {
    setLogs([]);
    setResults({});
    setError(null);
  }, []);

  return { run, cancel, reset, isRunning, logs, results, error };
}
