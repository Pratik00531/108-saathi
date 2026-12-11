# Phase 2: Existing 108 Saathi Architecture Audit (`HEAD`)

This audit documents the pre-upgrade `HEAD` codebase in `C:\Users\patel\Downloads\108-saathi` prior to implementing the streaming speech intelligence pipeline.

---

## 1. Legacy Architecture Diagram

```mermaid
flowchart LR
    Mic["Microphone\n(getUserMedia)"] -->|"requestAnimationFrame\nRMS scalar VAD"| MR["MediaRecorder\n(250ms Blob chunks)"]
    MR -->|"Wait 900ms silence\nor 15s max cap"| Blob["Complete Utterance\nAudio Blob"]
    Blob -->|"Sequential queue\nHTTP POST /api/transcribe"| Srv["server.mjs\n(ElevenLabs Scribe v2 REST)"]
    Srv -->|"If langConf < 0.6\n2nd sequential REST call"| Srv
    Srv -->|"Final text only\n(no interims)"| App["App.tsx\naddLine()"]
    WSAPI["Browser Web Speech API\n(fallback, hi-IN only)"] -->|"onFinal only\n(onInterim UI only)"| App
    App -->|"ADD_LINE"| Ext["extractor.ts\n+ caseState.ts"]
    Ext --> Card["DispatchCard.tsx\n+ Urgency / AskNext"]
```

---

## 2. Component-by-Component Findings

| Layer | Legacy File & Mechanism | Identified Bottlenecks & Gaps |
|---|---|---|
| **Audio Capture & VAD** | `src/voice/transcribe.ts` (`startUtteranceRecorder`) | Used `MediaRecorder` accumulating `250ms` blobs in memory until **900 ms of silence** (`now - lastVoice > 900`) or a **15 s timeout** (`now - startedAt > 15000`). Used `requestAnimationFrame` (~60 Hz UI loop, paused in background tabs) computing broadband scalar RMS with no speech-band (300–3400 Hz) filtering, no ZCR check, and **no pre-speech ring buffer** (clipping word onsets). |
| **Speech Recognition** | `server.mjs` (`/api/transcribe`) & `src/voice/speech.ts` | **Batch HTTP REST only** (`POST https://api.elevenlabs.io/v1/speech-to-text`). No WebSocket streaming, no persistent upstream connection. When `languageConfidence < 0.6`, `server.mjs` executed a **sequential second HTTP round-trip** (`await call(prior)`), doubling tail latency. Browser Web Speech fallback was locked to `hi-IN` and discarded interim hypotheses (`onInterim` only painted `.line.live` without extracting anything). |
| **App Orchestration** | `src/App.tsx` | Maintained a sequential promise queue (`queue = queue.then(...)`) for `/api/transcribe`. Extraction ran **only after** the utterance ended and full REST response returned. Demo playback also waited for each line's audio/caption to finish before calling `addLine()`. |
| **Contextual Vocabulary** | `server.mjs` (`KEYTERMS`) & `src/engine/lexicon.ts` | Only **11 hardcoded keyterms** in `server.mjs` (`108, Naroda, Bapunagar, Nikol, Satellite, Shivranjani, char rasta, petrol pump, behosh, saans, khoon`), zero hospital names, zero outer Gujarat towns/villages, and no phonetic/confusable tie preservation. |
| **Information Extraction & State** | `src/engine/extractor.ts` & `src/engine/caseState.ts` | 1. **Self-correction failure:** `"Hum Maninagar mein hain... sorry, actually Isanpur mein hain"` concatenated `"Maninagar · Isanpur"` with no correction history.<br>2. **Epistemic uncertainty failure:** `"Mere papa saans le rahe hain... nahi, mujhe pata nahi chal raha"` extracted `breathing = yes (heard)` instead of `UNKNOWN`.<br>3. **Medical false friends:** `"Pet mein gas aur gastric pain hai, chest pain nahi hai"` matched `cardiac` -> `CRITICAL`.<br>4. **Schema & context gaps:** No separate `patientDetails`, `symptoms`, `landmark`, `missingFields`, `contradictions`, or `corrections` tracking; `Evidence` lacked timestamps and source attribution (`ai_extracted` vs `dispatcher_confirmed`). |
| **Channel Separation** | `src/voice/transcribe.ts` | Single-channel mic capture only; no dual-channel (`caller` / `dispatcher`) stream framing. |

---

## 3. Baseline Quantitative Measurements (`HEAD` vs Upgraded)

Measured directly by `scripts/benchmark.mjs` (`docs/benchmark-results.json`) across the 12 synthetic emergency scenarios and live ElevenLabs Scribe v2 REST probes:

- **Baseline Speech-End-to-Dispatch-Card Latency (simulated 900ms silence + 180ms REST decode):** `1080.29 ms` (P50) / `1084.54 ms` (P95 & P99).
- **Live ElevenLabs Scribe v2 Batch REST Latency (observed on 4 committed demo MP3 clips):** `556.4 ms` (English) to `992.8 ms` (Hinglish panicked), excluding the 900 ms client VAD silence wait.
- **First Interim Transcript:** Unavailable (`N/A`) in ElevenLabs batch mode; browser `onInterim` did not update the dispatch card.
- **Baseline Critical Emergency Field Accuracy (`HEAD` engine on 12 scenarios):** **`86.7%`**.
- **Baseline Negation & Self-Correction Accuracy (`HEAD` engine):** **`55.6%`** (failed inline address correction, inline epistemic uncertainty retraction, and negated chest pain with gastric lookalike).
