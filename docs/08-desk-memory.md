# Desk memory: same incident across calls + landmark memory (12 Dec 2026)

Why: a citizen app or a one-call co-pilot can be rebuilt quickly. What takes a control room time is memory
*across* calls. These two features get better with every call a desk handles.

## 1. Same incident, many callers (`src/engine/cluster.ts`)
When a bus overturns, many people call 108 and each call taker may send another ambulance. For the call in front
of you, Saathi compares place (area or a distinctive landmark), kind of emergency and time (45 min window) with
recent incidents on every desk. If it matches, the next-action bar asks: "Same incident as #87717? An ambulance is
already on the way. How many are hurt? Anyone new?" The dispatcher links it (button or "same incident") or says
"alag haadsa". Saathi never merges on its own.
Rules: different known areas never match; a generic landmark alone ("gate 2") never matches; a different kind
(labour next to an accident) lowers the score.

## 2. Landmark memory (`src/engine/memory.ts`)
Only landmarks the dispatcher confirmed are learned (dispatch, approved correction, or a confirmed location):
"GIDC gate number 2 ke saamne" → Vatva. A later caller who says only "GIDC gate number do ke saamne" gets
"Saathi remembers: … is in Vatva (confirmed 1× before)". It is a suggestion; the dispatcher confirms with the caller.
Generic landmarks (petrol pump, mandir, gate 2) are never stored. Spoken numbers are normalised (do → 2).

## Demo
Demo calls → "caller elsewhere" call → say "correction approve" → Demo calls → "a second caller, same accident".
Two browser windows act as two desks (BroadcastChannel). "Clear desk memory" in the Demo calls menu resets both.
In production this board is the CAD / control-room database.

## Also in this update
- Next-action bar: one thing to do now, in the caller's language, colour-coded; dispatch checklist (what, where, callback).
- Read-back strip: every unconfirmed fact in one sentence, one tap when the caller says yes (lesson from ASHA-Voice).
- Projector fit (1280×720): all seven tag fields visible without scrolling.
- Fixed: transcript not following the newest line, duplicated landmark fragments, stale captions after a call,
  "truck ne bike walon ko maar diya" not read as an accident, noisy landmark text.
