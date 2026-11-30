# 108 Saathi

> **DEMO – not connected to real emergency services. Protocol content is reference only.**

**A voice-first decision-support co-pilot for 108 ambulance dispatchers in India.**
A panicked caller speaks Hindi, Gujarati, English or a mix, and describes locations by landmarks (*"petrol pump ke peeche, mandir wali gali"*). 108 Saathi listens, fills the incident card while they talk, shows how urgent it looks and why, suggests the single next question in the caller's language, and surfaces a pre-approved first-aid reference card only after dispatcher confirmation. The dispatcher controls everything by voice. **AI selects, it never prescribes** — it never talks to the caller and never decides alone.

Built for *India Runs on Voice* (Scaler × Wispr Flow), theme: **Healthcare access**.

- **Why it matters:** Gujarat 108 handles ~5,200 emergencies/day (~5,900 during Diwali) with ~13 min average response times (~16.5 min rural, ~18.5 min tribal) and logs ~600 cases/day as "unknown problem". Across India, EMRI Green Health Services operates 108 in 14 states/UTs with 14,445 ambulances and 33,000+ emergencies/day.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` or API key is needed to start and run the full app.

- **Live cloud deploy:** Includes [`render.yaml`](render.yaml) for free Render Docker deployment (health check on `/api/health`).
- **Without Docker:** `npm install && npm run build && npm start` (or `npm run dev` for local Vite + API dev).
- **Automated tests:** `npm test` runs 45 unit, safety, and UI QA tests across 4 test suites.

> Demo calls work in any browser. Live calls use the ElevenLabs Scribe engine when `ELEVENLABS_API_KEY` is set; without a key they fall back to the browser's Web Speech API, so use **Chrome or Edge**.

## The core flow

1. **Call comes in.** Open **Demo calls** (4 recorded synthetic calls) or press **Take live call** and speak Hindi, Hinglish, Gujarati or English. Language is detected automatically when the speech engine is active (or Hindi/Hinglish via browser fallback).
2. **Live transcript.** Shows live captions while the caller speaks, then commits the caller's original words with timestamp and language tag. Low-confidence (`< 0.6`) or `[unclear]` audio is struck through and never fills any field.
3. **The incident tag fills itself.** What happened, patients, responsive, breathing, bleeding, location, callback number. Every field clearly marks its state: *Heard clearly*, *Guess, check it*, *Caller said two things* (conflict), *Not said yet*, or *Confirmed by you*, alongside the caller's exact words.
4. **Urgency indicator** (`CRITICAL` / `SERIOUS` / `STABLE` / `ASSESSING`) with explicit reasons. Missing facts never produce `STABLE`. The dispatcher can override at any time.
5. **Ask next.** The single highest-priority missing or conflicting question, in the caller's language (from a fixed question bank, including location read-back).
6. **First-aid reference card.** Selected by card ID from a fixed JSON library only when all of its trigger facts are confirmed. Steps appear only after the dispatcher confirms, in the caller's language, with a "Do NOT" list and source attribution. Mid-call fact changes (e.g. breathing `yes` → `no`) raise an alert to switch cards.
7. **Dispatcher voice commands.** Press `/` anywhere, then dictate with **Wispr Flow** (or speak/type) into the **Tell Saathi** command bar, or tap an example chip: `khoon confirm`, `saans nahi`, `teen log`, `location galat`, `card padho`, `step ho gaya`, `urgency critical`.
8. **Record of the call.** Every extracted fact, conflict, confirmation, override, and ticked step is logged with timestamps.

## Speech engine & optional environment variables

See [`.env.example`](.env.example). Every key is optional:

- **ElevenLabs Scribe v2 (optional real STT):** Set `ELEVENLABS_API_KEY` in `.env` (or your host dashboard) and optionally `STT_DAILY_LIMIT` (default `500`). `server.mjs` proxies `/api/transcribe` so the key never reaches the browser, with per-IP rate limiting and daily quota protection, automatic language detection, and a one-time prior-language retry on short utterances.
- **Browser engine (no keys):** Uses Chrome/Edge Web Speech API for live calls and command mic; demo calls fall back to their reference transcripts.

In both modes a line updates the incident tag only after the speaker finishes; while they speak you see live captions. The extraction rules understand Roman Hinglish, Devanagari, and Gujarati script, including negations, hedge words, digits, and speech-engine spelling variants. Demo noise is simulated on playback, so a demo line's confidence is the lower of the engine score and the simulated line quality.

## Safety by design (enforced in code and tests)

- **AI selects IDs only:** It never writes, paraphrases, translates, or edits medical instructions (`src/data/protocol-library.json` is rendered verbatim).
- **No guessing on noise:** Low-confidence (`< 0.6`) or `[unclear]` audio never fills any field. Hedged statements (*"shayad"*, *"maybe"*, *"કદાચ"*) become guesses only.
- **Conflicts preserved:** Contradictory clear statements are kept side-by-side (`Caller said two things`) and block protocol triggers until the dispatcher decides.
- **Never STABLE by omission:** Default urgency is `ASSESSING`. `STABLE` requires `conscious=yes`, `breathing=yes`, and `bleeding=no` all usable.
- **Location never auto-confirmed:** Fuzzy district/landmark matches stay guesses until read back and confirmed by the dispatcher.

Verified by `npm test` (45 passing tests across `src/engine/__tests__/engine.test.ts` including `SAFETY:` invariants, `src/voice/__tests__/commands.test.ts`, `src/voice/__tests__/transcribe.test.ts`, and `src/__tests__/App.qa.test.tsx`).

Protocol texts are **drafts** adapted from public first-aid guidance (sources listed on each card) and tagged *"reference – not clinically validated"*. They require clinical and native-language sign-off before any real deployment.

## How it works

| Layer | Now (no keys required) | With optional key / production path |
|---|---|---|
| Speech-to-text | Browser Web Speech API (`hi-IN`, `en-IN`) + reference demo transcripts | ElevenLabs Scribe v2 via `/api/transcribe` (`ELEVENLABS_API_KEY`); CTI stream + Indic STT / Bhashini in production |
| Fact extraction | Rule-based multilingual lexicon (Hinglish, Devanagari, Gujarati) with negation, hedge, and landmark handling | Same ₹0 offline rules (an optional LLM extractor could only fill fields, never medical text) |
| Decisions | Deterministic urgency rules, fixed question bank, protocol ID matcher | Same, clinically reviewed |
| First-aid content | Fixed JSON library (`src/data/protocol-library.json`) | Reviewed and approved by the 108 operator |

```
src/
  engine/      types, lexicon, extractor, caseState (reducer + audit), decisions (urgency, ask-next, protocols)
  voice/       transcribe (Scribe client, utterance recorder, lang detection), speech (browser fallback),
               callAudio (Web Audio phone-line filter + playback), commands (dispatcher voice commands)
  data/        protocol-library.json, demo-calls.json, demoCalls.ts (synthetic)
  components/  Transcript, DispatchCard, DecisionPanel, Icon
  __tests__/   App.qa.test.tsx (full UI & safety E2E suite)
public/audio/  recorded demo-call voices + manifest.json
scripts/       dev.mjs, generate-voices.mjs, voices.json
docs/          108-Saathi-Pitch-Deck.pdf, deck/index.html, demo-script-3min.md
server.mjs     serves dist/ on port 3000 + /api/health, /api/config, /api/transcribe
```

## Demo-call voices

The four demo calls (Hinglish, Gujarati, noisy Hindi, Indian English) play recorded voices from `public/audio` (listed in [`public/audio/manifest.json`](public/audio/manifest.json)), made with ElevenLabs Eleven v3 default voices: one call-taker voice (Sarah) across every call, and a different caller voice per call (Liam, Eric, Jessica, Brian). Caller audio passes through a telephone band-pass filter with light background noise in the browser, so it sounds like a phone line.

The MP3s are committed, so the app needs no key to play them. To regenerate: put `ELEVENLABS_API_KEY` in `.env` and run `node scripts/generate-voices.mjs --force` (casting in [`scripts/voices.json`](scripts/voices.json)).

Voices and speech-to-text: [ElevenLabs](https://elevenlabs.io).

## Pitch material

- **Pitch deck PDF:** [`docs/108-Saathi-Pitch-Deck.pdf`](docs/108-Saathi-Pitch-Deck.pdf) (source: [`docs/deck/index.html`](docs/deck/index.html))
- **3-minute demo script:** [`docs/demo-script-3min.md`](docs/demo-script-3min.md)

## Not in this prototype

Real PSTN telephony, maps, and ambulance GPS tracking are deliberately out of scope for this round. Demo calls use synthetic data only. Do not use this prototype for real emergency calls or clinical decisions.
