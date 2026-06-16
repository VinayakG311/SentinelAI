/**
 * api/client.js
 * -------------
 * Centralised HTTP client for all backend calls.
 * All functions return the parsed response data directly
 * and throw on non-2xx so callers can catch uniformly.
 */

import axios from 'axios';

const http = axios.create({
  baseURL: 'http://localhost:8000/api',
  headers: { 'Content-Type': 'application/json' },
});

// ── Agents ─────────────────────────────────────────────────────────────────

/** Fetch all agents (summary list). */
export const fetchAgents = async () => {
  const { data } = await http.get('/agents/');
  return data;
};

/** Fetch a single agent with full event + rule detail. */
export const fetchAgent = async (id) => {
  const { data } = await http.get(`/agents/${id}`);
  return data;
};

/**
 * Create an agent, optionally with nested events and rules.
 * @param {Object} payload - matches AgentCreate schema
 */
export const createAgent = async (payload) => {
  const { data } = await http.post('/agents/', payload);
  return data;
};

/** Update specific agent fields (PATCH). */
export const updateAgent = async (id, fields) => {
  const { data } = await http.patch(`/agents/${id}`, fields);
  return data;
};

/** Delete an agent (cascades to events + rules). */
export const deleteAgent = async (id) => {
  await http.delete(`/agents/${id}`);
};

// ── Events ─────────────────────────────────────────────────────────────────

/** Fetch all events for a given agent. */
export const fetchEvents = async (agentId) => {
  const { data } = await http.get(`/agents/${agentId}/events`);
  return data;
};

/**
 * Add an event to an agent.
 * @param {string} agentId
 * @param {Object} payload - matches EventCreate schema
 */
export const createEvent = async (agentId, payload) => {
  const { data } = await http.post(`/agents/${agentId}/events`, payload);
  return data;
};

/** Remove an event from an agent. */
export const deleteEvent = async (agentId, eventId) => {
  await http.delete(`/agents/${agentId}/events/${eventId}`);
};

// ── Rules ──────────────────────────────────────────────────────────────────

/**
 * Add a rule to an event.
 * @param {string} eventId
 * @param {Object} payload - matches RuleCreate schema
 */
export const createRule = async (eventId, payload) => {
  const { data } = await http.post(`/events/${eventId}/rules`, payload);
  return data;
};

/** Remove a rule from an event. */
export const deleteRule = async (eventId, ruleId) => {
  await http.delete(`/events/${eventId}/rules/${ruleId}`);
};
