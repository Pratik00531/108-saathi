# 108 Saathi — 3-minute demo script

Target: **2:45–2:55**. Record at 1920×1080, browser zoom 100%, Chrome.

**Before recording**
- `.env` has `ELEVENLABS_API_KEY` (with Speech to Text permission). Run `npm run dev` or `docker compose up --build`.
- Footer must read **Speech engine: ElevenLabs scribe_v2**; header must read **Language: automatic**.
- Wispr Flow running. Headphones on so the demo audio doesn't leak into the mic.
- Do one dry run of each part; then click the new-call button to start clean.

---

## 0:00–0:20 · The problem (idle screen)
**Say:** "Gujarat's 108 handles about 5,200 emergencies a day, and around 600 a day end up logged as 'unknown problem'. Callers panic, switch between Hindi, Gujarati and English, and give landmarks, not addresses. The call taker has to listen, translate and type, all at once. This is 108 Saathi: a voice-first co-pilot for that call taker. One rule: AI selects, it never prescribes."

## 0:20–1:10 · A real live call, real speech engine
- Click **Take live call**. Speak as a panicked caller, switching language on purpose:
  1. "Hello, please help, there's been an accident." (English)
  2. "Mere papa bike se gir gaye, sar se bahut khoon nikal raha hai." (Hinglish)
  3. "Woh uth nahi rahe… Naroda mein, petrol pump ke peeche." (Hindi)
- **Point at:** the red wave while you speak, the tag staying empty until you stop, then each line arriving with its language label (English / Mixed / Hindi) and *ElevenLabs scribe_v2*. Bleeding → Heavy, Responsive → Unconscious, the strip fills red: **Critical**. Location stays yellow (a guess).
- **Say:** "No language picker. The engine detects the language on every sentence, and Saathi only updates the tag after the caller finishes. Location is never auto-confirmed."

## 1:10–1:50 · Hands-free with Wispr Flow
- Press `/`, dictate with Wispr Flow: **"location confirm"** → blue. **"card padho"** → Severe bleeding steps open in the caller's language with the *Do NOT* list and source. **"step ho gaya"** → step 1 ticks.
- **Say:** "I never touched the form. And the first-aid text isn't written by AI. It comes word for word from a fixed, sourced library. The AI only picks which card."

## 1:50–2:30 · When the caller contradicts themself
- **Demo calls → Noisy – collapse, breathing changes mid-call.** Let it play (recorded voices, phone-line sound, background noise).
- **Point at:** the struck-through noisy line ("Too noisy to use"), then breathing turning orange: **Caller said two things**, and the card panel saying *settle the conflict first*.
- Dictate **"saans nahi"** → breathing confirmed → **Hands-only CPR** card appears.
- **Say:** "Noise is ignored, and a contradiction is never silently overwritten. Saathi stops and lets the human decide."

## 2:30–2:50 · Proof and close
- Open **Record of this call** at the bottom.
- **Say:** "Every fact, conflict and confirmation is timestamped. 45 automated tests check the safety rules. It starts with one Docker command, and with no key it still runs on the browser's speech engine. 108 Saathi: the call taker decides, Saathi makes sure nothing they hear is lost."

---

**If something goes wrong while recording:** the demo calls work without a mic; the English call (Demo calls menu) shows the choking card in English.
