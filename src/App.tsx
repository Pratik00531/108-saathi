import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { caseReducer, initialCase } from './engine/caseState';
import { callerLanguage, computeAskNext, computeUrgency, matchProtocols } from './engine/decisions';
import type { FieldKey, ProtocolCard, TranscriptLine } from './engine/types';
import { FIELD_KEYS } from './engine/types';
import { DEMO_CALLS } from './data/demoCalls';
import libraryJson from './data/protocol-library.json';
import { Transcript } from './components/Transcript';
import { DispatchCard } from './components/DispatchCard';
import { Icon } from './components/Icon';
import { AskNextPanel, ProtocolPanel, UrgencyBanner } from './components/DecisionPanel';
import { parseCommand } from './voice/commands';
import { speechSupported, startRecogniser, type Recogniser } from './voice/speech';
import { CallAudio, loadManifest, wait, type AudioManifest } from './voice/callAudio';
import { startUtteranceRecorder, toLang, transcribeAudio, type EngineResult } from './voice/transcribe';
import type { LiveSpeech } from './components/Transcript';
import type { DemoLine } from './data/demoCalls';

const LIBRARY = libraryJson as ProtocolCard[];
let lineCounter = 0;
const sttCache = new Map<string, Promise<EngineResult>>();
const QUICK = ['khoon confirm', 'saans nahi', 'location confirm', 'card padho', 'step ho gaya', 'urgency critical'];

export default function App() {
  const [state, dispatch] = useReducer(caseReducer, undefined, () => initialCase());
  const [demoId, setDemoId] = useState(DEMO_CALLS[0].id);
  const [demoOpen, setDemoOpen] = useState(false);
  const [speakAloud, setSpeakAloud] = useState(true);
  const [running, setRunning] = useState<'none' | 'demo' | 'mic'>('none');
  const [live, setLive] = useState<LiveSpeech | null>(null);
  const [stt, setStt] = useState<string | null>(null);
  const [cmd, setCmd] = useState('');
  const [feedback, setFeedback] = useState('');
  const [cmdListening, setCmdListening] = useState(false);
  const [llmMsg, setLlmMsg] = useState('');
  const timers = useRef<number[]>([]);
  const audio = useRef<CallAudio | null>(null);
  const runId = useRef(0);
  const [manifest, setManifest] = useState<AudioManifest | null>(null);

  useEffect(() => {
    loadManifest().then(setManifest);
  }, []);
  const rec = useRef<Recogniser | { stop: () => void } | null>(null);
  const callStart = useRef(Date.now());
  const cmdInput = useRef<HTMLInputElement>(null);

  // Press "/" anywhere to jump to the command bar (works with Wispr Flow dictation).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      cmdInput.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => {
        setLlmMsg(c.message);
        setStt(c.stt ?? null);
      })
      .catch(() => setLlmMsg('Running on built-in language rules. No AI key set.'));
  }, []);

  const urgency = useMemo(() => computeUrgency(state.fields), [state.fields]);
  const ask = useMemo(() => computeAskNext(state), [state]);
  const suggestions = useMemo(() => matchProtocols(state.fields, LIBRARY, state.rejectedProtocols), [state.fields, state.rejectedProtocols]);
  const lang = callerLanguage(state);
  const level = state.urgencyOverride ?? urgency.level;

  const lastCallerLang = useRef<TranscriptLine['lang'] | undefined>(undefined);
  const addLine = (l: Omit<TranscriptLine, 'id'>) => {
    if (l.speaker === 'caller' && l.confidence >= 0.6) lastCallerLang.current = l.lang;
    dispatch({ type: 'ADD_LINE', line: { ...l, id: `line-${lineCounter++}` } });
  };

  const stopAll = () => {
    runId.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    rec.current?.stop();
    rec.current = null;
    audio.current?.stop();
    audio.current = null;
    setLive(null);
    setRunning('none');
  };

  const newCall = () => {
    stopAll();
    lastCallerLang.current = undefined;
    dispatch({ type: 'RESET' });
    setFeedback('');
  };

  /** Shows words as they are spoken, like live captions. Resolves when the line is fully shown. */
  const caption = (l: DemoLine, seconds: number, run: number) => {
    const words = l.text.split(/\s+/);
    const step = (seconds * 1000) / Math.max(words.length, 1);
    words.forEach((_, k) => {
      const t = window.setTimeout(() => {
        if (runId.current === run) setLive({ speaker: l.speaker, text: words.slice(0, k + 1).join(' '), phase: 'speaking' });
      }, k * step);
      timers.current.push(t);
    });
  };

  /** Real speech engine on the recorded clip, if the server has one. Cached per clip. */
  const engineText = (url: string, l: DemoLine): Promise<EngineResult> | null => {
    if (!stt || l.speaker !== 'caller') return null;
    if (!sttCache.has(url)) {
      sttCache.set(
        url,
        fetch(url)
          .then((r) => r.blob())
          .then((b) => transcribeAudio(b, lastCallerLang.current)),
      );
    }
    const p = sttCache.get(url)!;
    p.catch(() => sttCache.delete(url));
    return p;
  };

  const playDemo = async (id: string = demoId) => {
    newCall();
    const call = DEMO_CALLS.find((c) => c.id === id)!;
    const run = ++runId.current;
    setRunning('demo');
    const files = manifest?.calls[call.id];
    const withAudio = speakAloud && files && files.length === call.lines.length && files.every(Boolean);
    const player = withAudio ? new CallAudio() : null;
    if (player) {
      audio.current = player;
      player.preload(files!.map((f) => `/audio/${f}`));
    }
    const start = Date.now();
    callStart.current = start;

    for (let i = 0; i < call.lines.length; i++) {
      if (runId.current !== run) return;
      const l = call.lines[i];
      const isCaller = l.speaker === 'caller';
      const t = (Date.now() - start) / 1000;
      const url = files?.[i] ? `/audio/${files[i]}` : null;
      const engine = url ? engineText(url, l) : null;

      // 1. The person speaks; words appear as captions. Nothing is extracted yet.
      setLive({ speaker: l.speaker, text: '', phase: 'speaking' });
      if (player && url) {
        try {
          await player.play(url, {
            phone: isCaller,
            noise: isCaller ? (l.noise ?? call.noise) : call.noise * 0.25,
            onStart: (sec) => caption(l, sec * 0.92, run),
          });
        } catch {
          caption(l, 1.5, run);
          await wait(1500);
        }
      } else {
        const sec = Math.max(1.2, l.text.split(/\s+/).length * 0.38);
        caption(l, sec, run);
        await wait(sec * 1000);
      }
      if (runId.current !== run) return;

      // 2. Only after they finish: transcribe, then the line is committed and the tag updates.
      let text = l.text;
      let lang = l.lang;
      let confidence = l.confidence;
      let engineName: string | undefined;
      if (engine) {
        setLive({ speaker: l.speaker, text: l.text, phase: 'transcribing' });
        try {
          const r = await engine;
          if (r.text) {
            text = r.text;
            lang = r.lang;
            // Demo noise is simulated on playback, so keep the lower of engine score and simulated line quality.
            confidence = Math.min(r.confidence, l.confidence);
            engineName = r.engine;
          }
        } catch {
          /* engine unavailable: keep the reference transcript */
        }
        if (runId.current !== run) return;
      }
      setLive(null);
      addLine({ ...l, t, text, lang, confidence, engine: engineName });
      await wait(isCaller ? 300 : 450);
    }
    if (runId.current === run) {
      audio.current = null;
      setRunning('none');
    }
  };

  const startMic = async () => {
    newCall();
    callStart.current = Date.now();
    const run = runId.current;

    if (stt && typeof MediaRecorder !== 'undefined') {
      // Real engine: each utterance is cut on silence and transcribed on the server.
      let queue = Promise.resolve();
      const r = await startUtteranceRecorder({
        onSpeaking: (on) => on && setLive({ speaker: 'caller', text: '', phase: 'speaking' }),
        onUtterance: (blob) => {
          const at = (Date.now() - callStart.current) / 1000;
          setLive({ speaker: 'caller', text: '', phase: 'transcribing' });
          // No language hint: the engine detects Hindi, Gujarati, English or a mix for every utterance.
          const job = transcribeAudio(blob, lastCallerLang.current);
          queue = queue.then(async () => {
            try {
              const res = await job;
              if (runId.current !== run || !res.text) return;
              addLine({ t: at, speaker: 'caller', text: res.text, lang: res.lang, confidence: res.confidence, engine: res.engine });
            } catch (e) {
              setFeedback((e as Error).message);
            } finally {
              if (runId.current === run) setLive(null);
            }
          });
        },
        onError: (m) => setFeedback(m),
      });
      if (r) {
        rec.current = r;
        setRunning('mic');
      }
      return;
    }

    // Browser engine (Web Speech API).
    // Browser engine (no key): it can only listen for one language, so it uses Hindi/Hinglish,
    // and each line is labelled by the script it comes back in.
    const r = startRecogniser('hi-IN', true, {
      onFinal: (text, confidence) => {
        setLive(null);
        if (text) addLine({ t: (Date.now() - callStart.current) / 1000, speaker: 'caller', text, lang: toLang('', text), confidence, engine: 'Browser speech' });
      },
      onInterim: (text) => setLive({ speaker: 'caller', text, phase: 'speaking' }),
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
    const r = startRecogniser('hi-IN', false, {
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

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (running === 'none') return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);
  const lastT = state.lines.length ? state.lines[state.lines.length - 1].t : 0;
  const elapsed = running !== 'none' ? (now - callStart.current) / 1000 : lastT;
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`;
  const tagNo = String(state.startedAt).slice(-5);
  const onCall = running !== 'none';

  return (
    <div className="app">
      <div className="demo-banner">Demo only. Not connected to real emergency services. First-aid text is reference material.</div>
      <header className="top">
        <div className="mark">
          <span className="plate">108</span>
          <span className="word">Saathi</span>
          <span className="desc">Co-pilot for emergency call takers</span>
        </div>

        <div className={`status ${onCall ? 'live' : ''}`}>
          <span className="pulse" aria-hidden />
          <span>{onCall ? 'On call' : state.lines.length ? 'Call ended' : 'Waiting for a call'}</span>
          <time>{clock}</time>
        </div>

        <div className="controls">
          <details className="demo-menu" open={demoOpen} onToggle={(e) => setDemoOpen((e.target as HTMLDetailsElement).open)}>
            <summary>Demo calls</summary>
            <div className="menu">
              {DEMO_CALLS.map((c) => (
                <button
                  key={c.id}
                  className={`menu-item ${c.id === demoId ? 'current' : ''}`}
                  disabled={onCall}
                  onClick={() => {
                    setDemoId(c.id);
                    setDemoOpen(false);
                    playDemo(c.id);
                  }}
                >
                  <Icon name="ui-player-play" size={16} />
                  <span>
                    <b>{c.title}</b>
                    <small>{c.description}</small>
                  </span>
                </button>
              ))}
              <label className="menu-check">
                <input type="checkbox" checked={speakAloud} onChange={(e) => setSpeakAloud(e.target.checked)} /> Play call audio
                {!manifest && <small>Recorded voices not generated yet. Calls play silently.</small>}
              </label>
            </div>
          </details>
          <span className="lang-auto" title={stt ? `Language is detected on every sentence by ${stt}` : 'Add the speech engine key to detect language automatically. The browser engine listens in Hindi and Hinglish.'}>
            {stt ? 'Language: automatic' : 'Language: Hindi and Hinglish (browser)'}
          </span>
          {onCall ? (
            <button className="danger big" onClick={stopAll}>
              <Icon name="ui-player-stop" size={18} /> End call
            </button>
          ) : (
            <button className="primary big" onClick={startMic} disabled={!speechSupported() && !stt} title={stt ? `Live call, transcribed by ${stt}` : speechSupported() ? 'Live call, transcribed by the browser' : 'Needs Chrome or Edge'}>
              <Icon name="ui-microphone" size={18} /> Take live call
            </button>
          )}
          {!onCall && state.lines.length > 0 && (
            <button className="icon-btn" onClick={newCall} aria-label="Clear for a new call" title="Clear for a new call">
              <Icon name="ui-phone-plus" size={18} />
            </button>
          )}
        </div>
      </header>

      <main className="desk">
        <Transcript lines={state.lines} live={live} onPlayDemo={() => playDemo()} demoTitle={DEMO_CALLS.find((c) => c.id === demoId)!.title} />
        <DispatchCard fields={state.fields} urgency={level} tagNo={tagNo} dispatch={dispatch} />
        <aside className="guide">
          <UrgencyBanner auto={urgency} override={state.urgencyOverride} dispatch={dispatch} />
          <AskNextPanel ask={ask} />
          <ProtocolPanel state={state} suggestions={suggestions} library={LIBRARY} lang={lang} urgency={level} dispatch={dispatch} />
        </aside>
      </main>

      <footer className="dock">
        <form
          className="command"
          onSubmit={(e) => {
            e.preventDefault();
            runCommand(cmd);
            setCmd('');
          }}
        >
          <button type="button" className={`talk ${cmdListening ? 'on' : ''}`} onClick={listenCommand} disabled={cmdListening || !speechSupported()} aria-label="Speak a command">
            <Icon name="ui-microphone" size={22} />
          </button>
          <label className="cmd-field">
            <span>Tell Saathi</span>
            <input
              ref={cmdInput}
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="Speak with Wispr Flow or type a command"
            />
          </label>
          <button type="submit">Do it</button>
          <output className="said">{feedback}</output>
        </form>
        <div className="chips" aria-label="Example commands">
          <span>Try saying</span>
          {QUICK.map((q) => (
            <button key={q} type="button" onClick={() => runCommand(q)}>
              {q}
            </button>
          ))}
          <span className="hint">Press / to jump to the command bar</span>
        </div>
        <details className="audit">
          <summary>Record of this call ({state.audit.length} entries). {llmMsg}</summary>
          <ol>
            {[...state.audit].reverse().map((a, i) => (
              <li key={i}>
                <time>{new Date(a.at).toLocaleTimeString()}</time>
                <span className={`who ${a.actor}`}>{a.actor === 'dispatcher' ? 'You' : 'Saathi'}</span>
                <span>{a.text}</span>
              </li>
            ))}
          </ol>
        </details>
      </footer>
    </div>
  );
}
