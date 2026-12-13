import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { caseReducer, initialCase } from './engine/caseState';
import { computeAskNext, computeUrgency, detectEscalation, matchProtocols } from './engine/decisions';
import { StreamingIntelligenceSession } from './engine/streamingPipeline';
import {
  addCustomDictionaryEntry,
  getCustomDictionary,
  isSafeDictionaryEntry,
  removeCustomDictionaryEntry,
  setCustomDictionary,
} from './engine/districtDictionary';
import type {
  DictionaryCategory,
  DictionaryEntry,
  EditFeedbackSuggestion,
  FieldKey,
  ProtocolCard,
  StreamingTelemetry,
  TranscriptLine,
} from './engine/types';
import { FIELD_KEYS } from './engine/types';
import { DEMO_CALLS } from './data/demoCalls';
import libraryJson from './data/protocol-library.json';
import { Transcript, type LiveSpeech } from './components/Transcript';
import { DispatchCard } from './components/DispatchCard';
import { DictionaryDrawer } from './components/DictionaryDrawer';
import { Icon } from './components/Icon';
import { ProtocolPanel, UrgencyBanner } from './components/DecisionPanel';
import { parseCommand } from './voice/commands';
import { parseHandoffCommand, parseUnitPreference } from './voice/handoffCommands';
import { buildDispatchPlan, type UnitTier } from './data/emsFleet';
import { deriveLocations, sameLocation } from './engine/locationModel';
import { deriveMultiVictim } from './engine/multiVictim';
import { handoffReducer, initialHandoff, latestVersion, type HandoffAction } from './engine/handoff';
import { matchAreas } from './engine/extractor';
import { HandoffPanel } from './components/HandoffPanel';
import { NextAction, ReadBack } from './components/NextAction';
import { PhonePanel } from './components/PhonePanel';
import { RecentIncidents } from './components/RecentIncidents';
import { matchIncident, type IncidentRecord } from './engine/cluster';
import { recallLandmark, rememberLandmark, type LandmarkMemory } from './engine/memory';
import { clearBoard, linkCall, loadIncidents, loadLandmarks, onBoardChange, saveIncident, saveLandmarks } from './engine/board';
import { geoFor } from './data/areaGeo';
import { looksLikeHindi, speechLangFor, speechSupported, startRecogniser, type Recogniser, type SpeechLang } from './voice/speech';
import { CallAudio, loadManifest, speakWithBrowser, wait, type AudioManifest } from './voice/callAudio';
import { StreamCallClient, type StreamClientHandlers } from './voice/streamClient';
import { startUtteranceRecorder, toLang, transcribeAudio, type EngineResult } from './voice/transcribe';
import type { DemoLine } from './data/demoCalls';

const LIBRARY = libraryJson as ProtocolCard[];
const sttCache = new Map<string, Promise<EngineResult>>();
const QUICK = ['confirm bleeding', 'not breathing', 'confirm location', 'dispatch ALS', 'dispatch BLS', 'approve correction', 'read card', 'urgency critical'];

const INITIAL_TELEMETRY: StreamingTelemetry = {
  provider: 'local',
  connectionState: 'idle',
  chunkMs: 100,
  firstInterimMs: null,
  firstFinalMs: null,
  firstFieldMs: null,
  speechEndToCardMs: [],
  droppedFrames: 0,
  reconnects: 0,
};

export default function App() {
  const [state, dispatch] = useReducer(caseReducer, undefined, () => initialCase());
  const [handoff, rawSendHandoff] = useReducer(handoffReducer, undefined, initialHandoff);
  const [callerAtScene, setCallerAtScene] = useState(false);
  const [callKey, setCallKey] = useState(0);
  const [uiLang, setUiLang] = useState<'en' | 'hi' | 'gu'>('en');
  const uiLangRef = useRef(uiLang);
  uiLangRef.current = uiLang;
  const browserMicActiveRef = useRef(false);
  const manualSpeechLangRef = useRef(false);
  const [browserSpeechLang, setBrowserSpeechLang] = useState<SpeechLang>('en-IN');
  const browserUttSeqRef = useRef(0);
  const handoffRef = useRef(handoff);
  handoffRef.current = handoff;

  // Location confirmed/typed on the incident tag drives the map too (and wins until the caller clearly says a new place).
  const locField = state.fields.location;
  const [locConfirm, setLocConfirm] = useState<{ value: string; afterT: number } | null>(null);
  useEffect(() => {
    if (!locField.confirmedByDispatcher || !locField.value) {
      if (locConfirm) setLocConfirm(null);
      return;
    }
    if (locConfirm?.value !== locField.value) {
      const lastT = state.lines.length ? state.lines[state.lines.length - 1].t : 0;
      setLocConfirm({ value: locField.value, afterT: lastT });
    }
  }, [locField.value, locField.confirmedByDispatcher]);
  const dispatcherLocation = useMemo(() => {
    if (!locConfirm) return null;
    const parts = locConfirm.value.split(' · ');
    const areas = matchAreas(parts[0]);
    return { areas, landmark: parts.slice(1).join(' · ') || null, text: locConfirm.value, afterT: locConfirm.afterT };
  }, [locConfirm]);
  useEffect(() => {
    if (dispatcherLocation) rememberPlaceRef.current(dispatcherLocation.areas, dispatcherLocation.landmark);
  }, [dispatcherLocation]);
  const rememberPlaceRef = useRef<(areas: string[], landmark: string | null) => void>(() => undefined);
  const picture = useMemo(
    () => deriveLocations(state.lines, { callerAtScene, dispatcherLocation }),
    [state.lines, callerAtScene, dispatcherLocation],
  );
  const pictureRef = useRef(picture);
  pictureRef.current = picture;

  /** Every handoff action also keeps the incident tag in sync. */
  const sendHandoff = (a: HandoffAction) => {
    const before = handoffRef.current;
    rawSendHandoff(a);
    const fmt = (areas: string[], landmark: string | null) => [areas.join(' / '), landmark].filter(Boolean).join(' · ');
    if (a.type === 'DISPATCH' && !latestVersion(before)) {
      dispatch({ type: 'SET_FIELD', field: 'location', value: fmt(a.pin.areas, a.pin.landmark), origin: 'handoff_sync' });
      rememberPlace(a.pin.areas, a.pin.landmark);
    }
    if (a.type === 'APPROVE' && before.proposal) {
      dispatch({ type: 'SET_FIELD', field: 'location', value: fmt(a.areas ?? before.proposal.areas, before.proposal.landmark), origin: 'handoff_sync' });
      rememberPlace(a.areas ?? before.proposal.areas, before.proposal.landmark);
    }
  };

  // Handoff events go into the one call record as well.
  const loggedHandoff = useRef(0);
  useEffect(() => {
    if (handoff.log.length < loggedHandoff.current) loggedHandoff.current = 0;
    for (const e of handoff.log.slice(loggedHandoff.current)) {
      dispatch({ type: 'AUDIT', actor: /^(Dispatcher|Crew acknowledged)/.test(e.text) ? 'dispatcher' : 'system', text: `[handoff] ${e.text}`, at: e.at });
    }
    loggedHandoff.current = handoff.log.length;
  }, [handoff.log]);

  // After dispatch, a CLEAR changed incident location becomes a proposal. It never reaches the crew without approval.
  // Unclear or ambiguous places are only shown (uncertainChange), never proposed.
  useEffect(() => {
    const latest = latestVersion(handoff);
    const inc = picture.incident;
    if (!latest || !inc || !inc.areas.length) return;
    if (inc.unclear || inc.precision === 'ambiguous') return;
    if (sameLocation(inc, latest)) return;
    if (inc.lineId === latest.sourceLineId && inc.snippet === latest.sourceSnippet) return;
    sendHandoff({ type: 'PROPOSE', proposal: { areas: inc.areas, landmark: inc.landmark, lineId: inc.lineId, snippet: inc.snippet, proposedAt: Date.now() } });
  }, [picture.incident, handoff]);
  const stateRef = useRef(state);
  stateRef.current = state;

  // ---- shared desk board: recent incidents from every desk + landmark memory ----
  const deskId = useMemo(() => `desk-${Math.random().toString(36).slice(2, 6)}`, []);
  const [incidents, setIncidents] = useState<IncidentRecord[]>(() => loadIncidents());
  const [landmarks, setLandmarks] = useState<LandmarkMemory>(() => loadLandmarks());
  useEffect(
    () =>
      onBoardChange(() => {
        setIncidents(loadIncidents());
        setLandmarks(loadLandmarks());
      }),
    [],
  );
  const [linkedTo, setLinkedTo] = useState<string | null>(null);
  const rememberedOnce = useRef(new Set<string>());
  const [notSame, setNotSame] = useState<string[]>([]);
  const callId = String(state.startedAt).slice(-5);
  // eslint-disable-next-line prefer-const
  let rememberPlace: (areas: string[], landmark: string | null) => void;
  rememberPlace = (areas: string[], landmark: string | null) => {
    if (areas.length !== 1 || !landmark) return;
    // One call confirms a landmark once, however many buttons led there.
    const onceKey = `${callId}|${areas[0]}|${landmark}`;
    if (rememberedOnce.current.has(onceKey)) return;
    rememberedOnce.current.add(onceKey);
    const g = geoFor(areas[0]);
    const next = rememberLandmark(loadLandmarks(), { landmark, area: areas[0], lat: g?.lat ?? null, lng: g?.lng ?? null, at: Date.now() });
    saveLandmarks(next);
    setLandmarks(next);
  };
  rememberPlaceRef.current = rememberPlace;

  const [demoId, setDemoId] = useState(DEMO_CALLS[0].id);
  const [demoOpen, setDemoOpen] = useState(false);
  const [speakAloud, setSpeakAloud] = useState(true);
  const [running, setRunning] = useState<'none' | 'demo' | 'mic'>('none');
  const [live, setLive] = useState<LiveSpeech | null>(null);
  const [stt, setStt] = useState<string | null>(null);
  // Phone call mode: the caller speaks into their own phone (/caller page); this desk only listens.
  const [phone, setPhone] = useState<{ code: string; status: 'waiting' | 'connected' | 'disconnected' } | null>(null);
  const [phoneBaseUrl, setPhoneBaseUrl] = useState<string>(typeof window !== 'undefined' ? window.location.origin : '');
  const [streamingStt, setStreamingStt] = useState<string | null>(null);
  /** Any server speech engine (batch ElevenLabs or a streaming Sarvam/Deepgram/ElevenLabs key). */
  const liveEngine = stt ?? streamingStt;
  const [streamProvider, setStreamProvider] = useState<string>('local-stream-sim');
  const [llmExtractor, setLlmExtractor] = useState(false);
  const [telemetry, setTelemetry] = useState<StreamingTelemetry>(INITIAL_TELEMETRY);
  const [cmd, setCmd] = useState('');
  const [feedback, setFeedback] = useState('');
  const [cmdListening, setCmdListening] = useState(false);
  const [llmMsg, setLlmMsg] = useState('');
  const timers = useRef<number[]>([]);
  const audio = useRef<CallAudio | null>(null);
  const runId = useRef(0);
  const [manifest, setManifest] = useState<AudioManifest | null>(null);
  const [customDict, setCustomDict] = useState<DictionaryEntry[]>(() => getCustomDictionary());
  const [dictOpen, setDictOpen] = useState(false);
  const [preferredUnit, setPreferredUnit] = useState<UnitTier | null>(null);
  const preferredUnitRef = useRef<UnitTier | null>(null);
  preferredUnitRef.current = preferredUnit;

  const sessionRef = useRef<StreamingIntelligenceSession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = new StreamingIntelligenceSession({
      dispatch,
      getState: () => stateRef.current,
      enableLlmDelta: false,
      onTelemetry: setTelemetry,
    });
  }

  useEffect(() => {
    loadManifest().then(setManifest);
  }, []);
  const rec = useRef<Recogniser | { stop: () => void } | null>(null);
  const callStart = useRef(Date.now());
  const cmdInput = useRef<HTMLInputElement>(null);

  // Press "/" anywhere to jump to the command bar (works with voice dictation).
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
        setLlmMsg(c.message || '');
        setStt(c.stt ?? null);
        if (c.phoneUrl) setPhoneBaseUrl(c.phoneUrl);
        setStreamingStt(c.streamingStt ?? null);
        if (c.streamingProvider) setStreamProvider(c.streamingProvider);
        const llmOn = Boolean(c.llmExtractor);
        setLlmExtractor(llmOn);
        sessionRef.current?.setLlmDeltaEnabled(llmOn);
      })
      .catch(() => setLlmMsg('Running on built-in language rules. No AI key set.'));

    fetch('/api/dictionary')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.entries) && d.entries.length > 0) {
          const local = getCustomDictionary();
          const byKey = new Map(local.map((e) => [`${e.heard.toLowerCase()}|${e.canonical.toLowerCase()}`, e]));
          for (const srv of d.entries as DictionaryEntry[]) {
            const key = `${srv.heard.toLowerCase()}|${srv.canonical.toLowerCase()}`;
            if (!byKey.has(key)) byKey.set(key, srv);
          }
          const merged = Array.from(byKey.values());
          setCustomDictionary(merged);
          setCustomDict(merged);
        }
      })
      .catch(() => {});
  }, []);

  // Stamp card render timestamp on committed transcript lines for 10-stage latency tracing
  useEffect(() => {
    const last = state.lines[state.lines.length - 1];
    if (last?.utteranceId) {
      sessionRef.current?.markCardRendered(last.utteranceId, Date.now());
    }
  }, [state.lines]);

  const urgency = useMemo(() => computeUrgency(state.fields), [state.fields]);
  const ask = useMemo(() => computeAskNext(state, uiLang), [state, uiLang]);
  const suggestions = useMemo(() => matchProtocols(state.fields, LIBRARY, state.rejectedProtocols), [state.fields, state.rejectedProtocols]);
  const multiVictim = useMemo(() => deriveMultiVictim(state.lines, state.fields), [state.lines, state.fields]);
  const lang = uiLang;
  const level = state.urgencyOverride ?? urgency.level;

  const lastCallerLang = useRef<TranscriptLine['lang'] | undefined>(undefined);

  const stopAll = () => {
    runId.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    browserMicActiveRef.current = false;
    rec.current?.stop();
    rec.current = null;
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    audio.current?.stop();
    audio.current = null;
    setLive(null);
    setRunning('none');
    setPhone(null);
  };

  const newCall = () => {
    stopAll();
    lastCallerLang.current = undefined;
    manualSpeechLangRef.current = false;
    browserUttSeqRef.current = 0;
    setBrowserSpeechLang(speechLangFor(uiLangRef.current));
    sessionRef.current?.reset(streamProvider);
    dispatch({ type: 'RESET' });
    rawSendHandoff({ type: 'RESET' });
    loggedHandoff.current = 0;
    setLocConfirm(null);
    setCallKey((k) => k + 1);
    setCallerAtScene(false);
    setLinkedTo(null);
    setNotSame([]);
    setPreferredUnit(null);
    setFeedback('');
  };

  /** Shows words as they are spoken and incrementally extracts stable caller clauses. */
  const caption = (l: DemoLine, seconds: number, run: number, lineIdx: number, speechStartedAtMs: number) => {
    const words = l.text.split(/\s+/);
    const step = (seconds * 1000) / Math.max(words.length, 1);
    words.forEach((_, k) => {
      const t = window.setTimeout(() => {
        if (runId.current !== run) return;
        const partial = words.slice(0, k + 1).join(' ');
        setLive({ speaker: l.speaker, text: partial, phase: 'speaking' });
        if (l.speaker === 'caller' && l.confidence >= 0.6) {
          sessionRef.current?.handleInterim({
            utteranceId: `demo-${run}-${lineIdx}`,
            speaker: l.speaker,
            text: partial,
            lang: l.lang,
            confidence: l.confidence,
            speechStartedAtMs,
          });
        }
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
    sessionRef.current?.reset('demo-stream');
    sessionRef.current?.setConnectionState('connected', 'demo-stream', 100);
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
      const lineStartMs = Date.now();
      const url = files?.[i] ? `/audio/${files[i]}` : null;
      const engine = url ? engineText(url, l) : null;

      setLive({ speaker: l.speaker, text: '', phase: 'speaking' });
      if (player && url) {
        try {
          await player.play(url, {
            phone: isCaller,
            noise: isCaller ? (l.noise ?? call.noise) : call.noise * 0.25,
            onStart: (sec) => caption(l, sec * 0.92, run, i, lineStartMs),
          });
        } catch {
          caption(l, 1.5, run, i, lineStartMs);
          await wait(1500);
        }
      } else {
        const sec = Math.max(1.2, l.text.split(/\s+/).length * 0.38);
        caption(l, sec, run, i, lineStartMs);
        // No recorded voices for this call: use the browser's own voice so the demo is not silent.
        if (speakAloud) await speakWithBrowser(l, sec);
        else await wait(sec * 1000);
      }
      if (runId.current !== run) return;

      const speechEndedAtMs = Date.now();
      let text = l.text;
      let lineLang = l.lang;
      let confidence = l.confidence;
      let engineName: string | undefined;
      if (engine) {
        setLive({ speaker: l.speaker, text: l.text, phase: 'transcribing' });
        try {
          const r = await engine;
          if (r.text) {
            text = r.text;
            lineLang = r.lang;
            confidence = Math.min(r.confidence, l.confidence);
            engineName = r.engine;
          }
        } catch {
          /* engine unavailable: keep the reference transcript */
        }
        if (runId.current !== run) return;
      }
      // Speech for this line is over: drop caption ticks still queued for it (they used to re-show old words).
      timers.current.forEach(clearTimeout);
      timers.current = [];
      setLive(null);
      if (isCaller && confidence >= 0.6) lastCallerLang.current = lineLang;
      await sessionRef.current?.handleFinal({
        utteranceId: `demo-${run}-${i}`,
        line: { ...l, t, text, lang: lineLang, confidence, engine: engineName, channel: l.speaker },
        speechStartedAtMs: lineStartMs,
        speechEndedAtMs,
      });
      await wait(isCaller ? 300 : 450);
      if (l.command && runId.current === run) {
        await wait(50);
        runHandoffCommandRef.current(l.command);
        setFeedback((f) => `[scripted] ${f}`);
      }
    }
    if (runId.current === run) {
      audio.current = null;
      setRunning('none');
    }
  };

  const startBrowserMic = (run: number, forcedLang?: SpeechLang) => {
    const targetLang = forcedLang ?? speechLangFor(uiLangRef.current);
    browserMicActiveRef.current = true;
    setBrowserSpeechLang(targetLang);
    let uttStartMs = Date.now();
    sessionRef.current?.setConnectionState('fallback', 'Browser speech', 100);
    let thisRec: Recogniser | null = null;

    const restartInLang = (nextLang: SpeechLang, note: string) => {
      const prev = rec.current;
      let timerId: number | null = null;
      rec.current = {
        stop: () => {
          if (timerId !== null) clearTimeout(timerId);
        },
      };
      prev?.stop();
      setFeedback(note);
      timerId = window.setTimeout(() => {
        if (runId.current === run) startBrowserMic(run, nextLang);
      }, 80);
    };

    thisRec = startRecogniser(targetLang, true, {
      onFinal: (text, confidence) => {
        if (runId.current !== run) return;
        setLive(null);
        const now = Date.now();
        const seq = browserUttSeqRef.current++;
        if (text) {
          const detectedLang = toLang('', text);
          if (confidence >= 0.6) lastCallerLang.current = detectedLang;
          void sessionRef.current?.handleFinal({
            utteranceId: `browser-${run}-${seq}`,
            line: {
              t: (now - callStart.current) / 1000,
              speaker: 'caller',
              text,
              lang: detectedLang,
              confidence,
              engine: 'Browser speech',
              channel: 'caller',
            },
            speechStartedAtMs: uttStartMs,
            speechEndedAtMs: now,
          });
          if (targetLang === 'en-IN' && !manualSpeechLangRef.current && looksLikeHindi(text)) {
            restartInLang('hi-IN', 'Hindi speech detected — switched mic transcription to Hindi.');
          }
        }
        uttStartMs = now;
      },
      onInterim: (text) => {
        if (runId.current !== run) return;
        setLive({ speaker: 'caller', text, phase: 'speaking' });
        sessionRef.current?.handleInterim({
          utteranceId: `browser-${run}-${browserUttSeqRef.current}`,
          speaker: 'caller',
          text,
          lang: toLang('', text),
          confidence: 0.78,
          speechStartedAtMs: uttStartMs,
        });
      },
      onError: (m) => setFeedback(m),
      onEnd: () => {
        if (rec.current === thisRec) {
          browserMicActiveRef.current = false;
          setRunning('none');
        }
      },
    });
    if (thisRec) {
      rec.current = thisRec;
      setRunning('mic');
    } else {
      browserMicActiveRef.current = false;
    }
  };

  /** Event handlers shared by the laptop mic and the phone-call desk. */
  const streamHandlers = (run: number, onFallback: () => void): StreamClientHandlers => ({
        onStateChange: (connState, provider) => {
          if (runId.current !== run) return;
          sessionRef.current?.setConnectionState(connState, provider ?? streamProvider, 100);
          if (connState === 'fallback') onFallback();
        },
        onSpeaking: (on) => {
          if (runId.current === run && on) setLive({ speaker: 'caller', text: '', phase: 'speaking' });
        },
        onPartial: (ev) => {
          if (runId.current !== run) return;
          setLive({ speaker: ev.speaker, text: ev.text, phase: 'speaking' });
          sessionRef.current?.handleInterim({ ...ev, sourceType: 'live_microphone' });
        },
        onFinal: (ev) => {
          if (runId.current !== run) return;
          setLive(null);
          if (ev.speaker === 'caller' && ev.confidence >= 0.6) lastCallerLang.current = ev.lang;
          void sessionRef.current?.handleFinal({
            utteranceId: ev.utteranceId,
            sourceType: 'live_microphone',
            t_micCaptureMs: ev.t_micCaptureMs,
            t_chunkCreatedMs: ev.t_chunkCreatedMs,
            t_wsSentMs: ev.t_wsSentMs,
            t_serverReceivedMs: ev.t_serverReceivedMs,
            t_asrSentMs: ev.t_asrSentMs,
            line: {
              t: (Date.now() - callStart.current) / 1000,
              speaker: ev.speaker,
              text: ev.text,
              lang: ev.lang,
              confidence: ev.confidence,
              engine: ev.engine,
              channel: ev.speaker,
            },
            speechStartedAtMs: ev.speechStartedAtMs,
            speechEndedAtMs: ev.speechEndedAtMs,
          });
        },
        onBackpressure: (dropped) => sessionRef.current?.recordDroppedFrames(dropped),
        onError: (m) => setFeedback(m),
  });

  const startPhoneCall = () => {
    newCall();
    callStart.current = Date.now();
    const run = runId.current;
    const code = String(Math.floor(1000 + Math.random() * 9000));
    sessionRef.current?.reset(streamProvider);
    const client: StreamCallClient = new StreamCallClient(
      {
        ...streamHandlers(run, () => setFeedback('Lost the connection to the server. Press Phone call again.')),
        onPeer: (st) => {
          if (runId.current !== run) return;
          if (st === 'connected') {
            setPhone((p) => (p ? { ...p, status: 'connected' } : p));
            callStart.current = Date.now();
            setFeedback('Caller phone connected. Talk to the caller.');
          } else {
            // Caller ended the call on the phone: end the active call on the laptop desk as well.
            stopAll();
            setFeedback('Caller ended the phone call.');
          }
        },
      },
      { role: 'desk', room: code },
    );
    client.listen();
    rec.current = client;
    setPhone({ code, status: 'waiting' });
    setRunning('mic');
  };

  const startMic = async () => {
    newCall();
    callStart.current = Date.now();
    const run = runId.current;

    if (liveEngine && typeof WebSocket !== 'undefined' && typeof AudioContext !== 'undefined') {
      sessionRef.current?.reset(streamProvider);
      const client: StreamCallClient = new StreamCallClient(
        streamHandlers(run, () => {
          if (!speechSupported()) return;
          client.stop();
          startBrowserMic(run);
        }),
      );
      const ok = await client.startMicrophone();
      if (ok) {
        rec.current = client;
        setRunning('mic');
        return;
      }
    }

    startBrowserMic(run);
  };

  /** Voice commands for the new desk features ("same incident", "alag haadsa", "landmark sahi"). Set below. */
  const deskCommandRef = useRef<(text: string) => boolean>(() => false);
  const runHandoffCommand = (text: string): boolean => {
    if (deskCommandRef.current(text)) return true;
    const intent = parseHandoffCommand(text);
    if (!intent) return false;
    const now = Date.now();
    const handoff = handoffRef.current;
    const picture = pictureRef.current;
    const latest = latestVersion(handoff);
    const inc = picture.incident;
    if (intent === 'caller_at_scene') {
      setCallerAtScene(true);
      setFeedback(picture.caller ? `Caller is at the scene: incident location = ${picture.caller.areas.join(' / ') || 'caller location'}.` : 'Noted: caller is at the scene.');
      return true;
    }
    if (intent === 'select_als' || intent === 'select_bls') {
      const tier: UnitTier = intent === 'select_als' ? 'ALS' : 'BLS';
      setPreferredUnit(tier);
      dispatch({ type: 'AUDIT', actor: 'dispatcher', text: `Selected ${tier} ambulance tier`, at: now });
      setFeedback(`${tier} ambulance selected for dispatch.`);
      return true;
    }
    if (intent === 'dispatch') {
      if (latest) return setFeedback(`Already sent (v${latest.version}). Corrections need approval.`), true;
      const areas = inc?.areas ?? [];
      if (!inc || areas.length !== 1 || inc.precision === 'ambiguous' || inc.unclear) {
        setFeedback('Incident location is not clear enough. Confirm it with the caller, then use the button on the map panel.');
        return true;
      }
      const g = geoFor(areas[0]);
      const curState = stateRef.current;
      const curUrgency = curState.urgencyOverride ?? computeUrgency(curState.fields).level;
      const curMulti = deriveMultiVictim(curState.lines, curState.fields);
      const explicitTier = parseUnitPreference(text);
      if (explicitTier) setPreferredUnit(explicitTier);
      const areaPlan = buildDispatchPlan(areas[0], g ? { lat: g.lat, lng: g.lng } : null, curState.fields, curUrgency);
      const tier: UnitTier = explicitTier ?? preferredUnitRef.current ?? areaPlan.recommendedTier;
      const unit = tier === 'ALS' ? areaPlan.alsUnit : areaPlan.blsUnit;
      sendHandoff({
        type: 'DISPATCH',
        at: now,
        pin: {
          areas,
          landmark: inc.landmark,
          lat: g?.lat ?? null,
          lng: g?.lng ?? null,
          sourceLineId: inc.lineId,
          sourceSnippet: inc.snippet,
          unitType: tier,
          unitCode: unit.code,
          baseName: unit.baseName,
          etaMin: unit.etaMin,
          hospitalName: areaPlan.hospital.name,
          hospitalKm: areaPlan.hospital.distanceKm,
          hospitalEtaMin: areaPlan.hospital.etaMin,
          patientCount: curMulti.total,
          victimBreakdown: curMulti.tagLine,
          hospitalPreAlert: curMulti.hospitalPrepLine,
          backupUnitAdvised: curMulti.backupUnitAdvised,
        },
      });
      setFeedback(
        `Sent v1 to ${tier} (${unit.code}, ~${unit.etaMin} min) & pre-alerted ${areaPlan.hospital.name}: ${areas[0]}${inc.landmark ? ' · ' + inc.landmark : ''}.`,
      );
      return true;
    }
    if (intent === 'approve') {
      const areas = handoff.proposal?.areas ?? [];
      if (!handoff.proposal) return setFeedback('No correction is waiting.'), true;
      if (areas.length !== 1) return setFeedback('The correction names more than one area. Tap the right one.'), true;
      const g = geoFor(areas[0]);
      sendHandoff({ type: 'APPROVE', at: now, areas, lat: g?.lat ?? null, lng: g?.lng ?? null });
      setFeedback(`Correction approved and sent as v${(latest?.version ?? 0) + 1}.`);
      return true;
    }
    if (intent === 'reject') return sendHandoff({ type: 'REJECT', at: now }), setFeedback('Kept the current location.'), true;
    if (intent === 'crew_offline') return sendHandoff({ type: 'CREW_OFFLINE', at: now }), setFeedback('Crew device offline (simulated).'), true;
    if (intent === 'crew_online') return sendHandoff({ type: 'CREW_ONLINE', at: now }), setFeedback('Crew device back online (simulated).'), true;
    if (intent === 'crew_ack') {
      if (handoff.crewHasVersion === null) return setFeedback('Crew has no job yet.'), true;
      sendHandoff({ type: 'CREW_ACK', version: handoff.crewHasVersion, at: now });
      setFeedback(`Crew acknowledged v${handoff.crewHasVersion}.`);
      return true;
    }
    return false;
  };

  const runHandoffCommandRef = useRef(runHandoffCommand);
  runHandoffCommandRef.current = runHandoffCommand;

  const runCommand = (text: string) => {
    if (runHandoffCommand(text)) return;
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

  const listenCommand = async () => {
    setCmdListening(true);
    // Prefer the server speech engine (works in Brave/Arc/Firefox, no browser network STT needed).
    if (stt && typeof MediaRecorder !== 'undefined') {
      let done = false;
      let rec: { stop: () => void } | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        rec?.stop();
        setCmdListening(false);
      };
      rec = await startUtteranceRecorder({
        onSpeaking: () => undefined,
        onUtterance: async (blob) => {
          finish();
          try {
            const r = await transcribeAudio(blob, lastCallerLang.current);
            if (r.text) {
              setCmd(r.text);
              runCommand(r.text);
            } else setFeedback("Didn't hear a command.");
          } catch (e) {
            setFeedback(e instanceof Error ? e.message : 'Speech engine unavailable.');
          }
        },
        onError: (m) => {
          setFeedback(m);
          finish();
        },
      });
      if (!rec) return setCmdListening(false);
      window.setTimeout(finish, 8000);
      return;
    }
    const r = startRecogniser(speechLangFor(uiLangRef.current), false, {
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
  const lastCardMs = telemetry.speechEndToCardMs.length
    ? telemetry.speechEndToCardMs[telemetry.speechEndToCardMs.length - 1]
    : null;

  const dispatched = Boolean(latestVersion(handoff));
  // Patient care comes first as soon as a first-aid card fits or is being read.
  const escalation = detectEscalation(state, LIBRARY, lang);
  const careFirst = Boolean(state.activeProtocol || escalation);

  // ---- same incident across calls + landmark memory ----
  const callerText = state.lines
    .filter((l) => l.speaker === 'caller' && !l.interim)
    .slice(-4)
    .map((l) => l.text)
    .join(' . ');
  const place = picture.incident ?? picture.unassigned ?? picture.caller;
  const facts = {
    id: callId,
    incident: state.fields.incident.value,
    areas: place?.areas ?? [],
    landmark: place?.landmark ?? null,
    callerText,
    at: now,
  };
  const sameIncident =
    !linkedTo && state.lines.length ? matchIncident(incidents.filter((r) => !notSame.includes(r.id)), facts) : null;
  const recall = state.lines.length && landmarks.length ? recallLandmark(landmarks, callerText) : null;
  const recordKey = JSON.stringify([facts.incident, facts.areas, facts.landmark, state.fields.patients.value, dispatched, linkedTo, callId]);
  useEffect(() => {
    if (!state.lines.length || linkedTo) return; // a linked call is part of the other incident
    if (!facts.incident && !facts.areas.length) return;
    const existing = loadIncidents().find((r) => r.id === callId);
    saveIncident({
      id: callId,
      desk: deskId,
      startedAt: state.startedAt,
      updatedAt: Date.now(),
      incident: facts.incident,
      areas: facts.areas,
      landmark: facts.landmark,
      patients: state.fields.patients.value,
      dispatched,
      linkedCalls: existing?.linkedCalls ?? [],
    });
    setIncidents(loadIncidents());
  }, [recordKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const linkSame = () => {
    if (!sameIncident) return;
    const id = sameIncident.record.id;
    linkCall(id, callId);
    setLinkedTo(id);
    setIncidents(loadIncidents());
    dispatch({ type: 'AUDIT', actor: 'dispatcher', text: `Linked this call to incident #${id} (same incident: ${sameIncident.reasons.join(', ')})`, at: Date.now() });
    setFeedback(`Linked to #${id}. Ask how many are hurt before sending another ambulance.`);
  };
  const notSameIncident = () => {
    if (!sameIncident) return;
    setNotSame((s) => [...s, sameIncident.record.id]);
    dispatch({ type: 'AUDIT', actor: 'dispatcher', text: `Not the same incident as #${sameIncident.record.id}`, at: Date.now() });
  };
  const useRecall = () => {
    if (!recall) return;
    const value = `${recall.entry.area} · ${recall.entry.label}`;
    dispatch({ type: 'CONFIRM_FIELD', field: 'location', value });
    setFeedback(`Location confirmed with the caller: ${value}.`);
  };
  deskCommandRef.current = (text: string) => {
    const t = text.toLowerCase();
    if (/same\s*incident|wahi\s*(haadsa|hadsa|accident|incident)|link\s*(karo|it|incident)/.test(t)) {
      if (sameIncident) linkSame();
      else setFeedback(linkedTo ? `Already linked to #${linkedTo}.` : 'No matching incident on any desk right now.');
      return true;
    }
    if (/different\s*incident|alag\s*(haadsa|hadsa|accident|incident)|not\s*same/.test(t)) {
      if (sameIncident) notSameIncident();
      return true;
    }
    if (/landmark\s*(sahi|confirm|yes)|known\s*landmark/.test(t)) {
      if (recall) useRecall();
      else setFeedback('No remembered landmark in what the caller said.');
      return true;
    }
    return false;
  };
  const handleApproveSuggestion = (s: EditFeedbackSuggestion) => {
    const saved = addCustomDictionaryEntry({
      heard: s.heard,
      canonical: s.canonical,
      category: s.category,
      source: 'dispatcher_edit',
    });
    if (!saved) {
      dispatch({ type: 'DISMISS_SUGGESTION', id: s.id });
      setFeedback('Skipped: not eligible for the district dictionary.');
      return;
    }
    setCustomDict(getCustomDictionary());
    dispatch({ type: 'APPROVE_SUGGESTION', id: s.id });
    setFeedback(`Saved "${s.heard} → ${s.canonical}" to district dictionary.`);
    fetch('/api/dictionary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: saved.id,
        heard: saved.heard,
        canonical: saved.canonical,
        category: saved.category,
        source: saved.source,
      }),
    }).catch(() => {});
  };

  const handleDismissSuggestion = (id: string) => {
    dispatch({ type: 'DISMISS_SUGGESTION', id });
  };

  const handleManualAddDictionary = (input: {
    heard: string;
    canonical: string;
    category: DictionaryCategory;
  }): string | null => {
    if (!isSafeDictionaryEntry(input.heard, input.canonical)) {
      return 'Enter a valid local place/term pair (at least 3 chars, different spelling, not a phone number or clinical claim).';
    }
    const saved = addCustomDictionaryEntry({
      heard: input.heard,
      canonical: input.canonical,
      category: input.category,
      source: 'manual',
    });
    if (!saved) {
      return 'Could not add dictionary entry (duplicate or unsafe term).';
    }
    setCustomDict(getCustomDictionary());
    setFeedback(`Added "${saved.heard} → ${saved.canonical}" to district dictionary.`);
    fetch('/api/dictionary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: saved.id,
        heard: saved.heard,
        canonical: saved.canonical,
        category: saved.category,
        source: saved.source,
      }),
    }).catch(() => {});
    return null;
  };

  const handleRemoveDictionary = (id: string) => {
    removeCustomDictionaryEntry(id);
    setCustomDict(getCustomDictionary());
    fetch(`/api/dictionary/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  };

  const activeCard = state.activeProtocol ? LIBRARY.find((c) => c.id === state.activeProtocol!.id) ?? null : null;
  const protocolPanel = (
    <ProtocolPanel state={state} suggestions={suggestions} library={LIBRARY} lang={lang} urgency={level} dispatch={dispatch} escalation={escalation} />
  );
  const handoffPanel = (
    <HandoffPanel
      key={callKey}
      picture={picture}
      handoff={handoff}
      send={sendHandoff}
      onFeedback={setFeedback}
      onCallerAtScene={() => setCallerAtScene(true)}
      fields={state.fields}
      urgency={level}
      preferredUnit={preferredUnit}
      multiVictim={multiVictim}
      onSelectUnit={(tier) => {
        setPreferredUnit(tier);
        dispatch({ type: 'AUDIT', actor: 'dispatcher', text: `Selected ${tier} ambulance tier`, at: Date.now() });
        setFeedback(`${tier} ambulance selected.`);
      }}
      compact={dispatched}
    />
  );

  return (
    <div className="app">
      <div className="demo-banner">DEMO — Not connected to real emergency services. Protocol content is reference only.</div>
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
          {linkedTo && <span className="linked-pill">Linked to #{linkedTo}</span>}
          <details className="demo-menu" open={demoOpen} onToggle={(e) => setDemoOpen((e.target as HTMLDetailsElement).open)}>
            <summary>Demo calls</summary>
            <div className="menu">
              {DEMO_CALLS.map((c) => {
                const recorded = Boolean(manifest?.calls[c.id]?.length === c.lines.length);
                return (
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
                    <small className="voice-tag">{recorded ? 'Recorded voices' : 'Browser voice (no recording yet)'}</small>
                  </span>
                </button>
                );
              })}
              <button
                className="menu-item"
                onClick={() => {
                  clearBoard();
                  setIncidents([]);
                  setLandmarks([]);
                  setDemoOpen(false);
                  setFeedback('Desk memory cleared: recent incidents and learned landmarks.');
                }}
              >
                <Icon name="ui-x" size={16} />
                <span>
                  <b>Clear desk memory</b>
                  <small>Forget recent incidents and learned landmarks ({landmarks.length} saved).</small>
                </span>
              </button>
              <label className="menu-check">
                <input type="checkbox" checked={speakAloud} onChange={(e) => setSpeakAloud(e.target.checked)} /> Play call audio
                {!manifest && <small>Recorded voices not generated yet. Calls play silently.</small>}
              </label>
            </div>
          </details>
          <select
            className="lang-select"
            aria-label="Display language"
            title="Choose the language for questions, first-aid instructions, and browser mic"
            value={uiLang}
            onChange={(e) => {
              const nextLang = e.target.value as 'en' | 'hi' | 'gu';
              setUiLang(nextLang);
              const nextLocale = speechLangFor(nextLang);
              setBrowserSpeechLang(nextLocale);
              if (running === 'mic' && browserMicActiveRef.current) {
                manualSpeechLangRef.current = true;
                const activeRun = runId.current;
                const prev = rec.current;
                let timerId: number | null = null;
                rec.current = {
                  stop: () => {
                    if (timerId !== null) clearTimeout(timerId);
                  },
                };
                prev?.stop();
                setFeedback(`Switched mic language to ${nextLang === 'hi' ? 'Hindi' : nextLang === 'gu' ? 'Gujarati' : 'English'}.`);
                timerId = window.setTimeout(() => {
                  if (runId.current === activeRun) startBrowserMic(activeRun, nextLocale);
                }, 80);
              }
            }}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="gu">ગુજરાતી (Gujarati)</option>
          </select>
          <details className="tools-menu">
            <summary>Tools{customDict.length ? ` (${customDict.length})` : ''}</summary>
            <div className="tools-pop">
              <div className="tools-row">
                <span
                  className={`stream-pill ${telemetry.connectionState}`}
                  title={`Speech stream: ${telemetry.connectionState}, ${telemetry.chunkMs} ms audio chunks${lastCardMs !== null ? `, last fact on the tag ${lastCardMs} ms after speech ended` : ''}${llmExtractor ? ', hybrid LLM on' : ''}`}
                >
                  <i aria-hidden />
                  {telemetry.connectionState === 'idle' ? 'Ready' : telemetry.connectionState === 'connected' ? 'Live' : telemetry.connectionState}
                  {lastCardMs !== null ? ` · tag in ${lastCardMs} ms` : ''}
                </span>
                <span
                  className="lang-auto"
                  title={
                    liveEngine
                      ? `Language is detected automatically by ${liveEngine}`
                      : 'No server speech key set: browser mic starts in Indian English and auto-switches to Hindi when Hindi speech is heard (or follow the language selector).'
                  }
                >
                  {liveEngine
                    ? 'Auto: EN · HI · GU'
                    : browserSpeechLang === 'hi-IN'
                      ? 'Mic: Hindi'
                      : browserSpeechLang === 'gu-IN'
                        ? 'Mic: Gujarati'
                        : 'Mic: EN (auto → HI)'}
                </span>
              </div>
              {state.zeroEdit.totalConfirmed > 0 && (
                <span
                  className="zero-edit-pill"
                  title={`${state.zeroEdit.zeroEditConfirmed} confirmed without edits / ${state.zeroEdit.totalConfirmed} total confirmed (mean divergence ${state.zeroEdit.meanDivergence !== null ? state.zeroEdit.meanDivergence.toFixed(2) : '0.00'})`}
                >
                  Zero-Edit: {state.zeroEdit.zeroEditRatePct ?? 0}%
                </span>
              )}
              <button
                type="button"
                className="dict-btn"
                onClick={() => setDictOpen(true)}
                title="Manage district dictionary and view session Zero-Edit Rate"
              >
                District Dictionary ({customDict.length})
              </button>
            </div>
          </details>
          {onCall ? (
            <button className="danger big" onClick={stopAll}>
              <Icon name="ui-player-stop" size={18} /> End call
            </button>
          ) : (
            <button className="primary big" onClick={startMic} disabled={!speechSupported() && !liveEngine} title={liveEngine ? `Live call, streamed to ${liveEngine}` : speechSupported() ? 'Live call, streamed via browser speech' : 'Needs Chrome or Edge'}>
              <Icon name="ui-microphone" size={18} /> Take live call
            </button>
          )}
          {!onCall && (
            <button className="big" onClick={startPhoneCall} disabled={!liveEngine} title={liveEngine ? 'The caller speaks into their own phone (scan a QR code)' : 'Needs a speech engine key on the server'}>
              <Icon name="ui-device-mobile" size={18} /> Phone call
            </button>
          )}
          {!onCall && state.lines.length > 0 && (
            <button className="icon-btn" onClick={newCall} aria-label="Clear for a new call" title="Clear for a new call">
              <Icon name="ui-phone-plus" size={18} />
            </button>
          )}
        </div>
      </header>

      {phone && <PhonePanel code={phone.code} baseUrl={phoneBaseUrl} phone={phone.status} onStop={stopAll} />}

      <NextAction
        state={state}
        lang={lang}
        level={level}
        escalation={escalation}
        suggestion={suggestions[0] ?? null}
        active={activeCard}
        ask={ask}
        picture={picture}
        dispatched={dispatched}
        sameIncident={sameIncident}
        recall={recall}
        dispatch={dispatch}
        onLink={linkSame}
        onNotSame={notSameIncident}
        onUseRecall={useRecall}
        onDispatch={() => runHandoffCommand('dispatch')}
      />

      <main className="desk">
        <Transcript lines={state.lines} live={live} onPlayDemo={() => playDemo()} demoTitle={DEMO_CALLS.find((c) => c.id === demoId)!.title} />
        <div className="tag-col">
        <ReadBack state={state} lang={lang} dispatch={dispatch} recall={recall} onUseRecall={useRecall} />
        <DispatchCard
          fields={state.fields}
          urgency={level}
          tagNo={tagNo}
          dispatch={dispatch}
          patientDetails={state.patientDetails}
          symptoms={state.symptoms}
          landmark={state.landmark}
          corrections={state.corrections}
          missingFields={state.missingFields}
          pendingSuggestions={state.pendingSuggestions}
          onApproveSuggestion={handleApproveSuggestion}
          onDismissSuggestion={handleDismissSuggestion}
          multiVictim={multiVictim}
        />
        </div>
        <aside className="guide">
          {/* After dispatch the location is a one-line strip on top; before dispatch the map sits under first aid. */}
          {dispatched && handoffPanel}
          {careFirst && protocolPanel}
          {!dispatched && handoffPanel}
          <RecentIncidents incidents={incidents} currentId={callId} linkedTo={linkedTo} now={now} />
          <UrgencyBanner auto={urgency} override={state.urgencyOverride} dispatch={dispatch} />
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
          <button type="button" className={`talk ${cmdListening ? 'on' : ''}`} onClick={listenCommand} disabled={cmdListening || (!speechSupported() && !stt)} aria-label="Speak a command">
            <Icon name="ui-microphone" size={18} />
          </button>
          <label className="cmd-field">
            <input
              ref={cmdInput}
              value={cmd}
              aria-label="Voice or text command"
              onChange={(e) => setCmd(e.target.value)}
              placeholder="Speak or type a command (press / to focus)"
            />
          </label>
          <button type="submit">Run</button>
          <output className="said">{feedback}</output>
        </form>
        <div className="dock-meta">
          <details className="chips-drawer">
            <summary>Voice commands</summary>
            <div className="chips" aria-label="Example commands">
              {QUICK.map((q) => (
                <button key={q} type="button" onClick={() => runCommand(q)}>
                  {q}
                </button>
              ))}
            </div>
          </details>
          <details className="audit">
            <summary>Record of this call ({state.audit.length} entries)</summary>
            {llmMsg && <p className="fine">{llmMsg}</p>}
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
        </div>
      </footer>
      <DictionaryDrawer
        open={dictOpen}
        onClose={() => setDictOpen(false)}
        entries={customDict}
        zeroEdit={state.zeroEdit}
        onAdd={handleManualAddDictionary}
        onRemove={handleRemoveDictionary}
      />
    </div>
  );
}
