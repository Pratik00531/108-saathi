# Phase 1: Low-Latency Streaming Speech Architecture Study for EMS

> **Scope:** Architectural reference comparing general-purpose voice dictation systems against emergency-dispatch co-pilot requirements for 108 Saathi.

---

## 1. Core Architectural Principles

### 1.1 Streaming Acoustic Capture vs. Fixed 30s Batch Windows
- Standard batch transcription pipelines buffer long audio windows (e.g. 30-second Whisper chunks or stop-and-send HTTP uploads), introducing multi-second end-of-speech latency and stalls during panicked calls.
- Real-time dispatch requires continuous `100 ms` PCM16 audio framing over persistent WebSockets with client-side voice activity detection (VAD), a pre-speech ring buffer, and adaptive hangover so partial transcripts begin streaming before a sentence finishes.

### 1.2 Latency Budget & P99 Tail Discipline
- **End-to-end target:** `< 1,000 ms` from speech completion to Dispatch Card update (`< 200 ms` ASR inference post-commit, `< 200 ms` incremental extraction, minimal network transit).
- **Optimizing P99 over P50:** Median speed means nothing if 5% of calls freeze during an emergency; bounded frame queues, idle-socket sweeps, and pre-warmed upstream WebSocket connections (`warmup` on call start) protect tail latency.
- **Zero-Edit Rate:** Tracking how often dispatchers confirm extracted fields without manual edits measures real-world extraction utility alongside latency.

### 1.3 Contextual Vocabulary Biasing & Incremental Extraction
- Acoustic models alone mis-transcribe local village names, hospital acronyms, and hyper-local landmarks (*"Bavlaa"*, *"Narodaa"*, *"SVP"*, *"GIDC"*).
- Combining persistent regional keyterm biasing (`getActiveBiasTerms`) with a **Self-Learning District Dictionary** improves recognition on subsequent calls without manual prompt engineering.
- Separating ASR from schema-constrained deterministic extraction keeps Tier-1 extraction at `< 2 ms` and `₹0` per call.

---

## 2. Design Contrast: General Dictation vs. 108 Saathi (EMS Safety)

108 Saathi adopts low-latency continuous streaming, contextual biasing, and Zero-Edit Rate tracking, while **explicitly reversing** consumer prose-polishing behavior wherever medical safety demands verbatim ambiguity preservation:

| Dimension | General Dictation | 108 Saathi (Emergency Dispatch Co-Pilot) |
|---|---|---|
| **Primary Goal** | Ready-to-send, polished prose | Factual fidelity, zero fabricated facts, sub-second structured triage |
| **Speech Self-Corrections** | Collapses silently (*"two, wait three"* → *"three"*) | Preserves full correction history (`Maninagar → Isanpur`) and never overwrites dispatcher-confirmed values |
| **Epistemic Uncertainty** | Smooths hesitations into confident text | Retracts uncertain claims to **`UNKNOWN — requires dispatcher verification`** |
| **Unclear / Noisy Audio** | Best-effort clean text guess | Hard confidence gate (`< 0.6` or `[unclear]`): struck through in log, **never** fills dispatch fields |
| **Extraction & Normalization** | Unconstrained prose rewrite | Tier-1 deterministic rules (`< 2 ms`, ₹0) + optional schema-constrained delta extractor (`validateExtractionPatch`) |
| **Contextual Vocabulary** | Contacts, slang, general terms | Pan-India localities, Gujarat/Ahmedabad wards, hospitals, landmarks in EN/HI/GU, medical false-friend guards, and District Dictionary (`localStorage` + `/api/dictionary`) |
| **Human Oversight** | Optional backspace after insertion | Mandatory dispatcher confirmation for urgency overrides, uncertain locations, conflicts, and first-aid cards |
