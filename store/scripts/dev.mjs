// Local test server: its own data folder and a local-only admin user, so nothing touches the live site.
// node scripts/dev.mjs  →  http://127.0.0.1:5810 (admin: the user and password in .dev-admin.env, created on first run)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const envFile = path.join(root, '.dev-admin.env');
if (!fs.existsSync(envFile)) {
  const password = crypto.randomBytes(9).toString('base64url');
  fs.writeFileSync(envFile, `# local test admin for scripts/dev.mjs only. Never used on the server, never committed.\nADMIN_USER=dev\nADMIN_PASSWORD=${password}\n`);
}
const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/).filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
process.env.ADMIN_USER = env.ADMIN_USER || 'dev';
process.env.ADMIN_PASSWORD_SHA256 = crypto.createHash('sha256').update(env.ADMIN_PASSWORD || '').digest('hex');
process.env.DATA_DIR ||= path.join(root, '.dev-data');
process.env.LEGACY_QUOTE_DIR ||= path.join(root, '.dev-data', 'legacy-quotes');
process.env.AUTOMATIONS = 'off';

const {server} = await import('../server.mjs');
const port = Number(process.env.PORT || 5810);
server.listen(port, '127.0.0.1', () => console.log(`Dfus Reuven (local test) ready: http://127.0.0.1:${port}`));
