# 108 Saathi — 3-minute demo script (Dec 2026 build)

Target: **2:45–2:55**. Record at 1920×1080, Chrome, browser zoom 100%.

**Before recording**
- `.env` has `ELEVENLABS_API_KEY` (Speech to Text permission). Start with `npm run dev` or `docker compose up --build`.
- Header shows the green stream pill (**Ready** / **Live**), **Display language** (`English` default, switchable to `हिन्दी` or `ગુજરાતી`), **District Dictionary**, and **Auto: EN · HI · GU** (or `Mic: EN (auto → HI)` without a key).
- All 8 demo calls show **Recorded voices** in the *Demo calls* menu (run `node scripts/generate-voices.mjs` once if not).
- Headphones on so call audio doesn't leak into the mic.
- Dry-run each part once, then press the new-call button to start clean.
- Keep the **offline backup video** ready (a full recording of this script, labelled *"Recorded backup"*). Use it only if Wi-Fi or the mic fails, and say so.

---

## 0:00–0:15 · The problem (idle screen)
**Say:** "Gujarat's 108 handles about 5,200 emergencies a day. Callers panic, mix Hindi, Gujarati and English, and give landmarks, not addresses. Often the caller isn't even where the patient is. 108 Saathi is a voice-first co-pilot for the call taker. One rule: AI selects, it never prescribes."

## 0:15–0:50 · Live call, streaming
- Click **Take live call**. Speak as a panicked caller:
  1. "Hello, please help, accident ho gaya hai."
  2. "Mere papa bike se gir gaye, sar se bahut khoon nikal raha hai."
  3. "Hum Maninagar mein hain… sorry, actually Isanpur mein, BRTS bus stand ke paas."
- **Point at:** words appearing *while* you speak, automatic English/Hindi language handling, the tag filling from stable phrases, Bleeding → Heavy, strip turning **Critical**, and the All-India hybrid Esri map showing *Maninagar → Isanpur* as a guess (yellow), never auto-confirmed.
- **Say:** "Self-corrections are kept, not overwritten. Switch the Display language selector once to Hindi or Gujarati to show live protocol/UI localization, then switch back to English."

## 0:50–1:30 · Care first: the patient gets worse
- New call → **Demo calls → Noisy – collapse, breathing changes mid-call**. Let it play.
- **Point at:** the struck-through noisy line ("Too noisy to use"), then the caller saying *"Saans le rahe hain"* and seconds later *"Nahi nahi, ab saans nahi le rahe!"*.
- The **red alert** on top: the caller's words, **"Ask now: Is the patient breathing?"**, and one button.
- Dictate **"saans nahi"**, then **"card padho"** (or press the alert's button) → **Hands-only CPR** opens with **"Say to the caller now · step 1"**. Dictate **"step ho gaya"** → step 2.
- **Say:** "Saathi never switches the card by itself. It shows what the caller said and asks me to re-check. Every CPR step comes word-for-word from a fixed, sourced library."

## 1:30–2:10 · Location without guessing, and after dispatch
- New call → **Demo calls → Hinglish – caller elsewhere, correction after dispatch**.
- **Point at the All-India hybrid map:** *Caller is at Maninagar* (blue) and *Incident at Isanpur · BRTS bus stand* (red) — two places, kept apart, live Esri street tiles (with offline vector fallback), no pin yet.
- Lines marked **[scripted]** run on their own: dispatch sends **v1** (map shrinks to a one-line strip, focus moves to the patient), then the crew tablet goes offline.
- The caller corrects: *"Sorry… accident Vatva mein hua, GIDC gate number 2 ke saamne."* → **"Caller changed the location after dispatch"**.
- Dictate **"correction approve"** → strip turns red: **"Latest correction NOT delivered"**. Dictate **"crew online"** → **"location mil gaya"** → green **"Crew has the latest location"**.

## 2:10–2:25 · Compounding moat: District Dictionary & Zero-Edit Rate
- On the Incident tag, click **Edit** on `Location`, type a district spelling correction (e.g. `Nava Naroda`), and press **Enter** → inline **"Learn for district"** pill appears (**never** triggered for phone numbers or clinical booleans).
- Click **Save to dictionary** → open **District Dictionary** in the top bar to show **Zero-Edit Rate %**, saved local aliases (`localStorage` + `/api/dictionary`), and live ASR keyterm boosting.
- **Say:** "Every dispatcher correction teaches Saathi that district's villages and hospitals—improving recognition on the next call while still keeping proposed locations unconfirmed until a human verifies."

## 2:25–2:50 · Proof and close
- Open **Record of this call**: dispatch, correction, approval, dictionary learn event, and crew acknowledgement are all timestamped.
- **Say:** "519 automated tests across 20 files check our safety rules, false-friend guards, stress corpus, and 123 real voice recordings. Benchmarks stay split honestly: simulated overhead vs. 363 ms post-speech on ElevenLabs audio, with live-phone trials next. It starts with one Docker command, no keys required. 108 Saathi: the call taker decides; Saathi makes sure nothing they hear is lost."

---

**If something goes wrong while recording**
- Mic fails → skip part 1; all 8 demo calls work without a mic.
- No internet → the map falls back cleanly to its offline India vector base and the demo calls are recorded locally; only the live mic stream needs the network.
- Something breaks on stage → switch to the labelled backup video and say it's a recording.
