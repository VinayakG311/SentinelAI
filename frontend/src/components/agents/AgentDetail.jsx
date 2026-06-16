/**
 * components/agents/AgentDetail.jsx
 * -----------------------------------
 * Full detail view for a single agent.
 * Tabs: Events & Rules | Permissions | Preprocessing
 */

import { useState } from 'react';
import {
  ArrowLeft, Trash2, Clock, Activity, Radio,
  Server, Zap, BookOpen, ChevronDown, ChevronUp,
  Shield, Bot, Plus,
} from 'lucide-react';
import { createEvent, deleteEvent, deleteRule } from '../../api/client';
import EventForm from '../events/EventForm';
import PermissionsPanel from '../preprocessing/PermissionsPanel';
import PreprocessingPanel from '../preprocessing/PreprocessingPanel';
import MonitorPanel from '../monitor/MonitorPanel';
import { StatusBadge, ConfirmDialog, serverTypeColour, CATEGORY_LABELS, CONDITION_LABELS, ACTION_LABELS } from '../shared';
import { useToast } from '../../hooks/useToast';

const blankEvent = () => ({
  name: '', category: 'process_health', target_metric: '',
  condition: 'not_running', threshold: 'N/A',
  grace_period_seconds: 30, status: 'active', rules: [],
});

const TABS = [
  { key: 'events',         label: 'Events & Rules', icon: <Zap size={14} /> },
  { key: 'permissions',    label: 'Permissions',    icon: <Shield size={14} /> },
  { key: 'preprocessing',  label: 'Preprocessing',  icon: <Bot size={14} /> },
  { key: 'monitor',        label: 'Monitor',        icon: <Radio size={14} /> },
];

export default function AgentDetail({ agent, onBack, onRefresh, onDelete }) {
  const toast  = useToast();
  const [tab,          setTab]          = useState('events');
  const [addingEvent,  setAddingEvent]  = useState(false);
  const [newEvent,     setNewEvent]     = useState(blankEvent());
  const [confirm,      setConfirm]      = useState(null);
  const [expandedEvts, setExpanded]     = useState({});
  const [saving,       setSaving]       = useState(false);

  const toggleEvent = (id) => setExpanded((e) => ({ ...e, [id]: !e[id] }));
  const typeColour  = serverTypeColour(agent.server_type);

  // ── Save new event ───────────────────────────────────────────────────────
  const saveEvent = async () => {
    if (!newEvent.name.trim() || !newEvent.target_metric.trim()) {
      toast('Event name and target metric are required.', 'error'); return;
    }
    setSaving(true);
    try {
      const clean = { ...newEvent, rules: (newEvent.rules ?? []).map(({ _key, ...r }) => r) };
      await createEvent(agent.id, clean);
      toast('Event added!');
      setAddingEvent(false);
      setNewEvent(blankEvent());
      onRefresh();
    } catch { toast('Failed to save event.', 'error'); }
    finally   { setSaving(false); }
  };

  // ── Delete handlers ──────────────────────────────────────────────────────
  const handleDeleteEvent = async () => {
    try { await deleteEvent(agent.id, confirm.id); toast('Event deleted.'); onRefresh(); }
    catch { toast('Failed to delete event.', 'error'); }
    setConfirm(null);
  };
  const handleDeleteRule = async () => {
    try { await deleteRule(confirm.extra, confirm.id); toast('Rule deleted.'); onRefresh(); }
    catch { toast('Failed to delete rule.', 'error'); }
    setConfirm(null);
  };
  const handleDeleteAgent = async () => { setConfirm(null); onDelete(); };

  return (
    <div>
      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <button className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={16} /> Back
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{agent.name}</div>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>
            {agent.server_label || agent.server_host}
          </div>
        </div>
        <StatusBadge status={agent.status} />
        <button className="btn btn-danger btn-sm" onClick={() => setConfirm({ type: 'agent' })}>
          <Trash2 size={14} /> Delete agent
        </button>
      </div>

      {/* ── Server info strip ────────────────────────────────────────────── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
          <InfoPill icon={<Server size={13} />}   label="Host"     value={agent.server_host} mono />
          <InfoPill icon={<Activity size={13} />} label="Type"     value={agent.server_type.toUpperCase()} colour={typeColour} />
          <InfoPill icon={<Clock size={13} />}    label="Polling"  value={`${agent.poll_interval}s`} />
          <InfoPill icon={<Zap size={13} />}      label="Events"   value={agent.events?.length ?? 0} />
          <InfoPill icon={<BookOpen size={13} />} label="Rules"    value={(agent.events ?? []).reduce((n, e) => n + (e.rules?.length ?? 0), 0)} />
        </div>
      </div>

      {/* ── Tab bar ──────────────────────────────────────────────────────── */}
      <div className="tab-bar" style={{
        display: 'flex', gap: 4, background: 'var(--bg2)',
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        padding: 4, marginBottom: 18,
      }}>
        {TABS.map(({ key, label, icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 6, padding: '7px 12px', borderRadius: 6, border: 'none',
              background: tab === key ? 'var(--bg3)' : 'transparent',
              color: tab === key ? 'var(--text)' : 'var(--text2)',
              fontWeight: tab === key ? 600 : 400,
              fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
              boxShadow: tab === key ? '0 0 0 1px var(--border)' : 'none',
              transition: 'all .15s',
            }}
          >
            {icon} {label}
          </button>
        ))}
      </div>

      {/* ── Tab: Events & Rules ──────────────────────────────────────────── */}
      {tab === 'events' && (
        <>
          <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
            <div className="section-label" style={{ margin: 0 }}>
              EVENTS ({agent.events?.length ?? 0})
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => { setAddingEvent(true); setNewEvent(blankEvent()); }}>
              <Plus size={13} /> Add event
            </button>
          </div>

          {addingEvent && (
            <div style={{ marginBottom: 14 }}>
              <EventForm event={newEvent} onChange={setNewEvent} />
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => setAddingEvent(false)}>Cancel</button>
                <button className="btn btn-primary btn-sm" onClick={saveEvent} disabled={saving}>
                  {saving ? 'Saving…' : 'Save event'}
                </button>
              </div>
            </div>
          )}

          {(!agent.events || agent.events.length === 0) && !addingEvent && (
            <div className="empty"><Zap /><p>No events yet.</p></div>
          )}

          {(agent.events ?? []).map((ev) => (
            <div key={ev.id} className="event-row" style={{ marginBottom: 10 }}>
              <div
                className="event-row-header"
                style={{ cursor: 'pointer' }}
                onClick={() => toggleEvent(ev.id)}
              >
                <span className="badge badge-blue">{CATEGORY_LABELS[ev.category]}</span>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{ev.name}</span>
                <StatusBadge status={ev.status} />
                <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="text-sm text-muted">{ev.rules?.length ?? 0} rule{ev.rules?.length !== 1 ? 's' : ''}</span>
                  <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setConfirm({ type: 'event', id: ev.id }); }}>
                    <Trash2 size={13} color="var(--red)" />
                  </button>
                  {expandedEvts[ev.id] ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </span>
              </div>

              {expandedEvts[ev.id] && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.7 }}>
                    <span className="font-mono">{ev.target_metric}</span>
                    {' · '}{CONDITION_LABELS[ev.condition]}
                    {ev.condition !== 'not_running' && <> <span className="font-mono">{ev.threshold}</span></>}
                    {' · '}grace {ev.grace_period_seconds}s
                  </div>
                  <div style={{ marginTop: 10 }}>
                    {(ev.rules ?? []).map((rule) => (
                      <div key={rule.id} className="rule-row">
                        <span className="badge badge-purple">rule</span>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>{rule.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>
                            {ACTION_LABELS[rule.action_type]} · cooldown {rule.cooldown_minutes}m · max {rule.max_triggers_per_hour}/hr
                          </div>
                        </div>
                        <button className="btn btn-ghost btn-sm" onClick={() => setConfirm({ type: 'rule', id: rule.id, extra: ev.id })}>
                          <Trash2 size={13} color="var(--red)" />
                        </button>
                      </div>
                    ))}
                    {(ev.rules ?? []).length === 0 && (
                      <div style={{ fontSize: 12, color: 'var(--text3)', padding: '8px 0' }}>No rules attached.</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {/* ── Tab: Permissions ─────────────────────────────────────────────── */}
      {tab === 'permissions' && (
        <PermissionsPanel agentId={agent.id} onSaved={() => {}} />
      )}

      {/* ── Tab: Preprocessing ───────────────────────────────────────────── */}
      {tab === 'preprocessing' && (
        <PreprocessingPanel
          agentId={agent.id}
          events={agent.events ?? []}
          onDone={onRefresh}
        />
      )}

      {/* ── Tab: Monitor ─────────────────────────────────────────────────── */}
      {tab === 'monitor' && (
        <MonitorPanel
          agentId={agent.id}
          events={agent.events ?? []}
        />
      )}

      {/* ── Confirm dialogs ──────────────────────────────────────────────── */}
      {confirm?.type === 'event' && (
        <ConfirmDialog title="Delete event" message="This will also delete all rules." onConfirm={handleDeleteEvent} onCancel={() => setConfirm(null)} />
      )}
      {confirm?.type === 'rule' && (
        <ConfirmDialog title="Delete rule" message="This rule will be permanently removed." onConfirm={handleDeleteRule} onCancel={() => setConfirm(null)} />
      )}
      {confirm?.type === 'agent' && (
        <ConfirmDialog title="Delete agent" message="This will permanently delete the agent, all events, and rules." onConfirm={handleDeleteAgent} onCancel={() => setConfirm(null)} />
      )}
    </div>
  );
}

function InfoPill({ icon, label, value, mono = false, colour }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <div style={{ fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4 }}>{icon} {label}</div>
      <div className={mono ? 'font-mono' : ''} style={{ fontSize: 13, color: colour ?? 'var(--text)', fontWeight: 500 }}>{value}</div>
    </div>
  );
}
