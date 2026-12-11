# Phase 3 & 5: Streaming Speech Intelligence Architecture & Technology Matrix

---

## 1. Proposed & Implemented Streaming Architecture

```mermaid
flowchart LR
    Mic["Microphone / Call Audio\n(Caller & Dispatcher Channels)"] -->|"16kHz PCM16\n100ms frames"| VAD["Multi-Feature VAD\n(300-3400Hz Bandpass, ZCR,\n200ms Pre-Ring, 350ms Hangover)"]
    VAD -->|"Persistent WebSocket\n/ws/stream (Backpressure Cap: 64)"| GW["Stream Gateway\n(server/streamGateway.mjs)"]
    GW -->|"Contextual Keyterms\n(54 Gujarat/108 Terms)"| ASR["Pluggable Streaming ASR\n(Sarvam / Deepgram / ElevenLabs\n/ Local Sim / Browser Fallback)"]
    ASR -->|"partial_transcript\n& committed_transcript"| Track["Stability Tracker\n(streamingPipeline.ts)"]
    Track -->|"Stable Clause Delta\n(>=3 words or punctuation)"| T1["Tier-1 Multilingual Extractor\n(lexicon.ts + extractor.ts)"]
    Track -.->|"Optional <=750ms Delta\n(when LLM_API_KEY set)"| T2["Tier-2 Delta LLM\n(/api/extract)"]
    T1 --> Val["Schema Validator\n(validator.ts)"]
    T2 -.-> Val
    Val -->|"Corrections, Uncertainty->UNKNOWN,\nNever Overwrites Confirmed"| State["Validated CaseState\n(caseState.ts)"]
    State --> Card["Live Dispatch Card\n+ Evidence + Timestamps"]
    Card --> Disp["Dispatcher Verification\n& Protocol Selection"]
```

---

## 2. Speech Recognition Provider Evaluation Matrix

> **Verification Disclosure:** `ElevenLabs Scribe v2` (batch REST) and `Scribe v2 Realtime` (WebSocket handshake) were live-tested using the workspace `ELEVENLABS_API_KEY`. **Sarvam AI**, **Deepgram Nova-3**, **Google Cloud STT v2 (Chirp 2/3)**, **Azure AI Speech**, and **Whisper Streaming** were evaluated from published technical documentation and specifications because their API keys/GPUs are not present in this environment. Production-ready WebSocket adapters are implemented in `server/asrProviders.mjs` for Sarvam, Deepgram, ElevenLabs, and Local Simulation.

| Provider / Model | Streaming Protocol | Hindi / Gujarati / Hinglish | Contextual Biasing | Published / Observed Latency | Published Pricing (Approx.) | Assessment for 108 Saathi |
|---|---|---|---|---|---|---|
| **Sarvam AI (`Saaras v3 / v4`)** | WebSocket (`wss://api.sarvam.ai/speech-to-text/ws`) | **Best-in-class** for Indian accents, `hi-IN`, `gu-IN`, and Hinglish/Gujarati code-mixing (`auto` LID + code-mix mode) | Prompt/hotword support depending on tier | `< 250 ms` published median | `₹0.38–₹0.49 / min` (~`$0.0045–$0.0058/min`) | **Top production pick for Gujarat 108**; natively built for Gujarati/Hindi code-mixing at lowest INR cost. |
| **ElevenLabs (`Scribe v2 Realtime`)** | WebSocket (`wss://api.elevenlabs.io/v1/speech-to-text/realtime`, `pcm_16000`) | Strong `hi` and `en-IN` (`0.000` WER on English clip); **observed weakness on short Gujarati** (`gujarati-labour/01.mp3` mis-tagged as `ita` and Romanized) | `keyterms` supported in batch REST; realtime WS relies on acoustic/LM context | `446.9 ms` observed WS handshake; `556–993 ms` observed batch REST; `~150 ms` published live | `~$0.0065 / min` (`~$0.39 / hr`) | **Active fallback / English+Hindi live adapter**; works well with our Romanized Gujarati normalizer, though native Gujarati LID lags Sarvam. |
| **Deepgram (`Nova-3` Multilingual)** | WebSocket (`wss://api.deepgram.com/v1/listen`, raw PCM16, `endpointing=300`) | Supports `multi` code-switching for Hindi/English; Gujarati support narrower across tiers | Native `keyterm` query boosting in streaming WS | `~290–300 ms` published streaming | `~$0.0048–$0.0077 / min` (`~$0.29–$0.46 / hr`) | Strong low-cost streaming option for Hinglish/English with native WS `keyterm` biasing. |
| **Google Cloud STT v2 (`Chirp 2 / 3`)** | gRPC / WebSocket (`StreamingRecognize`, `asia-south1` Mumbai) | Mature `hi-IN`, `gu-IN`, `en-IN` regional accent accuracy + telephony 8 kHz tuning | `PhraseSet` adaptation classes | Sub-second streaming (region-dependent) | `~$0.016 / min` (`~$0.96 / hr`) | Strong GCP compliance / 8 kHz PSTN option, ~2.5–3× costlier than Sarvam/Deepgram. |
| **Azure AI Speech** | WebSocket SDK (`hi-IN`, `gu-IN`, `en-IN`) | Mature `hi-IN` & `gu-IN`, historically weaker on heavy background noise/code-mixing | Custom Phrase Lists | Sub-second streaming (occasional regional spikes) | Up to `~$0.026 / min` (`~$1.60 / hr`) | Viable if locked into Azure cloud; higher per-minute cost. |
| **Self-Hosted Whisper (`faster-whisper` / `whisper_streaming`)** | Custom WebSocket + LocalAgreement-2 chunking on GPU | High Whisper Hallucination risk on noisy short bursts; weak Gujarati script vs Indic-tuned models unless fine-tuned | Initial prompt / bias tokens (weaker than Entity-GRPO) | `300–600 ms` on L4/A10G with CTranslate2/TensorRT | Dedicated GPU cost (`~$0.75–$1.50/hr` L4/A10G) | Worthwhile only at high continuous concurrency (`>15–20` simultaneous calls) with Indic fine-tuning (e.g., IndicWhisper). |

---

## 3. Incremental Extraction & Context Design

- **Zero full-history LLM loops:** `StreamingIntelligenceSession` tracks `prevInterim` and `processedPrefix` per `utteranceId`. Only newly stabilized deltas (`>= 3` unchanged words across consecutive partials, or completed clause punctuation) are sent to `extractStableSegment()`, with a 2-word overlap window for clause-local negation.
- **Hybrid Tier-1 + Tier-2:**
  - **Tier-1 (`src/engine/lexicon.ts` + `extractor.ts` + `vocabulary.ts`):** Sub-millisecond deterministic extraction in Roman Hinglish, Devanagari, Gujarati, and English; ₹0 cost; handles negations, epistemic retractions (`UNKNOWN`), self-corrections (`Maninagar -> Isanpur`), and medical false friends (`gastric` vs `cardiac`).
  - **Tier-2 (`/api/extract`, optional):** Runs asynchronously only on finalized caller turns when `LLM_API_KEY` is configured and Tier-1 left gaps, passing only compact field state + the new line (`<= 750 ms` timeout) and validating every output through `validateExtractionPatch()`.

---

## 4. Phase 5 Emergency Safety Compliance

| Requirement | Implementation in 108 Saathi |
|---|---|
| Never remove medically relevant uncertainty | `UNCERTAINTY_RETRACTION_RE` resets retracted vitals to `UNKNOWN`; `HEDGE_RE` forces `status: 'guess'` |
| Never infer a diagnosis | Urgency banner states *"not a diagnosis"*; `validator.ts` blocks diagnostic/dosage strings (`FORBIDDEN_MEDICAL_CLAIM`) |
| Never invent symptoms or locations | Every `Evidence` requires `lineId` + `snippet`; `< 0.6` confidence / `[unclear]` lines are blocked in `isUnclear()` |
| Never auto-dispatch or generate medical instructions | No dispatch API exists; first-aid cards come verbatim from `src/data/protocol-library.json` (`ID` selection only) |
| Never allow AI to speak to caller | AI outputs appear only on dispatcher console (`AskNextPanel` + `ProtocolPanel`) |
| Dispatcher verification & manual override | Locations always stay `guess` until confirmed; conflicts block protocols; inline edit/confirm/clear + voice commands always win |
| AI failure never blocks workflow | WS reconnects with backoff then falls back to Browser Speech; manual inline editing and `SET_FIELD` remain active |
| Protect caller privacy / no audio retention | `streamGateway.mjs` buffers PCM16 purely in volatile RAM (capped at 20 s) and discards on commit/close |
| Permanent simulation banner | Fixed top banner: `"DEMO — Not connected to real emergency services. Protocol content is reference only."` |
