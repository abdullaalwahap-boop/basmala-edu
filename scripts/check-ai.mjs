// Usage: npm run check-ai   (reads .env, tests every Gemini key against Google, prints a plain verdict)
import fs from 'node:fs';
const env = {};
try {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
  }
} catch { console.log('Cannot read the .env file. Run this from the smart-edu folder.'); process.exit(1); }
const keys = [...new Set([env.GEMINI_API_KEY, ...(env.GEMINI_API_KEYS || '').split(/[,;\s]+/)].filter(Boolean))];
if (!keys.length) { console.log('NO KEY: GEMINI_API_KEY is empty in .env'); process.exit(1); }
const models = [env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'].filter(Boolean);
const base = 'https://generativelanguage.googleapis.com/v1beta';
const why = (st, body) => {
  const t = JSON.stringify(body || {});
  if (/API_KEY_INVALID|API key not valid|expired/i.test(t)) return 'BAD KEY (wrong / mis-pasted / expired). Make a new key in Google AI Studio and paste it again.';
  if (st === 403) return 'KEY NOT ALLOWED for this project.';
  if (st === 404) return 'MODEL NAME NOT AVAILABLE to this key.';
  if (st === 429) return /limit:\s*0/.test(t) ? 'NOT ON FREE TIER for this key (limit 0).' : /PerDay/i.test(t) ? 'DAILY QUOTA used up (resets ~10-11 AM Cairo time).' : 'RATE LIMIT right now (too many requests per minute). Wait 1 minute and run again.';
  if (st >= 500) return 'Google is overloaded. Try again in a minute.';
  return 'Error: ' + t.slice(0, 160);
};
let anyOk = false;
for (const [i, key] of keys.entries()) {
  console.log(`\nKey #${i + 1} (ends with ...${key.slice(-4)}, length ${key.length})`);
  if (!key.startsWith('AIza')) console.log('  WARNING: does not start with AIza. It may be pasted wrong.');
  let r;
  try { r = await fetch(`${base}/models?pageSize=5&key=${encodeURIComponent(key)}`); }
  catch (e) { console.log('  CANNOT REACH GOOGLE (internet / VPN / firewall):', e.cause?.code || e.message); continue; }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) { console.log(`  Key check: FAILED (HTTP ${r.status}) ->`, why(r.status, b)); continue; }
  console.log('  Key check: OK (Google accepts this key)');
  for (const m of models) {
    const rr = await fetch(`${base}/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }] }),
    }).catch(() => null);
    if (!rr) { console.log(`  ${m}: no connection`); continue; }
    const bb = await rr.json().catch(() => ({}));
    if (rr.ok) { anyOk = true; console.log(`  ${m}: WORKS`); }
    else console.log(`  ${m}: HTTP ${rr.status} -> ${why(rr.status, bb)}`);
  }
}
console.log(anyOk ? '\nRESULT: at least one model works, so the key is fine. If the site still says "busy", it is the rate limit (too many requests per minute/day).' : '\nRESULT: no model worked. Read the lines above to see why.');
