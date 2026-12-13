import { useEffect, useRef, useState } from 'react';
import { StreamCallClient } from '../voice/streamClient';

/**
 * The caller's side, opened on a phone: /caller?room=1234 (from the QR code on the dispatcher's screen).
 * The phone mic is close to the mouth, so only the caller's voice is sent, and only while the call is on.
 */
export function CallerPage() {
  const params = new URLSearchParams(window.location.search);
  const [room, setRoom] = useState(params.get('room') || '');
  const [state, setState] = useState<'idle' | 'connecting' | 'live' | 'ended' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const [heard, setHeard] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [secs, setSecs] = useState(0);
  const [farField, setFarField] = useState(true);
  const client = useRef<StreamCallClient | null>(null);
  const started = useRef(0);
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  // Keep the screen on during the call: a phone that locks its screen stops sending the mic.
  const holdScreen = () => {
    try {
      const p = navigator.wakeLock?.request('screen');
      p?.then((s) => {
        if (client.current) wakeLock.current = s;
        else s.release().catch(() => undefined); // call already ended
      }).catch(() => undefined);
    } catch {
      /* not supported */
    }
  };
  const releaseScreen = () => {
    wakeLock.current?.release().catch(() => undefined);
    wakeLock.current = null;
  };
  // The browser drops the wake lock when the tab is hidden; take it again when the caller comes back.
  useEffect(() => {
    if (state !== 'live') return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && client.current && (!wakeLock.current || wakeLock.current.released)) holdScreen();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [state]);

  useEffect(() => {
    if (state !== 'live') return;
    const id = window.setInterval(() => setSecs(Math.floor((Date.now() - started.current) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(
    () => () => {
      client.current?.stop();
      releaseScreen();
    },
    [],
  );

  const call = async () => {
    if (!/^\d{4,6}$/.test(room)) {
      setMsg('Enter the 4-digit code shown on the dispatcher screen.');
      return;
    }
    setMsg('');
    setHeard('');
    setState('connecting');
    const c = new StreamCallClient(
      {
        onStateChange: (s) => {
          if (s === 'connected') {
            started.current = Date.now();
            setState('live');
          }
          if (s === 'fallback') {
            setState('error');
            setMsg('Could not reach the dispatcher. Check the code (a code works for one phone at a time) and the internet, then call again.');
            c.stop();
            if (client.current === c) client.current = null;
            releaseScreen();
          }
        },
        onSpeaking: (on) => setSpeaking(on),
        onPartial: (ev) => setHeard(ev.text),
        onFinal: (ev) => setHeard(ev.text),
        onError: (m) => setMsg(m),
        onCallEnded: () => {
          // The dispatcher hung up: show it at once, no reconnect.
          client.current = null;
          releaseScreen();
          setSpeaking(false);
          setMsg('');
          setState('ended');
        },
      },
      { role: 'caller', room, farField },
    );
    client.current = c;
    holdScreen();
    // No await before this call: it unlocks the AudioContext inside this tap (needed on mobile).
    const ok = await c.startMicrophone();
    if (!ok && client.current === c) {
      client.current = null;
      releaseScreen();
      setState('error');
      setMsg('Microphone blocked. Allow the microphone for this page and call again.');
    }
  };

  const end = () => {
    client.current?.stop();
    client.current = null;
    releaseScreen();
    setState('ended');
    setSpeaking(false);
  };

  const toggleFarField = () => {
    setFarField((prev) => {
      const next = !prev;
      client.current?.setFarField(next);
      return next;
    });
  };

  const mm = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  return (
    <main className="caller-page">
      <div className="demo-banner">DEMO — not a real emergency line.</div>
      <h1>
        <span className="caller-badge">108</span> Saathi caller
      </h1>
      <button type="button" className={`caller-mic-toggle ${farField ? 'on' : ''}`} onClick={toggleFarField}>
        {farField ? 'Speaker-range mic: ON (table / arm’s length)' : 'Close-talk mic: ON (near mouth)'}
      </button>
      {state === 'live' || state === 'connecting' ? (
        <>
          <p className="caller-status">{state === 'connecting' ? 'Connecting to the dispatcher…' : `On call · ${mm}`}</p>
          <div className={`caller-orb ${speaking ? 'on' : ''}`} aria-hidden />
          <p className="caller-hint">
            {farField
              ? 'Speaker-range mic is ON — speak naturally with the phone on a desk or in your hand (Hindi, Gujarati, or English).'
              : 'Hold the phone close and speak normally, in Hindi, Gujarati, or English.'}
          </p>
          {heard && <p className="caller-heard">“{heard}”</p>}
          <button className="caller-end" onClick={end}>
            End call
          </button>
        </>
      ) : (
        <>
          <label className="caller-code">
            Code from the dispatcher screen
            <input inputMode="numeric" pattern="[0-9]*" maxLength={6} value={room} onChange={(e) => setRoom(e.target.value.replace(/\D/g, ''))} placeholder="1234" />
          </label>
          <button className="caller-call" onClick={call}>
            Call 108
          </button>
          {state === 'ended' && <p className="caller-status">Call ended.</p>}
        </>
      )}
      {msg && <p className="caller-msg">{msg}</p>}
    </main>
  );
}
