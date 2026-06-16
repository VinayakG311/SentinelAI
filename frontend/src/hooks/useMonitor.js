/**
 * hooks/useMonitor.js
 * --------------------
 * Manages monitor state for one agent:
 *   - Polls /monitor/status every 3s to keep running/next-tick fresh
 *   - Exposes start/stop/restart with loading states
 *   - Provides refresh functions for runs, actions, and log lines
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchMonitorStatus,
  startMonitor, stopMonitor, restartMonitor,
  fetchMonitorRuns, fetchActionLogs, fetchLogLines,
} from '../api/monitor';

export function useMonitor(agentId) {
  const [status,    setStatus]  = useState(null);   // { running, poll_interval, last_run_at, ... }
  const [runs,      setRuns]    = useState([]);
  const [actions,   setActions] = useState([]);
  const [logLines,  setLogLines]= useState([]);
  const [loading,   setLoading] = useState(false);
  const [error,     setError]   = useState(null);

  const pollRef = useRef(null);

  // ── Status polling (every 3s while the component is mounted) ─────────────

  const refreshStatus = useCallback(async () => {
    try {
      const s = await fetchMonitorStatus(agentId);
      setStatus(s);
    } catch {
      // silently skip — component may have unmounted
    }
  }, [agentId]);

  useEffect(() => {
    refreshStatus();
    pollRef.current = setInterval(refreshStatus, 3000);
    return () => clearInterval(pollRef.current);
  }, [refreshStatus]);

  // ── Data loaders ──────────────────────────────────────────────────────────

  const refreshRuns    = useCallback(() =>
    fetchMonitorRuns(agentId, 50).then(setRuns).catch(() => {}), [agentId]);

  const refreshActions = useCallback(() =>
    fetchActionLogs(agentId, 50).then(setActions).catch(() => {}), [agentId]);

  const refreshLogs    = useCallback(() =>
    fetchLogLines(agentId, 150).then(d => setLogLines(d.lines ?? [])).catch(() => {}), [agentId]);

  // ── Control actions ───────────────────────────────────────────────────────

  const _control = useCallback(async (fn) => {
    setLoading(true);
    setError(null);
    try {
      await fn(agentId);
      await refreshStatus();
    } catch (e) {
      setError(e.response?.data?.detail ?? e.message ?? 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [agentId, refreshStatus]);

  const start   = () => _control(startMonitor);
  const stop    = () => _control(stopMonitor);
  const restart = () => _control(restartMonitor);

  return {
    status, runs, actions, logLines,
    loading, error,
    start, stop, restart,
    refreshRuns, refreshActions, refreshLogs,
  };
}
