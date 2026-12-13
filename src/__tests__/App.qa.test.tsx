// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { clearCustomDictionary, getCustomDictionary } from '../engine/districtDictionary';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const submit = (input: HTMLInputElement) => input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const row = (c: HTMLElement, label: string) => [...c.querySelectorAll('.row')].find((r) => r.querySelector('.row-label')?.textContent === label) as HTMLElement;
const button = (c: HTMLElement, match: string) => {
  const b = [...c.querySelectorAll('button')].find((x) => x.textContent?.includes(match) || x.getAttribute('aria-label') === match);
  if (!b) throw new Error(`Button not found: ${match}`);
  return b as HTMLButtonElement;
};

describe('108 Saathi – full UI and safety QA', () => {
  let container: HTMLDivElement;
  let root: Root;
  const promptSpy = vi.fn();

  const flush = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  const runCommand = async (text: string) => {
    const input = container.querySelector('.cmd-field input') as HTMLInputElement;
    await act(async () => {
      setInput(input, text);
      submit(input);
    });
  };
  const playFromMenu = async (title: string, seconds: number) => {
    await act(async () => button(container, title).click());
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(seconds * 1000);
    });
  };

  beforeEach(async () => {
    clearCustomDictionary();
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ message: 'Running on built-in language rules. No AI key set.' }) }));
    vi.stubGlobal('prompt', promptSpy);
    vi.stubGlobal('alert', vi.fn());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<App />));
    await flush();
  });

  afterEach(async () => {
    clearCustomDictionary();
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens on a clear idle screen with the demo banner and no keys needed', () => {
    expect(container.textContent).toContain('DEMO — Not connected to real emergency services. Protocol content is reference only.');
    expect(container.textContent).toContain('Waiting for the next 108 call');
    expect(container.textContent).toContain('0 of 7 filled');
    expect(container.textContent).toContain('Assessing');
  });

  it('Hinglish accident: ignores noise, edits inline, runs by voice commands', async () => {
    await act(async () => button(container, 'Play demo call').click());
    await flush();
    // Mid-call: the tag must not know what has not been said yet.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(container.querySelector('.line.live')).not.toBeNull();
    expect(row(container, 'Bleeding').textContent).toContain('Not said yet');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(container.textContent).toContain('Too noisy to use. Nothing was taken from this line.');
    expect(container.querySelector('.u-level')?.textContent).toBe('Critical');
    expect(container.textContent).toContain('Heavy bleeding reported');
    expect(row(container, 'Location').textContent).toContain('Naroda');
    expect(row(container, 'Location').textContent).toContain('Guess, check it');
    expect(container.textContent).toContain('Severe bleeding');
    expect(container.querySelector('.steps')).toBeNull(); // steps hidden until confirmed

    // Inline edit, no browser prompt
    const patients = row(container, 'Patients');
    await act(async () => button(patients, 'Edit Patients').click());
    const edit = patients.querySelector('.inline-edit input') as HTMLInputElement;
    await act(async () => {
      setInput(edit, '2');
      submit(edit);
    });
    expect(row(container, 'Patients').textContent).toContain('2 people');
    expect(row(container, 'Patients').textContent).toContain('Confirmed by you');

    // Escape cancels an edit
    const incident = row(container, 'What happened');
    await act(async () => button(incident, 'Edit What happened').click());
    await act(async () => {
      incident.querySelector('.inline-edit input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(row(container, 'What happened').querySelector('.inline-edit')).toBeNull();
    expect(promptSpy).not.toHaveBeenCalled();

    // "/" jumps to the command bar
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    });
    expect(document.activeElement).toBe(container.querySelector('.cmd-field input'));

    await runCommand('location confirm');
    expect(row(container, 'Location').textContent).toContain('Confirmed by you');

    await runCommand('card padho');
    expect(container.querySelector('.steps')).not.toBeNull();
    expect(container.textContent).toContain('0 of 3 steps read out');
    expect(container.querySelector('.donot')).not.toBeNull();

    await runCommand('step ho gaya');
    expect(container.textContent).toContain('1 of 3 steps read out');

    // Every action is in the record
    expect(container.querySelector('.audit summary')?.textContent).toMatch(/Record of this call \(\d+ entries\)/);
  });

  it('Noisy collapse: conflict blocks the CPR card until the dispatcher decides', async () => {
    await act(async () => container.querySelector<HTMLElement>('.demo-menu summary')!.click());
    await playFromMenu('Noisy – collapse', 60);

    expect(row(container, 'Breathing').textContent).toContain('Caller said two things');
    // no CPR card is offered or read on a conflicting answer...
    expect(container.querySelector('.sheet .offer, .sheet .reading')).toBeNull();
    expect(container.textContent).toContain('Settle the conflicting answer');
    // ...but the escalation watch tells the dispatcher exactly what to re-check (proper English by default)
    expect(container.querySelector('.alert.escalate')?.textContent).toMatch(/Ask now: Are they breathing/);

    await runCommand('saans nahi');
    expect(row(container, 'Breathing').textContent).toContain('Confirmed by you');
    expect(container.querySelector('.alert.escalate')).toBeNull();
    expect(container.textContent).toContain('Not breathing – hands-only CPR');
  });

  it('Gujarati labour: negation keeps bleeding at "no" and language selector switches cleanly between EN, HI, and GU', async () => {
    await act(async () => container.querySelector<HTMLElement>('.demo-menu summary')!.click());
    await playFromMenu('Gujarati – labour', 60);
    expect(row(container, 'Bleeding').textContent).toContain('No bleeding');
    expect(container.querySelector('.u-level')?.textContent).toBe('Serious');
    expect(container.textContent).toContain('Labour / delivery');
    // Defaults to proper English on startup
    expect(container.querySelector('section.sheet')?.textContent).toContain('Labour / delivery');

    const langSelect = container.querySelector('select[aria-label="Display language"]') as HTMLSelectElement;
    expect(langSelect.value).toBe('en');

    // Switch UI language to Gujarati and verify Gujarati script appears
    await act(async () => {
      langSelect.value = 'gu';
      langSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('section.sheet')?.textContent).toMatch(/[઀-૿]/);

    // Switch UI language to proper Hindi and verify Devanagari script (no Romanized Hinglish)
    await act(async () => {
      langSelect.value = 'hi';
      langSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('section.sheet')?.textContent).toMatch(/[ऀ-ॿ]/);
  });

  it('English choking: choking card from the English call', async () => {
    await act(async () => container.querySelector<HTMLElement>('.demo-menu summary')!.click());
    await playFromMenu('English – choking', 60);
    expect(row(container, 'What happened').textContent).toContain('Choking');
    expect(container.textContent).toContain('Choking (adult)');
  });

  it('example command chips run commands', async () => {
    await act(async () => button(container, 'urgency critical').click());
    expect(container.querySelector('.u-level')?.textContent).toBe('Critical');
    expect(container.textContent).toContain('You set this.');
  });

  it('edit-feedback loop: inline location edit offers district dictionary save and updates Zero-Edit KPI', async () => {
    await act(async () => button(container, 'Play demo call').click());
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const locRow = row(container, 'Location');
    await act(async () => button(locRow, 'Edit Location').click());
    const edit = locRow.querySelector('.inline-edit input') as HTMLInputElement;
    await act(async () => {
      setInput(edit, 'Nava Naroda');
      submit(edit);
    });

    expect(row(container, 'Location').textContent).toContain('Confirmed by you');
    expect(container.textContent).toContain('Zero-Edit: 0%');

    const pill = container.querySelector('[data-testid="learn-pill-location"]') as HTMLElement;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toContain('Nava Naroda');

    await act(async () => button(pill, 'Save to dictionary').click());
    expect(container.querySelector('[data-testid="learn-pill-location"]')).toBeNull();
    expect(getCustomDictionary().some((e) => e.canonical === 'Nava Naroda')).toBe(true);
    expect(container.textContent).toContain('District Dictionary (1)');

    await act(async () => button(container, 'District Dictionary (1)').click());
    const drawer = container.querySelector('.dict-drawer') as HTMLElement;
    expect(drawer).not.toBeNull();
    expect(drawer.textContent).toContain('Nava Naroda');
  });
});
