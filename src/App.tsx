import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { caseReducer, initialCase } from './engine/caseState';
import { callerLanguage, computeAskNext, computeUrgency, matchProtocols } from './engine/decisions';
import type { FieldKey, ProtocolCard, TranscriptLine } from './engine/types';
import { FIELD_KEYS } from './engine/types';
import { DEMO_CALLS } from './data/demoCalls';
import libraryJson from './data/protocol-library.json';
import { Transcript } from './components/Transcript';
import { DispatchCard } from './components/DispatchCard';
import { AskNextPanel, ProtocolPanel, UrgencyBanner } from './components/DecisionPanel';
import { parseCommand } from './voice/commands';
import { speak, speechSupported, startRecogniser, stopSpeaking, type Recogniser, type SpeechLang } from './voice/speech';

const LIBRARY = libraryJson as ProtocolCard[];
const QUICK_COMMANDS = ['khoon confirm', 'saans nahi', 'location confirm', 'card padho', 'step ho gaya', 'urgency critical'] as const;
let lineCounter = 0;

export default function App() {
  const [state, dispatch] = useReducer(caseReducer, undefined, () => initialCase());
  const [demoId, setDemoId] = useState(DEMO_CALLS[0].id);
  const [speakAloud, setSpeakAloud] = useState(true);
  const [micLang, setMicLang] = useState<SpeechLang>('hi-IN');
  const [running, setRunning] = useState<'none' | 'demo' | 'mic'>('none');
  const [interim, setInterim] = useState('');
  const [cmd, setCmd] = useState('');
  const [feedback, setFeedback] = useState('');
  const [cmdListening, setCmdListening] = useState(false);
  const [llmMsg, setLlmMsg] = useState('');
  const timers = useRef<number[]>([]);
  const rec = useRef<Recogniser | null>(null);
  const callStart = useRef(Date.now());
  const cmdInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => setLlmMsg(c.message))
      .catch(() => setLlmMsg('LLM key not set – using rule-based extractor'));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      cmdInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const urgency = useMemo(() => computeUrgency(state.fields), [state.fields]);
  const ask = useMemo(() => computeAskNext(state), [state]);
  const suggestions = useMemo(() => matchProtocols(state.fields, LIBRARY, state.rejectedProtocols), [state.fields, state.rejectedProtocols]);
  const lang = callerLanguage(state);
  const level = state.urgencyOverride ?? urgency.level;

  const addLine = (l: Omit<TranscriptLine, 'id'>) => dispatch({ type: 'ADD_LINE', line: { ...l, id: `line-${lineCounter++}` } });

  const stopAll = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    rec.current?.stop();
    rec.current = null;
    stopSpeaking();
    setInterim('');
    setRunning('none');
  };

  const newCall = () => {
    stopAll();
    dispatch({ type: 'RESET' });
    setFeedback('');
  };

  const playDemo = () => {
    newCall();
    const call = DEMO_CALLS.find((c) => c.id === demoId)!;
    setRunning('demo');
    call.lines.forEach((l, i) => {
      const id = window.setTimeout(() => {
        addLine(l);
        if (speakAloud) speak(l.text, l.lang);
        if (i === call.lines.length - 1) setRunning('none');
      }, l.t * 1000);
      timers.current.push(id);
    });
  };

  const startMic = () => {
    newCall();
    callStart.current = Date.now();
    const r = startRecogniser(micLang, true, {
      onFinal: (text, confidence) => {
        setInterim('');
        if (text) addLine({ t: (Date.now() - callStart.current) / 1000, speaker: 'caller', text, lang: micLang === 'gu-IN' ? 'gu' : micLang === 'en-IN' ? 'en' : 'mix', confidence });
      },
      onInterim: setInterim,
      onError: (m) => setFeedback(m),
      onEnd: () => setRunning('none'),
    });
    if (r) {
      rec.current = r;
      setRunning('mic');
    }
  };

  const runCommand = (text: string) => {
    const fieldValues = Object.fromEntries(FIELD_KEYS.map((k) => [k, state.fields[k].value])) as Record<FieldKey, string | null>;
    const active = state.activeProtocol ? LIBRARY.find((c) => c.id === state.activeProtocol!.id) : null;
    const nextStep = active ? active.steps.en.findIndex((_, i) => !state.activeProtocol!.ticked.includes(i)) : -1;
    const res = parseCommand(text, {
      suggestedProtocolId: suggestions[0]?.id ?? null,
      activeProtocolId: state.activeProtocol?.id ?? null,
      nextStepIndex: nextStep >= 0 ? nextStep : null,
      fieldValues,
    });
    if (res.action) dispatch(res.action);
    setFeedback(res.feedback);
  };

  const listenCommand = () => {
    setCmdListening(true);
    const r = startRecogniser(micLang, false, {
      onFinal: (text) => {
        setCmd(text);
        runCommand(text);
      },
      onError: (m) => setFeedback(m),
      onEnd: () => setCmdListening(false),
    });
    if (!r) setCmdListening(false);
  };

  useEffect(() => () => stopAll(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <div className="demo-banner">DEMO – not connected to real emergency services. Protocol content is reference only.</div>
      <header>
        <div className="brand">
          <span className="logo">108</span> Saathi <span className="sub">dispatcher co-pilot</span>
        </div>
        <div className="controls">
          <select value={demoId} onChange={(e) => setDemoId(e.target.value)} disabled={running !== 'none'}>
            {DEMO_CALLS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={speakAloud} onChange={(e) => setSpeakAloud(e.target.checked)} /> play audio
          </label>
          <button className="primary" onClick={playDemo} disabled={running !== 'none'}>
            ▶ Play demo call
          </button>
          <span className="sep" />
          <select value={micLang} onChange={(e) => setMicLang(e.target.value as SpeechLang)} disabled={running !== 'none'}>
            <option value="hi-IN">Hindi / Hinglish</option>
            <option value="gu-IN">Gujarati</option>
            <option value="en-IN">English (India)</option>
          </select>
          <button onClick={startMic} disabled={running !== 'none' || !speechSupported()} title={speechSupported() ? '' : 'Use Chrome or Edge'}>
            🎙 Live call (mic)
          </button>
          <button onClick={stopAll} disabled={running === 'none'}>
            ■ Stop
          </button>
          <button onClick={newCall}>New call</button>
        </div>
      </header>

      <main>
        <Transcript lines={state.lines} interim={interim} />
        <DispatchCard fields={state.fields} dispatch={dispatch} />
        <div className="right">
          <UrgencyBanner auto={urgency} override={state.urgencyOverride} dispatch={dispatch} />
          <AskNextPanel ask={ask} />
          <ProtocolPanel state={state} suggestions={suggestions} library={LIBRARY} lang={lang} urgency={level} dispatch={dispatch} />
        </div>
      </main>

      <footer>
        <form
          className="command"
          onSubmit={(e) => {
            e.preventDefault();
            runCommand(cmd);
            setCmd('');
          }}
        >
          <button type="button" className={cmdListening ? 'listening' : ''} onClick={listenCommand} disabled={cmdListening || !speechSupported()}>
            {cmdListening ? '● Listening' : '🎙 Speak command'}
          </button>
          <input
            ref={cmdInputRef}
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            placeholder='Press / to focus · Dictate with Wispr Flow or type: "khoon confirm", "saans nahi", "card padho", "step ho gaya"'
          />
          <button type="submit">Run</button>
          <span className="feedback">{feedback}</span>
        </form>
        <div className="cmd-hints">
          <span>Quick / Wispr Flow commands:</span>
          {QUICK_COMMANDS.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => runCommand(q)}>
              {q}
            </button>
          ))}
        </div>
        <details className="audit">
          <summary>
            Audit log ({state.audit.length}) · {llmMsg}
          </summary>
          <ul>
            {[...state.audit].reverse().map((a, i) => (
              <li key={i}>
                <span className="time">{new Date(a.at).toLocaleTimeString()}</span> <b>{a.actor}</b> {a.text}
              </li>
            ))}
          </ul>
        </details>
      </footer>
    </div>
  );
}
