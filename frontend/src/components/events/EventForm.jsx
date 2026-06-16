/**
 * components/events/EventForm.jsx
 * --------------------------------
 * Form for building one Event with 1-N nested Rules.
 * Used inside the CreateAgent wizard (step 3) and the
 * agent detail page for adding events later.
 *
 * Props:
 *   event    {Object}   - current event state
 *   onChange {Function} - (updatedEvent) => void
 *   onRemove {Function} - () => void  (optional)
 */

import { Plus, Trash2 } from 'lucide-react';
import RuleForm from '../rules/RuleForm';
import { CATEGORY_LABELS, CONDITION_LABELS } from '../shared';

// Blank rule template
const newRule = () => ({
  _key: Math.random(),
  name: '',
  action_type: 'restart_service',
  action_params: { service: '', command: '' },
  cooldown_minutes: 10,
  max_triggers_per_hour: 3,
  verify_after_seconds: 0,
  status: 'active',
});

// Condition options vary by category
const CONDITIONS_FOR = {
  process_health: ['not_running'],
  port:           ['not_running'],
  cpu:            ['gt', 'lt'],
  memory:         ['gt', 'lt'],
  disk:           ['gt', 'lt'],
  log_pattern:    ['pattern_match'],
  custom:         ['gt', 'lt', 'eq', 'not_running', 'pattern_match'],
};

// Threshold placeholder text per category
const THRESHOLD_HINTS = {
  process_health: 'N/A (any non-running state fires)',
  port:           'N/A (port unreachable fires)',
  cpu:            'e.g. 80 (percent)',
  memory:         'e.g. 90 (percent)',
  disk:           'e.g. 85 (percent used)',
  log_pattern:    'e.g. ERROR|FATAL',
  custom:         'e.g. 100',
};

export default function EventForm({ event, onChange, onRemove }) {
  /** Top-level field setter. */
  const set = (field, value) => onChange({ ...event, [field]: value });

  /** When category changes, reset condition to a valid value. */
  const handleCategoryChange = (cat) => {
    const validConditions = CONDITIONS_FOR[cat] ?? ['gt'];
    onChange({
      ...event,
      category: cat,
      condition: validConditions[0],
      threshold: cat === 'process_health' || cat === 'port' ? 'N/A' : '',
    });
  };

  /** Add a blank rule to this event. */
  const addRule = () => set('rules', [...(event.rules ?? []), newRule()]);

  /** Update one rule by its position in the array. */
  const updateRule = (idx, updated) => {
    const rules = [...event.rules];
    rules[idx] = updated;
    set('rules', rules);
  };

  /** Remove a rule by index. */
  const removeRule = (idx) =>
    set('rules', event.rules.filter((_, i) => i !== idx));

  const validConditions = CONDITIONS_FOR[event.category] ?? [];
  const thresholdDisabled = event.category === 'process_health' || event.category === 'port';

  return (
    <div className="event-row">
      {/* Event header */}
      <div className="event-row-header" style={{ marginBottom: 14 }}>
        <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>Event trigger</span>
        {onRemove && (
          <button className="btn btn-ghost btn-sm" onClick={onRemove}>
            <Trash2 size={14} color="var(--red)" />
          </button>
        )}
      </div>

      {/* Event name */}
      <div className="form-group">
        <label>Event name</label>
        <input
          placeholder="e.g. Kafka broker down"
          value={event.name}
          onChange={(e) => set('name', e.target.value)}
        />
      </div>

      {/* Category + target metric on same row */}
      <div className="grid-2">
        <div className="form-group">
          <label>Category</label>
          <select
            value={event.category}
            onChange={(e) => handleCategoryChange(e.target.value)}
          >
            {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>
            {event.category === 'process_health' ? 'Process name'
             : event.category === 'port'         ? 'Port number'
             : event.category === 'disk'         ? 'Mount point'
             : 'Metric target'}
          </label>
          <input
            placeholder={
              event.category === 'process_health' ? 'kafka'
              : event.category === 'port'         ? '9092'
              : event.category === 'disk'         ? '/data'
              : 'metric name or identifier'
            }
            value={event.target_metric}
            onChange={(e) => set('target_metric', e.target.value)}
          />
        </div>
      </div>

      {/* Condition + threshold on same row */}
      <div className="grid-2">
        <div className="form-group">
          <label>Condition</label>
          <select
            value={event.condition}
            onChange={(e) => set('condition', e.target.value)}
          >
            {validConditions.map((c) => (
              <option key={c} value={c}>{CONDITION_LABELS[c]}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>Threshold</label>
          <input
            disabled={thresholdDisabled}
            placeholder={THRESHOLD_HINTS[event.category]}
            value={thresholdDisabled ? 'N/A' : event.threshold}
            onChange={(e) => set('threshold', e.target.value)}
            style={thresholdDisabled ? { opacity: 0.5 } : {}}
          />
        </div>
      </div>

      {/* Grace period */}
      <div className="form-group">
        <label>Grace period (seconds) — condition must hold this long before firing</label>
        <input
          type="number" min={0}
          value={event.grace_period_seconds}
          onChange={(e) => set('grace_period_seconds', Number(e.target.value))}
        />
      </div>

      {/* Rules */}
      <div className="divider" />
      <div className="flex items-center justify-between" style={{ marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
          RULES ({event.rules?.length ?? 0})
        </span>
        <button className="btn btn-secondary btn-sm" onClick={addRule}>
          <Plus size={13} /> Add rule
        </button>
      </div>

      {(event.rules ?? []).map((rule, idx) => (
        <RuleForm
          key={rule._key ?? rule.id ?? idx}
          rule={rule}
          onChange={(updated) => updateRule(idx, updated)}
          onRemove={() => removeRule(idx)}
        />
      ))}

      {(!event.rules || event.rules.length === 0) && (
        <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center', padding: '12px 0' }}>
          No rules yet — add one so the agent knows what to do when this fires.
        </div>
      )}
    </div>
  );
}
