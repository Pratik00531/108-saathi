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
const button = (c: HTMLElement, match: string) => {
  const b = [...c.querySelectorAll('button')].find((x) => x.textContent?.includes(match));
  if (!b) throw new Error(`Button not found: ${match}`);
  return b as HTMLButtonElement;
};

describe('108 Saathi – map & crew handoff (simulated)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const status = () => container.querySelector('.handoff [role=status]')?.textContent ?? '';
  const say = async (text: string) => {
    const input = container.querySelector('.cmd-field input') as HTMLInputElement;
    await act(async () => {
      setInput(input, text);
      input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<App />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rejecting a correction keeps v1, does not loop, and is written to the call record', async () => {
    await act(async () => button(container, 'caller elsewhere').click());
    for (let i = 0; i < 60; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(container.textContent).toContain('Caller changed the location after dispatch');
    // dispatch synced the incident tag: no more "read it back" prompt for location
    expect(container.querySelector('.ask blockquote')?.textContent ?? '').not.toMatch(/dohra raha hoon/);
    await say('correction galat');
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(container.textContent).not.toContain('Caller changed the location after dispatch');
    const record = container.querySelector('details.audit')!.textContent!;
    expect(record).toMatch(/\[handoff\] Dispatcher kept v1/);
    expect((record.match(/Caller correction heard/g) || []).length).toBe(1);
  });

  it('caller elsewhere → dispatch v1 → correction while crew offline → approve → reconnect → ack', async () => {
    await act(async () => button(container, 'caller elsewhere').click());
    // step the clock so React renders between demo lines (as a real browser would)
    for (let i = 0; i < 60; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    // after dispatch the map collapses to a strip; the correction still needs approval
    const text = container.querySelector('.handoff')!.textContent!;
    expect(container.querySelector('.handoff.compact')).not.toBeNull();
    expect(text).toContain('Caller changed the location after dispatch');
    expect(status()).toMatch(/Location v1: Isanpur/);
    expect(status()).toMatch(/Crew offline/);

    await say('correction approve');
    expect(status()).toMatch(/NOT delivered/);
    expect(container.querySelector('.crew-row')!.textContent).toContain('showing v1');

    await say('crew online');
    expect(status()).toMatch(/not acknowledged/);
    expect(container.querySelector('.crew-row')!.textContent).toContain('showing v2');

    await say('location mil gaya');
    expect(status()).toMatch(/Crew has the latest location/);

    // full map is still one tap away and keeps caller and incident apart
    await act(async () => button(container, 'Show map').click());
    const full = container.querySelector('.handoff')!.textContent!;
    expect(full).toContain('Caller is at');
    expect(full).toContain('Maninagar');
    // Dispatching and approving location updates must not poison District Dictionary or drop Zero-Edit to 0%
    expect(container.querySelector('[data-testid="learn-pill-location"]')).toBeNull();
    expect(container.textContent).toContain('Zero-Edit: 100%');
    expect(container.textContent).not.toContain('Zero-Edit: 0%');
    // Dispatched strip shows selected ambulance tier, ETA, and nearest receiving ER
    expect(container.textContent).toMatch(/Nearest ER:\s*LG Hospital/i);
  });

  it('recommends ALS on critical bleeding, allows 1-click BLS/ALS selection, and gives caller ETA & ER line', async () => {
    await act(async () => button(container, 'Play demo call').click());
    for (let i = 0; i < 60; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    await say('caller is at the scene');
    const planBox = container.querySelector('.dispatch-plan');
    expect(planBox).not.toBeNull();
    expect(planBox!.textContent).toContain('ALS recommended');
    expect(planBox!.textContent).toMatch(/Nearest ER:/);

    await say('dispatch ALS');
    const strip = container.querySelector('.handoff')!.textContent!;
    expect(strip).toContain('Tell caller:');
    expect(strip).toContain('ALS');
    expect(strip).toMatch(/Nearest ER:/);
  });
});

describe('108 Saathi – care first', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<App />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('choking call: first aid is offered after dispatch/triage and shows the line to read now on confirm', async () => {
    await act(async () => button(container, 'choking').click());
    for (let i = 0; i < 45; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(container.querySelector('section.next')).toBeNull();
    const sheet = container.querySelector('section.sheet')!;
    expect(sheet.textContent).toMatch(/Choking/i);
    expect(sheet.textContent).toContain('Confirm and read to caller');
    const input = container.querySelector('.cmd-field input') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'card padho');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('.read-now')?.textContent).toMatch(/Say to the caller now · step 1/);
  });
});

describe('108 Saathi – escalation watch in the real demo flow', () => {
  let container: HTMLDivElement;
  let root: Root;
  const say = async (text: string) => {
    const input = container.querySelector('.cmd-field input') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };
  beforeEach(async () => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<App />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('breathing confirmed "yes", then the caller says "ab saans nahi" → red re-check alert for CPR', async () => {
    await act(async () => container.querySelector<HTMLElement>('.demo-menu summary')!.click());
    await act(async () => button(container, 'Noisy – collapse').click());
    for (let i = 0; i < 200; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      const t = container.querySelector('main')!.textContent!;
      if (t.includes('Saans le rahe hain') && !t.includes('Nahi nahi')) break;
    }
    await say('saans confirm');
    await say('behosh');
    for (let i = 0; i < 60; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
    }
    expect(container.querySelector('main')!.textContent).toContain('Nahi nahi');
    expect(container.querySelector('.alert.escalate')?.textContent).toMatch(/hands-only CPR/);
  });
});
