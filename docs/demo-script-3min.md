# 108 Saathi — 3-Minute YouTube Demo Script

Target runtime: **2m 45s – 2m 55s** (strictly under 3:00).
Setup before recording:
- Run `docker compose up --build` (no `.env`), open **http://localhost:3000** in **Chrome or Edge** at 1280×720 or 1920×1080.
- Have **Wispr Flow** active so pressing `/` focuses the command bar and you can dictate dispatcher commands by voice.
- Turn on **play audio** checkbox (or speak live into mic if preferred).

---

## [0:00 – 0:25] Hook & The Problem (Show landing screen + permanent DEMO banner)
- **On screen:** Full 3-column dark control-room UI (`Live transcript` | `Dispatch card` | `Urgency + Ask next + First-aid card`), pointing briefly to the top DEMO banner and the `LLM key not set – using rule-based extractor` status in the footer.
- **Say:**
  > "Every day, Gujarat 108 handles over 5,200 emergencies — and around 600 cases get logged as 'unknown problem' because panicked callers switch between Hindi, Gujarati, and English and give landmarks like *petrol pump ke peeche*, not street addresses. The dispatcher has to listen, translate, type a form, and calm the caller all at once.
  > This is **108 Saathi** — a voice-first co-pilot for 108 dispatchers. Notice it starts with one Docker command, zero API keys, and one core rule: **AI selects, it never prescribes.**"

---

## [0:25 – 1:15] Demo 1 — Hinglish Accident + Wispr Flow Dispatcher Commands
- **Action:** Select **Hinglish – road accident with bleeding** and click **▶ Play demo call**.
- **On screen:** Watch the transcript stream line by line:
  - *"Sar se bahut khoon nikal raha hai"* → Bleeding turns green (`heavy`), Urgency jumps to **CRITICAL** with explicit reason (`heavy bleeding reported`), and **Severe bleeding** card appears as a suggestion (steps still hidden!).
  - *"Narodaa mein, petrol pump ke peeche, Ram mandir wali gali"* → Location turns **yellow (guess)** with `Naroda · petrol pump ke peeche`, and **Ask next** suggests read-back confirmation in Hindi.
  - `[unclear] … gaadi … log …` (confidence `0.35`) → Greyed out as `unclear – not used`, touches zero fields.
- **Action (Wispr Flow voice control):** Press `/` (focuses command bar), hold Wispr Flow hotkey and dictate:
  1. `"location confirm"` → Location turns **blue (dispatcher-confirmed)**.
  2. `"card padho"` → Severe bleeding protocol steps open in Hindi with Do-NOT warnings and IRCS source attribution.
  3. `"step ho gaya"` → Step 1 ticks off cleanly.
- **Say:**
  > "Notice two safety rules: unclear audio is ignored completely, and fuzzy locations stay yellow until I confirm them by voice. Using Wispr Flow, I didn't touch the form — *location confirm*, *card padho*, *step ho gaya* — and the AI only selected a pre-approved card ID, never generated medical text."

---

## [1:15 – 1:45] Demo 2 — Gujarati Labour + Negation Handling
- **Action:** Select **Gujarati – labour pain at home** and click **▶ Play demo call** (or let key lines play).
- **On screen:**
  - *"મારી પત્નીને ડિલિવરીનો દુખાવો શરૂ થયો છે"* → `incident: labour`, Urgency: **SERIOUS**.
  - *"લોહી નથી"* → `bleeding: no` (negation handled properly in Gujarati script).
  - **Ask next** switches automatically to Gujarati (`શું...` / location read-back).
- **Say:**
  > "It works natively in Gujarati too — detecting labour, handling negations like *લોહી નથી* so it doesn't falsely trigger bleeding, and giving the next question in Gujarati."

---

## [1:45 – 2:30] Demo 3 — Noisy Collapse & Mid-Call Conflict (`breathing: yes → no`)
- **Action:** Select **Noisy – collapse, breathing changes mid-call** and click **▶ Play demo call**.
- **On screen:**
  - *"Saans le rahe hain"* → `breathing: yes`.
  - *"Nahi nahi, ab saans nahi le rahe!"* → `breathing` turns **orange (conflict)** with both `yes` and `no` buttons. No CPR card is auto-triggered on a conflict!
- **Action (Wispr Flow):** Dictate `"saans nahi"` → Conflict resolves to `no` (confirmed), **Not breathing – hands-only CPR** card immediately surfaces, dictate `"card padho"` to reveal CPR steps.
- **Say:**
  > "When the caller contradicts themselves mid-call, 108 Saathi never silently overwrites — it flags an orange conflict and blocks breathing cards until I verify. One voice command — *saans nahi*, *card padho* — switches straight to hands-only CPR."

---

## [2:30 – 2:50] Audit Log + Closing
- **Action:** Expand **Audit log** at the bottom showing every timestamped extraction, conflict, confirmation, and ticked step.
- **Say:**
  > "Every extracted fact, conflict, voice command, and ticked step is logged with timestamps. All safety rules are enforced in TypeScript and verified by automated tests. 108 Saathi runs in one Docker command with zero secret keys — AI selects, the dispatcher decides, and every second saved reaches the caller faster. Thank you."
