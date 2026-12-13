# Phone call mode (the caller speaks into their own phone)

Why: a laptop mic in a noisy room hears everyone. A real 108 caller speaks into a phone held to the mouth,
and the control room gets only that line. This mode does the same, for free, with no telecom account.

```
Caller's phone  /caller?room=4821  → mic (16 kHz PCM, only while the call is on)
      → /ws/stream?role=caller&room=4821 → speech engine
      → every partial/final is forwarded to the desk on /ws/stream?role=desk&room=4821
Dispatcher laptop: incident tag, first aid, map — unchanged
```

## Run it
1. Once: install cloudflared — Windows: `winget install --id Cloudflare.cloudflared`
2. `npm run phone` → builds the app, opens a free Cloudflare Quick Tunnel (https, no account), starts the server.
3. Laptop: open http://localhost:3000 → **Phone call** → a QR code and a 4-digit code appear.
4. Phone: scan the QR (or open the printed link and type the code) → **Call 108** → speak.

Fallback: the Render deployment is already https — press **Phone call** there and scan.
Quick Tunnels have no uptime guarantee and the link changes every run.

## Speed and accuracy
- Live words while speaking (partials), the realtime sentence ≈0.3 s after the caller stops (fills the tag as a guess),
  then the accurate re-read ≈1–1.4 s later becomes the heard fact. `STT_FINAL_MODE=realtime` skips the re-read.
- Bench (noisy test sentences, after the end of a sentence): realtime ≈320 ms; accurate re-read 1.0–1.6 s.
  Sarvam saaras:v3 was also tested: accurate on clean audio, but on the noisy set it dropped sentence starts, so
  ElevenLabs stays the default (`ASR_PROVIDER=sarvam-streaming` switches).

## Safety
A phone can only join a code that a desk opened; codes are 4 digits and die when the desk stops.
The desk never opens a speech-engine session itself.
