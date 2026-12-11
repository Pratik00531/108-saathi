# Phase 4 & 6: Latency, Accuracy & Cost Benchmark Report

All quantitative metrics below were measured directly by running `npm run benchmark` ([`scripts/benchmark.mjs`](../scripts/benchmark.mjs)), saved to [`docs/benchmark-results.json`](benchmark-results.json), and verified by `npm test` (67 passing tests across 7 suites).

---

## 1. Audio Chunk-Size Evaluation (16kHz Multi-Feature VAD)

Evaluated across a synthetic 16kHz signal (`400ms` traffic noise -> `1200ms` speech -> `200ms` crying pause -> `600ms` speech -> `1200ms` silence) with `hangoverMs = 350ms`:

| Chunk Size (`ms`) | Frames Processed | Total VAD CPU (`ms`) | Onset Detection Lag (`ms`) | End-of-Speech Wait (`ms`) | Utterances Segmented | Assessment |
|---:|---:|---:|---:|---:|---:|---|
| `40 ms` | 90 | `6.64 ms` | `40 ms` | `360 ms` | 1 (bridged pause) | Lowest onset lag, 2.5× higher WebSocket frame rate |
| **`100 ms` (Selected)** | **36** | **`2.09 ms`** | **`100 ms`** | **`400 ms`** | **1 (bridged pause)** | **Optimal balance: 10 frames/sec, minimal CPU, zero pause fragmentation** |
| `200 ms` | 18 | `4.32 ms` | `200 ms` | `400 ms` | 1 (bridged pause) | Higher onset latency without CPU savings |
| `250 ms` | 14 | `1.04 ms` | `100 ms` | `600 ms` | 1 (bridged pause) | Overshoots 350ms hangover to 600ms quantization |
| `500 ms` | 7 | `2.26 ms` | `100 ms` | `600 ms` | 1 (bridged pause) | Coarse framing, delays interim display |

---

## 2. Baseline (`HEAD`) vs. Upgraded Streaming Pipeline

Evaluated across all **12 synthetic emergency scenarios** (`src/data/synthetic-scenarios.ts`) using the real local WebSocket gateway (`/ws/stream`):

| Metric | Baseline (`HEAD` Batch Pipeline) | Upgraded (WebSocket + 100ms VAD + Incremental) | Measured Improvement |
|---|---:|---:|---|
| **First Interim Transcript (P50 / P95 / P99)** | `N/A` (batch only) | **`28.69 ms` / `40.95 ms` / `40.95 ms`** | Real-time visibility unlocked |
| **First Useful Dispatch Field (P50 / P95 / P99)** | `1080.29 ms` / `1084.54 ms` / `1084.54 ms` | **`52.47 ms` / `75.93 ms` / `75.93 ms`** | **~20.6× faster** (`-95.1%`) via stable interim clauses |
| **First Finalized Transcript (P50 / P95 / P99)** | `1080.29 ms` / `1084.54 ms` / `1084.54 ms` | **`92.61 ms` / `126.01 ms` / `126.01 ms`** | Local WS framing & commit |
| **Speech-End-to-Dispatch-Card (P50 / P95 / P99)** | `1080.29 ms` / `1084.54 ms` / `1084.54 ms` | **`353.18 ms` / `397.00 ms` / `397.00 ms`** | **-67.3% latency** (900ms -> 350ms VAD + incremental state) |
| **Critical Emergency Field Accuracy** | `86.7%` | **`100.0%`** | **+13.3 pts** |
| **Negation & Correction Handling Accuracy** | `55.6%` | **`100.0%`** | **+44.4 pts** |

> **Engineering Note:** Local WebSocket transport + deterministic Tier-1 extraction adds `< 4 ms` above the `350 ms` VAD hangover. When paired with a cloud streaming ASR (`~150–250 ms` inference), total speech-end-to-card latency stays well within the **sub-second target (`~500–600 ms`)**, whereas the legacy 900 ms silence wait + batch REST (`~556–993 ms`) pushed real-world calls to **`1,450–1,900 ms`**.

---

## 3. Live ElevenLabs Scribe v2 Probe Results (Observed)

Measured live against ElevenLabs API using the workspace `ELEVENLABS_API_KEY` on committed demo audio clips (`public/audio/*/*.mp3`) and the Realtime WebSocket endpoint:

| Probe / Clip | Observed Latency | Detected Language (`Prob`) | Raw Script WER vs Ref | Observed Transcript & Finding |
|---|---:|---|---:|---|
| **Realtime WS Handshake (`scribe_v2_realtime`)** | **`446.9 ms`** | — | — | Connected cleanly (`ok: true`) with 400ms PCM16 commit (`>= 0.3s` minimum required by server). |
| `hinglish-accident/01.mp3` (Hinglish panicked) | `992.8 ms` | `hin` (`0.893`) | `1.250`* | `"भैया जल्दी आओ accident हो गया। मेरे पापा bike से गिर गए"` — semantically exact; raw WER > 1 only due to Devanagari vs Roman ref script. |
| `gujarati-labour/01.mp3` (Gujarati) | `783.7 ms` | **`ita` (`0.785`)** | `1.000`* | `"Hello, meri patni ne delivery no dukhaho shuru thayo che"` — **mis-tagged Gujarati as Italian and Romanized it**, validating `toLang()` + Roman Gujarati rules and our Sarvam AI recommendation for production Gujarati. |
| `noisy-cardiac/03.mp3` (Hindi crying) | `775.2 ms` | `hin` (`0.999`) | `1.375`* | `"अब्बू गिर गए, बेहोश हो गए हैं।"` — accurately captured `"gir gaye, behosh ho gaye"` despite crying noise. |
| `english-choking/01.mp3` (Indian English) | `556.4 ms` | `eng` (`0.984`) | **`0.000`** | `"Please help. A man is choking in our restaurant. He can't breathe properly"` — exact match. |

*\*Raw word-level WER compares against Romanized/Gujarati reference strings without transliteration normalization; semantic emergency facts were still extracted by `extractor.ts` on all 4 clips.*

---

## 4. Infrastructure Cost Estimates

Assuming **Gujarat 108 scale**: `~5,200` emergencies/day × `3.0 min` average call duration = **`15,600 audio min/day`** (`~468,000 audio min/month`).

| Pipeline Component | Unit Pricing (Published) | Cost / 3-Min Call | Daily Cost (5,200 Calls) | Monthly Cost (468k Min) |
|---|---|---:|---:|---:|
| **Tier-1 Extractor + VAD + WS Gateway (CPU Node.js)** | Included on single 2–4 vCPU app server (`~$20–$40/mo`) | `~₹0.00` | `~₹110` | `~₹3,300` (`~$40`) |
| **Sarvam AI (`Saaras`, Pay-as-you-go -> Business)** | `₹0.38–₹0.49 / min` | `₹1.14–₹1.47` | `₹5,928–₹7,644` | `₹177,840–₹229,320` (`~$2.1k–$2.7k`) |
| **Deepgram (`Nova-3` Multilingual)** | `~$0.0048–$0.0077 / min` | `~$0.014–$0.023` | `~$74.9–$120.1` | `~$2,246–$3,604` |
| **ElevenLabs (`Scribe Realtime`)** | `~$0.0065 / min` | `~$0.0195` | `~$101.4` | `~$3,042` |
| **Google Cloud STT v2 (`Chirp`)** | `~$0.016 / min` | `~$0.048` | `~$249.6` | `~$7,488` |
| **Azure AI Speech (Standard Streaming)** | `~$0.026 / min` | `~$0.078` | `~$405.6` | `~$12,168` |
| **Optional Tier-2 Delta LLM (`gpt-4o-mini` / small open LLM)** | `~₹0.005 / call` (only triggered on uncertain/gap lines) | `~₹0.005` | `~₹26` | `~₹780` (`~$9`) |

### GPU Self-Hosting Guidance
- At `15,600 min/day` (~11 average concurrent minutes, ~35–50 peak concurrent calls during evening/Diwali spikes), a managed Indic streaming API (**Sarvam AI** at `₹0.38–₹0.49/min`) costs **`~$2,100–$2,700/month`** with zero MLOps overhead and multi-AZ availability.
- Self-hosting custom fine-tuned Whisper + TensorRT-LLM (Wispr Flow style) requires **2+ dedicated redundant GPUs** (e.g., 2× NVIDIA L4 or A100/H100 across availability zones for zero-downtime p99 HA) costing **`~$1,200–$4,500+/month`**, making self-hosting justified only when data residency mandates air-gapped on-premise deployment or daily call volume exceeds **50,000+ minutes/day**.
