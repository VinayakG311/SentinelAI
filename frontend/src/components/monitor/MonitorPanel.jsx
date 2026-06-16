/**
 * components/monitor/MonitorPanel.jsx
 * -------------------------------------
 * The main monitoring tab inside AgentDetail.
 *
 * Layout:
 *   ┌─────────────────────────────────────────┐
 *   │ Status bar  [Start] [Stop] [Restart]    │
 *   ├────────────┬────────────────────────────┤
 *   │ Sub-tabs:  Poll Runs | Actions | Log    │
 *   └────────────┴────────────────────────────┘
 *
 * Props:
 *   agentId  {string}
 *   events   {Array}   — agent.events (for event name lookup)
 */

import { useState, useEffect, useRef } from 'react';
import {
  Play, Square, RefreshCw, Activity, Zap,
  Terminal, BookOpen, Clock, CheckCircle,
  XCircle, AlertTriangle, Loader, ChevronDown, ChevronUp,
} from 'lucide-react';
import { useMonitor } from '../../hooks/useMonitor';
import { Spinner } from '../shared';

// ── Helpers ────────────────────────────────────────────────────────────────

function StatusDot({ running }) {
  return (
    <span style={{
      display: 'inline-block',
      width: 9, height: 9,
      borderRadius: '50%',
      background: running ? 'var(--green)' : 'var(--border2)',
      boxShadow: running ? '0 0 6px var(--green)' : 'none',
      flexShrink: 0,
    }} />
  );
}

function OutcomeIcon({ outcome }) {
  if (outcome === 'success') return <CheckCircle size={14} color="var(--green)" />;
  if (outcome === 'failed')  return <XCircle     size={14} color="var(--red)"   />;
  if (outcome === 'cooldown')return <Clock       size={14} color="var(--text3)" />;
  return <AlertTriangle size={14} color="var(--amber)" />;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
}


// ── Status bar ─────────────────────────────────────────────────────────────

function StatusBar({ status, loading, error, onStart, onStop, onRestart }) {
  const running = status?.running ?? false;

  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>

        {/* Running indicator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <StatusDot running={running} />
          <span style={{ fontSize: 14, fontWeight: 600 }}>
            {running ? 'Monitor running' : 'Monitor stopped'}
          </span>
        </div>

        {/* Meta chips */}
        {running && status?.poll_interval && (
          <span className="chip" style={{ fontSize: 11 }}>
            <Clock size={11} /> every {status.poll_interval}s
          </span>
        )}
        {running && status?.last_run_at && (
          <span className="chip" style={{ fontSize: 11 }}>
            last run {fmtTime(status.last_run_at)}
          </span>
        )}
        {running && status?.next_run_in_seconds != null && (
          <span className="chip" style={{ fontSize: 11 }}>
            next in ~{Math.ceil(status.next_run_in_seconds)}s
          </span>
        )}

        {/* Controls */}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {!running ? (
            <button
              className="btn btn-primary btn-sm"
              onClick={onStart}
              disabled={loading}
            >
              {loading ? <Spinner size={13} /> : <Play size={13} />}
              Start monitor
            </button>
          ) : (
            <>
              <button
                className="btn btn-secondary btn-sm"
                onClick={onRestart}
                disabled={loading}
              >
                {loading ? <Spinner size={13} /> : <RefreshCw size={13} />}
                Restart
              </button>
              <button
                className="btn btn-danger btn-sm"
                onClick={onStop}
                disabled={loading}
              >
                {loading ? <Spinner size={13} /> : <Square size={13} />}
                Stop
              </button>
            </>
          )}
        </div>
      </div>

      {/* Error */}
      {error && (
        <div style={{
          marginTop: 10, fontSize: 12, color: 'var(--red)',
          background: 'rgba(239,68,68,.08)',
          border: '1px solid rgba(239,68,68,.2)',
          borderRadius: 'var(--radius)', padding: '8px 12px',
          display: 'flex', gap: 6, alignItems: 'flex-start',
        }}>
          <XCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
        </div>
      )}

      {/* Preprocessing warning */}
      {!running && !error && (
        <div style={{
          marginTop: 10, fontSize: 12, color: 'var(--text3)',
          display: 'flex', gap: 6, alignItems: 'flex-start',
        }}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          Run preprocessing first so the monitor has check commands for each event.
        </div>
      )}
    </div>
  );
}


// ── Poll runs tab ──────────────────────────────────────────────────────────

function RunsTab({ runs, onRefresh, eventMap }) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={onRefresh}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {runs.length === 0 && (
        <div className="empty" style={{ padding: '30px 0' }}>
          <Activity size={28} style={{ margin: '0 auto 10px', display: 'block' }} />
          <p>No poll runs yet. Start the monitor to begin.</p>
        </div>
      )}

      {runs.map((run) => {
        const breachedEvents = Object.entries(run.event_results)
          .filter(([, r]) => r.breached);
        const okEvents = Object.entries(run.event_results)
          .filter(([, r]) => !r.breached && r.status !== 'skip');

        return (
          <RunRow key={run.id} run={run} eventMap={eventMap}
            breachedEvents={breachedEvents} okEvents={okEvents} />
        );
      })}
    </div>
  );
}

function RunRow({ run, eventMap, breachedEvents, okEvents }) {
  const [open, setOpen] = useState(false);
  const isAlert = run.status === 'alert';

  return (
    <div style={{
      background: 'var(--bg3)',
      border: `1px solid ${isAlert ? 'rgba(239,68,68,.3)' : 'var(--border)'}`,
      borderLeft: `3px solid ${isAlert ? 'var(--red)' : 'var(--green)'}`,
      borderRadius: 'var(--radius)',
      marginBottom: 8,
      overflow: 'hidden',
    }}>
      {/* Header row */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', cursor: 'pointer' }}
        onClick={() => setOpen(!open)}
      >
        {isAlert
          ? <AlertTriangle size={14} color="var(--red)" />
          : <CheckCircle   size={14} color="var(--green)" />}
        <span style={{ fontSize: 13, fontWeight: 500 }}>
          {fmtDate(run.ran_at)}
        </span>
        {isAlert
          ? <span className="badge badge-red">⚠ Alert — {breachedEvents.length} breach{breachedEvents.length !== 1 ? 'es' : ''}</span>
          : <span className="badge badge-green">All OK</span>}
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' }}>
          {Object.keys(run.event_results).length} events
        </span>
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </div>

      {/* Expanded detail */}
      {open && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '10px 14px' }}>
          {Object.entries(run.event_results).map(([evId, res]) => (
            <div key={evId} style={{
              display: 'flex', gap: 8, alignItems: 'flex-start',
              padding: '5px 0', borderBottom: '1px solid var(--border)',
              fontSize: 12,
            }}>
              {res.breached
                ? <AlertTriangle size={13} color="var(--red)"   style={{ flexShrink: 0, marginTop: 1 }} />
                : <CheckCircle   size={13} color="var(--green)" style={{ flexShrink: 0, marginTop: 1 }} />}
              <div>
                <span style={{ fontWeight: 500 }}>
                  {res.event_name || eventMap[evId] || evId.slice(0, 8)}
                </span>
                <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{res.message}</span>
                {res.stdout && (
                  <div className="font-mono" style={{
                    marginTop: 4, fontSize: 11, color: 'var(--text3)',
                    background: 'var(--bg)', padding: '3px 6px', borderRadius: 4,
                  }}>
                    {res.stdout.slice(0, 120)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


// ── Actions tab ────────────────────────────────────────────────────────────

function ActionsTab({ actions, onRefresh, eventMap }) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={onRefresh}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {actions.length === 0 && (
        <div className="empty" style={{ padding: '30px 0' }}>
          <BookOpen size={28} style={{ margin: '0 auto 10px', display: 'block' }} />
          <p>No actions fired yet. Actions appear here when the agent reacts to a breach.</p>
        </div>
      )}

      {actions.map((action) => (
        <ActionRow key={action.id} action={action} eventMap={eventMap} />
      ))}
    </div>
  );
}

function ActionRow({ action, eventMap }) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{
      background: 'var(--bg3)',
      border: '1px solid var(--border)',
      borderLeft: `3px solid ${
        action.outcome === 'success' ? 'var(--green)' :
        action.outcome === 'failed'  ? 'var(--red)'   :
        'var(--border2)'
      }`,
      borderRadius: 'var(--radius)',
      marginBottom: 8, overflow: 'hidden',
    }}>
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', cursor: 'pointer' }}
        onClick={() => setOpen(!open)}
      >
        <OutcomeIcon outcome={action.outcome} />
        <div style={{ flex: 1 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            {eventMap[action.event_id] || action.event_id.slice(0, 8)}
          </span>
          <span style={{ fontSize: 12, color: 'var(--text2)', marginLeft: 8 }}>
            {action.action_taken?.split(':')[0] || action.outcome}
          </span>
        </div>
        <span className={`badge badge-${
          action.outcome === 'success'  ? 'green' :
          action.outcome === 'failed'   ? 'red'   :
          action.outcome === 'cooldown' ? 'gray'  : 'amber'
        }`}>{action.outcome}</span>
        <span style={{ fontSize: 11, color: 'var(--text3)' }}>{fmtDate(action.fired_at)}</span>
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </div>

      {open && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '12px 14px' }}>
          {/* AI reasoning */}
          {action.ai_reasoning && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.04em' }}>
                🤖 AI reasoning
              </div>
              <div style={{
                fontSize: 12, color: 'var(--text2)', fontStyle: 'italic',
                background: 'rgba(79,142,247,.05)',
                border: '1px solid rgba(79,142,247,.1)',
                borderRadius: 6, padding: '7px 10px',
              }}>
                {action.ai_reasoning}
              </div>
            </div>
          )}

          {/* Command run */}
          {action.action_taken && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.04em' }}>Command</div>
              <div className="font-mono" style={{
                fontSize: 12, color: 'var(--green)',
                background: 'var(--bg)', border: '1px solid var(--border)',
                borderRadius: 6, padding: '7px 10px', wordBreak: 'break-all',
              }}>
                {action.action_taken}
              </div>
            </div>
          )}

          {/* Output */}
          {action.command_output && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.04em' }}>Output</div>
              <pre style={{
                fontSize: 11, fontFamily: 'monospace',
                color: 'var(--text2)', background: 'var(--bg)',
                border: '1px solid var(--border)', borderRadius: 6,
                padding: '7px 10px', overflowX: 'auto', whiteSpace: 'pre-wrap',
                maxHeight: 160, overflowY: 'auto', margin: 0,
              }}>
                {action.command_output}
              </pre>
            </div>
          )}

          {/* Resolved badge */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            {action.resolved
              ? <><CheckCircle size={13} color="var(--green)" /> Issue resolved after action</>
              : <><XCircle     size={13} color="var(--red)"   /> Issue persisted after action</>}
          </div>
        </div>
      )}
    </div>
  );
}


// ── Log viewer tab ─────────────────────────────────────────────────────────

function LogTab({ logLines, onRefresh }) {
  const endRef = useRef(null);

  // Auto-scroll to bottom when lines update
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logLines]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={onRefresh}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div style={{
        background: 'var(--bg)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: '10px 14px',
        height: 420,
        overflowY: 'auto',
        fontFamily: 'monospace',
        fontSize: 12,
      }}>
        {logLines.length === 0 ? (
          <div style={{ color: 'var(--text3)', textAlign: 'center', paddingTop: 30 }}>
            No log output yet. Start the monitor to see live logs here.
          </div>
        ) : (
          logLines.map((line, i) => {
            // Colour-code by log level
            const color =
              line.includes('ERROR')   ? 'var(--red)'    :
              line.includes('WARNING') ? 'var(--amber)'  :
              line.includes('BREACH')  ? 'var(--red)'    :
              line.includes('✓')       ? 'var(--green)'  :
              line.includes('⚡')       ? '#f97316'       :
              line.includes('===')     ? 'var(--accent)'  :
              'var(--text2)';

            return (
              <div key={i} style={{ color, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {line}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}


// ── Main panel ─────────────────────────────────────────────────────────────

const SUB_TABS = [
  { key: 'runs',    label: 'Poll runs',  icon: <Activity size={13} /> },
  { key: 'actions', label: 'Actions',    icon: <Zap      size={13} /> },
  { key: 'logs',    label: 'Log file',   icon: <Terminal size={13} /> },
];

export default function MonitorPanel({ agentId, events }) {
  const {
    status, runs, actions, logLines,
    loading, error,
    start, stop, restart,
    refreshRuns, refreshActions, refreshLogs,
  } = useMonitor(agentId);

  const [subTab, setSubTab] = useState('runs');

  // Build event id → name map for display
  const eventMap = Object.fromEntries((events ?? []).map(e => [e.id, e.name]));

  // Load initial data for sub-tabs
  useEffect(() => {
    refreshRuns();
    refreshActions();
    refreshLogs();
  }, []);

  // Refresh data when monitor starts/stops
  const handleStart = async () => {
    await start();
    setTimeout(() => { refreshRuns(); refreshLogs(); }, 1500);
  };

  const handleStop = async () => {
    await stop();
    refreshLogs();
  };

  const handleRestart = async () => {
    await restart();
    setTimeout(() => { refreshRuns(); refreshLogs(); }, 1500);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

      {/* Status + controls */}
      <StatusBar
        status={status}
        loading={loading}
        error={error}
        onStart={handleStart}
        onStop={handleStop}
        onRestart={handleRestart}
      />

      {/* Sub-tab bar */}
      <div style={{
        display: 'flex', gap: 4,
        background: 'var(--bg2)', border: '1px solid var(--border)',
        borderRadius: 'var(--radius)', padding: 4,
      }}>
        {SUB_TABS.map(({ key, label, icon }) => (
          <button
            key={key}
            onClick={() => {
              setSubTab(key);
              if (key === 'runs')    refreshRuns();
              if (key === 'actions') refreshActions();
              if (key === 'logs')    refreshLogs();
            }}
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 6, padding: '6px 10px', borderRadius: 6, border: 'none',
              background: subTab === key ? 'var(--bg3)' : 'transparent',
              color: subTab === key ? 'var(--text)' : 'var(--text2)',
              fontWeight: subTab === key ? 600 : 400,
              fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
              boxShadow: subTab === key ? '0 0 0 1px var(--border)' : 'none',
              transition: 'all .15s',
            }}
          >
            {icon} {label}
          </button>
        ))}
      </div>

      {/* Sub-tab content */}
      {subTab === 'runs'    && <RunsTab    runs={runs}       onRefresh={refreshRuns}    eventMap={eventMap} />}
      {subTab === 'actions' && <ActionsTab actions={actions} onRefresh={refreshActions} eventMap={eventMap} />}
      {subTab === 'logs'    && <LogTab     logLines={logLines} onRefresh={refreshLogs} />}
    </div>
  );
}
