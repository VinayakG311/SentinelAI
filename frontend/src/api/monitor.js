/**
 * api/monitor.js
 * ---------------
 * All HTTP calls for the monitoring agent —
 * start/stop/status, poll run history, action logs, and log file tail.
 */

import axios from 'axios';

const http = axios.create({
  baseURL: 'http://localhost:8000/api',
  headers: { 'Content-Type': 'application/json' },
});

// ── Control ────────────────────────────────────────────────────────────────

export const startMonitor   = (agentId) => http.post(`/agents/${agentId}/monitor/start`).then(r => r.data);
export const stopMonitor    = (agentId) => http.post(`/agents/${agentId}/monitor/stop`).then(r => r.data);
export const restartMonitor = (agentId) => http.post(`/agents/${agentId}/monitor/restart`).then(r => r.data);

// ── Status ─────────────────────────────────────────────────────────────────

export const fetchMonitorStatus = (agentId) =>
  http.get(`/agents/${agentId}/monitor/status`).then(r => r.data);

export const fetchAllMonitorStatuses = () =>
  http.get('/monitors').then(r => r.data);

// ── Run history ────────────────────────────────────────────────────────────

export const fetchMonitorRuns = (agentId, limit = 50) =>
  http.get(`/agents/${agentId}/monitor/runs`, { params: { limit } }).then(r => r.data);

// ── Action log ─────────────────────────────────────────────────────────────

export const fetchActionLogs = (agentId, limit = 50) =>
  http.get(`/agents/${agentId}/monitor/actions`, { params: { limit } }).then(r => r.data);

// ── Log file ───────────────────────────────────────────────────────────────

export const fetchLogLines = (agentId, lines = 100) =>
  http.get(`/agents/${agentId}/monitor/logs`, { params: { lines } }).then(r => r.data);
