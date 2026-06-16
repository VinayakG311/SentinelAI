/**
 * components/rules/RuleForm.jsx
 * ------------------------------
 * Inline form for building one Rule.
 * Used inside the Event wizard step 3 and on the agent detail page.
 *
 * Props:
 *   rule       {Object}   - current rule state
 *   onChange   {Function} - (updatedRule) => void
 *   onRemove   {Function} - () => void  (optional — hides button if absent)
 */

import { Trash2 } from 'lucide-react';
import { ACTION_LABELS } from '../shared';

// Default action_params templates per action type
const PARAM_DEFAULTS = {
  restart_service: { service: '', command: '' },
  send_alert:      { channel: 'slack', webhook_url: '', message: '' },
  run_script:      { script_path: '', args: '' },
  scale_up:        { target_group: '', increment: 1 },
  send_webhook:    { url: '', method: 'POST', payload: '{}' },
};

export default function RuleForm({ rule, onChange, onRemove }) {
  /** Update a top-level field on the rule. */
  const set = (field, value) => onChange({ ...rule, [field]: value });

  /** Update a nested action_params field. */
  const setParam = (key, value) =>
    onChange({ ...rule, action_params: { ...rule.action_params, [key]: value } });

  /** When action type changes, reset params to the template defaults. */
  const handleActionTypeChange = (type) =>
    onChange({ ...rule, action_type: type, action_params: { ...(PARAM_DEFAULTS[type] ?? {}) } });

  return (
    <div className="card" style={{ background: 'var(--bg)', marginTop: 0 }}>
      {/* Header */}
      <div className="flex items-center justify-between" style={{ marginBottom: 14 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Rule</span>
        {onRemove && (
          <button className="btn btn-ghost btn-sm" onClick={onRemove} title="Remove rule">
            <Trash2 size={14} color="var(--red)" />
          </button>
        )}
      </div>

      {/* Rule name */}
      <div className="form-group">
        <label>Rule name</label>
        <input
          placeholder="e.g. Restart Kafka on failure"
          value={rule.name}
          onChange={(e) => set('name', e.target.value)}
        />
      </div>

      {/* Action type */}
      <div className="form-group">
        <label>Action type</label>
        <select
          value={rule.action_type}
          onChange={(e) => handleActionTypeChange(e.target.value)}
        >
          {Object.entries(ACTION_LABELS).map(([val, label]) => (
            <option key={val} value={val}>{label}</option>
          ))}
        </select>
      </div>

      {/* Dynamic action params */}
      <ActionParams
        actionType={rule.action_type}
        params={rule.action_params}
        onChange={setParam}
      />

      {/* Cooldown + safety limits */}
      <div className="grid-2" style={{ marginTop: 14 }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>Cooldown (minutes)</label>
          <input
            type="number" min={0}
            value={rule.cooldown_minutes}
            onChange={(e) => set('cooldown_minutes', Number(e.target.value))}
          />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>Max triggers / hour</label>
          <input
            type="number" min={1}
            value={rule.max_triggers_per_hour}
            onChange={(e) => set('max_triggers_per_hour', Number(e.target.value))}
          />
        </div>
      </div>
    </div>
  );
}

/** Renders the correct param fields based on the selected action type. */
function ActionParams({ actionType, params, onChange }) {
  switch (actionType) {
    case 'restart_service':
      return (
        <>
          <div className="form-group">
            <label>Service name</label>
            <input
              placeholder="e.g. kafka"
              value={params.service ?? ''}
              onChange={(e) => onChange('service', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Restart command (auto-filled if blank)</label>
            <input
              placeholder="systemctl restart kafka"
              value={params.command ?? ''}
              onChange={(e) => onChange('command', e.target.value)}
            />
          </div>
        </>
      );

    case 'send_alert':
      return (
        <>
          <div className="form-group">
            <label>Alert channel</label>
            <select value={params.channel ?? 'slack'} onChange={(e) => onChange('channel', e.target.value)}>
              <option value="slack">Slack</option>
              <option value="pagerduty">PagerDuty</option>
              <option value="email">Email</option>
            </select>
          </div>
          <div className="form-group">
            <label>Webhook URL / recipient</label>
            <input
              placeholder="https://hooks.slack.com/..."
              value={params.webhook_url ?? ''}
              onChange={(e) => onChange('webhook_url', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Message</label>
            <textarea
              rows={2}
              placeholder="Alert: {{event_name}} fired on {{server_host}}"
              value={params.message ?? ''}
              onChange={(e) => onChange('message', e.target.value)}
            />
          </div>
        </>
      );

    case 'run_script':
      return (
        <>
          <div className="form-group">
            <label>Script path on server</label>
            <input
              placeholder="/opt/scripts/fix-kafka.sh"
              value={params.script_path ?? ''}
              onChange={(e) => onChange('script_path', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Arguments (optional)</label>
            <input
              placeholder="--env prod --verbose"
              value={params.args ?? ''}
              onChange={(e) => onChange('args', e.target.value)}
            />
          </div>
        </>
      );

    case 'scale_up':
      return (
        <>
          <div className="form-group">
            <label>Target group / service name</label>
            <input
              placeholder="my-ecs-service"
              value={params.target_group ?? ''}
              onChange={(e) => onChange('target_group', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Scale increment</label>
            <input
              type="number" min={1}
              value={params.increment ?? 1}
              onChange={(e) => onChange('increment', Number(e.target.value))}
            />
          </div>
        </>
      );

    case 'send_webhook':
      return (
        <>
          <div className="form-group">
            <label>Webhook URL</label>
            <input
              placeholder="https://your-service.com/hook"
              value={params.url ?? ''}
              onChange={(e) => onChange('url', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>JSON payload</label>
            <textarea
              rows={3}
              className="font-mono"
              placeholder='{"event": "{{event_name}}"}'
              value={params.payload ?? '{}'}
              onChange={(e) => onChange('payload', e.target.value)}
            />
          </div>
        </>
      );

    default:
      return null;
  }
}
