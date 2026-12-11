# Phase 1: Public Streaming Architecture Study (public sources only)

> **Scope & Epistemic Hygiene:** This is a study of PUBLICLY published material only — no product was decompiled, probed or reverse-engineered. This report synthesizes public engineering blogs, infrastructure partner case studies, and leadership interviews from Wispr Flow (Wispr Advanced Interfaces Lab). Findings are strictly separated into **Verified Public Findings**, **Engineering Hypotheses**, and **Proprietary / Unavailable Information**. No internal implementation details are invented.

---

## 1. Verified Public Findings

### 1.1 Canto Speech Recognition Models (Canto-1 and Canto-2)
- **Purpose-built replacement for 30s batch Whisper:** Standard Whisper architectures operate on fixed 30-second audio windows with irregular beam-search decoding, creating streaming friction and high end-of-speech latency. Wispr Advanced Interfaces Lab built **Canto-1** and **Canto-2** specifically for real-world, spontaneous dictation ([Wispr Flow Engineering Blog](https://wisprflow.ai)).
- **Model scaling & multilingual expansion:** **Canto-2** is **10× larger than Canto-1**, trained on a broad mix of English and multilingual speech spanning **14+ languages** and noisy consumer microphones (laptops, earbuds, street/office noise, overlapping speech).
- **Contextual biasing via Entity-GRPO & Attention Shaping:** Rather than naive prompt-stuffing alone, Wispr trained Canto-2 with **Entity-GRPO (Group Relative Policy Optimization)** and an **Attention Shaping reward**. Publicly reported benchmarks state this increased hard contextual term recovery from **41% (Canto-1) to 69% (Canto-2)** while controlling false-slip rates (avoiding forcing dictionary words when they were not spoken).

### 1.2 Latency Budget & P99 Engineering Discipline
- **End-to-end target:** Wispr Flow engineers for a **700 ms – 1,000 ms** total latency budget from speech completion to formatted output delivery:
  - **ASR inference:** `< 200 ms`
  - **LLM post-processing / formatting:** `< 200 ms`
  - **Global networking transit:** `~200 ms`
- **P99 over P50:** In the Baseten infrastructure case study, CTO **Sahaj Garg** emphasized optimizing for the **p99 experience of the p99 user** rather than median (p50) Time-to-First-Token (TTFT), because occasional tail spikes break user flow and push people back to typing ([Baseten Case Study](https://www.baseten.co)).
- **Measured rollout impact:** After deploying the Canto pipeline, Wispr Flow reported a **54% reduction** in "slow dictations" (`> 1 second` after speech stops).
- **Quality KPI:** Wispr tracks **Zero-Edit Rate** (targeting **~81%**), measuring how often dictated text is inserted directly without manual user backspaces.

### 1.3 Fine-Tuned LLM Post-Processing & Context Conditioning
- **ASR → Fine-tuned LLM → Context Injection:** Wispr Flow separates acoustic transcription (Canto) from semantic cleanup and formatting (fine-tuned open-weight LLMs, including Llama-family models).
- **Post-processing behaviors:** The LLM strips filler words (*"um"*, *"uh"*), collapses spoken self-corrections (*"meet at two—no wait, three"* → *"meet at three"*), applies punctuation, and formats lists/paragraphs.
- **Screen & Application Context Awareness:** The desktop/mobile client inspects active application metadata and accessibility context (e.g., Slack vs Gmail vs WhatsApp vs IDE) to adapt tone, capitalization, and proper-noun spelling (pulling names/identifiers visible on screen and from user personal dictionaries).

### 1.4 GPU Inference & Model-Serving Infrastructure
- **Baseten + TensorRT-LLM:** Wispr Flow runs private, dedicated deployments on **Baseten** backed by NVIDIA **TensorRT-LLM** on dedicated A100/H100 GPU clusters (e.g., AWS P4d/P5 class nodes) with VPC isolation ([Baseten](https://www.baseten.co), [NVIDIA TensorRT-LLM](https://developer.nvidia.com/tensorrt-llm)).
- **Zero cold-starts:** Scale-to-zero serverless pools are avoided for the latency-critical hot path; GPUs remain continuously warm with compiled TensorRT-LLM engines using continuous in-flight batching, optimized KV-cache paging, and FP8 quantization on Hopper GPUs.

---

## 2. Engineering Hypotheses (Inferred from Public Disclosures)

1. **Continuous WebSocket Audio Framing + Pre-Speech Buffering:** To achieve `< 200 ms` post-speech ASR latency globally, the desktop/mobile client must stream small PCM/Opus frames continuously over persistent WebSockets (or WebRTC) while the user holds the dictation key, using client-side VAD/energy gating and a pre-speech ring buffer so inference runs incrementally before the key is released.
2. **Speculative / Overlapping Prefill:** Given `< 200 ms` LLM formatting budgets on Llama-class models, the post-processing LLM likely receives incremental ASR hypotheses or begins context prefill (system prompt + screen context + dictionary KV cache) while the user is still speaking, leaving only a short delta decode at speech end.
3. **Dual-Tier Vocabulary Conditioning:** Contextual terms appear both inside Canto-2's attention-shaped acoustic decoding (via Entity-GRPO) and as explicit lexical hints in the LLM post-processing prompt to catch residual homophones.
4. **Adaptive End-of-Utterance / Key-Release Commit:** On desktop push-to-talk, key-release acts as an exact commit boundary; in hands-free/continuous modes, neural VAD + turn-prediction avoids waiting 800–1000 ms of fixed silence.

---

## 3. Proprietary / Unavailable Information

The following internal details are **not publicly disclosed** and cannot be verified externally:
- Exact parameter counts, encoder/decoder layer topologies, and training corpus sizes of Canto-1 and Canto-2.
- Exact quantization formats, speculative decoding draft models, and TensorRT-LLM engine build flags used in production.
- Exact client-side VAD model weights, acoustic frame size (`ms`), and noise-suppression DSP filter architecture.
- Exact training dataset mix, reward weights for Entity-GRPO, and proprietary evaluation benchmarks for multilingual code-switching.

---

## 4. Architectural Adaptation: Wispr Flow vs. 108 Saathi

108 Saathi adopts Wispr Flow's **low-latency streaming, contextual biasing, and p99 mindset**, while **explicitly reversing** Wispr's prose-polishing philosophy wherever medical safety demands verbatim ambiguity preservation:

| Dimension | Wispr Flow (Dictation) | 108 Saathi (Emergency Dispatch Co-Pilot) |
|---|---|---|
| **Primary Goal** | Ready-to-send, polished prose (`Zero-Edit Rate`) | Factual fidelity, zero fabricated facts, sub-second structured triage |
| **Speech Self-Corrections** | Collapses silently (*"two, wait three"* → *"three"*) | Preserves full correction history (`Maninagar → Isanpur`) and never overwrites dispatcher-confirmed values |
| **Epistemic Uncertainty** | Smooths hesitations into confident text | Retracts uncertain claims to **`UNKNOWN — requires dispatcher verification`** |
| **Unclear / Noisy Audio** | Best-effort clean text guess | Hard confidence gate (`< 0.6` or `[unclear]`): struck through in log, **never** fills dispatch fields |
| **Post-Processing LLM** | Unconstrained prose rewrite (fine-tuned Llama) | Tier-1 deterministic rules (`< 1 ms`, ₹0) + optional schema-constrained delta extractor (`validateExtractionPatch`) |
| **Contextual Vocabulary** | Personal contacts, Slack handles, code identifiers | Gujarat/Ahmedabad wards, villages, hospitals, landmarks, EN/HI/GU aliases, medical false-friend guards |
| **Human Oversight** | Optional backspace after insertion | Mandatory dispatcher confirmation for urgency overrides, uncertain locations, conflicts, and first-aid cards |
