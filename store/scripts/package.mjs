// Packs a release of the store for deploy/release.sh on the server: the site's own files only (no customer data, no
// local test files, no secrets), shell scripts with Unix line ends, and release-manifest.json with a SHA-256 per file.
// node scripts/package.mjs <release YYYYMMDD-HHMMSS>  →  prints the archive's path
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const release = process.argv[2] || '';
if (!/^\d{8}-\d{6}$/.test(release)) { console.error('Release ID required: YYYYMMDD-HHMMSS'); process.exit(64); }

// what never leaves this computer: data, local test setup, the tools that build and send a release, this repo's notes
const SKIP = new Set(['.dev-data', '.dev-admin.env', 'data', '.deployment', 'scripts', 'node_modules', 'legacy-quotes',
  '.gitignore', '.gitattributes', 'deploy.ps1', 'CLAUDE.md', 'release-manifest.json']);
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name), rel = path.relative(root, full).split(path.sep).join('/');
    if (dir === root && SKIP.has(entry.name)) continue;
    if (entry.name.startsWith('.env') || /\.(?:log|tmp)$/.test(entry.name)) continue;
    if (entry.isDirectory()) walk(full); else if (entry.isFile()) files.push(rel);
  }
})(root);
files.sort();
for (const must of ['server.mjs', 'package.json', 'index.html', 'admin.html', 'deploy/release.sh', 'deploy/rollback.sh', 'assets/js/store.js'])
  if (!files.includes(must)) { console.error(`Missing from the release: ${must}`); process.exit(66); }

const out = path.join(root, '.deployment', release), stage = path.join(out, 'stage');
fs.rmSync(out, {recursive: true, force: true});
const manifest = {release, createdAt: new Date().toISOString(), files: []};
for (const rel of files) {
  let bytes = fs.readFileSync(path.join(root, rel));
  if (rel.endsWith('.sh')) bytes = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'));
  fs.mkdirSync(path.dirname(path.join(stage, rel)), {recursive: true});
  fs.writeFileSync(path.join(stage, rel), bytes);
  manifest.files.push({path: rel, sha256: crypto.createHash('sha256').update(bytes).digest('hex')});
}
fs.writeFileSync(path.join(stage, 'release-manifest.json'), JSON.stringify(manifest, null, 2));
const archive = path.join(out, `dfus-store-${release}.tar.gz`);
// relative paths: GNU tar (Git Bash) reads "C:\…" as a remote host; Windows' own tar takes either
execFileSync('tar', ['-czf', path.basename(archive), '-C', 'stage', '.'], {cwd: out, stdio: 'inherit'});
console.error(`${manifest.files.length} files, ${(fs.statSync(archive).size / 1048576).toFixed(1)} MB`);
console.log(archive);
