#!/usr/bin/env node
/**
 * Generates the recorded voices for the demo calls with ElevenLabs.
 * Run once by the team; the MP3s are committed to public/audio so the app
 * itself never needs a key.
 *
 *   ELEVENLABS_API_KEY=... node scripts/generate-voices.mjs --find    # list Indian voices to cast
 *   ELEVENLABS_API_KEY=... node scripts/generate-voices.mjs           # generate missing lines
 *   ELEVENLABS_API_KEY=... node scripts/generate-voices.mjs --force   # regenerate everything
 *
 * Casting lives in scripts/voices.json: ONE call-taker voice for every call,
 * and a different caller voice for each call.
 */
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.elevenlabs.io/v1';
const args = new Set(process.argv.slice(2));
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);

async function loadEnvKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  try {
    const env = await readFile(join(ROOT, '.env'), 'utf8');
    const m = env.match(/^ELEVENLABS_API_KEY\s*=\s*(.+)$/m);
    if (m) return m[1].trim();
  } catch {
    /* no .env */
  }
  return null;
}

const KEY = await loadEnvKey();
if (!KEY) {
  console.error('ELEVENLABS_API_KEY not set. Add it to .env or the environment. The app itself does not need it.');
  process.exit(1);
}
const headers = { 'xi-api-key': KEY, 'Content-Type': 'application/json' };

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

// ---------- --find: browse the voice library for casting ----------
if (args.has('--find')) {
  const queries = [
    ['Hindi, male', 'language=hi&gender=male'],
    ['Hindi, female', 'language=hi&gender=female'],
    ['Gujarati, male', 'language=gu&gender=male'],
    ['Gujarati, female', 'language=gu&gender=female'],
    ['Indian English, male', 'language=en&accent=indian&gender=male'],
    ['Indian English, female', 'language=en&accent=indian&gender=female'],
  ];
  for (const [label, q] of queries) {
    const data = await (await api(`/shared-voices?page_size=12&use_cases=conversational&${q}`)).json();
    console.log(`\n== ${label}`);
    for (const v of data.voices) {
      console.log(`${v.voice_id}  ${v.public_owner_id}  ${v.name} | ${v.age} | ${v.accent} | ${v.use_case} | clones ${v.cloned_by_count} | ${(v.description || '').slice(0, 70).replace(/\n/g, ' ')}`);
    }
  }
  process.exit(0);
}

// ---------- generate ----------
const casting = JSON.parse(await readFile(join(ROOT, 'scripts/voices.json'), 'utf8'));
const calls = JSON.parse(await readFile(join(ROOT, 'src/data/demo-calls.json'), 'utf8'));
const outDir = join(ROOT, 'public/audio');

let mine = new Set();
try {
  mine = new Set((await (await api('/voices')).json()).voices.map((v) => v.voice_id));
} catch {
  /* key may lack voices_read; we will try adding library voices directly */
}
async function ensureVoice(v) {
  if (mine.has(v.id) || !v.owner) return;
  // Library voices must be added to the account before use.
  try {
    await api(`/voices/add/${v.owner}/${v.id}`, { method: 'POST', body: JSON.stringify({ new_name: v.name }) });
  } catch (e) {
    if (!/already|exists/i.test(String(e))) console.warn(`Could not add ${v.name}: ${String(e).slice(0, 160)}`);
  }
  mine.add(v.id);
  console.log(`Added library voice ${v.name}`);
}

const exists = (p) => access(p).then(() => true, () => false);
const manifest = { generatedWith: `ElevenLabs ${casting.model}`, voices: {}, calls: {} };
manifest.voices[casting.dispatcher.id] = { name: casting.dispatcher.name, role: 'call taker (all calls)' };

await ensureVoice(casting.dispatcher);
for (const call of calls) {
  const caller = casting.callers[call.id];
  if (!caller) throw new Error(`No caller voice cast for ${call.id} in scripts/voices.json`);
  await ensureVoice(caller);
  manifest.voices[caller.id] = { name: caller.name, role: `caller in ${call.id}` };
  await mkdir(join(outDir, call.id), { recursive: true });
  manifest.calls[call.id] = [];

  let prevText = '';
  for (let i = 0; i < call.lines.length; i++) {
    const line = call.lines[i];
    const voice = line.speaker === 'dispatcher' ? casting.dispatcher : caller;
    const rel = `${call.id}/${String(i).padStart(2, '0')}.mp3`;
    const file = join(outDir, rel);
    manifest.calls[call.id].push(rel);
    if ((only && call.id !== only) || (!args.has('--force') && (await exists(file)))) {
      prevText = line.speak;
      continue;
    }
    const body = {
      text: line.speak,
      model_id: casting.model,
      voice_settings: line.speaker === 'dispatcher' ? casting.dispatcherSettings : casting.callerSettings,
      // Tell the model the language so Gujarati is pronounced as Gujarati, not read with a Hindi accent.
      ...(line.lang === 'gu' ? { language_code: 'gu' } : line.lang === 'en' ? { language_code: 'en' } : line.lang === 'hi' ? { language_code: 'hi' } : {}),
      ...(casting.model === 'eleven_v3' ? {} : { previous_text: prevText || undefined }),
    };
    const res = await api(`/text-to-speech/${voice.id}?output_format=mp3_44100_128`, { method: 'POST', body: JSON.stringify(body) });
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
    console.log(`✓ ${rel}  (${voice.name})`);
    prevText = line.speak;
  }
}

await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('\nDone. Wrote public/audio/manifest.json');
