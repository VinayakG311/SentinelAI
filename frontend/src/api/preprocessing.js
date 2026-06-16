/**
 * api/preprocessing.js
 * ---------------------
 * All HTTP calls related to agent permissions and preprocessing.
 */

import axios from 'axios';

const http = axios.create({
  baseURL: 'http://localhost:8000/api',
  headers: { 'Content-Type': 'application/json' },
});

// ── Permissions ────────────────────────────────────────────────────────────

/** Fetch permissions for an agent. */
export const fetchPermissions = async (agentId) => {
  const { data } = await http.get(`/agents/${agentId}/permissions`);
  return data;
};

/** Create or replace permissions for an agent. */
export const savePermissions = async (agentId, payload) => {
  const { data } = await http.put(`/agents/${agentId}/permissions`, payload);
  return data;
};

// ── Preprocessing results ──────────────────────────────────────────────────

/** Fetch all preprocessing results for an agent. */
export const fetchPreprocessingResults = async (agentId) => {
  const { data } = await http.get(`/agents/${agentId}/preprocessing-results`);
  return data;
};

/** Fetch preprocessing result for a single event. */
export const fetchEventPreprocessingResult = async (eventId) => {
  const { data } = await http.get(`/events/${eventId}/preprocessing-result`);
  return data;
};

/**
 * Open an SSE stream for a preprocessing run.
 * Returns an EventSource object — caller is responsible for closing it.
 *
 * @param {string} agentId
 * @param {string[]|null} eventIds  — null means all events
 * @returns {Promise<EventSource>}
 */
export const streamPreprocessing = async (agentId, eventIds = null) => {
  // We need to POST with a body, but EventSource only supports GET.
  // Solution: first POST to get a run token, then SSE via GET.
  // Simpler shortcut for Phase 1: POST returns StreamingResponse directly —
  // we use fetch() with a ReadableStream reader instead of EventSource.
  const response = await fetch(`http://localhost:8000/api/agents/${agentId}/preprocess`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_ids: eventIds }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Preprocessing failed to start: ${text}`);
  }

  return response; // caller reads response.body as a stream
};

// ── Model management ───────────────────────────────────────────────────────

/** Fetch available free models and the currently active one. */
export const fetchModels = async () => {
  const { data } = await http.get('/models/free');
  return data;
};

/** Switch the active model (takes effect immediately server-side). */
export const selectModel = async (model) => {
  const { data } = await http.post('/models/select', { model });
  return data;
};
