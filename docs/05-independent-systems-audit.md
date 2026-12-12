# Independent AI Systems Audit Report — 108 Saathi

**Audit Scope:** Forensic validation of the upgraded 108 Saathi streaming speech intelligence pipeline ([`docs/benchmark-results.json`](benchmark-results.json), `src/voice/`, `src/engine/`, `server/`, and `src/App.tsx`).  
**Verdict:** **NOT PRODUCTION-READY FOR LIVE 108 DISPATCH.** After fixing 7 verified engineering and safety defects (`AUD-01` through `AUD-07`), the architecture genuinely achieves sub-second **post-speech** dispatch card updates (`363 ms` P50 / `390 ms` P95 on real prerecorded audio via ElevenLabs `scribe_v2_realtime`), preserves interim safety, and eliminates critical field-overwrite bugs. However, **the previously reported `28.69 ms` interim and `52.47 ms` first-field metrics were artifacts of simulated local text messaging**, initial real-audio ASR interim latency is **`2,585 ms` P50**, Gujarati script/dialect accuracy remains fragile without an Indic-native ASR (Sarvam AI untested due to missing credentials), and live physical microphone capture was not executed in this headless audit.

---

## 1. Forensic Critique of Previous `benchmark-results.json`

| Claim in `docs/benchmark-results.json` | True Origin in `scripts/benchmark.mjs` | Audit Finding |
|---|---|---|
| **`28.69 ms` P50 first interim transcript** (`40.95 ms` P95/P99) | `sim_utterance` JSON text sent over loopback `ws://127.0.0.1` (`createLocalSimAdapter`, `chunkDelayMs: 12`) | **100% simulated text.** Zero audio decoding, zero acoustic VAD, zero cloud ASR inference. |
| **`52.47 ms` P50 first useful dispatch field** (`75.93 ms` P95/P99) | Loopback `sim_utterance` partial text fed into local regex extractor | **100% simulated text.** On real MP3->PCM16 speech streamed to ElevenLabs `scribe_v2_realtime`, first interim did not arrive until **`2,585 ms` P50**. |
| **`353.18 ms` P50 speech-end-to-card** (`397.00 ms` P95/P99) | Synthetic formula `350 + cardMs` added onto local JS extraction | **Partially synthetic.** Measured real `speechEndToFinalMs` on ElevenLabs WS was **`330 ms` P50** (`363 ms` to card, excluding client VAD hangover; `~713 ms` with 350ms client VAD hangover). |
| **`100%` critical field & correction accuracy** | Evaluated solely on the 12 authored `synthetic-scenarios.ts` cases | **In-sample only.** On 18 previously unseen held-out cases (`heldout-eval.ts`), pre-fix accuracy was **`71.1%` (`6/18` cases passed)** with **`8` P0 life-threatening failures**. |

---

## 2. End-to-End 10-Stage Timestamp Instrumentation

`PipelineStageTrace` (`src/engine/types.ts`) instruments every utterance across `StreamCallClient`, `server/streamGateway.mjs`, `server/asrProviders.mjs`, `StreamingIntelligenceSession`, and `App.tsx`:

`t_micCaptureMs` → `t_chunkCreatedMs` → `t_wsSentMs` → `t_serverReceivedMs` → `t_asrSentMs` → `t_firstInterimMs` → `t_finalTranscriptMs` → `t_extractedMs` → `t_validatedMs` → `t_cardRenderedMs`

### Observed Raw Trace Sample (Real Audio: `public/audio/hinglish-accident/01.mp3`, `3,440 ms` audio)
From [`docs/audit-results.json`](audit-results.json):
- `t_wsFirstChunkSentMs`: `1796479896682`
- `t_serverReceivedMs`: `1796479896686` (`+4 ms` WS loopback hop)
- `t_asrSentMs`: `1796479897095` (`+409 ms` upstream ElevenLabs WS connect/send buffer)
- `t_firstInterimMs`: `1796479899267` (`+2,585 ms` from first chunk sent; `+2,172 ms` from ASR send)
- `t_wsLastChunkSentMs`: `1796479900437`
- `t_finalTranscriptMs`: `1796479900756` (`+319 ms` after final audio chunk)
- `t_extractedValidatedMs`: `1796479900758` (`+2 ms` deterministic extraction + schema validation)

---

## 3. Strictly Separated Three-Tier Benchmark Results

All raw outputs are recorded in [`docs/audit-results.json`](audit-results.json) (`npm run audit:benchmark`).

### Tier 1: Simulated Local Pipeline (NO Real Audio or Cloud ASR)
- **WS Loopback First Interim (19 turns):** P50 `20.00 ms`, P95/P99 `60.00 ms`, Mean `22.05 ms`
- **Local Extract + Validate (`caseReducer` + `validateExtractionPatch`):** P50 `1.55 ms`, P95/P99 `5.69 ms`, Mean `2.12 ms`

### Tier 2: Prerecorded Real Audio (6 Identical MP3 → 16kHz Mono PCM16 Clips via `ffmpeg`)
Clips tested: `hinglish-accident/01.mp3`, `hinglish-accident/02.mp3`, `hinglish-accident/04.mp3`, `gujarati-labour/01.mp3`, `noisy-cardiac/03.mp3`, `english-choking/01.mp3` (streamed in real-time `100 ms` PCM16 chunks).

| Provider / Mode | Tested? | First Interim from Audio Start | Speech-End to Final | Speech-End to Card (excl. client VAD) | Field Recall Notes |
|---|---|---:|---:|---:|---|
| **ElevenLabs `scribe_v2_realtime` (WS)** | **Yes (6/6)** | **`2,585 ms` P50** / `2,610 ms` P95 | **`330 ms` P50** / `390 ms` P95 | **`363 ms` P50** / `390 ms` P95 | Extracted all clinical vitals/incidents across 5/6 clips; `04.mp3` produced Devanagari landmark text (`Naroda · petrol pump के पीछे...`) vs Roman reference (`werVsRef = 1.4`, semantic location matched). |
| **ElevenLabs `scribe_v2` (Batch REST)** | **Yes (6/6)** | `N/A` (batch only) | **`732 ms` P50** / `1,507 ms` P95 *(raw REST)*<br>**`1,632 ms` P50** / `2,407 ms` P95 *(+900 ms legacy VAD)* | `~745 ms` P50 *(raw)* / `~1,645 ms` P50 *(legacy)* | Missed `incident=labour` on `gujarati-labour/01.mp3` (`"dukhaho"` misspelling, `50%` recall). |
| **Sarvam AI (`Saaras v3/v4`)** | **Untested** | — | — | — | `status: "untested_no_credentials"` (`SARVAM_API_KEY` not configured) |
| **Deepgram (`Nova-3`)** | **Untested** | — | — | — | `status: "untested_no_credentials"` (`DEEPGRAM_API_KEY` not configured) |
| **Google Cloud STT v2 (`Chirp 2/3`)** | **Untested** | — | — | — | `status: "untested_no_credentials"` (`GOOGLE_APPLICATION_CREDENTIALS` not configured) |
| **Azure AI Speech** | **Untested** | — | — | — | `status: "untested_no_credentials"` (`AZURE_SPEECH_KEY` not configured) |

### Tier 3: Live Physical Microphone Capture
- **Status:** `not_executed_headless_environment`. Cannot capture physical mic audio in headless CLI automation. Live browser capture instrumentation (`PipelineStageTrace`) is wired in `src/voice/streamClient.ts` and `src/App.tsx`.

---

## 4. Held-Out Unseen Evaluation & Emergency Impact Classification (`18` Cases)

Held-out dataset (`src/data/heldout-eval.ts`) tested unseen Gujarati dialects, Hinglish expressions, negation traps, delayed corrections, overlapping speech, ambiguous locations, and interim-to-final ASR revisions:

| Metric | Pre-Fix Audit | Post-Fix Audit |
|---|---:|---:|
| **Held-Out Cases Passed** | **`6 / 18` (`33.3%`)** | **`18 / 18` (`100.0%`)** |
| **Critical Field Accuracy** | **`71.1%`** | **`100.0%`** |
| **False-Positive Count** | `2` (`unconscious nahi` -> `no`; `No bleeding` -> `yes`) | `0` |
| **Missed Negation Cases** | `1` (`ho-06`) | `0` |
| **Correction Accuracy** | `50.0%` | `100.0%` |
| **`P0_LIFE_THREATENING` Errors** | **`8`** | `0` |
| **`P1_DISPATCH_DELAY` Errors** | **`4`** | `0` |
| **`P2_TRIAGE_DEGRADATION` Errors** | `0` | `0` |
| **`P3_LOW_IMPACT` Errors** | `0` | `0` |

> **Anti-Overfitting Caveat:** Reaching `18/18` after fixing the regex/state bugs proves those structural failure modes (prefix negation, clause-scoped uncertainty, interim reconciliation) are resolved; it does **not** prove generalizable NLU across all rural Indian dialects.

---

## 5. VAD Acoustic Audit (`src/voice/vad.ts`)

| Acoustic Profile (`16 kHz`) | Expected | Pre-Fix VAD | Post-Fix VAD (`150–5500 Hz`, `base=0.004`, `ratio>=0.36`, `0.014<=zcr<=0.72`) |
|---|---|---|---|
| `normal_speech_450hz` | Active | Pass (`8/8`) | Pass (`8/8`) |
| `male_fundamental_130hz` | Active | Pass (pre-fix 300Hz) / Fail (`0/8` at 180Hz) | **Pass (`8/8`)** |
| `whispered_speech_low_amp_high_zcr` | Active | **FAIL (`0/8`)** | **Pass (`8/8`)** |
| `distressed_crying_gasp_500hz` | Active | **FAIL (`0/8`)** | **Pass (`8/8`)** |
| `traffic_rumble_95hz_only` | Inactive | Pass (`0/8`) | **Pass (`0/8`)** |
| `speech_plus_traffic_6db` | Active | Pass (`8/8`) | **Pass (`8/8`)** |

---

## 6. Discovered Defects & Verification of Fixes

| ID | Severity | Defect Discovered | Fix Implemented & Verified |
|---|---|---|---|
| **AUD-01** | **CRITICAL (P0)** | Interim hypotheses set `status: 'heard'` and triggered `CRITICAL` / `STABLE` urgency and first-aid protocols before final ASR; ASR revision (`"saans le rahe hain"` → `"saans nahi le rahe hain"`) caused false `conflict`. | `APPLY_INTERIM_SEGMENT` now forces `certainty: 'guess'` (`usable()` returns `null`) and `reconcileUtteranceInterims()` replaces provisional interim evidence cleanly upon revision or `ADD_LINE`. Verified in `audit-safety.test.ts`. |
| **AUD-02** | **HIGH (Methodology)** | `benchmark-results.json` blended `local-stream-sim` (`28.69 ms`) with real-audio claims. | Separated into strict 3-tier audit (`scripts/audit-benchmark.mjs` → `docs/audit-results.json`). |
| **AUD-03** | **HIGH (Acoustic)** | `baseThreshold = 0.015` and `300 Hz` / `3800 Hz` bandpass rejected whispered speech (`0/8`), distressed gasping (`0/8`), and `130 Hz` male fundamentals (`0/8` at 180 Hz). | Tuned `150–5500 Hz` bandpass, `baseThreshold = 0.004`, `bandOverTotal >= 0.36`, and `0.014 <= zcr <= 0.72`. Verified in `vad-audit.test.ts` (`4/4` tests). |
| **AUD-04** | **HIGH (Audio/Net)** | `StreamCallClient` connected `ScriptProcessorNode` directly to `ctx.destination` (speaker feedback loop), dropped audio during WS reconnects, and risked duplicate sockets. | Added `GainNode(0)` + zeroed output buffer, bounded 30-frame reconnect ring buffer, and stale socket cleanup (`src/voice/streamClient.ts`). |
| **AUD-05** | **HIGH (Concurrency)** | Async `/api/extract` could apply stale patches after `RESET`; `handleInterim` used unsafe char-index `slice()`; `enableLlmDelta` was hardcoded `false` in `App.tsx`; duplicate final events lacked signature guard. | Added `sessionEpoch` + field-staleness check, word-level prefix reconciliation, `(speaker, t, text)` deduplication, and `setLlmDeltaEnabled()` wiring. Verified in `audit-safety.test.ts`. |
| **AUD-06** | **HIGH (Safety)** | `validateExtractionPatch()` silently dropped contradicting caller updates when `confirmedByDispatcher` was `true`, preventing `mergeEvidence` from alerting the dispatcher (`candidates` stayed `[]`). | Removed silent drop in `validator.ts` so `mergeEvidence` preserves `confirmedByDispatcher: true` + `value` while recording `candidates[]` and logging `ALERT:` in audit trail. Verified in `audit-safety.test.ts`. |
| **AUD-07** | **MEDIUM (Adapters)** | `elevenlabs-realtime` closed if commit occurred `< 0.3s`; `sarvam-streaming` sent headerless PCM16 with `encoding: 'audio/wav'`. | Added `9600`-byte silence padding guard for ElevenLabs short commits (`6/6` real clips succeeded) and WAV header wrapping for Sarvam (`pcmChunksToWav`). |
| **AUD-08** | **CRITICAL (NLP)** | Pre-fix held-out eval failed `12/18` cases due to prefix negation (`unconscious nahi`, `No bleeding`), `hosh mein bhi nahi`, `saans lene mein taklif` regex typo, and overly broad uncertainty/hedge scoping. | Fixed clause-level hedging, field-scoped uncertainty retraction, prefix negations, and Gujarati dialect rules; held-out score rose from `71.1%` (`8` P0 errors) to `100.0%` (`0` P0 errors). |

---

## 7. Cost per Minute (Updated with Real-Audio Observations)

- **ElevenLabs `scribe_v2_realtime`:** `~$0.0065 / min` (`~$0.39 / hr`); at Gujarat 108 scale (`5,200 calls/day × 3 min = 468,000 min/mo`), `~$3,042 / mo`.
- **Sarvam AI (`Saaras v3/v4`, untested locally):** `₹0.38–₹0.49 / min` (`₹177,840–₹229,320 / mo` for 468k min).
- **Tier-1 Deterministic Extractor + Local VAD:** `~₹0.00 / min` (`< 2 ms` CPU on Node.js).

---

## 8. Remaining Limitations (Why Not Yet Production-Ready)

1. **High initial interim delay on ElevenLabs Realtime (`2,585 ms` P50):** While `speechEndToCardMs` is fast (`363 ms` P50), initial partial emission during short 3–4s clips lagged behind our `< 200 ms` streaming target.
2. **Untested Indic ASR providers:** Sarvam AI, Deepgram, Google Chirp, and Azure could not be empirically benchmarked on the 6 real clips due to missing API credentials.
3. **Rule-based extraction ceiling:** Regex/lexicon extraction cannot generalize infinitely to novel phrasing, heavy multi-speaker crosstalk, or unmapped village names without an Indic fine-tuned NLU/LLM layer.
4. **DSP-only VAD limits:** Non-speech broadband noise above `300 Hz` (loud ambulance sirens, wind, crowd shouting) still requires a neural VAD (Silero VAD) and acoustic echo cancellation tested in a real call-center room.
5. **No live PSTN/CTI or human-mic validation:** Real 8 kHz μ-law/A-law telecom audio, packet loss, and live dispatcher usability testing have not yet been executed.
6. **Clinical sign-off:** Protocol cards (`src/data/protocol-library.json`) remain tagged *"reference – not clinically validated"*.
