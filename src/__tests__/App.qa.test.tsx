// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function submitForm(input: HTMLInputElement) {
  const form = input.closest('form')!;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

function clickButton(container: HTMLElement, textMatch: string | RegExp) {
  const buttons = [...container.querySelectorAll('button')];
  const btn = buttons.find((b) =>
    typeof textMatch === 'string' ? b.textContent?.includes(textMatch) : textMatch.test(b.textContent ?? ''),
  );
  if (!btn) throw new Error(`Button not found: ${String(textMatch)}`);
  btn.click();
  return btn;
}

describe('108 Saathi full UI & safety QA suite', () => {
  let container: HTMLDivElement;
  let root: Root;
  let promptSpy = vi.fn();
  let alertSpy = vi.fn();
  let errorSpy = vi.fn();

  beforeEach(async () => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        json: async () => ({ llmExtractor: false, message: 'LLM key not set – using rule-based extractor' }),
      }),
    );
    promptSpy = vi.fn(() => null);
    alertSpy = vi.fn();
    errorSpy = vi.fn();
    vi.stubGlobal('prompt', promptSpy);
    vi.stubGlobal('alert', alertSpy);
    vi.spyOn(console, 'error').mockImplementation(errorSpy);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await Promise.resolve();
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders initial ERC dashboard with DEMO banner, zero-key status, and 3 quick-start scenarios', () => {
    expect(container.textContent).toContain('DEMO – not connected to real emergency services. Protocol content is reference only.');
    expect(container.textContent).toContain('LLM key not set – using rule-based extractor');
    expect(container.textContent).toContain('0/7 captured');
    expect(container.textContent).toContain('Hinglish – road accident with bleeding');
    expect(container.textContent).toContain('Gujarati – labour pain at home');
    expect(container.textContent).toContain('Noisy – collapse, breathing changes mid-call');
    expect(container.textContent).toContain('STANDBY');
  });

  it('Scenario 1: Hinglish accident -> ignores [unclear], inline edit works without prompt(), voice commands unlock & tick card', async () => {
    await act(async () => {
      clickButton(container, 'Hinglish – road accident with bleeding');
    });
    await act(async () => {
      vi.advanceTimersByTime(35_000);
    });

    // Unclear audio ignored, bleeding heavy -> CRITICAL, location stays yellow guess
    expect(container.textContent).toContain('UNCLEAR · IGNORED');
    expect(container.textContent).toContain('CRITICAL');
    expect(container.textContent).toContain('heavy bleeding reported');
    expect(container.textContent).toContain('Naroda');
    expect(container.textContent).toContain('Severe bleeding');
    expect(container.textContent).toContain('Steps hidden until dispatcher confirms');
    expect(container.querySelector('.steps-list')).toBeNull();

    // Inline Edit on Patients (zero window.prompt)
    const patientsField = [...container.querySelectorAll('.field')].find((f) => f.textContent?.includes('Patients'))! as HTMLElement;
    await act(async () => {
      clickButton(patientsField, 'Edit');
    });
    const inlineInput = patientsField.querySelector('input')!;
    expect(inlineInput).toBeTruthy();
    await act(async () => {
      setInput(inlineInput, '2');
      submitForm(inlineInput);
    });
    expect(patientsField.textContent).toContain('2');
    expect(patientsField.textContent).toContain('confirmed');

    // Inline Edit Escape cancel on Incident
    const incidentField = [...container.querySelectorAll('.field')].find((f) => f.textContent?.includes('Incident'))! as HTMLElement;
    await act(async () => {
      clickButton(incidentField, 'Edit');
    });
    const incInput = incidentField.querySelector('input')!;
    await act(async () => {
      incInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(incidentField.querySelector('input')).toBeNull();
    expect(promptSpy).not.toHaveBeenCalled();

    // '/' shortcut focuses Wispr Flow command input
    const cmdInput = container.querySelector('.cmd-input-wrap input') as HTMLInputElement;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    });
    expect(document.activeElement).toBe(cmdInput);

    // Command bar: location confirm -> card padho -> step ho gaya
    await act(async () => {
      setInput(cmdInput, 'location confirm');
      submitForm(cmdInput);
    });
    const locField = [...container.querySelectorAll('.field')].find((f) => f.textContent?.includes('Location'))!;
    expect(locField.textContent).toContain('confirmed');

    await act(async () => {
      setInput(cmdInput, 'card padho');
      submitForm(cmdInput);
    });
    expect(container.querySelector('.steps-list')).not.toBeNull();
    expect(container.textContent).toContain('0/3 steps read');
    expect(container.textContent).toContain('DO NOT');
    expect(container.textContent).toContain('reference – not clinically validated');

    await act(async () => {
      setInput(cmdInput, 'step ho gaya');
      submitForm(cmdInput);
    });
    expect(container.textContent).toContain('1/3 steps read');

    // Audit log has SYSTEM and DISPATCHER entries
    expect(container.textContent).toContain('SYSTEM');
    expect(container.textContent).toContain('DISPATCHER');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('Scenario 2: Gujarati labour -> handles negation, Gujarati ask-next, and English language toggle on card', async () => {
    await act(async () => {
      clickButton(container, 'Gujarati – labour pain at home');
    });
    await act(async () => {
      vi.advanceTimersByTime(25_000);
    });

    expect(container.textContent).toContain('SERIOUS');
    expect(container.textContent).toContain('GUJARATI');
    expect(container.textContent).toContain('Labour / delivery');

    const bleedingField = [...container.querySelectorAll('.field')].find((f) => f.textContent?.includes('Bleeding'))!;
    expect(bleedingField.textContent).toContain('no');

    await act(async () => {
      clickButton(container, 'Confirm – Read to Caller');
    });
    expect(container.textContent).toContain('પ્રસૂતિ / ડિલિવરી');

    await act(async () => {
      clickButton(container, 'English');
    });
    expect(container.textContent).toContain('Labour / delivery');
    expect(container.textContent).toContain('Help her lie down on her left side');

    await act(async () => {
      clickButton(container, 'New call');
    });
    expect(container.textContent).toContain('0/7 captured');
    expect(container.textContent).toContain('STANDBY');
  });

  it('Scenario 3: Noisy cardiac -> breathing conflict blocks CPR until dispatcher resolves via voice command, urgency override works', async () => {
    await act(async () => {
      clickButton(container, 'Noisy – collapse, breathing changes mid-call');
    });
    await act(async () => {
      vi.advanceTimersByTime(27_000);
    });

    expect(container.textContent).toContain('1 conflict');
    expect(container.textContent).toContain('Caller said different things');
    expect(container.textContent).not.toContain('Not breathing – hands-only CPR');

    const cmdInput = container.querySelector('.cmd-input-wrap input') as HTMLInputElement;
    await act(async () => {
      setInput(cmdInput, 'saans nahi');
      submitForm(cmdInput);
    });
    expect(container.textContent).not.toContain('1 conflict');
    expect(container.textContent).toContain('Not breathing – hands-only CPR');

    await act(async () => {
      setInput(cmdInput, 'card padho');
      submitForm(cmdInput);
    });
    expect(container.textContent).toContain('Saans nahi – haath se CPR');

    // Urgency override STABLE -> Auto
    const urgencyPanel = container.querySelector('.urgency')! as HTMLElement;
    await act(async () => {
      clickButton(urgencyPanel, 'STABLE');
    });
    expect(urgencyPanel.textContent).toContain('Dispatcher override (auto: CRITICAL)');
    await act(async () => {
      clickButton(urgencyPanel, 'Auto');
    });
    expect(urgencyPanel.textContent).toContain('CRITICAL');

    expect(promptSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
