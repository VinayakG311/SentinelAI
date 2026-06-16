/**
 * components/shared/index.jsx
 * ---------------------------
 * Small reusable UI primitives used throughout the app.
 */

import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Bot, Zap, BookOpen, X, AlertTriangle } from 'lucide-react';

// ── Sidebar ────────────────────────────────────────────────────────────────

export function Sidebar() {
  const navItems = [
    { to: '/',        icon: <LayoutDashboard size={16} />, label: 'Dashboard' },
    { to: '/agents',  icon: <Bot size={16} />,             label: 'Agents'    },
  ];

  return (
    <aside className="sidebar">
      {/* Logo / brand */}
      <div className="sidebar-logo">
        <div className="sidebar-logo-title">
          <Zap size={18} color="var(--accent)" />
          AgentMonitor
        </div>
        <div className="sidebar-logo-sub">Agentic infrastructure monitoring</div>
      </div>

      {/* Navigation */}
      <nav className="sidebar-nav">
        {navItems.map(({ to, icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
          >
            {icon}
            {label}
          </NavLink>
        ))}
      </nav>

      {/* Version info at the bottom */}
      <div className="sidebar-bottom">
        <div style={{ fontSize: 11, color: 'var(--text3)', paddingLeft: 12 }}>
          v0.1.0 — Phase 1
        </div>
      </div>
    </aside>
  );
}

// ── Status badge ───────────────────────────────────────────────────────────

const STATUS_MAP = {
  active:  { cls: 'badge-green',  label: 'Active'  },
  paused:  { cls: 'badge-amber',  label: 'Paused'  },
  error:   { cls: 'badge-red',    label: 'Error'   },
};

export function StatusBadge({ status }) {
  const { cls, label } = STATUS_MAP[status] ?? { cls: 'badge-gray', label: status };
  return <span className={`badge ${cls}`}>{label}</span>;
}

// ── Server type icon colour ────────────────────────────────────────────────

const TYPE_COLOURS = {
  aws:      '#f59e0b',
  gcp:      '#4f8ef7',
  azure:    '#60a5fa',
  physical: '#a78bfa',
};

export function serverTypeColour(type) {
  return TYPE_COLOURS[type] ?? '#8b9ab5';
}

// ── Confirm dialog ─────────────────────────────────────────────────────────

export function ConfirmDialog({ title, message, onConfirm, onCancel }) {
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} color="var(--red)" />
            <span className="modal-title">{title}</span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onCancel}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p style={{ color: 'var(--text2)', fontSize: 14 }}>{message}</p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-danger" onClick={onConfirm}>Delete</button>
        </div>
      </div>
    </div>
  );
}

// ── Loading spinner ────────────────────────────────────────────────────────

export function Spinner({ size = 20 }) {
  return (
    <svg
      width={size} height={size}
      viewBox="0 0 24 24"
      style={{ animation: 'spin 1s linear infinite' }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <circle cx="12" cy="12" r="10" stroke="var(--border2)" strokeWidth="3" fill="none" />
      <path d="M12 2a10 10 0 0 1 10 10" stroke="var(--accent)" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

// ── Section divider with label ─────────────────────────────────────────────

export function SectionLabel({ children }) {
  return <div className="section-label">{children}</div>;
}

// ── Category → human label map ─────────────────────────────────────────────

export const CATEGORY_LABELS = {
  process_health: 'Process health',
  port:           'Port reachability',
  cpu:            'CPU usage',
  memory:         'Memory usage',
  disk:           'Disk usage',
  log_pattern:    'Log pattern',
  custom:         'Custom metric',
};

export const CONDITION_LABELS = {
  gt:            '> greater than',
  lt:            '< less than',
  eq:            '= equals',
  not_running:   'is not running',
  pattern_match: 'matches pattern',
};

export const ACTION_LABELS = {
  restart_service: '🔄 Restart service',
  send_alert:      '🔔 Send alert',
  run_script:      '⚙️ Run script',
  scale_up:        '📈 Scale up',
  send_webhook:    '🌐 Send webhook',
};
