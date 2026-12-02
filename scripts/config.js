const fs = require('node:fs');
const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = process.env;
if (!url || !key || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) {
  throw Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for this deployment.');
}
let role;
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch {}
if (!key.startsWith('sb_publishable_') && role !== 'anon') throw Error('Expected a Supabase publishable or anon key.');
fs.writeFileSync('public/config.js', 'window.plannerConfig = ' + JSON.stringify({url:url.replace(/\/$/, ''),key}) + ';\n');
