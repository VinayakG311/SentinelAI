/**
 * components/preprocessing/ModelPicker.jsx
 * ------------------------------------------
 * Shown inside the PreprocessingPanel.
 * Lets the user see which AI model is active and switch between free models.
 * Also shows a clear warning if OPENROUTER_API_KEY is not configured.
 *
 * Props:
 *   onModelChange  {Function}  — called after a successful model switch
 */

import { useState, useEffect } from 'react';
import { Cpu, ChevronDown, ChevronUp, ExternalLink, CheckCircle, AlertTriangle } from 'lucide-react';
import { fetchModels, selectModel } from '../../api/preprocessing';
import { Spinner } from '../shared';
import { useToast } from '../../hooks/useToast';

// Human-friendly labels for known model IDs
const MODEL_LABELS = {
  'meta-llama/llama-3.1-8b-instruct:free':          { name: 'Llama 3.1 8B',       org: 'Meta',      badge: '🦙' },
  'meta-llama/llama-3.2-3b-instruct:free':          { name: 'Llama 3.2 3B',       org: 'Meta',      badge: '🦙' },
  'mistralai/mistral-7b-instruct:free':             { name: 'Mistral 7B',         org: 'Mistral',   badge: '🌬️' },
  'google/gemma-2-9b-it:free':                      { name: 'Gemma 2 9B',         org: 'Google',    badge: '💎' },
  'deepseek/deepseek-r1-distill-llama-70b:free':    { name: 'DeepSeek R1 70B',    org: 'DeepSeek',  badge: '🔍' },
  'microsoft/phi-3-mini-128k-instruct:free':        { name: 'Phi-3 Mini 128k',    org: 'Microsoft', badge: '🔷' },
  'qwen/qwen-2-7b-instruct:free':                   { name: 'Qwen 2 7B',          org: 'Alibaba',   badge: '🐼' },
};

function modelLabel(id) {
  return MODEL_LABELS[id] ?? { name: id.split('/').pop(), org: id.split('/')[0], badge: '🤖' };
}

export default function ModelPicker({ onModelChange }) {
  const toast = useToast();

  const [info,      setInfo]      = useState(null);   // { active_model, free_models, api_key_set }
  const [expanded,  setExpanded]  = useState(false);
  const [switching, setSwitching] = useState(null);   // model id being switched to

  // Load on mount
  useEffect(() => {
    fetchModels()
      .then(setInfo)
      .catch(() => {});  // silently fail — not critical
  }, []);

  const handleSelect = async (model) => {
    if (model === info?.active_model) return;
    setSwitching(model);
    try {
      await selectModel(model);
      setInfo((i) => ({ ...i, active_model: model }));
      toast(`Switched to ${modelLabel(model).name}`);
      onModelChange?.(model);
    } catch (e) {
      toast(e.response?.data?.detail ?? 'Failed to switch model.', 'error');
    } finally {
      setSwitching(null);
      setExpanded(false);
    }
  };

  if (!info) return null;

  const active = modelLabel(info.active_model);

  return (
    <div style={{ marginBottom: 14 }}>
      {/* API key warning banner */}
      {!info.api_key_set && (
        <div style={{
          background: 'rgba(245,158,11,.08)',
          border: '1px solid rgba(245,158,11,.25)',
          borderRadius: 'var(--radius)',
          padding: '10px 14px',
          marginBottom: 10,
          fontSize: 12,
          color: 'var(--amber)',
          display: 'flex',
          gap: 8,
          alignItems: 'flex-start',
        }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>OPENROUTER_API_KEY not set</strong> — running in rule-based fallback mode.
            {' '}
            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--amber)', textDecoration: 'underline' }}
            >
              Get a free key at openrouter.ai
            </a>
            {' '}then set it:&nbsp;
            <code style={{ fontFamily: 'monospace', background: 'rgba(0,0,0,.2)', padding: '1px 5px', borderRadius: 3 }}>
              export OPENROUTER_API_KEY=sk-or-...
            </code>
          </div>
        </div>
      )}

      {/* Active model chip + expand toggle */}
      <div
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          background: 'var(--bg3)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'border-color .15s',
        }}
      >
        <Cpu size={13} color="var(--accent)" />
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>AI model</span>
        <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>
          {active.badge} {active.name}
          <span style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 6 }}>{active.org} · free</span>
        </span>

        {info.api_key_set
          ? <span className="badge badge-green" style={{ fontSize: 10 }}>API key ✓</span>
          : <span className="badge badge-amber" style={{ fontSize: 10 }}>fallback</span>}

        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </div>

      {/* Model list dropdown */}
      {expanded && (
        <div style={{
          border: '1px solid var(--border)',
          borderTop: 'none',
          borderRadius: '0 0 var(--radius) var(--radius)',
          background: 'var(--bg2)',
          overflow: 'hidden',
        }}>
          {info.free_models.map((id) => {
            const { name, org, badge } = modelLabel(id);
            const isActive   = id === info.active_model;
            const isSwitching = id === switching;

            return (
              <div
                key={id}
                onClick={() => handleSelect(id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 14px',
                  cursor: isSwitching ? 'wait' : 'pointer',
                  background: isActive ? 'rgba(79,142,247,.08)' : 'transparent',
                  borderBottom: '1px solid var(--border)',
                  transition: 'background .12s',
                }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--bg3)'; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
              >
                <span style={{ fontSize: 16 }}>{badge}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: isActive ? 600 : 400, color: isActive ? 'var(--accent)' : 'var(--text)' }}>
                    {name}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'monospace' }}>{id}</div>
                </div>
                <span style={{ fontSize: 10, color: 'var(--text3)' }}>{org}</span>
                {isSwitching && <Spinner size={13} />}
                {isActive && !isSwitching && <CheckCircle size={14} color="var(--green)" />}
              </div>
            );
          })}

          {/* Link to OpenRouter docs */}
          <div style={{ padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <a
              href="https://openrouter.ai/models?q=free"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
              onClick={(e) => e.stopPropagation()}
            >
              <ExternalLink size={11} /> Browse all free models on OpenRouter
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
