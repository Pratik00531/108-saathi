import type { CaseAction, CaseState } from './caseState';
import { extractLine, extractStableSegment } from './extractor';
import type { FieldKey, Lang, PipelineStageTrace, Speaker, StreamingTelemetry, TranscriptLine } from './types';
import type { ExtractionPatchItem } from './validator';

export interface InterimUtteranceEvent {
  utteranceId: string;
  speaker: Speaker;
  text: string;
  lang: Lang;
  confidence: number;
  receivedAtMs?: number;
  speechStartedAtMs?: number;
  sourceType?: PipelineStageTrace['sourceType'];
  t_micCaptureMs?: number | null;
  t_chunkCreatedMs?: number | null;
  t_wsSentMs?: number | null;
  t_serverReceivedMs?: number | null;
  t_asrSentMs?: number | null;
}

export interface FinalUtteranceEvent {
  utteranceId: string;
  line: Omit<TranscriptLine, 'id'>;
  speechStartedAtMs?: number;
  speechEndedAtMs?: number;
  receivedAtMs?: number;
  sourceType?: PipelineStageTrace['sourceType'];
  t_micCaptureMs?: number | null;
  t_chunkCreatedMs?: number | null;
  t_wsSentMs?: number | null;
  t_serverReceivedMs?: number | null;
  t_asrSentMs?: number | null;
}

export interface StreamingSessionHooks {
  dispatch: (action: CaseAction) => void;
  getState: () => CaseState;
  llmEndpoint?: string;
  enableLlmDelta?: boolean;
  onTelemetry?: (t: StreamingTelemetry) => void;
}

function longestCommonWordPrefix(a: string[], b: string[]): string[] {
  const len = Math.min(a.length, b.length);
  const out: string[] = [];
  for (let i = 0; i < len; i++) {
    if (a[i].toLowerCase() !== b[i].toLowerCase()) break;
    out.push(b[i]);
  }
  return out;
}

/**
 * Extracts a stable prefix from consecutive interim ASR hypotheses using word-level comparison:
 *  (a) at a completed clause boundary (comma, period, danda, ellipsis, ?, !) with >= 3 words, OR
 *  (b) a common prefix of >= 3 words unchanged across 2 consecutive interim updates.
 */
export function detectStablePrefix(prevText: string, nextText: string, alreadyProcessed: string): string | null {
  const trimmed = nextText.trim();
  if (!trimmed || trimmed === alreadyProcessed) return null;

  const alreadyWords = alreadyProcessed ? alreadyProcessed.split(/\s+/).filter(Boolean) : [];

  // (a) Completed clause boundary with >= 3 words
  const boundaryMatch = trimmed.match(/^(.*[,.\u0964!?]|\S+(?:\s+\S+){2,}\.\.\.)/);
  if (boundaryMatch) {
    const candidate = boundaryMatch[1].trim();
    const words = candidate.split(/\s+/).filter(Boolean);
    if (words.length >= 3 && (words.length > alreadyWords.length || candidate !== alreadyProcessed)) {
      return candidate;
    }
  }

  // (b) Unchanged prefix across 2 consecutive interim updates (>= 3 words)
  if (prevText.trim()) {
    const prevWords = prevText.trim().split(/\s+/).filter(Boolean);
    const nextWords = trimmed.split(/\s+/).filter(Boolean);
    const common = longestCommonWordPrefix(prevWords, nextWords);
    const stableCount = common.length >= 4 ? common.length - 1 : common.length;
    if (stableCount >= 3) {
      const candidate = common.slice(0, stableCount).join(' ');
      if (stableCount > alreadyWords.length || candidate !== alreadyProcessed) {
        return candidate;
      }
    }
  }

  return null;
}

/**
 * Orchestrates continuous streaming ASR partials & finalized utterances into
 * incremental, safety-validated Dispatch Card updates with full 10-stage trace timestamps,
 * epoch-guarded async LLM patches, and word-level ASR revision reconciliation.
 */
export class StreamingIntelligenceSession {
  private prevInterim = new Map<string, string>();
  private processedPrefix = new Map<string, string>();
  private processedFinalIds = new Set<string>();
  private recentSignatures = new Set<string>();
  private traces = new Map<string, PipelineStageTrace>();
  private sessionEpoch = 0;
  private callStartMs = Date.now();
  private lineCounter = 0;
  private enableLlmDelta: boolean;
  private telemetry: StreamingTelemetry = {
    provider: 'local',
    connectionState: 'idle',
    chunkMs: 100,
    firstInterimMs: null,
    firstFinalMs: null,
    firstFieldMs: null,
    speechEndToCardMs: [],
    droppedFrames: 0,
    reconnects: 0,
    traces: [],
  };

  constructor(private hooks: StreamingSessionHooks) {
    this.enableLlmDelta = Boolean(hooks.enableLlmDelta);
  }

  setLlmDeltaEnabled(enabled: boolean) {
    this.enableLlmDelta = enabled;
  }

  reset(provider = 'local') {
    this.sessionEpoch += 1;
    this.prevInterim.clear();
    this.processedPrefix.clear();
    this.processedFinalIds.clear();
    this.recentSignatures.clear();
    this.traces.clear();
    this.callStartMs = Date.now();
    this.telemetry = {
      provider,
      connectionState: 'idle',
      chunkMs: 100,
      firstInterimMs: null,
      firstFinalMs: null,
      firstFieldMs: null,
      speechEndToCardMs: [],
      droppedFrames: 0,
      reconnects: 0,
      traces: [],
    };
    this.hooks.onTelemetry?.(this.getTelemetry());
  }

  setConnectionState(connectionState: StreamingTelemetry['connectionState'], provider?: string, chunkMs?: number) {
    if (connectionState === 'reconnecting') this.telemetry.reconnects += 1;
    this.telemetry.connectionState = connectionState;
    if (provider) this.telemetry.provider = provider;
    if (chunkMs) this.telemetry.chunkMs = chunkMs;
    this.hooks.onTelemetry?.(this.getTelemetry());
  }

  recordDroppedFrames(count = 1) {
    this.telemetry.droppedFrames += count;
    this.hooks.onTelemetry?.(this.getTelemetry());
  }

  getTelemetry(): StreamingTelemetry {
    return {
      ...this.telemetry,
      speechEndToCardMs: [...this.telemetry.speechEndToCardMs],
      traces: [...this.traces.values()].slice(-50),
    };
  }

  private getOrCreateTrace(utteranceId: string, sourceType: PipelineStageTrace['sourceType']): PipelineStageTrace {
    let trace = this.traces.get(utteranceId);
    if (!trace) {
      trace = {
        traceId: `tr-${this.sessionEpoch}-${utteranceId}`,
        utteranceId,
        sourceType,
        t_micCaptureMs: null,
        t_chunkCreatedMs: null,
        t_wsSentMs: null,
        t_serverReceivedMs: null,
        t_asrSentMs: null,
        t_firstInterimMs: null,
        t_finalTranscriptMs: null,
        t_extractedMs: null,
        t_validatedMs: null,
        t_cardRenderedMs: null,
      };
      this.traces.set(utteranceId, trace);
    }
    return trace;
  }

  markCardRendered(utteranceId: string, renderedAtMs = Date.now()) {
    const trace = this.traces.get(utteranceId);
    if (!trace || trace.t_cardRenderedMs !== null) return;
    trace.t_cardRenderedMs = renderedAtMs;
    this.hooks.onTelemetry?.(this.getTelemetry());
  }

  handleInterim(ev: InterimUtteranceEvent): { extractedCount: number; stableDelta: string | null } {
    const now = ev.receivedAtMs ?? Date.now();
    const trace = this.getOrCreateTrace(ev.utteranceId, ev.sourceType ?? 'simulated_text');
    if (ev.t_micCaptureMs !== undefined) trace.t_micCaptureMs = trace.t_micCaptureMs ?? ev.t_micCaptureMs;
    if (ev.t_chunkCreatedMs !== undefined) trace.t_chunkCreatedMs = trace.t_chunkCreatedMs ?? ev.t_chunkCreatedMs;
    if (ev.t_wsSentMs !== undefined) trace.t_wsSentMs = trace.t_wsSentMs ?? ev.t_wsSentMs;
    if (ev.t_serverReceivedMs !== undefined) trace.t_serverReceivedMs = trace.t_serverReceivedMs ?? ev.t_serverReceivedMs;
    if (ev.t_asrSentMs !== undefined) trace.t_asrSentMs = trace.t_asrSentMs ?? ev.t_asrSentMs;
    if (trace.t_firstInterimMs === null) trace.t_firstInterimMs = now;

    if (this.telemetry.firstInterimMs === null && ev.speechStartedAtMs) {
      this.telemetry.firstInterimMs = Math.max(0, now - ev.speechStartedAtMs);
    }

    // Dual-channel guard: dispatcher audio is transcribed for the log, never extracted as caller facts.
    if (ev.speaker !== 'caller') {
      this.hooks.onTelemetry?.(this.getTelemetry());
      return { extractedCount: 0, stableDelta: null };
    }

    const prev = this.prevInterim.get(ev.utteranceId) ?? '';
    const already = this.processedPrefix.get(ev.utteranceId) ?? '';
    const stable = detectStablePrefix(prev, ev.text, already);
    this.prevInterim.set(ev.utteranceId, ev.text);

    if (!stable) {
      this.hooks.onTelemetry?.(this.getTelemetry());
      return { extractedCount: 0, stableDelta: null };
    }

    this.processedPrefix.set(ev.utteranceId, stable);
    const tSec = (now - this.callStartMs) / 1000;
    const extractions = extractStableSegment(stable, {
      id: `${ev.utteranceId}-interim`,
      t: tSec,
      speaker: ev.speaker,
      lang: ev.lang,
      confidence: ev.confidence,
    });
    trace.t_extractedMs = Date.now();

    if (extractions.length > 0) {
      const beforeFilled = Object.values(this.hooks.getState().fields).filter((f) => f.value !== null).length;
      // Passes FULL stable prefix for this utterance; caseReducer reconciles prior interim evidence for utteranceId
      // and caps interim certainty to 'guess' so interim hypotheses never drive medical confirmations (AUD-01).
      this.hooks.dispatch({
        type: 'APPLY_INTERIM_SEGMENT',
        segmentId: `${ev.utteranceId}-interim`,
        utteranceId: ev.utteranceId,
        text: stable,
        t: tSec,
        speaker: ev.speaker,
        lang: ev.lang,
        confidence: ev.confidence,
      });
      trace.t_validatedMs = Date.now();
      if (this.telemetry.firstFieldMs === null && beforeFilled === 0) {
        this.telemetry.firstFieldMs = Math.max(0, now - (ev.speechStartedAtMs ?? this.callStartMs));
      }
    }

    this.hooks.onTelemetry?.(this.getTelemetry());
    return { extractedCount: extractions.length, stableDelta: stable };
  }

  async handleFinal(ev: FinalUtteranceEvent): Promise<TranscriptLine | null> {
    const signature = `${ev.line.speaker}|${ev.line.t.toFixed(1)}|${ev.line.text.trim().toLowerCase()}`;
    if (this.processedFinalIds.has(ev.utteranceId) || this.recentSignatures.has(signature)) return null;
    this.processedFinalIds.add(ev.utteranceId);
    this.recentSignatures.add(signature);

    const now = ev.receivedAtMs ?? Date.now();
    const trace = this.getOrCreateTrace(ev.utteranceId, ev.sourceType ?? 'simulated_text');
    if (ev.t_micCaptureMs !== undefined) trace.t_micCaptureMs = trace.t_micCaptureMs ?? ev.t_micCaptureMs;
    if (ev.t_chunkCreatedMs !== undefined) trace.t_chunkCreatedMs = trace.t_chunkCreatedMs ?? ev.t_chunkCreatedMs;
    if (ev.t_wsSentMs !== undefined) trace.t_wsSentMs = trace.t_wsSentMs ?? ev.t_wsSentMs;
    if (ev.t_serverReceivedMs !== undefined) trace.t_serverReceivedMs = trace.t_serverReceivedMs ?? ev.t_serverReceivedMs;
    if (ev.t_asrSentMs !== undefined) trace.t_asrSentMs = trace.t_asrSentMs ?? ev.t_asrSentMs;
    trace.t_finalTranscriptMs = now;

    if (this.telemetry.firstFinalMs === null && ev.speechStartedAtMs) {
      this.telemetry.firstFinalMs = Math.max(0, now - ev.speechStartedAtMs);
    }

    const lineId = `line-${this.lineCounter++}`;
    const line: TranscriptLine = { ...ev.line, id: lineId, utteranceId: ev.utteranceId, interim: false };

    const t0 = performance.now();
    const beforeFilled = Object.values(this.hooks.getState().fields).filter((f) => f.value !== null).length;
    this.hooks.dispatch({ type: 'ADD_LINE', line });
    const afterNow = Date.now();
    trace.t_extractedMs = afterNow;
    trace.t_validatedMs = afterNow;
    const cardApplyMs = performance.now() - t0;

    if (ev.speechEndedAtMs) {
      const endToCard = Math.max(0, Math.round(now - ev.speechEndedAtMs + cardApplyMs));
      this.telemetry.speechEndToCardMs.push(endToCard);
    }
    if (this.telemetry.firstFieldMs === null && ev.line.speaker === 'caller') {
      const afterFilled = Object.values(this.hooks.getState().fields).filter((f) => f.value !== null).length;
      if (afterFilled > beforeFilled) {
        this.telemetry.firstFieldMs = Math.max(0, now - (ev.speechStartedAtMs ?? this.callStartMs));
      }
    }

    const hadInterimPrefix = this.processedPrefix.get(ev.utteranceId) ?? '';
    this.prevInterim.delete(ev.utteranceId);
    this.processedPrefix.delete(ev.utteranceId);
    this.hooks.onTelemetry?.(this.getTelemetry());

    if (this.enableLlmDelta && ev.line.speaker === 'caller' && ev.line.confidence >= 0.6) {
      const tier1 = extractLine(line);
      const state = this.hooks.getState();
      const needsDelta = state.missingFields.length > 0 && (!tier1.length || ev.line.text.length > hadInterimPrefix.length + 20);
      if (needsDelta) {
        this.runOptionalLlmDelta(line, state, this.sessionEpoch).catch(() => undefined);
      }
    }

    return line;
  }

  private async runOptionalLlmDelta(line: TranscriptLine, snapshotState: CaseState, epochAtStart: number): Promise<void> {
    const endpoint = this.hooks.llmEndpoint ?? '/api/extract';
    const snapshotFields = Object.fromEntries(
      Object.entries(snapshotState.fields).map(([k, f]) => [
        k,
        { value: f.value, status: f.status, confirmed: f.confirmedByDispatcher },
      ]),
    ) as Record<FieldKey, { value: string | null; status: string; confirmed: boolean }>;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          line: { id: line.id, t: line.t, text: line.text, lang: line.lang, confidence: line.confidence },
          compactState: snapshotFields,
          missingFields: snapshotState.missingFields,
        }),
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { enabled?: boolean; items?: Partial<ExtractionPatchItem>[] };
      // AUD-05 fix: discard stale patches if session was reset or field changed/confirmed mid-flight
      if (epochAtStart !== this.sessionEpoch) return;
      if (!data.enabled || !Array.isArray(data.items) || data.items.length === 0) return;

      const current = this.hooks.getState();
      const freshItems = data.items.filter((item) => {
        if (!item.field || !(item.field in current.fields)) return false;
        const cur = current.fields[item.field];
        const snap = snapshotFields[item.field];
        if (cur.confirmedByDispatcher) return false;
        if (cur.value !== snap.value || cur.status !== snap.status) return false;
        return true;
      });
      if (freshItems.length > 0) {
        this.hooks.dispatch({ type: 'APPLY_LLM_PATCH', items: freshItems });
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
