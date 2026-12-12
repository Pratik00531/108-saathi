# 108 Saathi — 3-minute demo script (Dec 2026 build)

Target: **2:45–2:55**. Record at 1920×1080, Chrome, browser zoom 100%.

**Before recording**
- `.env` has `ELEVENLABS_API_KEY` (Speech to Text permission). Start with `npm run dev` or `docker compose up --build`.
- Header shows the green stream pill (**connected**) and **Language: automatic**.
- All 7 demo calls show **Recorded voices** in the *Demo calls* menu (run `node scripts/generate-voices.mjs` once if not).
- Wispr Flow running. Headphones on so call audio doesn't leak into the mic.
- Dry-run each part once, then press the new-call button to start clean.
- Keep the **offline backup video** ready (a full recording of this script, labelled *"Recorded backup"*). Use it only if Wi-Fi or the mic fails, and say so.

---

## 0:00–0:15 · The problem (idle screen)
**Say:** "Gujarat's 108 handles about 5,200 emergencies a day. Callers panic, mix Hindi, Gujarati and English, and give landmarks, not addresses. Often the caller isn't even where the patient is. 108 Saathi is a voice-first co-pilot for the call taker. One rule: AI selects, it never prescribes."

## 0:15–0:55 · Live call, streaming
- Click **Take live call**. Speak as a panicked caller:
  1. "Hello, please help, accident ho gaya hai."
  2. "Mere papa bike se gir gaye, sar se bahut khoon nikal raha hai."
  3. "Hum Maninagar mein hain… sorry, actually Isanpur mein, BRTS bus stand ke paas."
- **Point at:** words appearing *while* you speak, the tag filling from stable phrases, Bleeding → Heavy, strip turning **Critical**, and the location showing the correction *Maninagar → Isanpur* as a guess (yellow), not a fact.
- **Say:** "No language picker, and self-corrections are kept, not overwritten. On recorded audio the card updates about 360 milliseconds after the caller stops — that's our measured number; live phone-line testing is next."

## 0:55–1:35 · Care first: the patient gets worse
- New call → **Demo calls → Noisy – collapse, breathing changes mid-call**. Let it play.
- **Point at:** the struck-through noisy line ("Too noisy to use"), then the caller saying *"Saans le rahe hain"* and seconds later *"Nahi nahi, ab saans nahi le rahe!"*.
- The **red alert** on top: the caller's words, **"Ask now: Kya woh saans le rahe hain?"**, and one button.
- Dictate **"saans nahi"**, then **"card padho"** (or press the alert's button) → **Hands-only CPR** opens with **"Say to the caller now · step 1"** in big Hindi text. Dictate **"step ho gaya"** → step 2.
- **Say:** "Saathi never switches the card by itself. It shows exactly what the caller said and asks me to re-check. The CPR text comes word for word from a fixed, sourced library."

## 1:35–2:30 · Location without guessing, and after dispatch
- New call → **Demo calls → Hinglish – caller elsewhere, correction after dispatch**.
- **Point at the map panel:** *Caller is at Maninagar* (blue) and *Incident at Isanpur · BRTS bus stand* (red) — two places, kept apart, no pin yet.
- Lines marked **[scripted]** run on their own: dispatch sends **v1** (map shrinks to a one-line strip, focus moves to the patient), then the crew tablet goes offline.
- The caller corrects: *"Sorry… accident Vatva mein hua, GIDC gate number 2 ke saamne."* → **"Caller changed the location after dispatch"**.
- Dictate **"correction approve"** → strip turns red: **"Latest correction NOT delivered — crew offline with an old location"**.
- Dictate **"crew online"** → amber *not acknowledged*. Dictate **"location mil gaya"** (the crew's tap) → green **"Crew has the latest location"**.
- **Say:** "Nobody in this loop has to remember to radio the crew again. Saathi shows until the crew has the latest version. The crew here is simulated."

## 2:30–2:50 · Proof and close
- Open **Record of this call**: dispatch, correction, approval and crew acknowledgement are all there with times.
- **Say:** "Every fact and action is timestamped. 403 automated tests check the safety rules, including 123 real voice recordings in clean, phone and heavy-noise audio. Our numbers are split honestly: simulated, recorded audio, and live calls, which we haven't run yet — it's not production-ready, and the first-aid cards still need clinical sign-off. It starts with one Docker command. 108 Saathi: the call taker decides; Saathi makes sure nothing they hear is lost."

---

**If something goes wrong while recording**
- Mic fails → skip part 1; the demo calls work without a mic.
- No internet → the map is an offline area map and the demo calls are recorded; only the live call needs the network.
- Something breaks on stage → switch to the labelled backup video and say it's a recording.
