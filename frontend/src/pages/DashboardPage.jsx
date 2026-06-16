/**
 * pages/DashboardPage.jsx
 * ------------------------
 * Overview dashboard showing aggregate stats across all agents.
 * Acts as the home screen — quick glance at system health.
 */

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Zap, BookOpen, Activity, ArrowRight, Clock } from 'lucide-react';
import { fetchAgents } from '../api/client';
import { StatusBadge, serverTypeColour, Spinner } from '../components/shared';

export default function DashboardPage() {
  const navigate = useNavigate();
  const [agents, setAgents]   = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAgents()
      .then(setAgents)
      .finally(() => setLoading(false));
  }, []);

  // ── Aggregate stats ──────────────────────────────────────────────────────

  const totalEvents  = agents.reduce((n, a) => n + (a.event_count ?? 0), 0);
  const totalRules   = agents.reduce((n, a) => n + (a.rule_count  ?? 0), 0);
  const activeAgents = agents.filter((a) => a.status === 'active').length;

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <Spinner size={30} />
      </div>
    );
  }

  return (
    <div>
      {/* Page header */}
      <div className="page-header">
        <div className="page-title">Dashboard</div>
        <div className="page-sub">
          {agents.length === 0
            ? 'No agents deployed yet.'
            : `Monitoring ${agents.length} server${agents.length !== 1 ? 's' : ''}.`}
        </div>
      </div>

      {/* Stat cards */}
      <div className="stats-row">
        <StatCard
          icon={<Bot size={20} color="var(--accent)" />}
          value={agents.length}
          label="Total agents"
          accent="var(--accent)"
        />
        <StatCard
          icon={<Activity size={20} color="var(--green)" />}
          value={activeAgents}
          label="Active agents"
          accent="var(--green)"
        />
        <StatCard
          icon={<Zap size={20} color="var(--amber)" />}
          value={totalEvents}
          label="Event triggers"
          accent="var(--amber)"
        />
        <StatCard
          icon={<BookOpen size={20} color="var(--purple)" />}
          value={totalRules}
          label="Rules configured"
          accent="var(--purple)"
        />
      </div>

      {/* Recent agents */}
      {agents.length > 0 && (
        <>
          <div
            className="flex items-center justify-between"
            style={{ marginBottom: 14 }}
          >
            <div className="section-label" style={{ margin: 0 }}>Recent agents</div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => navigate('/agents')}
            >
              View all <ArrowRight size={13} />
            </button>
          </div>

          {agents.slice(0, 5).map((agent) => (
            <DashboardAgentRow
              key={agent.id}
              agent={agent}
              onClick={() => navigate('/agents')}
            />
          ))}
        </>
      )}

      {/* Empty state */}
      {agents.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <Bot
            size={44}
            style={{ margin: '0 auto 16px', display: 'block', opacity: 0.3 }}
          />
          <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text2)', marginBottom: 8 }}>
            No agents deployed
          </div>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 20 }}>
            Create your first agent to start monitoring your infrastructure.
          </div>
          <button className="btn btn-primary" onClick={() => navigate('/agents')}>
            <Zap size={14} /> Get started
          </button>
        </div>
      )}

      {/* Getting-started tips (shown when agents exist) */}
      {agents.length > 0 && (
        <div className="card" style={{ marginTop: 24 }}>
          <div className="section-label">Phase 1 capabilities</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 14,
              marginTop: 12,
            }}
          >
            {[
              { icon: '🖥️', title: 'Multi-cloud targets', desc: 'AWS, GCP, Azure, physical servers' },
              { icon: '⚡', title: 'Event triggers',      desc: 'Process health, CPU, disk, ports, logs' },
              { icon: '📋', title: 'Rulebook actions',   desc: 'Restart, alert, script, scale, webhook' },
              { icon: '🔒', title: 'Safety guardrails',  desc: 'Cooldown, circuit breaker, max triggers' },
            ].map((f) => (
              <div
                key={f.title}
                style={{
                  background: 'var(--bg3)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 20, marginBottom: 6 }}>{f.icon}</div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 3 }}>{f.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{f.desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Stat card ──────────────────────────────────────────────────────────────

function StatCard({ icon, value, label, accent }) {
  return (
    <div
      className="stat-card"
      style={{ borderTop: `2px solid ${accent}` }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 8,
            background: `${accent}18`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {icon}
        </div>
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

// ── Dashboard agent row ────────────────────────────────────────────────────

function DashboardAgentRow({ agent, onClick }) {
  const colour = serverTypeColour(agent.server_type);
  return (
    <div
      className="agent-card"
      style={{ padding: '13px 16px', marginBottom: 8 }}
      onClick={onClick}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          className="agent-icon"
          style={{
            background: `${colour}18`,
            border: `1px solid ${colour}40`,
            width: 32,
            height: 32,
            borderRadius: 8,
          }}
        >
          <Bot size={15} color={colour} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{agent.name}</div>
          <div className="font-mono" style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>
            {agent.server_host}
          </div>
        </div>

        <StatusBadge status={agent.status} />

        <span className="chip" style={{ fontSize: 11 }}>
          <Zap size={11} /> {agent.event_count}
        </span>
        <span className="chip" style={{ fontSize: 11 }}>
          <Clock size={11} /> {agent.poll_interval}s
        </span>
        <ArrowRight size={14} color="var(--text3)" />
      </div>
    </div>
  );
}
