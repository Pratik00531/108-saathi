# 108 Saathi

> **DEMO — Not connected to real emergency services. Protocol content is reference only.**

**A real-time streaming speech intelligence co-pilot for 108 ambulance dispatchers in India — inspired by Wispr Flow's low-latency contextual pipeline, built with strict emergency factual fidelity.**

A panicked caller speaks Hindi, Gujarati, English or a mix, corrects themselves mid-sentence, and describes locations by landmarks (*"petrol pump ke peeche, mandir wali gali"*). 108 Saathi streams audio continuously over WebSockets (`100 ms` PCM16 frames), filters traffic/background noise with multi-feature VAD, extracts facts **incrementally from stable clauses while the caller is still speaking**, preserves self-corrections and uncertainty (`UNKNOWN` instead of guessing), and surfaces pre-approved first-aid reference cards only after dispatcher confirmation. **AI selects, it never prescribes** — it never talks to the caller and never decides alone.

---

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` or API key is needed to start and run the full app.

- **Local dev:** `npm install && npm run dev` (Vite on `:3000` + API/WebSocket server on `:3001`)
- **Production build & start:** `npm run build && npm start`
- **Automated tests:** `npm test` (**67 passing tests** across 7 suites, including all 12 synthetic emergency scenarios)
- **Latency & accuracy benchmarks:** `npm run benchmark` (writes [`docs/benchmark-results.json`](docs/benchmark-results.json))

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

### Key Engineering Upgrades (Wispr Flow Principles Adapted for EMS)

1. **Continuous streaming instead of 900ms batch recording:** `src/voice/streamClient.ts` + `src/voice/vad.ts` stream `100 ms` 16kHz PCM16 frames over `/ws/stream`, cutting speech-end-to-card P50 latency from `1080.29 ms` to `353.18 ms` and delivering the first useful dispatch field in `52.47 ms` P50 while the caller is still speaking.
2. **Incremental stable-clause extraction (`src/engine/streamingPipeline.ts`):** Processes only newly stabilized 3+ word deltas or completed clauses instead of re-sending full conversation history on every word, while keeping caller and dispatcher channels strictly separated.
3. **Correction & epistemic uncertainty handling:**
   - *"Mere papa saans le rahe hain... nahi, mujhe pata nahi chal raha."* → resets breathing to **`UNKNOWN` (requires dispatcher verification)** and logs the retraction.
   - *"Hum Maninagar mein hain... sorry, actually Isanpur mein hain."* → updates proposed location to `Isanpur` while preserving `Maninagar -> Isanpur` in `corrections[]` (and never overwriting a dispatcher-confirmed value).
4. **Contextual vocabulary (`src/engine/vocabulary.ts`):** Covers Gujarat cities/villages, Ahmedabad wards, major 108 hospitals, landmarks in EN/HI/GU, confusable place tie preservation, and medical false-friend guards (*gastric* vs *cardiac*, *coughing* vs *choking*).

---

## Measured Benchmark Highlights (`npm run benchmark`)

| Metric | Baseline (`HEAD` Batch) | Upgraded (Streaming Pipeline) |
|---|---:|---:|
| First Interim Transcript (P50 / P95) | `N/A` | `28.69 ms` / `40.95 ms` |
| First Useful Dispatch Field (P50 / P95) | `1080.29 ms` / `1084.54 ms` | `52.47 ms` / `75.93 ms` |
| Speech-End-to-Dispatch-Card (P50 / P95) | `1080.29 ms` / `1084.54 ms` | `353.18 ms` / `397.00 ms` |
| Critical Emergency Field Accuracy (12 scenarios) | `86.7%` | `100.0%` |
| Negation & Self-Correction Accuracy | `55.6%` | `100.0%` |

---

## Safety by Design

- **Factual fidelity over polished prose:** Low-confidence (`< 0.6`) or `[unclear]` audio is struck through and never fills any field. Hedged claims stay guesses.
- **AI selects IDs only:** Never writes, paraphrases, or generates medical instructions (`src/data/protocol-library.json` is rendered verbatim).
- **Human-in-the-loop:** Locations are never auto-confirmed; contradictions block protocols; AI/WS failures fall back cleanly without blocking manual dispatch.
- **Zero audio retention:** `/ws/stream` keeps PCM buffers strictly in volatile RAM and discards them on commit/close.

---

## Architecture, Research & Benchmark Reports

- [`docs/01-wispr-flow-research.md`](docs/01-wispr-flow-research.md) — Phase 1 Wispr Flow reverse engineering report (Canto-1/2, Entity-GRPO, Baseten + TensorRT-LLM, p99 latency budgeting)
- [`docs/02-existing-architecture-audit.md`](docs/02-existing-architecture-audit.md) — Phase 2 audit of original `HEAD` batch pipeline & bottlenecks
- [`docs/03-streaming-architecture-and-matrix.md`](docs/03-streaming-architecture-and-matrix.md) — Phase 3/5 streaming architecture diagram, ASR comparison matrix, and safety matrix
- [`docs/04-benchmark-and-cost-report.md`](docs/04-benchmark-and-cost-report.md) — Phase 4/6 latency, chunk-sweep, accuracy, live ElevenLabs probe, and Gujarat 108 cost report
- [`docs/05-independent-systems-audit.md`](docs/05-independent-systems-audit.md) — **Independent Systems Audit** (3-tier separation, real MP3->PCM16 ElevenLabs WS vs Batch benchmarks, 18-case held-out eval, VAD acoustic audit, and defect fixes)
- [`docs/benchmark-results.json`](docs/benchmark-results.json) & [`docs/audit-results.json`](docs/audit-results.json) — Raw reproducible benchmark & audit JSON outputs
- [`docs/108-Saathi-Pitch-Deck.pdf`](docs/108-Saathi-Pitch-Deck.pdf) & [`docs/demo-script-3min.md`](docs/demo-script-3min.md) — Pitch material

## Optional Environment Variables

See [`.env.example`](.env.example). Every key is optional:
- `SARVAM_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`, or `ASR_PROVIDER` for live streaming ASR over `/ws/stream`.
- `LLM_API_KEY` (+ optional `LLM_API_URL`, `LLM_MODEL`) for Tier-2 schema-constrained delta extraction via `/api/extract`.
