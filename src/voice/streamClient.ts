import type { Lang, Speaker } from '../engine/types';
import { toLang } from './transcribe';
import { VoiceActivityDetector, downsampleTo16k, int16ToBase64, pcmFloatToInt16 } from './vad';

export interface StreamClientHandlers {
  onStateChange: (state: 'connecting' | 'connected' | 'reconnecting' | 'fallback' | 'error', provider?: string) => void;
  onSpeaking: (speaking: boolean) => void;
  onPartial: (ev: {
    utteranceId: string;
    speaker: Speaker;
    text: string;
    lang: Lang;
    confidence: number;
    speechStartedAtMs: number;
    t_micCaptureMs?: number | null;
    t_chunkCreatedMs?: number | null;
    t_wsSentMs?: number | null;
    t_serverReceivedMs?: number | null;
    t_asrSentMs?: number | null;
  }) => void;
  onFinal: (ev: {
    utteranceId: string;
    speaker: Speaker;
    text: string;
    lang: Lang;
    confidence: number;
    engine: string;
    speechStartedAtMs: number;
    speechEndedAtMs: number;
    t_micCaptureMs?: number | null;
    t_chunkCreatedMs?: number | null;
    t_wsSentMs?: number | null;
    t_serverReceivedMs?: number | null;
    t_asrSentMs?: number | null;
  }) => void;
  onBackpressure?: (dropped: number) => void;
  onError: (message: string) => void;
  /** Desk mode: the caller's phone joined or left this desk's code. */
  onPeer?: (state: 'connected' | 'disconnected') => void;
  /** Phone mode: the dispatcher ended the call. The client has already stopped and will not reconnect. */
  onCallEnded?: () => void;
}

export interface StreamClientOptions {
  wsUrl?: string;
  chunkMs?: number;
  provider?: string;
  channel?: Speaker;
  maxReconnectFrames?: number;
  /** Phone call mode: the dispatcher desk and the caller's phone join the same room code. */
  role?: 'desk' | 'caller';
  room?: string;
  /** Speaker / far-field phone mic boost (+9 dB pre-amp + limiter + relaxed close-talk attenuation). */
  farField?: boolean;
}

interface BufferedFrame {
  utteranceId: string;
  pcm: Int16Array;
  commit: boolean;
  micCaptureMs: number;
  chunkCreatedMs: number;
}

/**
 * Continuous PCM16 audio streaming client over a persistent WebSocket (/ws/stream).
 * Audited & upgraded (AUD-04 fix):
 *   - Routes ScriptProcessor through GainNode(0) + zeros output buffer to prevent speaker feedback.
 *   - Maintains bounded reconnect frame buffer (default 30 frames / 3s) during transient WS drops.
 *   - Propagates per-utterance mic/chunk/ws timestamps for end-to-end latency tracing.
 */
export class StreamCallClient {
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private boostGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private muteGain: GainNode | null = null;
  private vad: VoiceActivityDetector;
  private farField: boolean;
  private stopped = false;
  private hasConnectedOnce = false;
  private seq = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly sessionId = Math.random().toString(36).slice(2, 8);
  private utteranceCounter = 0;
  private currentUtteranceId = `${this.sessionId}-utt-0`;
  private speechStartedAtMs = Date.now();
  private speechEndedAtMs = Date.now();
  private utteranceTimestamps = new Map<string, { micCaptureMs: number; chunkCreatedMs: number; wsSentMs: number | null }>();
  private reconnectQueue: BufferedFrame[] = [];
  private provider = 'local-stream-sim';
  private readonly chunkMs: number;
  private readonly channel: Speaker;
  private readonly wsUrl: string;
  private readonly maxReconnectFrames: number;
  private readonly role: 'desk' | 'caller' | null;

  constructor(private handlers: StreamClientHandlers, opts: StreamClientOptions = {}) {
    this.chunkMs = opts.chunkMs ?? 100;
    this.channel = opts.channel ?? 'caller';
    this.maxReconnectFrames = opts.maxReconnectFrames ?? 30;
    this.role = opts.role && opts.room ? opts.role : null;
    this.farField = Boolean(opts.farField);
    const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
    const q = new URLSearchParams();
    if (opts.provider) q.set('provider', opts.provider);
    if (opts.role && opts.room) {
      q.set('role', opts.role);
      q.set('room', opts.room);
    }
    const qs = q.toString();
    this.wsUrl = opts.wsUrl ?? `${proto}//${host}/ws/stream${qs ? `?${qs}` : ''}`;
    // 700 ms: people pause mid-sentence ("Hello… am I audible?"). A 350 ms hangover cut every pause into a separate
    // 0.3–0.8 s fragment, and each fragment was transcribed alone, without context ("My name Oliver").
    this.vad = new VoiceActivityDetector({
      sampleRate: 16000,
      frameMs: this.chunkMs,
      hangoverMs: 700,
      baseThreshold: this.farField ? 0.0024 : 0.004,
      minSpeechRatio: this.farField ? 1.8 : 2.2,
    });
  }

  /** Toggle speaker-range / far-field microphone sensitivity and pre-amp boost live during a call. */
  setFarField(enabled: boolean) {
    this.farField = enabled;
    if (this.boostGain) {
      this.boostGain.gain.value = enabled ? 2.8 : 1.0;
    }
    this.vad.setSensitivity({
      baseThreshold: enabled ? 0.0024 : 0.004,
      minSpeechRatio: enabled ? 1.8 : 2.2,
    });
    this.stream?.getAudioTracks().forEach((track) => {
      track
        .applyConstraints?.({
          echoCancellation: !enabled,
          noiseSuppression: !enabled,
          autoGainControl: true,
        })
        ?.catch(() => undefined);
    });
  }

  isFarField(): boolean {
    return this.farField;
  }

  async startMicrophone(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.handlers.onError('Microphone capture is not supported in this environment.');
      return false;
    }
    // Create and unlock the AudioContext NOW, synchronously inside the user's tap. Mobile Safari/Chrome only allow
    // audio to start during the gesture; after `await getUserMedia` the gesture is gone and the context stays
    // suspended (silent call). Call startMicrophone() directly from the click handler, before any other await.
    try {
      this.ctx = new AudioContext();
      void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
    try {
      const constraints: MediaTrackConstraints = this.farField
        ? { echoCancellation: false, noiseSuppression: false, autoGainControl: true }
        : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      } catch (err) {
        const errName = (err as { name?: string })?.name;
        if (errName === 'OverconstrainedError' || errName === 'TypeError') {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw err;
        }
      }
    } catch {
      this.ctx?.close().catch(() => undefined);
      this.ctx = null;
      this.handlers.onError('Microphone blocked. Allow microphone access in the browser to take a live call.');
      return false;
    }
    if (this.stopped) {
      this.stream.getTracks().forEach((t) => t.stop()); // user hung up while the permission prompt was open
      this.ctx?.close().catch(() => undefined);
      return false;
    }

    this.connectSocket();

    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => undefined);
    }
    const src = this.ctx.createMediaStreamSource(this.stream);
    const bufSize = 2048;
    this.processor = this.ctx.createScriptProcessor(bufSize, 1, 1);
    // Speaker / far-field boost (+9 dB gain + brickwall compressor/limiter so distant voices are clear without clipping)
    this.boostGain = this.ctx.createGain();
    this.boostGain.gain.value = this.farField ? 2.8 : 1.0;
    if (typeof this.ctx.createDynamicsCompressor === 'function') {
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 8;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.15;
    } else {
      this.compressor = null;
    }
    // AUD-04 fix: mute output path with GainNode(0) so live mic never feeds back to speakers
    this.muteGain = this.ctx.createGain();
    this.muteGain.gain.value = 0;

    const targetSamplesPerChunk = Math.round((16000 * this.chunkMs) / 1000);
    let accumulator: number[] = [];

    this.processor.onaudioprocess = (ev) => {
      if (this.stopped) return;
      const micCaptureMs = Date.now();
      const input = ev.inputBuffer.getChannelData(0);
      const output = ev.outputBuffer.getChannelData(0);
      output.fill(0);

      const down = downsampleTo16k(input, this.ctx?.sampleRate ?? 48000);
      for (let i = 0; i < down.length; i++) accumulator.push(down[i]);

      while (accumulator.length >= targetSamplesPerChunk) {
        const slice = new Float32Array(accumulator.slice(0, targetSamplesPerChunk));
        accumulator = accumulator.slice(targetSamplesPerChunk);
        const pcm = pcmFloatToInt16(slice);
        const chunkCreatedMs = Date.now();
        const vadRes = this.vad.processFrame(pcm);

        if (vadRes.speechStarted) {
          // The utterance id changes after each commit (below), so the frames streamed between two
          // commits, including the quiet lead-in, all belong to the sentence that follows.
          this.speechStartedAtMs = micCaptureMs;
          this.utteranceTimestamps.set(this.currentUtteranceId, { micCaptureMs, chunkCreatedMs, wsSentMs: null });
          this.handlers.onSpeaking(true);
        }

        // Stream EVERY frame, not only frames our VAD thinks are speech. In a bus or a control room our VAD
        // misses quiet or noisy words; the speech engine hears them if it gets the audio. The VAD now only
        // decides when a sentence has ended (commit) and drives the "speaking" indicator.
        this.sendOrBufferFrame({
          utteranceId: this.currentUtteranceId,
          pcm,
          commit: vadRes.speechEnded,
          micCaptureMs,
          chunkCreatedMs,
        });

        if (vadRes.speechEnded) {
          this.speechEndedAtMs = Date.now();
          this.handlers.onSpeaking(false);
          this.utteranceCounter += 1;
          this.currentUtteranceId = `${this.sessionId}-utt-${this.utteranceCounter}`;
        }
      }
    };

    if (this.compressor) {
      src.connect(this.boostGain);
      this.boostGain.connect(this.compressor);
      this.compressor.connect(this.processor);
    } else {
      src.connect(this.boostGain);
      this.boostGain.connect(this.processor);
    }
    this.processor.connect(this.muteGain);
    this.muteGain.connect(this.ctx.destination);
    return true;
  }

  connectSocket() {
    if (this.stopped || typeof WebSocket === 'undefined') return;
    // Close any previous stale socket to prevent duplicate event streams
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }

    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    this.handlers.onStateChange('connecting', this.provider);
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;
    const connectTimeoutMs = this.hasConnectedOnce ? 6000 : 5000; // phones on mobile data / tunnels connect slower
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      }
    }, connectTimeoutMs);

    ws.onopen = () => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.hasConnectedOnce = true;
      this.reconnectAttempts = 0;
      this.handlers.onStateChange('connected', this.provider);
      this.sendControl({ type: 'warmup', channel: this.channel });
      // Flush frames captured while reconnecting
      while (this.reconnectQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const next = this.reconnectQueue.shift()!;
        this.transmitFrame(next);
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        const uid = msg.utteranceId || this.currentUtteranceId;
        const tsMeta = this.utteranceTimestamps.get(uid);
        if (msg.type === 'session_ready') {
          this.provider = msg.provider || this.provider;
          this.handlers.onStateChange('connected', this.provider);
        } else if (msg.type === 'partial' && msg.text) {
          const speaker: Speaker = msg.channel === 'dispatcher' ? 'dispatcher' : 'caller';
          this.handlers.onPartial({
            utteranceId: uid,
            speaker,
            text: msg.text,
            lang: toLang(msg.language || '', msg.text),
            confidence: typeof msg.confidence === 'number' ? msg.confidence : 0.85,
            speechStartedAtMs: this.speechStartedAtMs,
            t_micCaptureMs: tsMeta?.micCaptureMs ?? null,
            t_chunkCreatedMs: tsMeta?.chunkCreatedMs ?? null,
            t_wsSentMs: tsMeta?.wsSentMs ?? null,
            t_serverReceivedMs: msg.serverReceivedAtMs ?? null,
            t_asrSentMs: msg.asrSentAtMs ?? null,
          });
        } else if (msg.type === 'final' && msg.text) {
          const speaker: Speaker = msg.channel === 'dispatcher' ? 'dispatcher' : 'caller';
          this.handlers.onFinal({
            utteranceId: uid,
            speaker,
            text: msg.text,
            lang: toLang(msg.language || '', msg.text),
            confidence: typeof msg.confidence === 'number' ? msg.confidence : 0.85,
            engine: msg.engine || this.provider,
            speechStartedAtMs: this.speechStartedAtMs,
            // A desk has no microphone, so its own speechEndedAtMs never moves (it stays at construction time) and
            // "tag in X ms" grew with every call minute. Use when the server got the sentence, else now.
            speechEndedAtMs: this.role === 'desk' ? deskSpeechEnd(msg.serverReceivedAtMs) : this.speechEndedAtMs,
            t_micCaptureMs: tsMeta?.micCaptureMs ?? null,
            t_chunkCreatedMs: tsMeta?.chunkCreatedMs ?? null,
            t_wsSentMs: tsMeta?.wsSentMs ?? null,
            t_serverReceivedMs: msg.serverReceivedAtMs ?? null,
            t_asrSentMs: msg.asrSentAtMs ?? null,
          });
          this.utteranceTimestamps.delete(uid);
        } else if (msg.type === 'backpressure') {
          this.handlers.onBackpressure?.(msg.droppedFrames ?? 1);
        } else if (msg.type === 'provider_notice' && msg.detail) {
          this.handlers.onError(msg.detail);
        } else if (msg.type === 'call_ended') {
          // The dispatcher hung up. Stop for good: no reconnect, no fallback message.
          this.stop();
          this.handlers.onCallEnded?.();
        } else if (msg.type === 'phone_status') {
          this.handlers.onPeer?.(msg.state === 'connected' ? 'connected' : 'disconnected');
        } else if (msg.type === 'error') {
          this.handlers.onError(msg.error || 'Streaming ASR error');
        }
      } catch {
        /* ignore malformed server frame */
      }
    };

    ws.onclose = (ev) => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      if (this.stopped) return;
      // Normal room closure (1000 / 4409) in phone-caller mode means the dispatcher ended the call.
      if (this.role === 'caller' && (ev?.code === 1000 || ev?.code === 4409)) {
        this.stop();
        this.handlers.onCallEnded?.();
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      if (this.stopped) return;
      this.handlers.onStateChange('reconnecting', this.provider);
    };
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const maxRetries = this.hasConnectedOnce ? 4 : 2;
    if (this.reconnectAttempts >= maxRetries) {
      this.handlers.onStateChange('fallback', this.provider);
      this.handlers.onError('Streaming WebSocket disconnected; switched to fallback mode.');
      return;
    }
    this.reconnectAttempts += 1;
    this.handlers.onStateChange('reconnecting', this.provider);
    const delayMs = this.hasConnectedOnce ? Math.min(2000, 150 * 2 ** (this.reconnectAttempts - 1)) : 200;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectSocket();
    }, delayMs);
  }

  private sendOrBufferFrame(frame: BufferedFrame) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.transmitFrame(frame);
      return;
    }
    if (this.reconnectQueue.length >= this.maxReconnectFrames) {
      this.reconnectQueue.shift();
      this.handlers.onBackpressure?.(1);
    }
    this.reconnectQueue.push(frame);
  }

  private transmitFrame(frame: BufferedFrame) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const wsSentMs = Date.now();
    const meta = this.utteranceTimestamps.get(frame.utteranceId);
    if (meta && meta.wsSentMs === null) meta.wsSentMs = wsSentMs;
    this.ws.send(
      JSON.stringify({
        type: 'audio_chunk',
        seq: this.seq++,
        ts: wsSentMs,
        utteranceId: frame.utteranceId,
        channel: this.channel,
        audioBase64: int16ToBase64(frame.pcm),
        commit: frame.commit,
      }),
    );
  }

  private sendControl(payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(payload));
  }

  /**
   * Desk mode: no microphone here. Only receive the transcript of a caller who speaks into their own phone
   * (the phone joins the same room code and streams its mic). The wsUrl must carry ?role=desk&room=CODE.
   */
  listen() {
    this.stopped = false;
    this.connectSocket();
  }

  stop() {
    const wasStopped = this.stopped;
    this.stopped = true;
    this.reconnectQueue = [];
    this.utteranceTimestamps.clear();
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!wasStopped && this.role && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'hangup' }));
      } catch {
        /* ignore */
      }
    }
    try {
      this.ws?.close(1000, 'hangup');
    } catch {
      try {
        this.ws?.close();
      } catch {
        /* ignore */
      }
    }
    this.boostGain?.disconnect();
    this.compressor?.disconnect();
    this.processor?.disconnect();
    this.muteGain?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => undefined);
    this.vad.reset();
  }
}

/** Speech-end time for a desk: the server's receive time when it is plausible on this clock, else now. */
function deskSpeechEnd(serverReceivedAtMs: unknown): number {
  const now = Date.now();
  if (typeof serverReceivedAtMs === 'number' && Number.isFinite(serverReceivedAtMs) && serverReceivedAtMs <= now && now - serverReceivedAtMs < 30_000) {
    return serverReceivedAtMs;
  }
  return now;
}
