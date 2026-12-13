# 108 Saathi

> **DEMO — Not connected to real emergency services. Protocol content is reference only.**

**108 Saathi** is a real-time voice-first decision-support co-pilot for **108 / 112 emergency ambulance dispatchers** in India.

Panicked callers speak Hindi, Gujarati, English, or code-mixed dialects, describe places by landmarks (*"petrol pump ke peeche, Scaler campus ke paas"*), and report multiple injured victims at once. 108 Saathi listens to the live call, fills a structured **Incident Tag**, breaks down multi-victim calls per person (`Awake`, `Breathing`, `Bleeding`), extracts clean **English** location entities onto an All-India map, recommends **ALS vs. BLS** ambulances using MPDS / 108 EMRI clinical determinants with nearest 108 base ETA and receiving hospital ER pre-alerts, and unlocks pre-approved first-aid reference cards only after human confirmation.

**Core principle:** *"AI selects and structures — it never talks to the caller and never prescribes."*

---

## Quick Start (One Command, Zero Keys Required)

```bash
docker compose up --build
```

Open **http://localhost:3000**. The full application starts and works out of the box **without** a `.env` file or any secret API keys (falling back to browser speech recognition and the built-in multilingual triage engine).

### Local Development & Phone-to-Desk Call Mode

```bash
npm install
npm run dev     # Vite frontend (:3000) + Node API & WebSocket gateway (:3001)
npm test        # 552 automated unit, safety, stress, and UI tests (26 test suites)
npm run build   # TypeScript check + production Vite build
npm start       # Production server on http://localhost:3000
```

To take a live call from a real smartphone (scanning a QR code on the dispatcher laptop):

```bash
npm run phone
```

*(Requires `cloudflared` installed for a free HTTPS tunnel so mobile browsers allow microphone access, plus `SARVAM_API_KEY` or `ELEVENLABS_API_KEY` in `.env`. On a deployed HTTPS URL such as Render, click **Phone call** directly.)*

---

## Core Capabilities

1. **Multilingual Live Call Transcription & Noise Guard**
   - Streams `100 ms` `16 kHz` PCM16 audio over `/ws/stream` with multi-feature voice activity detection (180–3800 Hz speech-band filtering) and pluggable ASR adapters (**Sarvam `saaras:v3`**, **ElevenLabs `scribe_v2`**, **Deepgram**, or zero-key **Browser Speech**).
   - Phone caller mode (`/caller`) includes a **Speaker-Range / Far-Field Mic Boost** (`+9 dB` Web Audio pre-amp + brickwall compressor/limiter) and bidirectional hang-up sync between phone and dispatcher desk.
   - Low-confidence (`< 0.6`) or `[unclear]` segments are flagged and never populate medical fields.

2. **Structured Incident Tag & Multi-Patient Triage Table**
   - Captures `What happened`, `Patients`, `Responsive`, `Breathing`, `Bleeding`, `Location`, and `Callback number` incrementally while the caller speaks.
   - **Multi-casualty per-patient breakdown:** When `≥ 2` victims are involved, expands into a `Patient 1..N` START/MPDS table (`Awake` | `Breathing` | `Bleeding` | `Priority`), distinguishing subsets (*"चारों में से दो लोग..."*, *"बाकी दो लोग..."*, *"एक का पैर कट चुका है"*) without false headcount conflicts and applying worst-victim priority for triage.
   - **Clean English Location Hierarchy:** Translates Indic landmark nouns/prepositions and strips conversational filler so the Incident Tag and map always display clean English location entities (`Electronic City · Bengaluru · Wipro · behind Scaler New campus`).

3. **MPDS / 108 EMRI `ALS` vs. `BLS` Dispatch, Nearest ER & Simultaneous Hospital Pre-Alert**
   - Deterministically recommends **ALS** (MPDS Echo/Delta: not breathing, airway distress, unconsciousness, heavy bleeding / major extremity trauma, cardiac, stroke, poisoning, or multi-casualty trauma) vs. **BLS** (MPDS Bravo/Alpha: conscious, breathing, stable transport), with 1-click and voice-command override (`"dispatch ALS"`, `"dispatch BLS"`).
   - Computes offline Haversine distance and realistic road ETA from mapped **108 standby bases** and **government/tertiary emergency hospitals** across Ahmedabad, Gujarat, and major Indian metros (with automatic local district fallback).
   - Confirming dispatch notifies both the **simulated ambulance crew tablet** (versioned location pin `v1, v2...` with offline/ack tracking) and sends a simultaneous **Hospital ER Pre-Alert** specifying resuscitation/ICU beds and trauma bays required.

4. **Self-Learning District Dictionary & Zero-Edit Rate**
   - Inline dispatcher corrections to misheard local place names offer a 1-click **"Learn for district"** prompt (`localStorage` + `/api/dictionary`), dynamically biasing future live ASR sessions and tracking the session **Zero-Edit Rate** (while blocking phone numbers and clinical terms from entering the dictionary).

5. **Safety-Gated First-Aid Reference Cards**
   - Selects card IDs strictly from [`src/data/protocol-library.json`](src/data/protocol-library.json) (never generating or paraphrasing medical advice).
   - Steps remain locked until the dispatcher confirms (`"read card"` / `"card padho"`), can be switched cleanly across **English**, **हिन्दी**, and **ગુજરાતી**, and an **Escalation Watch** alerts the dispatcher if a vital worsens mid-call.

---

## Optional Environment Variables

Copy [`.env.example`](.env.example) to `.env` if you want server-side streaming speech-to-text or optional Tier-2 LLM delta extraction. Every key is optional:

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Sarvam AI `saaras:v3` streaming & REST speech-to-text (Hindi, Gujarati, Indian English) |
| `ELEVENLABS_API_KEY` | ElevenLabs `scribe_v2` realtime & batch speech-to-text |
| `DEEPGRAM_API_KEY` | Deepgram Nova-3 streaming speech-to-text |
| `ASR_PROVIDER` | Optional override (`sarvam-streaming`, `elevenlabs-realtime`, `deepgram-streaming`, `local-stream-sim`) |
| `LLM_API_KEY` | Optional schema-validated Tier-2 delta field extractor (`/api/extract`; never generates medical advice) |
| `STT_DAILY_LIMIT` | Daily server STT quota guard for public deployments (default `500`) |

---

## Project Structure

```text
server.mjs                  Node HTTP static + API server (/api/health, /api/config, /api/transcribe, /api/dictionary, /api/geocode)
server/
  streamGateway.mjs         Hardened /ws/stream WebSocket gateway, phone-desk room pairing, origin & rate guards
  asrProviders.mjs          Sarvam, ElevenLabs, Deepgram & local simulation streaming adapters
  districtDictionary.mjs    Server-persisted District Dictionary & dynamic ASR keyterm biasing
src/
  engine/                   Deterministic multilingual extraction, multi-victim triage, location model, handoff & safety validator
  data/                     Pre-approved protocol library, All-India area gazetteer, 108 bases & tertiary ER dataset, demo calls
  voice/                    WebSocket PCM16 client, far-field phone mic pre-amp/VAD, Web Speech fallback & voice command parser
  components/               Dispatcher console UI (Transcript, DispatchCard, HandoffPanel, DecisionPanel, CallerPage, DictionaryDrawer)
```
