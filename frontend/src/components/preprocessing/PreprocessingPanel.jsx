/**
 * components/preprocessing/PreprocessingPanel.jsx
 * -------------------------------------------------
 * Shows:
 *   1. "Run preprocessing" button (runs for all events or a specific one)
 *   2. Live SSE log stream while running
 *   3. Per-event result cards showing discovered data + runtime commands
 *
 * Props:
 *   agentId   {string}
 *   events    {Array}   — agent.events array
 *   onDone    {Function} — called after preprocessing finishes (to refresh agent)
 */

import { useState, useEffect, useRef } from 'react';
import {
  Play, RefreshCw, ChevronDown, ChevronUp,
  CheckCircle, XCircle, Clock, Cpu, Terminal,
  AlertTriangle, Loader, Bot,
} from 'lucide-react';
import { fetchPreprocessingResults } from '../../api/preprocessing';
import { usePreprocessing } from '../../hooks/usePreprocessing';
import { Spinner } from '../shared';
import ModelPicker from './ModelPicker';

// ── Status icon helper ─────────────────────────────────────────────────────

function StatusIcon({ status, size = 15 }) {
  if (status === 'success') return <CheckCircle size={size} color="var(--green)" />;
  if (status === 'error')   return <XCircle     size={size} color="var(--red)"   />;
  if (status === 'running') return <Loader      size={size} color="var(--amber)" style={{ animation: 'spin 1s linear infinite' }} />;
  return <Clock size={size} color="var(--text3)" />;
}

// ── Log entry row ──────────────────────────────────────────────────────────

function LogEntry({ log }) {
  const colour =
    log.status === 'success' ? 'var(--green)'  :
    log.status === 'error'   ? 'var(--red)'    :
    log.status === 'running' ? 'var(--amber)'  :
    'var(--text3)';

  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 8,
      padding: '5px 0',
      borderBottom: '1px solid var(--border)',
      fontSize: 12,
      fontFamily: 'var(--font-mono, monospace)',
    }}>
      <StatusIcon status={log.status} size={13} />
      <span style={{ color, flex: 1, lineHeight: 1.5 }}>{log.message}</span>
      {log.ts && (
        <span style={{ color: 'var(--text3)', fontSize: 10, flexShrink: 0 }}>
          {new Date(log.ts).toLocaleTimeString()}
        </span>
      )}
    </div>
  );
}

// ── Discovered data card ───────────────────────────────────────────────────

function DiscoveryCard({ result, event }) {
  const [expanded, setExpanded] = useState(false);
  const dd = result.discovered_data  ?? {};
  const rc = result.runtime_commands ?? {};

  const statusColour =
    result.status === 'success' ? 'var(--green)' :
    result.status === 'error'   ? 'var(--red)'   :
    result.status === 'running' ? 'var(--amber)'  : 'var(--text3)';

  return (
    <div style={{
      background: 'var(--bg3)',
      border: `1px solid ${statusColour}30`,
      borderLeft: `3px solid ${statusColour}`,
      borderRadius: 'var(--radius)',
      marginBottom: 10,
      overflow: 'hidden',
    }}>
      {/* Header row */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer' }}
        onClick={() => setExpanded(!expanded)}
      >
        <StatusIcon status={result.status} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{event?.name ?? result.event_id}</div>
          {dd.summary && (
            <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{dd.summary}</div>
          )}
        </div>
        <span style={{ fontSize: 11, color: 'var(--text3)' }}>
          {result.ai_model_used ?? '—'}
        </span>
        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </div>

      {/* Error message */}
      {result.status === 'error' && result.error_message && (
        <div style={{
          margin: '0 14px 10px',
          background: 'rgba(239,68,68,.08)',
          border: '1px solid rgba(239,68,68,.2)',
          borderRadius: 6,
          padding: '8px 12px',
          fontSize: 12,
          color: 'var(--red)',
          display: 'flex',
          gap: 6,
          alignItems: 'flex-start',
        }}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          {result.error_message}
        </div>
      )}

      {/* Expanded detail */}
      {expanded && (
        <div style={{ padding: '0 14px 14px', borderTop: '1px solid var(--border)' }}>

          {/* Warnings */}
          {dd.warnings?.length > 0 && (
            <div style={{ marginTop: 10 }}>
              {dd.warnings.map((w, i) => (
                <div key={i} style={{
                  display: 'flex', gap: 6, alignItems: 'flex-start',
                  fontSize: 12, color: 'var(--amber)',
                  marginBottom: 4,
                }}>
                  <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                  {w}
                </div>
              ))}
            </div>
          )}

          {/* Discovered metadata */}
          {Object.keys(dd).length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)', marginTop: 12, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.05em' }}>
                Discovered metadata
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 12px' }}>
                {Object.entries(dd)
                  .filter(([k]) => !['summary', 'warnings', 'ai_model', 'health_check_notes'].includes(k))
                  .map(([k, v]) => {
                    if (!v || (Array.isArray(v) && v.length === 0)) return null;
                    const display = Array.isArray(v) ? v.join(', ') : String(v);
                    return (
                      <div key={k} style={{ borderBottom: '1px solid var(--border)', padding: '5px 0' }}>
                        <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>
                          {k.replace(/_/g, ' ')}
                        </div>
                        <div className="font-mono" style={{ fontSize: 12, color: 'var(--text)', marginTop: 2, wordBreak: 'break-all' }}>
                          {display}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </>
          )}

          {/* Runtime commands */}
          {Object.keys(rc).length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)', marginTop: 14, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '.05em', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={11} /> Runtime commands
              </div>
              {[
                ['check_command',   'Check'],
                ['verify_command',  'Verify'],
                ['restart_command', 'Restart'],
                ['info_command',    'Info'],
              ].map(([key, label]) => rc[key] && (
                <div key={key} style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 3 }}>{label}</div>
                  <div className="font-mono" style={{
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '7px 10px',
                    fontSize: 12,
                    color: 'var(--green)',
                    wordBreak: 'break-all',
                  }}>
                    {rc[key]}
                  </div>
                </div>
              ))}
            </>
          )}

          {/* Health check notes */}
          {dd.health_check_notes && (
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text2)', fontStyle: 'italic' }}>
              💡 {dd.health_check_notes}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main panel ─────────────────────────────────────────────────────────────

export default function PreprocessingPanel({ agentId, events, onDone }) {
  const { run, cancel, reset, isRunning, logs, results, error } = usePreprocessing(agentId);
  const [savedResults, setSavedResults] = useState([]);   // from DB on mount
  const [loadingResults, setLoadingResults] = useState(true);
  const logEndRef = useRef(null);

  // Auto-scroll log to bottom
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  // Load existing preprocessing results from DB on mount
  useEffect(() => {
    fetchPreprocessingResults(agentId)
      .then(setSavedResults)
      .catch(() => {})
      .finally(() => setLoadingResults(false));
  }, [agentId]);

  const handleRun = () => {
    // Do NOT await run() — it stays open for the entire SSE stream duration.
    // Awaiting it would block React's render loop and blank the screen.
    // Instead, fire-and-forget and use the isRunning flag to track state.
    run(null).then(async () => {
      // Stream finished — pull final results from DB
      const fresh = await fetchPreprocessingResults(agentId).catch(() => []);
      setSavedResults(fresh);
      onDone?.();
    });
  };

  // Merge live results (from SSE) with saved results for display
  const eventsWithResults = (events ?? []).map((ev) => {
    const live  = results[ev.id];
    const saved = savedResults.find((r) => r.event_id === ev.id);
    // Live result takes priority while stream is running; saved is authoritative after
    return {
      event: ev,
      result: live
        ? {
            event_id: ev.id,
            status: live.status,
            error_message: null,
            discovered_data: live.data?.discovered_data ?? {},
            runtime_commands: live.data?.runtime_commands ?? {},
            ai_model_used: 'streaming…',
          }
        : saved ?? null,
    };
  });

  const hasAnyResult = eventsWithResults.some((e) => e.result !== null);

  return (
    <div className="card" style={{ marginTop: 0 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{
          width: 32, height: 32, borderRadius: 8,
          background: 'rgba(34,197,94,.1)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Bot size={16} color="var(--green)" />
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Preprocessing agent</div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>
            Discovers target details and generates runtime commands for each event.
          </div>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {isRunning ? (
            <button className="btn btn-danger btn-sm" onClick={cancel}>
              Stop
            </button>
          ) : (
            <>
              {hasAnyResult && (
                <button className="btn btn-secondary btn-sm" onClick={reset}>
                  <RefreshCw size={13} /> Clear
                </button>
              )}
              <button
                className="btn btn-primary btn-sm"
                onClick={handleRun}
                disabled={!events || events.length === 0}
              >
                <Play size={13} />
                {hasAnyResult ? 'Re-run' : 'Run preprocessing'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Model picker — shown below header */}
      <ModelPicker onModelChange={() => {}} />

      {/* No events notice */}
      {(!events || events.length === 0) && (
        <div style={{ fontSize: 13, color: 'var(--text3)', textAlign: 'center', padding: '20px 0' }}>
          Add events to this agent first, then run preprocessing.
        </div>
      )}

      {/* Live log stream */}
      {logs.length > 0 && (
        <div style={{
          background: 'var(--bg)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '10px 12px',
          marginBottom: 14,
          maxHeight: 200,
          overflowY: 'auto',
        }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.05em', display: 'flex', alignItems: 'center', gap: 6 }}>
            {isRunning && <Spinner size={11} />}
            Live log
          </div>
          {logs.map((l, i) => <LogEntry key={i} log={l} />)}
          <div ref={logEndRef} />
        </div>
      )}

      {/* Top-level error */}
      {error && (
        <div style={{
          background: 'rgba(239,68,68,.08)',
          border: '1px solid rgba(239,68,68,.2)',
          borderRadius: 'var(--radius)',
          padding: '10px 14px',
          fontSize: 13,
          color: 'var(--red)',
          marginBottom: 14,
          display: 'flex',
          gap: 8,
        }}>
          <XCircle size={15} style={{ flexShrink: 0 }} /> {error}
        </div>
      )}

      {/* Per-event result cards */}
      {loadingResults ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text3)', fontSize: 13 }}>
          <Spinner size={14} /> Loading previous results…
        </div>
      ) : (
        eventsWithResults.map(({ event, result }) => result && (
          <DiscoveryCard key={event.id} result={result} event={event} />
        ))
      )}
    </div>
  );
}
