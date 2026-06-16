/**
 * components/agents/CreateAgentWizard.jsx
 * ----------------------------------------
 * 3-step modal wizard for creating an agent:
 *   Step 1 — Server details (name, host, type, poll interval)
 *   Step 2 — Events (add 1-N event triggers)
 *   Step 3 — Review + submit
 *
 * On submit: POST /api/agents/ with the full nested payload.
 *
 * Props:
 *   onClose   {Function} - called when the modal should close
 *   onCreated {Function} - called with the new agent object after creation
 */

import { useState } from 'react';
import { X, Plus, ChevronRight, ChevronLeft, Check, Server } from 'lucide-react';
import { createAgent } from '../../api/client';
import EventForm from '../events/EventForm';
import { Spinner, ACTION_LABELS, CATEGORY_LABELS } from '../shared';

// ── Blank templates ──────────────────────────────────────────────────────────

const blankEvent = () => ({
  _key: Math.random(),
  name: '',
  category: 'process_health',
  target_metric: '',
  condition: 'not_running',
  threshold: 'N/A',
  grace_period_seconds: 30,
  status: 'active',
  rules: [],
});

const initialAgent = {
  name: '',
  server_host: '',
  server_type: 'aws',
  server_label: '',
  poll_interval: 30,
  status: 'active',
  connection_meta: {},
};

// ── Wizard steps config ──────────────────────────────────────────────────────

const STEPS = ['Server details', 'Events & rules', 'Review & deploy'];

export default function CreateAgentWizard({ onClose, onCreated }) {
  const [step, setStep]       = useState(0);
  const [agent, setAgent]     = useState(initialAgent);
  const [events, setEvents]   = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  // ── Field helpers ────────────────────────────────────────────────────────

  const setField = (field, value) => setAgent((a) => ({ ...a, [field]: value }));

  // ── Events management ────────────────────────────────────────────────────

  const addEvent  = () => setEvents((e) => [...e, blankEvent()]);
  const updateEvent = (idx, ev) => setEvents((arr) => { const n = [...arr]; n[idx] = ev; return n; });
  const removeEvent = (idx)     => setEvents((arr) => arr.filter((_, i) => i !== idx));

  // ── Validation ───────────────────────────────────────────────────────────

  const validateStep = () => {
    if (step === 0) {
      if (!agent.name.trim()) return 'Agent name is required.';
      if (!agent.server_host.trim()) return 'Server host / ID is required.';
    }
    return '';
  };

  const next = () => {
    const err = validateStep();
    if (err) { setError(err); return; }
    setError('');
    setStep((s) => s + 1);
  };

  const back = () => { setError(''); setStep((s) => s - 1); };

  // ── Submit ───────────────────────────────────────────────────────────────

  const submit = async () => {
    setLoading(true);
    setError('');
    try {
      // Strip internal _key fields before sending
      const cleanEvents = events.map(({ _key, rules, ...ev }) => ({
        ...ev,
        rules: (rules ?? []).map(({ _key: _rk, ...r }) => r),
      }));

      const payload = {
        ...agent,
        server_label: agent.server_label || agent.server_host,
        events: cleanEvents,
      };

      const created = await createAgent(payload);
      onCreated(created);
    } catch (e) {
      setError(e.response?.data?.detail ?? 'Failed to create agent. Is the backend running?');
    } finally {
      setLoading(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>

        {/* Header */}
        <div className="modal-header">
          <span className="modal-title">Create new agent</span>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={16} /></button>
        </div>

        {/* Step indicator */}
        <div style={{ padding: '16px 24px 0' }}>
          <div className="steps">
            {STEPS.map((label, i) => (
              <>
                <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div className={`step-dot ${i < step ? 'done' : i === step ? 'active' : 'inactive'}`}>
                    {i < step ? <Check size={13} /> : i + 1}
                  </div>
                  <div className="step-label">{label}</div>
                </div>
                {i < STEPS.length - 1 && (
                  <div className={`step-line ${i < step ? 'done' : ''}`} key={`line-${i}`} />
                )}
              </>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="modal-body">
          {error && (
            <div style={{ background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 16, fontSize: 13, color: 'var(--red)' }}>
              {error}
            </div>
          )}

          {/* ── Step 0: Server details ──────────────────────────────────── */}
          {step === 0 && (
            <>
              <div className="form-group">
                <label>Agent name *</label>
                <input
                  placeholder="e.g. Prod Kafka Monitor"
                  value={agent.name}
                  onChange={(e) => setField('name', e.target.value)}
                  autoFocus
                />
              </div>

              <div className="grid-2">
                <div className="form-group">
                  <label>Server type *</label>
                  <select value={agent.server_type} onChange={(e) => setField('server_type', e.target.value)}>
                    <option value="aws">AWS</option>
                    <option value="gcp">GCP</option>
                    <option value="azure">Azure</option>
                    <option value="physical">Physical server</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Polling interval (seconds) *</label>
                  <input
                    type="number" min={5}
                    value={agent.poll_interval}
                    onChange={(e) => setField('poll_interval', Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Server host / resource ID *</label>
                <input
                  placeholder={
                    agent.server_type === 'aws'      ? 'i-0a1b2c3d4e5f67890  or  10.0.1.25'
                    : agent.server_type === 'gcp'    ? 'projects/my-proj/zones/us-central1-a/instances/my-vm'
                    : agent.server_type === 'azure'  ? '/subscriptions/.../virtualMachines/my-vm'
                    : '192.168.1.100  or  myserver.internal'
                  }
                  value={agent.server_host}
                  onChange={(e) => setField('server_host', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Friendly server label (optional)</label>
                <input
                  placeholder="e.g. Kafka Prod Node 1"
                  value={agent.server_label}
                  onChange={(e) => setField('server_label', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Status</label>
                <select value={agent.status} onChange={(e) => setField('status', e.target.value)}>
                  <option value="active">Active — start monitoring immediately</option>
                  <option value="paused">Paused — save but don't monitor yet</option>
                </select>
              </div>
            </>
          )}

          {/* ── Step 1: Events & rules ──────────────────────────────────── */}
          {step === 1 && (
            <>
              <p style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 16 }}>
                Define what this agent watches. Each event can have one or more rules
                (actions to take when the event fires).
              </p>

              {events.map((ev, idx) => (
                <div key={ev._key} style={{ marginBottom: 14 }}>
                  <EventForm
                    event={ev}
                    onChange={(updated) => updateEvent(idx, updated)}
                    onRemove={() => removeEvent(idx)}
                  />
                </div>
              ))}

              {events.length === 0 && (
                <div className="empty" style={{ padding: '30px 0' }}>
                  <Server size={32} style={{ margin: '0 auto 10px', display: 'block', opacity: .4 }} />
                  <p>No events yet — add one below.</p>
                  <p style={{ fontSize: 12, marginTop: 4 }}>You can also add events after creating the agent.</p>
                </div>
              )}

              <button className="btn btn-secondary w-full" style={{ marginTop: 8 }} onClick={addEvent}>
                <Plus size={14} /> Add event trigger
              </button>
            </>
          )}

          {/* ── Step 2: Review ──────────────────────────────────────────── */}
          {step === 2 && (
            <ReviewPanel agent={agent} events={events} />
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer">
          {step > 0 && (
            <button className="btn btn-secondary" onClick={back} disabled={loading}>
              <ChevronLeft size={15} /> Back
            </button>
          )}
          <button className="btn btn-secondary" onClick={onClose} disabled={loading}>
            Cancel
          </button>
          {step < STEPS.length - 1 ? (
            <button className="btn btn-primary" onClick={next}>
              Next <ChevronRight size={15} />
            </button>
          ) : (
            <button className="btn btn-primary" onClick={submit} disabled={loading}>
              {loading ? <Spinner size={15} /> : <Check size={15} />}
              {loading ? 'Deploying…' : 'Deploy agent'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Review panel (step 3) ──────────────────────────────────────────────────

function ReviewPanel({ agent, events }) {
  return (
    <div>
      <div className="section-label">Agent</div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="field-preview">
          <Row label="Name"     val={agent.name} />
          <Row label="Type"     val={agent.server_type.toUpperCase()} />
          <Row label="Host"     val={agent.server_host} mono />
          <Row label="Label"    val={agent.server_label || '—'} />
          <Row label="Polling"  val={`Every ${agent.poll_interval}s`} />
          <Row label="Status"   val={agent.status} />
        </div>
      </div>

      <div className="section-label">Events ({events.length})</div>
      {events.length === 0 && (
        <p style={{ fontSize: 13, color: 'var(--text3)' }}>No events — you can add them later.</p>
      )}
      {events.map((ev, i) => (
        <div key={ev._key} className="event-row" style={{ marginBottom: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{ev.name || `Event ${i + 1}`}</div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>
            {CATEGORY_LABELS[ev.category]} · <span className="font-mono">{ev.target_metric}</span>
            {ev.condition !== 'not_running' && (
              <> · threshold <span className="font-mono">{ev.threshold}</span></>
            )}
            {' '}· grace {ev.grace_period_seconds}s
          </div>
          {(ev.rules ?? []).map((r, ri) => (
            <div key={ri} className="rule-row">
              <span className="badge badge-purple" style={{ fontSize: 11 }}>rule</span>
              <span style={{ fontSize: 12 }}>{r.name || ACTION_LABELS[r.action_type]}</span>
              <span style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 'auto' }}>
                cooldown {r.cooldown_minutes}m · max {r.max_triggers_per_hour}/hr
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Row({ label, val, mono = false }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
      <span style={{ color: 'var(--text2)', width: 110, flexShrink: 0 }}>{label}</span>
      <span className={mono ? 'font-mono' : ''} style={{ color: 'var(--text)' }}>{val}</span>
    </div>
  );
}
