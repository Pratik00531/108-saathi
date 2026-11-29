# 108 Saathi

> **DEMO – not connected to real emergency services. Protocol content is reference only.**

**A voice-first co-pilot for 108 ambulance dispatchers in India.**
A panicked caller speaks Hindi, Gujarati, English or a mix. 108 Saathi listens, fills the dispatch form while they talk, shows how urgent it looks and why, tells the dispatcher the one question to ask next, and surfaces a pre-approved first-aid card the dispatcher can read to the caller. The dispatcher runs it all by voice. The AI never talks to the caller and never decides alone.

Built for *India Runs on Voice* (Scaler × Wispr Flow), theme: **Healthcare access**.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` or API key is needed.

Live link: deploy free on Render with the included `render.yaml` (Docker, health check on `/api/health`).

Without Docker: `npm install && npm run build && npm start` (or `npm run dev` for development). Run tests with `npm test`.

> Live mic and "Speak command" use the browser's Web Speech API – use **Chrome or Edge**. Demo calls work in any browser.

## The core flow

1. **Call comes in.** Choose **▶ Play demo call** (3 synthetic calls) or **🎙 Live call (mic)** in Hindi/Hinglish, Gujarati or English.
2. **Live transcript.** Caller's original words with time and language tag. Noisy/low-confidence audio is greyed out as *unclear* and is never used.
3. **Dispatch card fills itself.** Incident, patients, conscious, breathing, bleeding, location, callback number. Every field shows:
   🟢 heard clearly · 🟡 guess – check · 🟠 conflict – decide · ⚪ not said yet · 🔵 confirmed by dispatcher, plus the caller's words it came from.
4. **Urgency indicator** (CRITICAL / SERIOUS / STABLE / ASSESSING) with the reasons. Missing facts never produce STABLE. The dispatcher can override.
5. **Ask next.** The single most important missing or conflicting question, in the caller's language (from a fixed question bank).
6. **First-aid reference card.** Selected from a fixed library only when its trigger facts are confirmed. Steps appear only after the dispatcher confirms, in the caller's language, with a "Do NOT" list and source.
7. **Dispatcher voice commands.** Press `/` anywhere, then speak or dictate with **Wispr Flow** into the command bar, or tap an example chip: `khoon confirm`, `saans nahi`, `teen log`, `location galat`, `card padho`, `step ho gaya`, `urgency critical`.
8. **Record of the call.** Every extracted fact, conflict, confirmation, override and step is timestamped.

## Speech engine

Speech becomes text in one of two ways, and the same language rules read the result:

- **ElevenLabs Scribe (real engine, optional).** Put `ELEVENLABS_API_KEY` in `.env` (or the Render dashboard). The server proxies `/api/transcribe`, so the key never reaches the browser, with a per-IP limit for public links. Live calls are cut into utterances on silence and each one is transcribed. Demo calls send each recorded caller clip through the same engine.
- **Browser engine (no key).** Chrome/Edge Web Speech API for live calls. Demo calls fall back to their reference transcript.

In both modes a line reaches the incident tag only after the person finishes speaking; while they speak you see live captions. The rules understand Roman Hinglish, Devanagari and Gujarati script, including digits and spelling variants that speech engines produce. Demo noise is simulated on playback, so a demo line's confidence is the lower of the engine's score and the simulated line quality.

## Safety by design (enforced in code and tests)

- The AI only **selects a card ID**. It never writes, paraphrases or translates medical steps (`src/data/protocol-library.json` is shown exactly as stored).
- Unclear audio never fills a field. Hedged words ("shayad", "કદાચ") make a fact only a guess.
- Guesses and conflicts never trigger a card or urgency. Conflicting statements are kept side by side, never overwritten.
- Location is never auto-confirmed. Fuzzy matches are suggestions; the dispatcher confirms.
- The dispatcher has the final say on every fact, card and urgency.

See `src/engine/__tests__/engine.test.ts` – tests named `SAFETY:` check these rules.

Protocol texts are **drafts** written from public first-aid guidance (sources listed on each card) and are marked *"reference – not clinically validated"*. They need clinical and native-language review before any real use.

## How it works

| Layer | Now (no keys) | Production path |
|---|---|---|
| Speech-to-text | Browser Web Speech API (`hi-IN`, `gu-IN`, `en-IN`) | Control-room call audio stream (CTI) + Indic STT model |
| Fact extraction | Rule-based multilingual lexicon (Hinglish, Devanagari, Gujarati) with negation and hedge handling | Optional LLM extractor (`LLM_API_KEY`) – fills fields only, never medical text |
| Decisions | Deterministic urgency rules, question bank, protocol matcher | Same, clinically reviewed |
| First-aid content | Fixed JSON library | Reviewed and approved by the 108 operator |

```
src/
  engine/      types, lexicon, extractor, caseState (reducer + audit), decisions (urgency, ask-next, protocols)
  voice/       speech (Web Speech wrapper), commands (dispatcher voice commands)
  data/        protocol-library.json, demoCalls.ts (synthetic)
  components/  Transcript, DispatchCard, DecisionPanel
server.mjs     serves the app on port 3000 + /api/config, /api/health
```

## Demo-call voices

The demo calls play recorded voices from `public/audio` (listed in `public/audio/manifest.json`): one call-taker voice across every call, and a different caller voice per call. A call without recordings (currently the English call) plays silently. Caller audio is passed through a telephone band-pass filter with light background noise in the browser, so it sounds like a phone line.

The MP3s live in `public/audio` and are committed, so the app needs no key. To recast or regenerate them, the team sets `ELEVENLABS_API_KEY` in `.env` and runs `node scripts/generate-voices.mjs --find` (browse Indian voices) and then `node scripts/generate-voices.mjs`. Casting is in `scripts/voices.json`. If no recordings are present, demo calls play silently.

## Pitch material

`docs/108-Saathi-Pitch-Deck.pdf` (source `docs/pitch-deck.html`) and `docs/demo-script-3min.md`.

## Not in this prototype

Real telephony, maps and ambulance tracking are out of scope for this round. Demo calls use synthetic data only. Do not use this for real calls or clinical decisions.
