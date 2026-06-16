/**
 * components/preprocessing/PermissionsPanel.jsx
 * -----------------------------------------------
 * Panel shown on the agent detail page for configuring:
 *   - Target OS (linux / macos / windows)
 *   - Read / Write / Delete permissions
 *   - Optional credential reference
 *
 * Saves via PUT /api/agents/{id}/permissions on every explicit "Save" click.
 *
 * Props:
 *   agentId    {string}
 *   onSaved    {Function}  — called after a successful save
 */

import { useState, useEffect } from 'react';
import { Shield, Save, CheckCircle, Info } from 'lucide-react';
import { fetchPermissions, savePermissions } from '../../api/preprocessing';
import { Spinner } from '../shared';
import { useToast } from '../../hooks/useToast';

// OS options shown to the user
const OS_OPTIONS = [
  { value: 'linux',   label: '🐧 Linux',   hint: 'systemctl, pgrep, ss, /proc/stat' },
  { value: 'macos',   label: '🍎 macOS',   hint: 'launchctl, pgrep, lsof, vm_stat' },
  { value: 'windows', label: '🪟 Windows', hint: 'tasklist, netstat, wmic, findstr' },
];

// Permission definitions with descriptions
const PERM_DEFS = [
  {
    key: 'can_read',
    label: 'Read',
    colour: 'var(--accent)',
    bg: 'rgba(79,142,247,.1)',
    desc: 'Fetch metrics, run status commands, tail logs. Always recommended.',
  },
  {
    key: 'can_write',
    label: 'Write',
    colour: 'var(--amber)',
    bg: 'rgba(245,158,11,.1)',
    desc: 'Restart services, run scripts, modify config. Required for most rules.',
  },
  {
    key: 'can_delete',
    label: 'Delete',
    colour: 'var(--red)',
    bg: 'rgba(239,68,68,.1)',
    desc: 'Terminate instances, remove resources. Use with extreme caution.',
  },
];

export default function PermissionsPanel({ agentId, onSaved }) {
  const toast = useToast();

  const [perms,   setPerms]   = useState(null);   // null = loading
  const [saving,  setSaving]  = useState(false);
  const [dirty,   setDirty]   = useState(false);

  // ── Load existing permissions ────────────────────────────────────────────

  useEffect(() => {
    fetchPermissions(agentId)
      .then((data) => setPerms(data))
      .catch(() => toast('Could not load permissions.', 'error'));
  }, [agentId]);

  // ── Field setters ────────────────────────────────────────────────────────

  const set = (field, value) => {
    setPerms((p) => ({ ...p, [field]: value }));
    setDirty(true);
  };

  // ── Save ─────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await savePermissions(agentId, {
        can_read:       perms.can_read,
        can_write:      perms.can_write,
        can_delete:     perms.can_delete,
        target_os:      perms.target_os,
        credential_ref: perms.credential_ref || null,
      });
      setPerms(saved);
      setDirty(false);
      toast('Permissions saved.');
      onSaved?.(saved);
    } catch {
      toast('Failed to save permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!perms) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '20px 0', color: 'var(--text2)' }}>
        <Spinner size={16} /> Loading permissions…
      </div>
    );
  }

  return (
    <div className="card">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
        <div style={{
          width: 32, height: 32, borderRadius: 8,
          background: 'rgba(167,139,250,.12)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Shield size={16} color="var(--purple)" />
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Agent permissions</div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>
            Controls what the agent is allowed to do on the target server.
          </div>
        </div>
        {dirty && (
          <span className="badge badge-amber" style={{ marginLeft: 'auto' }}>Unsaved changes</span>
        )}
      </div>

      {/* Target OS */}
      <div className="form-group">
        <label>Target operating system</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {OS_OPTIONS.map(({ value, label, hint }) => (
            <button
              key={value}
              onClick={() => set('target_os', value)}
              style={{
                flex: '1 1 140px',
                padding: '10px 12px',
                borderRadius: 'var(--radius)',
                border: perms.target_os === value
                  ? '1.5px solid var(--accent)'
                  : '1px solid var(--border)',
                background: perms.target_os === value
                  ? 'rgba(79,142,247,.08)'
                  : 'var(--bg3)',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'all .15s',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{label}</div>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 3 }}>{hint}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Permission toggles */}
      <div className="form-group">
        <label>Permission levels</label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {PERM_DEFS.map(({ key, label, colour, bg, desc }) => {
            const enabled = perms[key];
            return (
              <div
                key={key}
                onClick={() => set(key, !enabled)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '11px 14px',
                  borderRadius: 'var(--radius)',
                  border: `1px solid ${enabled ? colour + '50' : 'var(--border)'}`,
                  background: enabled ? bg : 'var(--bg3)',
                  cursor: 'pointer',
                  transition: 'all .15s',
                  userSelect: 'none',
                }}
              >
                {/* Toggle pill */}
                <div style={{
                  width: 36, height: 20, borderRadius: 10, flexShrink: 0,
                  background: enabled ? colour : 'var(--border2)',
                  position: 'relative', transition: 'background .2s',
                }}>
                  <div style={{
                    position: 'absolute', top: 3,
                    left: enabled ? 18 : 3,
                    width: 14, height: 14,
                    borderRadius: '50%',
                    background: '#fff',
                    transition: 'left .2s',
                  }} />
                </div>

                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: enabled ? colour : 'var(--text2)' }}>
                    {label}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>{desc}</div>
                </div>

                {enabled && <CheckCircle size={15} color={colour} />}
              </div>
            );
          })}
        </div>
      </div>

      {/* Credential reference */}
      <div className="form-group">
        <label>Credential reference (optional)</label>
        <input
          placeholder="e.g. ~/.ssh/prod-key  or  aws-profile-name"
          value={perms.credential_ref ?? ''}
          onChange={(e) => set('credential_ref', e.target.value)}
        />
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4, display: 'flex', gap: 5, alignItems: 'center' }}>
          <Info size={11} />
          This is a reference label only — never paste actual secrets here.
        </div>
      </div>

      {/* Warning if delete is enabled */}
      {perms.can_delete && (
        <div style={{
          background: 'rgba(239,68,68,.08)',
          border: '1px solid rgba(239,68,68,.25)',
          borderRadius: 'var(--radius)',
          padding: '10px 14px',
          fontSize: 12,
          color: 'var(--red)',
          marginBottom: 14,
          display: 'flex',
          gap: 8,
          alignItems: 'flex-start',
        }}>
          <Shield size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          Delete permission enabled — the agent may terminate instances or remove
          cloud resources when rules fire. Ensure your rulebook has tight cooldowns.
        </div>
      )}

      {/* Save button */}
      <button
        className="btn btn-primary"
        onClick={handleSave}
        disabled={saving || !dirty}
        style={{ width: '100%' }}
      >
        {saving ? <Spinner size={14} /> : <Save size={14} />}
        {saving ? 'Saving…' : 'Save permissions'}
      </button>
    </div>
  );
}
