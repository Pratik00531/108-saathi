import { useState } from 'react';
import type { DictionaryCategory, DictionaryEntry, ZeroEditStats } from '../engine/types';

interface Props {
  open: boolean;
  onClose: () => void;
  entries: DictionaryEntry[];
  zeroEdit: ZeroEditStats;
  onAdd: (input: { heard: string; canonical: string; category: DictionaryCategory }) => string | null;
  onRemove: (id: string) => void;
}

const CATEGORIES: Array<{ value: DictionaryCategory; label: string }> = [
  { value: 'area', label: 'Area / Village' },
  { value: 'landmark', label: 'Landmark' },
  { value: 'hospital', label: 'Hospital' },
  { value: 'term', label: 'Local Term' },
];

export function DictionaryDrawer({ open, onClose, entries, zeroEdit, onAdd, onRemove }: Props) {
  const [heard, setHeard] = useState('');
  const [canonical, setCanonical] = useState('');
  const [category, setCategory] = useState<DictionaryCategory>('area');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onAdd({ heard, canonical, category });
    if (err) {
      setError(err);
      return;
    }
    setHeard('');
    setCanonical('');
    setError(null);
  };

  return (
    <div
      className="dict-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="District Dictionary and Zero-Edit Rate"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dict-drawer">
        <div className="dict-head">
          <div>
            <h3>District Dictionary &amp; Zero-Edit Rate</h3>
            <p className="dict-sub">
              Approved dispatcher corrections boost live ASR biasing and normalize future transcripts.
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close dictionary">
            Close
          </button>
        </div>

        <div className="dict-kpis" data-testid="zero-edit-kpis">
          <div className="dict-kpi">
            <span>Zero-Edit Rate</span>
            <strong>{zeroEdit.totalConfirmed > 0 ? `${zeroEdit.zeroEditRatePct}%` : '—'}</strong>
          </div>
          <div className="dict-kpi">
            <span>Zero-Edit Confirmed</span>
            <strong>{zeroEdit.zeroEditConfirmed}</strong>
          </div>
          <div className="dict-kpi">
            <span>Dispatcher Corrected</span>
            <strong>{zeroEdit.editedConfirmed}</strong>
          </div>
          <div className="dict-kpi">
            <span>Mean Divergence</span>
            <strong>{zeroEdit.meanDivergence !== null ? zeroEdit.meanDivergence.toFixed(2) : '—'}</strong>
          </div>
        </div>

        <form className="dict-form" onSubmit={submit}>
          <input
            type="text"
            value={heard}
            onChange={(e) => {
              setHeard(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Heard ASR text (e.g. Bavlaa)"
            aria-label="Heard ASR text"
          />
          <input
            type="text"
            value={canonical}
            onChange={(e) => {
              setCanonical(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Canonical spelling (e.g. Bavla)"
            aria-label="Canonical spelling"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as DictionaryCategory)}
            aria-label="Entry category"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary btn-sm">
            Add Entry
          </button>
        </form>
        {error && (
          <div className="dict-error" role="alert">
            {error}
          </div>
        )}

        <div className="dict-list">
          {entries.length === 0 ? (
            <div className="dict-empty">
              No district dictionary entries saved yet. Edit a field on the dispatch card or add one above.
            </div>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="dict-item">
                <div className="dict-item-main">
                  <span className="dict-heard">{entry.heard}</span>
                  <span className="dict-arrow" aria-hidden="true">
                    →
                  </span>
                  <strong className="dict-canon">{entry.canonical}</strong>
                  <span className="dict-cat">{entry.category}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onRemove(entry.id)}
                  aria-label={`Remove ${entry.heard}`}
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>

        <div className="dict-safety">
          Custom dictionary terms only assist speech recognition and local normalization. Proposed locations always
          remain unverified guesses until confirmed by a dispatcher, and clinical protocols are never modified.
        </div>
      </div>
    </div>
  );
}
