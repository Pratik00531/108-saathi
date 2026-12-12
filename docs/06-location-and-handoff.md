# 06 — Live location map (no guessing) and simulated crew handoff

**DEMO ONLY.** No real ambulances, no real dispatch. Map coordinates are approximate area centres.

## What was built
| Piece | File | Rule |
|---|---|---|
| Location model | `src/engine/locationModel.ts` | Caller's place and incident place are separate. A place with no role cue is "unassigned", never assumed to be the incident. Ambiguity (landmark without area, two areas, confusable names, hedging, unclear audio, area off the map) blocks a pin. The model never creates an exact pin. |
| Caller at scene | same | Only if the caller answers "haan" to "patient ke saath hain?", or the dispatcher says "caller scene pe hai" / taps the button. |
| Offline map | `src/components/HandoffPanel.tsx`, `src/data/areaGeo.ts` | Plain SVG, works without internet. Circles = area. Pin only after dispatcher confirms (optionally tapping a precise point). |
| Handoff engine | `src/engine/handoff.ts` | Numbered immutable versions. Corrections after dispatch are proposals until the dispatcher approves. Crew holds only what was delivered. Ack counts only for the latest version. Offline crew => "Latest correction NOT delivered". |
| Voice commands | `src/voice/handoffCommands.ts` | "pin confirm karke bhejo", "correction approve", "correction galat", "caller scene pe hai", "crew offline", "crew online", "location mil gaya". |
| Demo call | `src/data/demo-calls.json` → `handoff-correction` | Lines marked `[scripted]` run dispatch and crew-offline. Approve / reconnect / ack are left to the presenter. No recorded voices for this call (plays silently with captions). |

## Evaluation (`npm run eval:handoff` → `docs/handoff-eval-results.json`)
4 synthetic cases: caller ≠ incident, ambiguous landmark, correction after dispatch, crew offline/reconnect.

Measured on synthetic data:
- Location picture correct: 4/4
- Wrong auto-pins: 0
- Cases ending with crew on an old pin: Saathi 0
- "Silent stale" steps (crew on old pin while dispatcher screen looks fine): Saathi 0

Manual relay is a **structural model, not a measurement**. Assumptions: correction relayed once; relay lost if crew unreachable; no ack signal. Under those assumptions it ends 1/4 cases with the crew on an old pin and has 3 silent-stale steps. The difference comes entirely from assumption (2)+(3) — say exactly that if asked.

`correctionToAckSec` depends on scripted reconnect/tap times. Do not present it as a speed result.

## Known limits
- Role cues are rule-based (Hinglish/Hindi/Gujarati phrases). New phrasings will fall to "unassigned" (safe, but needs a dispatcher question).
- The existing incident-tag `location` field still merges every place said (e.g. "Maninagar · Isanpur"). The map panel is the separated view; unifying them is a follow-up.
- Only areas in `areaGeo.ts` can be drawn; others are flagged "outside the demo map".

## Care-first layout (update)
- Before dispatch: first-aid panel on top (if a card fits), map below it.
- After dispatch: map collapses to a one-line location strip (version + crew status) above first aid; "Show map" opens it again. Corrections and stale-crew warnings still appear in the strip.
- First aid shows a **"Say to the caller now"** box: the next step in the caller's language (English below), "Done, next step" / "step ho gaya". After the last step it shows a re-check question (`recheck` in `protocol-library.json`).
- **Escalation watch** (`detectEscalation` in `src/engine/decisions.ts`): if the caller says something that is not yet usable (dispatcher confirmed the opposite, caller unsure, or a conflict) but would bring in a more urgent card (e.g. "ab saans nahi le rahe" after breathing was confirmed), a red alert shows the caller's words, the question to ask now, and one button to confirm and switch. It never changes facts on its own.
- New voice command: "card badlo" switches to the suggested card.

## Audit fixes (Dec 11)
- Rejected corrections are remembered (`rejected` in `handoff.ts`) and never re-proposed — no loop, one log entry.
- Unclear / low-confidence lines never replace a clear location; they show as "Caller may have said another place… nothing changed". Ambiguous or unclear places are never proposed to the crew.
- Dispatch/approve also set the incident-tag location (no more read-back prompt after dispatch); a location confirmed or typed on the tag drives the map until the caller clearly says a newer place.
- Handoff events are written to the main call record (`[handoff] …`). New call resets map draft/expanded state.
- Places without a map centre (e.g. Surat, Vadodara) can still be dispatched as "no map pin". Ambiguous/unclear places need "I checked with the caller" before the button works (same rule as voice).

## Dec 12
- Fix: during live streaming, a caller statement that contradicts a dispatcher-confirmed fact (e.g. "ab saans nahi le rahe" after breathing was confirmed) was not kept as a candidate, so the escalation alert did not appear. Any differing caller value is now kept as a candidate (the confirmed value never changes) and the alert shows.
- Location roles now understand Devanagari transcripts (एक्सीडेंट, पड़ा, आप कहाँ…), as returned by the speech engine for recorded calls.
- All 7 demo calls have ElevenLabs voices.
