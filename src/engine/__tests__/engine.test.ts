import { caseReducer, initialCase, type CaseState } from '../caseState';
import { computeAskNext, computeUrgency, matchProtocols } from '../decisions';
import { extractLine } from '../extractor';
import type { ProtocolCard, TranscriptLine } from '../types';
import { DEMO_CALLS } from '../../data/demoCalls';
import library from '../../data/protocol-library.json';

const LIB = library as ProtocolCard[];
let n = 0;
const line = (text: string, confidence = 0.9, lang: TranscriptLine['lang'] = 'hi'): TranscriptLine => ({
  id: `l${n++}`,
  t: n,
  speaker: 'caller',
  text,
  lang,
  confidence,
});
const feed = (...texts: string[]): CaseState =>
  texts.reduce((s, t) => caseReducer(s, { type: 'ADD_LINE', line: line(t) }), initialCase());
const get = (s: CaseState, k: keyof CaseState['fields']) => s.fields[k];

describe('extraction', () => {
  it('reads Hinglish, Hindi and Gujarati facts', () => {
    const s = feed('Sar se bahut khoon nikal raha hai', 'वो बेहोश हैं', 'શ્વાસ લે છે');
    expect(get(s, 'bleeding').value).toBe('heavy');
    expect(get(s, 'conscious').value).toBe('no');
    expect(get(s, 'breathing').value).toBe('yes');
  });

  it('handles negation', () => {
    expect(feed('khoon nahi nikal raha').fields.bleeding.value).toBe('no');
    expect(feed('લોહી નથી').fields.bleeding.value).toBe('no');
  });

  it('SAFETY: unclear audio never fills any field', () => {
    expect(extractLine(line('behosh hai, khoon bahut', 0.4))).toEqual([]);
    expect(extractLine(line('[unclear] behosh', 0.95))).toEqual([]);
  });

  it('hedged statements are only guesses', () => {
    const s = feed('shayad saans nahi le rahe');
    expect(get(s, 'breathing').status).toBe('guess');
    expect(computeUrgency(s.fields).level).toBe('ASSESSING');
  });

  it('location is never auto-confirmed and fuzzy-matches areas', () => {
    const s = feed('Narodaa mein, petrol pump ke peeche');
    expect(get(s, 'location').status).toBe('guess');
    expect(get(s, 'location').value).toContain('Naroda');
  });
});

describe('conflicts', () => {
  it('SAFETY: never silently overwrites a different clear statement', () => {
    const s = feed('saans le rahe hain', 'ab saans nahi le rahe');
    expect(get(s, 'breathing').status).toBe('conflict');
    expect(get(s, 'breathing').candidates).toEqual(['yes', 'no']);
  });

  it('dispatcher resolves the conflict', () => {
    let s = feed('do log ghayal hain', 'teen log hain');
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'patients', value: '3' });
    expect(get(s, 'patients')).toMatchObject({ value: '3', confirmedByDispatcher: true, status: 'heard' });
  });
});

describe('urgency', () => {
  it('SAFETY: an empty call is ASSESSING, never STABLE', () => {
    expect(computeUrgency(initialCase().fields).level).toBe('ASSESSING');
  });

  it('SAFETY: partial good news is still not STABLE', () => {
    expect(computeUrgency(feed('hosh mein hai', 'saans le rahe hain').fields).level).toBe('ASSESSING');
  });

  it('gives CRITICAL with reasons', () => {
    const u = computeUrgency(feed('bahut khoon').fields);
    expect(u.level).toBe('CRITICAL');
    expect(u.reasons.join()).toContain('heavy bleeding');
  });

  it('STABLE only when all core facts are confirmed fine', () => {
    expect(computeUrgency(feed('hosh mein hai', 'saans le rahe hain', 'khoon nahi hai').fields).level).toBe('STABLE');
  });
});

describe('protocols', () => {
  it('SAFETY: guesses never trigger a protocol', () => {
    expect(matchProtocols(feed('shayad bahut khoon').fields, LIB)).toEqual([]);
  });

  it('missing location does not block a relevant card', () => {
    const ids = matchProtocols(feed('bahut khoon nikal raha hai').fields, LIB).map((c) => c.id);
    expect(ids).toEqual(['severe-bleeding']);
  });

  it('conflicting breathing blocks breathing cards until dispatcher confirms', () => {
    let s = feed('behosh hai', 'saans le rahe hain', 'ab saans nahi le rahe');
    expect(matchProtocols(s.fields, LIB).map((c) => c.id)).toEqual([]);
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('not-breathing-cpr');
  });

  it('every card is tagged and sourced, in all three languages', () => {
    for (const c of LIB) {
      expect(c.tag).toBe('reference – not clinically validated');
      expect(c.source.length).toBeGreaterThan(10);
      for (const l of ['en', 'hi', 'gu'] as const) {
        expect(c.steps[l].length).toBe(c.steps.en.length);
        expect(c.doNot[l].length).toBe(c.doNot.en.length);
      }
    }
  });
});

describe('ask next', () => {
  it('asks conflicts first, in the caller language', () => {
    const s = feed('saans le rahe hain', 'saans nahi le rahe');
    expect(computeAskNext(s)?.field).toBe('breathing');
  });
});

describe('demo calls end-to-end', () => {
  const run = (id: string) =>
    DEMO_CALLS.find((c) => c.id === id)!.lines.reduce(
      (s, l, i) => caseReducer(s, { type: 'ADD_LINE', line: { ...l, id: `${id}-${i}` } }),
      initialCase(),
    );

  it('Hinglish accident → CRITICAL + severe bleeding card', () => {
    const s = run('hinglish-accident');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('severe-bleeding');
    expect(s.fields.callback.value).toBe('9876543210');
  });

  it('Gujarati labour → SERIOUS + labour card', () => {
    const s = run('gujarati-labour');
    expect(s.fields.bleeding.value).toBe('no');
    expect(computeUrgency(s.fields).level).toBe('SERIOUS');
    expect(matchProtocols(s.fields, LIB).map((c) => c.id)).toContain('labour');
  });

  it('Noisy cardiac → breathing conflict flagged, no breathing card yet', () => {
    const s = run('noisy-cardiac');
    expect(s.fields.breathing.status).toBe('conflict');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
  });

  it('English choking → CRITICAL + choking card, location from landmarks', () => {
    const s = run('english-choking');
    expect(s.fields.incident.value).toBe('choking');
    expect(s.fields.conscious.value).toBe('yes');
    expect(s.fields.breathing.value).toBe('difficult');
    expect(s.fields.location.value).toContain('Satellite');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('choking');
  });

  it('every demo line has a voice script', () => {
    for (const c of DEMO_CALLS) for (const l of c.lines) expect(l.speak.length).toBeGreaterThan(2);
  });

  it('understands the same calls in native script, as a speech engine writes them', () => {
    const native = (id: string) =>
      DEMO_CALLS.find((c) => c.id === id)!.lines.reduce(
        (s, l, i) => caseReducer(s, { type: 'ADD_LINE', line: { ...l, text: l.speak.replace(/\[[^\]]+\]\s*/g, ''), id: `${id}-n${i}` } }),
        initialCase(),
      );
    const acc = native('hinglish-accident');
    expect(acc.fields.bleeding.value).toBe('heavy');
    expect(acc.fields.conscious.value).toBe('yes');
    expect(acc.fields.location.value).toContain('Naroda');
    expect(matchProtocols(acc.fields, LIB)[0].id).toBe('severe-bleeding');
    const noisy = native('noisy-cardiac');
    expect(noisy.fields.conscious.value).toBe('no');
    expect(noisy.fields.breathing.status).toBe('conflict');
    expect(noisy.fields.location.value).toContain('Bapunagar');
    expect(native('gujarati-labour').fields.bleeding.value).toBe('no');
  });
});

describe('speech-engine output quirks', () => {
  it('normalises Devanagari digits, chandrabindu and spaced phone numbers', () => {
    expect(feed('मेरा नंबर ९८७६५ ४३२१० है').fields.callback.value).toBe('9876543210');
    expect(feed('साँस नहीं ले रहे').fields.breathing.value).toBe('no');
    expect(feed('सांस ले रहे हैं').fields.breathing.value).toBe('yes');
    expect(feed('वो गिर पड़े').fields.incident.value).toBe('fall');
  });

  it('a live Hindi call from the browser engine (real transcript)', () => {
    const s = feed(
      'हेलो हेलो एम आई ऑडिबल',
      'हेलो मैं यह बोल रहा हूं कि मेरा एक्सीडेंट हो चुका है और',
      'मेरे',
      'और मेरे साथ एक और दोस्त था वह अभी',
      'सुन नहीं पा रहा',
      'और वह उठ जाग भी नहीं रहा',
      'और वह जिंदा है खून निकल रहा है उसका',
    );
    expect(s.fields.incident.value).toBe('accident');
    // the caller saying "main bol raha hoon" is NOT the patient being awake
    expect(s.fields.conscious.value).toBe('no');
    expect(s.fields.conscious.status).toBe('heard');
    expect(s.fields.patients).toMatchObject({ value: '2', status: 'guess' });
    expect(s.fields.bleeding.value).toBe('yes');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
  });

  it('never reads the caller talking about themself as the patient responding', () => {
    expect(feed('main bol raha hoon, accident ho gaya').fields.conscious.value).toBeNull();
    expect(feed('मैं बोल रहा हूं').fields.conscious.value).toBeNull();
    expect(feed('papa bol rahe hain').fields.conscious.value).toBe('yes');
    expect(feed('वो बात कर रहे हैं').fields.conscious.value).toBe('yes');
  });

  it('a live mixed call from ElevenLabs Scribe (real transcript)', () => {
    const s = feed(
      'Hello, hello. Am I audible?',
      'मैं यह कह रहा था कि मेरा accident हो चुका है और मेरे साथ एक और दोस्त था। उसका भी accident हो, मेरे साथ ही था तो...',
      'वो अभी उठ नहीं रहा। अ, बहुत bleeding हो रही है, सांस भी नहीं ले रहा।',
      'एक और दोस्त है',
      'Total हम तीन लोग हैं।',
    );
    expect(s.fields.incident.value).toBe('accident');
    expect(s.fields.conscious.value).toBe('no');
    expect(s.fields.bleeding.value).toBe('heavy'); // the "nahi" belongs to breathing, not bleeding
    expect(s.fields.breathing.value).toBe('no');
    expect(s.fields.patients.value).toBe('3');
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('not-breathing-cpr');
  });

  it('"bleeding" after "heavy bleeding" is agreement, not a conflict', () => {
    const s = feed('bahut khoon nikal raha hai', 'ek ko bleeding ho rahi hai');
    expect(s.fields.bleeding).toMatchObject({ value: 'heavy', status: 'heard' });
  });

  it('keeps "not" inside its own clause', () => {
    expect(feed('khoon nahi nikal raha').fields.bleeding.value).toBe('no');
    expect(feed('khoon nikal raha hai, saans nahi le rahe').fields.bleeding.value).toBe('yes');
    expect(feed('ek saans le pa raha hai').fields.breathing.value).toBe('yes');
  });

  it('Gujarati speech written by the engine in Devanagari or Roman (real Scribe output)', () => {
    const s = feed(
      'Hello મારી પત્નીને delivery નો દુખાવો શરૂ થયો છે.',
      'हमें Nikol में चाहिए। गायत्री मंदिर पास है।',
      'हाँ, ते भान मा छे, वात करे छे',
      'Shwaas le chhe pan dukhavo bau chhe',
      'ना लोइनती',
    );
    expect(s.fields.incident.value).toBe('labour');
    expect(s.fields.conscious.value).toBe('yes');
    expect(s.fields.breathing.value).toBe('yes');
    expect(s.fields.bleeding.value).toBe('no');
    expect(s.fields.location.value).toContain('Nikol');
    expect(computeUrgency(s.fields).level).toBe('SERIOUS');
    expect(feed('अमे Nikol मा छिये, Gayatri मंदिर पासे। ना लोई नथी।').fields.bleeding.value).toBe('no');
  });

  it('phone numbers read out as words, as the engine writes them', () => {
    expect(feed('मेरा number है नौ आठ सात छह पांच चार तीन दो एक zero.').fields.callback.value).toBe('9876543210');
    expect(feed('My number is nine eight two four zero one two three four five').fields.callback.value).toBe('9824012345');
    expect(feed('ek aadmi aur do log').fields.callback.value).toBeNull();
  });

  it('more real engine output: spaced Gujarati negation and full landmark', () => {
    expect(feed('ना लोइन थी').fields.bleeding.value).toBe('no');
    expect(feed('ના લોઈ નથી').fields.bleeding.value).toBe('no');
    expect(feed('Saans le chhe pan dukhavo bau chhe').fields.breathing.value).toBe('yes');
    const loc = feed('Naroda में petrol pump के पीछे राम मंदिर वाली गली').fields.location.value!;
    expect(loc).toContain('Naroda');
    expect(loc).toContain('Ram Mandir Lane');
    expect(loc).not.toMatch(/[\u0900-\u097F]/);
  });
});
