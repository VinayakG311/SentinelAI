/**
 * pages/AgentsPage.jsx
 * ---------------------
 * Main agents page — lists all agents and lets users drill into one.
 * Hosts the CreateAgentWizard modal and the AgentDetail view.
 *
 * State machine:
 *   view === 'list'   — show agent cards
 *   view === 'detail' — show AgentDetail for selectedAgent
 */

import { useState, useEffect, useCallback } from 'react';
import { Plus, Bot, Clock, Zap, BookOpen, Server } from 'lucide-react';
import { fetchAgents, fetchAgent, deleteAgent } from '../api/client';
import CreateAgentWizard from '../components/agents/CreateAgentWizard';
import AgentDetail from '../components/agents/AgentDetail';
import { StatusBadge, ConfirmDialog, serverTypeColour, Spinner } from '../components/shared';
import { useToast } from '../hooks/useToast';

export default function AgentsPage() {
  const toast = useToast();

  const [view, setView]               = useState('list');   // 'list' | 'detail'
  const [agents, setAgents]           = useState([]);
  const [selectedAgent, setSelected]  = useState(null);
  const [showWizard, setShowWizard]   = useState(false);
  const [loading, setLoading]         = useState(true);

  // ── Load all agents ──────────────────────────────────────────────────────

  const loadAgents = useCallback(async () => {
    try {
      const data = await fetchAgents();
      setAgents(data);
    } catch {
      toast('Could not load agents. Is the backend running?', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadAgents(); }, [loadAgents]);

  // ── Open agent detail ────────────────────────────────────────────────────

  const openAgent = async (id) => {
    try {
      const full = await fetchAgent(id);
      setSelected(full);
      setView('detail');
    } catch {
      toast('Failed to load agent detail.', 'error');
    }
  };

  // ── Refresh the currently open agent ────────────────────────────────────

  const refreshSelected = async () => {
    if (!selectedAgent) return;
    const full = await fetchAgent(selectedAgent.id);
    setSelected(full);
    loadAgents(); // also refresh list so badge counts update
  };

  // ── Delete agent from detail view ────────────────────────────────────────

  const handleDeleteAgent = async () => {
    try {
      await deleteAgent(selectedAgent.id);
      toast('Agent deleted.');
      setView('list');
      setSelected(null);
      loadAgents();
    } catch {
      toast('Failed to delete agent.', 'error');
    }
  };

  // ── After wizard creates an agent ────────────────────────────────────────

  const handleCreated = (newAgent) => {
    toast(`Agent "${newAgent.name}" deployed!`);
    setShowWizard(false);
    loadAgents();
    openAgent(newAgent.id);
  };

  // ── Render ───────────────────────────────────────────────────────────────

  if (view === 'detail' && selectedAgent) {
    return (
      <AgentDetail
        agent={selectedAgent}
        onBack={() => { setView('list'); setSelected(null); loadAgents(); }}
        onRefresh={refreshSelected}
        onDelete={handleDeleteAgent}
      />
    );
  }

  return (
    <div>
      {/* Page header */}
      <div className="page-header flex items-center justify-between">
        <div>
          <div className="page-title">Agents</div>
          <div className="page-sub">Deploy and manage your monitoring agents.</div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowWizard(true)}>
          <Plus size={15} /> New agent
        </button>
      </div>

      {/* Loading state */}
      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <Spinner size={28} />
        </div>
      )}

      {/* Empty state */}
      {!loading && agents.length === 0 && (
        <div className="empty">
          <Bot size={40} style={{ margin: '0 auto 14px', display: 'block' }} />
          <p style={{ fontSize: 15, fontWeight: 500, color: 'var(--text2)' }}>No agents yet</p>
          <p style={{ marginTop: 6 }}>Create your first agent to start monitoring infrastructure.</p>
          <button
            className="btn btn-primary"
            style={{ marginTop: 20 }}
            onClick={() => setShowWizard(true)}
          >
            <Plus size={15} /> Create agent
          </button>
        </div>
      )}

      {/* Agent cards */}
      {agents.map((agent) => (
        <AgentCard key={agent.id} agent={agent} onClick={() => openAgent(agent.id)} />
      ))}

      {/* Wizard modal */}
      {showWizard && (
        <CreateAgentWizard
          onClose={() => setShowWizard(false)}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}

// ── Agent summary card ─────────────────────────────────────────────────────

function AgentCard({ agent, onClick }) {
  const colour = serverTypeColour(agent.server_type);

  return (
    <div className="agent-card" onClick={onClick}>
      <div className="agent-card-header">
        {/* Coloured type icon */}
        <div
          className="agent-icon"
          style={{ background: `${colour}18`, border: `1px solid ${colour}40` }}
        >
          <Bot size={18} color={colour} />
        </div>

        <div style={{ flex: 1 }}>
          <div className="agent-name">{agent.name}</div>
          <div className="agent-host font-mono">{agent.server_host}</div>
        </div>

        <StatusBadge status={agent.status} />
      </div>

      {/* Meta chips */}
      <div className="agent-meta">
        <span className="chip">
          <Server size={13} />
          {agent.server_type.toUpperCase()}
          {agent.server_label && ` · ${agent.server_label}`}
        </span>
        <span className="chip">
          <Clock size={13} />
          Every {agent.poll_interval}s
        </span>
        <span className="chip">
          <Zap size={13} />
          {agent.event_count} event{agent.event_count !== 1 ? 's' : ''}
        </span>
        <span className="chip">
          <BookOpen size={13} />
          {agent.rule_count} rule{agent.rule_count !== 1 ? 's' : ''}
        </span>
        <span className="chip" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' }}>
          {new Date(agent.created_at).toLocaleDateString()}
        </span>
      </div>
    </div>
  );
}
