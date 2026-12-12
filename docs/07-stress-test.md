# Stress test — 12 Dec 2026

Goal: break 108 Saathi the way a real off-script caller (or a mentor typing nonsense) would.

## 1. Off-script text corpus — 74 cases
Hinglish, Devanagari, Gujarati, agonal breathing, past tense, hypotheticals, spoken numbers, multi-turn corrections.
Every case runs through the final-line path AND the word-by-word streaming path.

| | misses | dangerous values | crashes |
|---|---|---|---|
| Before | 12 | 18 | 0 |
| After  | 0 | 0 | 0 |

Frozen as `src/__tests__/stress-corpus.test.ts` (148 tests).

## 2. Real voice round trip — ElevenLabs TTS → our /api/transcribe (Scribe) → engine
41 lines spoken by ElevenLabs v3 actors (panicked, crying, shouting), each in 3 conditions:
clean, 8 kHz phone band + noise, harsh noise. 123 recordings.

| Set | First blind run | After fixes |
|---|---|---|
| Tuned (25 lines × 3) | 20/25 fields, 2 dangerous | 25/25, 0 dangerous |
| **Held-out (16 lines × 3, written after the fixes)** | **72–83% fields, 1 dangerous** | 18/18, 0 dangerous |

The held-out first run is the honest number. Batch STT latency P50 600–850 ms (one outlier: 24 s).
Frozen as `src/__tests__/voice-roundtrip.test.ts` (123 tests).

### Realtime streaming path (WebSocket gateway → ElevenLabs realtime), held-out set
| Condition | Fields right | Dangerous | Final after speech ends | First interim |
|---|---|---|---|---|
| Clean | 16/18 | 0 | P50 364 ms, P95 468 ms | ~2.4 s |
| Harsh noise | 15/18 | 0 | P50 344 ms, P95 460 ms | ~2.4 s |

Remaining misses are STT garbles (e.g. Gujarati "ઝેર પી લીધું" came back as "JRP લીધું"). Pre-warming the
upstream socket did not reduce the ~2.4 s first interim; it is the provider's partial cadence.

## 3. Server / WebSocket abuse (production mode)
26 checks: path traversal, oversize and tiny bodies, cross-origin and no-origin POST/WS, wrong WS path,
garbage frames, 300 KB frame, 5,000-ping flood, 3,000-audio-chunk flood, 12 parallel sockets, 40 rapid reconnects, HTTP rate limit.

**Found and fixed — each of these took the WHOLE server down for every user:**
1. A WebSocket control frame of JSON `null` → `TypeError` → process exit. Fixed: `sanitizeControl()` + try/catch per frame.
2. A frame over 256 KB → unhandled socket `'error'` event → process exit. Fixed: per-socket error handler.

Also fixed: an upgrade to an unknown WS path hung the socket forever (now 404); a declared-too-large upload got a
reset socket instead of a clean 413. Frozen as `src/engine/__tests__/server-abuse.test.ts`.

## 4. UI chaos (Playwright, production build)
4 seeds, ~1,900 random actions (clicks, selects, 26 commands incl. XSS strings, 5,000-char input, emoji, keys, reloads).
0 page errors, 0 console errors, 0 dialogs, JS heap 10–28 MB.

## 5. Second round (jury-style audit, same day)

**Medical safety bug, fixed:** the burn rule matched "aag" inside ordinary words, so "jaag rahe" (awake),
"bhaag gaya" (ran away), "jhaag" (froth, a seizure sign) and "aage" (ahead) all became `incident = burn`.
Fixed with word boundaries (Gujarati "આગળ" = ahead too). New safety net: `src/__tests__/falseFriends.ts`,
70+ everyday sentences that must create **no** medical fact and unlock **no** card. It caught 12 more
false positives on its first run (blood group/test, "suraj doob gaya", "stroke of luck", "market gir gaya",
"zeher jaisa tikha", "roz ki goli kha li", "accident insurance", "aap kaun bol rahe ho" …), all fixed.

**One-packet remote kills, fixed:** malformed URL in an HTTP request or WS upgrade (`GET http://[bad`),
and `{"text":{"toString":null}}` to /api/extract. Every request now runs inside a catch-all that answers
500 for that request only; the line payload is type-checked; `unhandledRejection` is logged, never fatal.

**Origin spoofing:** with an allowlist the Host header is no longer trusted. On Render the public URL
(`RENDER_EXTERNAL_URL`) is pinned automatically. A non-browser script can still forge an allowed Origin;
the real limits are the per-IP caps, rate limits and daily quotas.

**Chunked over-size upload:** now a clean 413 (was a reset socket).

**Freeze:** 400 repeated words took up to 21 s. Now inputs are capped at 1,200 characters, words are de-duplicated,
and Levenshtein stops early: 400-word extraction is 1 ms; a whole 400-word streamed utterance is ~0.4 s in total.

**New coverage:** stroke/lakwa, electric shock/current, drowning/doob, seizure/mirgi, poisoning (none of these
unlock a first-aid card: no clinically reviewed card exists yet); "bleeding heavily"; addresses in 60+ Indian cities
captured as spoken; English commands "Mark critical", "Confirm CPR", "Caller is at the scene".
Safety rule: naming a card that the facts don't support ("Confirm CPR" while the bleeding card is suggested) opens nothing.
