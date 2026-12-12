# 108 Saathi

> **DEMO — Not connected to real emergency services. Protocol content is reference only.**

**A real-time streaming speech co-pilot for 108 ambulance dispatchers in India. It listens to the call, fills the incident tag, keeps the caller's place and the incident place apart, tells the dispatcher what first aid to read out right now, and tracks whether the ambulance crew has the latest location.**

A panicked caller speaks Hindi, Gujarati, English or a mix, corrects themselves mid-sentence, and describes locations by landmarks (*"petrol pump ke peeche, mandir wali gali"*). 108 Saathi streams audio continuously over WebSockets (`100 ms` PCM16 frames), filters traffic/background noise with multi-feature VAD, extracts facts **incrementally from stable clauses while the caller is still speaking**, preserves self-corrections and uncertainty (`UNKNOWN` instead of guessing), and surfaces pre-approved first-aid reference cards only after dispatcher confirmation. **AI selects, it never prescribes** — it never talks to the caller and never decides alone.

---

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` or API key is needed to start and run the full app.

- **Local dev:** `npm install && npm run dev` (Vite on `:3000` + API/WebSocket server on `:3001`)
- **Production build & start:** `npm run build && npm start`
- **Automated tests:** `npm test` (**519 passing tests** across 20 files, incl. a 148-case off-script stress corpus, 89 false-friend safety guards, 123 real ElevenLabs voice round-trip transcripts, and Self-Learning District Dictionary & Zero-Edit Rate tests — see [`docs/07-stress-test.md`](docs/07-stress-test.md))
- **Separated benchmarks (simulated vs real audio):** `npm run audit:benchmark` (writes [`docs/audit-results.json`](docs/audit-results.json))
- **Location & crew handoff eval (4 synthetic cases):** `npm run eval:handoff` (writes [`docs/handoff-eval-results.json`](docs/handoff-eval-results.json))

### What the dispatcher sees

1. **Incident tag** fills while the caller talks; unclear audio is struck through and fills nothing. Inline edits to misheard places prompt **"Learn for district"** to build the persistent **District Dictionary** and track live **Zero-Edit Rate**.
2. **First aid to read out** sits on top as soon as a card fits (in **English**, **हिन्दी**, or **ગુજરાતી** via the header language selector): a big *"Say to the caller now"* line, then a re-check question. An **escalation watch** flags caller words that would change the card (e.g. *"ab saans nahi le rahe"* after breathing was confirmed) and asks the dispatcher to re-check — it never changes facts on its own.
3. **Location without guessing** (All-India hybrid map: 140+ localities, live Esri World Street Map tiles + `/api/geocode` + offline vector fallback): caller's place and incident place are separate; ambiguous or unclear places never get a pin; the dispatcher confirms. After dispatch the map shrinks to a one-line strip.
4. **Simulated crew handoff & 8 recorded demo calls:** numbered location versions, corrections need dispatcher approval, *"Latest correction NOT delivered"* while the crew tablet is offline, green only when the crew acknowledges the latest version. Multi-caller linking spots repeat calls from the same incident. Everything is written to one call record.

Voice/typed commands (punctuation and capitals are ignored): `khoon confirm`, `saans nahi`, `Not breathing.`, `location confirm`, `pin confirm karke bhejo`, `correction approve`, `correction galat`, `caller scene pe hai`, `card padho`, `card badlo`, `step ho gaya`.

---

## Streaming Speech Intelligence Pipeline

```text
Microphone / Call Audio (Caller & Dispatcher Channels)
  → Continuous 100ms 16kHz PCM16 Streaming
  → Multi-Feature VAD (300–3400Hz band-pass, ZCR, 200ms pre-ring, 350ms hangover)
  → Persistent WebSocket Gateway (/ws/stream, backpressure cap = 64 frames)
  → Pluggable Streaming ASR + 54-Term Contextual Biasing (Sarvam / Deepgram / ElevenLabs / Local Sim / Browser)
  → Stability Tracker + Tier-1 Multilingual Rules (+ optional Tier-2 Delta LLM)
  → Deterministic Schema Validator (never overwrites dispatcher-confirmed fields)
  → Live Dispatch Card (with timestamps, source provenance, & correction history)
  → Dispatcher Verification & Protocol Selection
```

### Key Engineering Choices (streaming ideas adapted for EMS)

1. **Continuous streaming instead of 900ms batch recording:** `src/voice/streamClient.ts` + `src/voice/vad.ts` stream `100 ms` 16kHz PCM16 frames over `/ws/stream`. On real prerecorded audio through ElevenLabs realtime, speech-end to dispatch card is `363 ms` P50 / `390 ms` P95 (see the benchmark section for what is and is not measured).
2. **Incremental stable-clause extraction (`src/engine/streamingPipeline.ts`):** Processes only newly stabilized 3+ word deltas or completed clauses instead of re-sending full conversation history on every word, while keeping caller and dispatcher channels strictly separated.
3. **Correction & epistemic uncertainty handling:**
   - *"Mere papa saans le rahe hain... nahi, mujhe pata nahi chal raha."* → resets breathing to **`UNKNOWN` (requires dispatcher verification)** and logs the retraction.
   - *"Hum Maninagar mein hain... sorry, actually Isanpur mein hain."* → updates proposed location to `Isanpur` while preserving `Maninagar -> Isanpur` in `corrections[]` (and never overwriting a dispatcher-confirmed value).
4. **Contextual vocabulary (`src/engine/vocabulary.ts`):** Covers Gujarat cities/villages, Ahmedabad wards, major 108 hospitals, landmarks in EN/HI/GU, confusable place tie preservation, and medical false-friend guards (*gastric* vs *cardiac*, *coughing* vs *choking*).
5. **Dispatcher Edit-Feedback Loop & Self-Learning District Dictionary (`src/engine/districtDictionary.ts`, `/api/dictionary`):** Inline dispatcher edits (`SET_FIELD`) compute normalized divergence and offer an explicit *"Learn for district"* suggestion pill (never auto-saving phone numbers or clinical claims); approved entries persist to `localStorage` + `data/district-dictionary.json`, boost live ASR keyterm biasing (`getActiveBiasTerms()`), and normalize future calls while keeping proposed locations as `guess` until confirmed.

---

## Measured Benchmarks — kept separate on purpose (`npm run audit:benchmark`)

| Tier | What it measures | Result |
|---|---|---|
| 1. Simulated text over local WebSocket | Our own code overhead only (no audio, no ASR) | first interim `20 ms` P50; extract + validate `1.55 ms` P50 |
| 2. Real prerecorded audio → ElevenLabs `scribe_v2_realtime` | 6 identical clips, 100 ms paced chunks | first interim from audio start `2,585 ms` P50; speech-end → dispatch card `363 ms` P50 / `390 ms` P95 |
| 3. Live microphone / phone line | — | **not run yet** |

Not tested (no credentials): Sarvam AI, Deepgram, Google, Azure. Gujarati ASR quality is therefore unproven. Earlier numbers such as "28.69 ms first interim" came from simulated text, not audio, and are **not** speech latency.

Accuracy: 12 synthetic scenarios and an 18-case set pass after fixes, but that 18-case set was used while fixing, so it is no longer held out. A fresh unseen set is still needed. **Not production-ready.**

---

## Safety by Design

- **Factual fidelity over polished prose:** Low-confidence (`< 0.6`) or `[unclear]` audio is struck through and never fills any field. Hedged claims stay guesses.
- **AI selects IDs only:** Never writes, paraphrases, or generates medical instructions (`src/data/protocol-library.json` is rendered verbatim).
- **Human-in-the-loop:** Locations are never auto-confirmed; contradictions block protocols; AI/WS failures fall back cleanly without blocking manual dispatch.
- **Zero audio retention:** `/ws/stream` keeps PCM buffers strictly in volatile RAM and discards them on commit/close.
- **Abuse limits:** same-origin only for `/api/*` POSTs and `/ws/stream` in production, per-IP and total connection caps, idle-socket timeout, shared daily STT/LLM quotas spent only on valid requests, security headers on every response.

---

## Architecture, Research & Benchmark Reports

- [`docs/01-public-streaming-architecture-study.md`](docs/01-public-streaming-architecture-study.md) — Phase 1 study of publicly published streaming speech architecture (public sources only)
- [`docs/02-existing-architecture-audit.md`](docs/02-existing-architecture-audit.md) — Phase 2 audit of original `HEAD` batch pipeline & bottlenecks
- [`docs/03-streaming-architecture-and-matrix.md`](docs/03-streaming-architecture-and-matrix.md) — Phase 3/5 streaming architecture diagram, ASR comparison matrix, and safety matrix
- [`docs/04-benchmark-and-cost-report.md`](docs/04-benchmark-and-cost-report.md) — Phase 4/6 latency, chunk-sweep, accuracy, live ElevenLabs probe, and Gujarat 108 cost report
- [`docs/05-independent-systems-audit.md`](docs/05-independent-systems-audit.md) — **Independent Systems Audit** (3-tier separation, real MP3->PCM16 ElevenLabs WS vs Batch benchmarks, 18-case held-out eval, VAD acoustic audit, and defect fixes)
- [`docs/06-location-and-handoff.md`](docs/06-location-and-handoff.md) — Location without guessing, simulated crew handoff, care-first layout, escalation watch, 4-case eval
- [`docs/07-stress-test.md`](docs/07-stress-test.md) — Stress test, chaos testing, false-friends guards, and Pan-India coverage hardening
- [`docs/08-desk-memory.md`](docs/08-desk-memory.md) — Desk memory, multi-caller incident linking, and local landmark recall
- [`docs/benchmark-results.json`](docs/benchmark-results.json) (simulated, superseded) & [`docs/audit-results.json`](docs/audit-results.json) — Raw reproducible benchmark & audit JSON outputs
- [`docs/108-Saathi-Pitch-Deck.pdf`](docs/108-Saathi-Pitch-Deck.pdf) & [`docs/demo-script-3min.md`](docs/demo-script-3min.md) — Pitch material

## Optional Environment Variables

See [`.env.example`](.env.example). Every key is optional:
- `SARVAM_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`, or `ASR_PROVIDER` for live streaming ASR over `/ws/stream`.
- `LLM_API_KEY` (+ optional `LLM_API_URL`, `LLM_MODEL`) for Tier-2 schema-constrained delta extraction via `/api/extract`.
