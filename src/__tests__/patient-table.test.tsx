// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { DispatchCard } from '../components/DispatchCard';
import { initialCase } from '../engine/caseState';
import { deriveMultiVictim } from '../engine/multiVictim';
import type { TranscriptLine } from '../engine/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const line = (text: string, i: number) =>
  ({ id: `l${i}`, speaker: 'caller', text, lang: 'hinglish', confidence: 0.9, t: i * 10, interim: false }) as unknown as TranscriptLine;

describe('incident tag with several patients', () => {
  it('shows one line per person and moves awake/breathing/bleeding into that table', async () => {
    const fields = initialCase().fields;
    const mv = deriveMultiVictim(
      ['हम अभी दो लोग थे। उसमें से एक', 'मतलब उसका सांस नहीं लेगा और दूसरा bleeding है उसको बहुत खून बह रहा है', 'मेको कुछ नहीं हुआ'].map(line),
      fields,
    );
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(<DispatchCard fields={fields} urgency="CRITICAL" tagNo="1" dispatch={() => undefined} multiVictim={mv} />);
    });
    const table = el.querySelector('[data-testid=patient-table]');
    expect(table).not.toBeNull();
    expect(table!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(table!.textContent).toContain('Not breathing');
    expect(table!.textContent).toContain('Heavy');
    expect(table!.textContent).toContain('Caller says they are not hurt');
    const labels = [...el.querySelectorAll('.row-label')].map((x) => x.textContent);
    expect(labels).not.toContain('Breathing');
    expect(labels).not.toContain('Bleeding');
    expect(labels).toContain('Location');
    root.unmount();
  });
});
