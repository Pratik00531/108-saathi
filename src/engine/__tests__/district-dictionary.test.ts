import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error ESM server module without separate .d.ts
import { createAppServer } from '../../../server.mjs';
// @ts-expect-error ESM server module without separate .d.ts
import { getActiveBiasTerms } from '../../../server/asrProviders.mjs';
import { caseReducer, initialCase } from '../caseState';
import {
  addCustomDictionaryEntry,
  applyDictionaryReplacements,
  clearCustomDictionary,
  computeDivergence,
  extractCorrectionCandidate,
  getCustomDictionary,
  isSafeDictionaryEntry,
} from '../districtDictionary';
import { extractLine } from '../extractor';
import { getContextualBiasTerms, matchContextualLocations } from '../vocabulary';

describe('Dispatcher Edit-Feedback Loop & Self-Learning District Dictionary', () => {
  const cleanups: (() => Promise<void>)[] = [];
  let prevDictPath: string | undefined;
  let tempFiles: string[] = [];

  beforeEach(() => {
    clearCustomDictionary();
    prevDictPath = process.env.DISTRICT_DICT_PATH;
  });

  afterEach(async () => {
    clearCustomDictionary();
    while (cleanups.length) {
      await cleanups.pop()!();
    }
    for (const f of tempFiles) {
      try {
        fs.rmSync(f, { force: true });
      } catch {
        // ignore cleanup failure
      }
    }
    tempFiles = [];
    if (prevDictPath === undefined) delete process.env.DISTRICT_DICT_PATH;
    else process.env.DISTRICT_DICT_PATH = prevDictPath;
  });

  it('computes edit divergence and blocks unsafe medical claims or phone numbers', () => {
    expect(computeDivergence('Bavla', 'Bavla')).toEqual({ editDistance: 0, divergenceScore: 0 });
    const diff = computeDivergence('Bavlaa', 'Bavla');
    expect(diff.editDistance).toBe(1);
    expect(diff.divergenceScore).toBeGreaterThan(0);

    expect(isSafeDictionaryEntry('Bavlaa', 'Bavla')).toBe(true);
    expect(isSafeDictionaryEntry('dukhaho', 'dukhavo')).toBe(true);

    // Unsafe or ineligible entries are blocked
    expect(isSafeDictionaryEntry('ab', 'abc')).toBe(false);
    expect(isSafeDictionaryEntry('Naroda', 'Naroda')).toBe(false);
    expect(isSafeDictionaryEntry('9876543210', '9876543211')).toBe(false);
    expect(isSafeDictionaryEntry('saans', 'not breathing')).toBe(false);
    expect(isSafeDictionaryEntry('dava', 'prescribe aspirin')).toBe(false);
    expect(isSafeDictionaryEntry('dard', 'no bleeding')).toBe(false);
    expect(isSafeDictionaryEntry('mandir', 'bleeding')).toBe(false);
    expect(isSafeDictionaryEntry('school', 'unconscious')).toBe(false);
    expect(isSafeDictionaryEntry('hello', 'choking')).toBe(false);
    expect(isSafeDictionaryEntry('shop', 'saans')).toBe(false);
    expect(isSafeDictionaryEntry('road', 'cpr')).toBe(false);
    // Distinct known places or compound formatted addresses must never alias to each other
    expect(isSafeDictionaryEntry('Maninagar', 'Isanpur')).toBe(false);
    expect(isSafeDictionaryEntry('Maninagar', 'Isanpur · BRTS stand')).toBe(false);
    expect(isSafeDictionaryEntry('Isanpur', 'Vatva')).toBe(false);
  });

  it('ignores distinct places, high-divergence place swaps, and handoff_sync Zero-Edit skew', () => {
    expect(
      extractCorrectionCandidate(
        'location',
        'Maninagar',
        'Main Maninagar mein hoon, accident Isanpur mein hai',
        'Isanpur · BRTS stand',
      ),
    ).toBeNull();
    expect(extractCorrectionCandidate('location', 'Maninagar', null, 'Vatva')).toBeNull();
    expect(extractCorrectionCandidate('location', 'Satellite', null, 'UnknownTownXYZ')).toBeNull();
    // Locality refinement containing the original area name still proposes a helpful suggestion
    expect(extractCorrectionCandidate('location', 'Naroda', null, 'Nava Naroda')?.canonical).toBe('Nava Naroda');

    // Programmatic handoff sync (dispatch / approve) must count as zero-edit confirmation, never a manual edit
    let state = initialCase(3000);
    state = caseReducer(state, {
      type: 'SET_FIELD',
      field: 'location',
      value: 'Isanpur · BRTS stand',
      origin: 'handoff_sync',
    });
    expect(state.pendingSuggestions).toHaveLength(0);
    expect(state.zeroEdit.editedConfirmed).toBe(0);
    expect(state.zeroEdit.zeroEditConfirmed).toBe(1);
    expect(state.zeroEdit.zeroEditRatePct).toBe(100);
  });

  it('handles $ characters literally in canonical dictionary replacements without regex substitution injection', () => {
    const entry = addCustomDictionaryEntry({
      heard: 'cashbazar',
      canonical: '$&Plaza$',
      category: 'landmark',
      source: 'manual',
    });
    expect(entry).not.toBeNull();
    const res = applyDictionaryReplacements('Near cashbazar chowk');
    expect(res.text).toBe('Near $&Plaza$ chowk');
  });

  it('queues suggestion on SET_FIELD edit while skipping callback numbers and clinical booleans', () => {
    let state = initialCase(1000);
    state = caseReducer(state, {
      type: 'ADD_LINE',
      line: { id: 'l1', t: 2, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Bavlaa mein accident hua hai' },
    });
    // Simulate a heard/proposed location prior to dispatcher edit
    state = {
      ...state,
      fields: {
        ...state.fields,
        location: {
          value: 'Bavlaa',
          status: 'guess',
          confirmedByDispatcher: false,
          candidates: [],
          evidence: [],
        },
        callback: {
          value: '9876543210',
          status: 'heard',
          confirmedByDispatcher: false,
          candidates: [],
          evidence: [],
        },
        bleeding: {
          value: 'yes',
          status: 'heard',
          confirmedByDispatcher: false,
          candidates: [],
          evidence: [],
        },
      },
    };

    // Editing location generates a pending suggestion + updates zeroEdit
    state = caseReducer(state, { type: 'SET_FIELD', field: 'location', value: 'Bavla' });
    expect(state.pendingSuggestions).toHaveLength(1);
    expect(state.pendingSuggestions[0]).toMatchObject({
      field: 'location',
      heard: 'Bavlaa',
      canonical: 'Bavla',
      status: 'pending',
    });
    expect(state.zeroEdit.editedConfirmed).toBe(1);
    expect(state.zeroEdit.zeroEditConfirmed).toBe(0);
    expect(state.zeroEdit.zeroEditRatePct).toBe(0);

    // Editing callback phone number must NOT generate a dictionary suggestion
    state = caseReducer(state, { type: 'SET_FIELD', field: 'callback', value: '9876543211' });
    expect(state.pendingSuggestions).toHaveLength(1);
    expect(state.zeroEdit.editedConfirmed).toBe(2);

    // Editing clinical boolean must NOT generate a dictionary suggestion
    state = caseReducer(state, { type: 'SET_FIELD', field: 'bleeding', value: 'no' });
    expect(state.pendingSuggestions).toHaveLength(1);
    expect(state.zeroEdit.editedConfirmed).toBe(3);

    // Confirming an unedited field increments zeroEditConfirmed
    state = caseReducer(state, { type: 'CONFIRM_FIELD', field: 'incident', value: 'road_accident' });
    expect(state.zeroEdit.totalConfirmed).toBe(4);
    expect(state.zeroEdit.zeroEditConfirmed).toBe(1);
    expect(state.zeroEdit.zeroEditRatePct).toBe(25);
  });

  it('persists approved entries across RESET and improves extraction without auto-confirming locations', () => {
    // Call 1: dispatcher saves Bavlaa -> Bavla and dukhaho -> dukhavo
    let state = initialCase(2000);
    state = {
      ...state,
      fields: {
        ...state.fields,
        location: { value: 'Bavlaa', status: 'guess', confirmedByDispatcher: false, candidates: [], evidence: [] },
      },
    };
    state = caseReducer(state, { type: 'SET_FIELD', field: 'location', value: 'Bavla' });
    const sug = state.pendingSuggestions[0];
    expect(sug).toBeDefined();

    const savedPlace = addCustomDictionaryEntry({
      heard: sug.heard,
      canonical: sug.canonical,
      category: sug.category,
      source: 'dispatcher_edit',
    });
    expect(savedPlace).not.toBeNull();
    state = caseReducer(state, { type: 'APPROVE_SUGGESTION', id: sug.id });
    expect(state.pendingSuggestions[0].status).toBe('approved');

    const savedTerm = addCustomDictionaryEntry({
      heard: 'dukhaho',
      canonical: 'dukhavo',
      category: 'term',
      source: 'manual',
    });
    expect(savedTerm).not.toBeNull();

    // New call RESET keeps custom dictionary intact
    state = caseReducer(state, { type: 'RESET' });
    expect(getCustomDictionary()).toHaveLength(2);
    expect(getContextualBiasTerms()).toContain('Bavla');
    expect(getContextualBiasTerms()).toContain('dukhavo');

    // Call 2: misheard transcript benefits immediately, yet location stays 'guess'
    const line = {
      id: 'call2-l1',
      t: 3,
      speaker: 'caller' as const,
      lang: 'gu' as const,
      confidence: 0.91,
      text: 'Bavlaa highway par takkar, chhati mein dukhaho',
    };
    const extracted = extractLine(line);
    const locEx = extracted.find((e) => e.field === 'location');
    expect(locEx?.value).toContain('Bavla');
    expect(locEx?.certainty).toBe('guess');

    const locMatches = matchContextualLocations('Bavlaa pase accident');
    expect(locMatches.areas).toContain('Bavla');

    state = caseReducer(state, { type: 'ADD_LINE', line });
    expect(state.fields.location.value).toContain('Bavla');
    expect(state.fields.location.status).toBe('guess');
    expect(state.fields.location.confirmedByDispatcher).toBe(false);

    // Zero-edit confirmation of extracted field records 100% zero-edit rate in Call 2
    state = caseReducer(state, { type: 'CONFIRM_FIELD', field: 'location', value: state.fields.location.value! });
    expect(state.zeroEdit.zeroEditConfirmed).toBe(1);
    expect(state.zeroEdit.zeroEditRatePct).toBe(100);
  });

  it('persists entries via /api/dictionary GET/POST/DELETE and feeds getActiveBiasTerms', async () => {
    const tmpFile = path.join(os.tmpdir(), `saathi-dict-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    tempFiles.push(tmpFile);
    process.env.DISTRICT_DICT_PATH = tmpFile;

    const { server, gateway } = createAppServer({ env: { NODE_ENV: 'test' } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => server.close(() => r()));
    });

    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const initialRes = await fetch(`${base}/api/dictionary`);
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as { entries: unknown[] };
    expect(initialJson.entries).toHaveLength(0);

    // Unsafe term rejected with 400
    const badRes = await fetch(`${base}/api/dictionary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heard: '9876543210', canonical: '9876543211', category: 'term' }),
    });
    expect(badRes.status).toBe(400);

    // Type-confusion payload rejected with 400 (must not throw 500)
    const typeBadRes = await fetch(`${base}/api/dictionary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heard: { toString: null }, canonical: 'Bavla', category: 'area' }),
    });
    expect(typeBadRes.status).toBe(400);

    // Malformed URI encoding on DELETE returns 400 cleanly
    const badDeleteRes = await fetch(`${base}/api/dictionary/%E0%A4%A`, { method: 'DELETE' });
    expect(badDeleteRes.status).toBe(400);

    // Valid term saved & returned in active bias terms
    const postRes = await fetch(`${base}/api/dictionary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heard: 'Sanandd', canonical: 'Sanand', category: 'area', learnedFrom: 'dispatcher_edit' }),
    });
    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as { entry: { id: string; canonical: string }; entries: unknown[] };
    expect(postJson.entry.canonical).toBe('Sanand');
    expect(postJson.entries).toHaveLength(1);
    expect(getActiveBiasTerms(45, tmpFile)).toContain('Sanand');

    // DELETE removes the entry
    const delRes = await fetch(`${base}/api/dictionary/${encodeURIComponent(postJson.entry.id)}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    const afterGet = await fetch(`${base}/api/dictionary`);
    const afterJson = (await afterGet.json()) as { entries: unknown[] };
    expect(afterJson.entries).toHaveLength(0);
  });
});
