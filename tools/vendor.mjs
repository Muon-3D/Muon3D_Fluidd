// tools/vendor.mjs: copied from Muon-3D/muon3d-design-system tools/vendor.mjs. Do not edit here; change it there and re-copy.
// Vendors built files of a tag into <dest> with a VENDORED.json of sha256 hashes, and checks for drift.
// Node >= 20, node: built-ins only. Uses the developer's own git credentials; reads no token.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USAGE = [
  'usage:',
  '  node tools/vendor.mjs fetch --repo <owner/name> --tag <vX.Y.Z> --src <dir in repo> --dest <dir here> [--files <a,b,c>]',
  '  node tools/vendor.mjs check [<dest> ...]',
].join('\n');

const RE_REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const RE_TAG = /^v\d+\.\d+\.\d+(-rc\.\d+)?$/; // a release vX.Y.Z or a pre-release vX.Y.Z-rc.N

function die(code, msg) {
  console.error(msg);
  process.exit(code);
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function safeRel(v) {
  if (typeof v !== 'string' || v === '' || v.startsWith('/') || v.startsWith('\\') || /^[A-Za-z]:/.test(v)) return false;
  return !v.split(/[\\/]/).includes('..');
}

// all=true also lists symlinks and other non-regular entries (check must not miss them).
function walk(dir, rel = '', all = false) {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r, all));
    else if (e.isFile() || all) out.push(r);
  }
  return out.sort();
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!['--repo', '--tag', '--src', '--dest', '--files'].includes(a) || i + 1 >= args.length) {
      die(2, `vendor: invalid argument: ${a}\n${USAGE}`);
    }
    flags[a.slice(2)] = args[++i];
  }
  return flags;
}

function fetchCmd(args) {
  const f = parseFlags(args);
  for (const k of ['repo', 'tag', 'src', 'dest']) {
    if (f[k] === undefined) die(2, `vendor: invalid --${k}: ${''}`);
  }
  if (!RE_REPO.test(f.repo)) die(2, `vendor: invalid --repo: ${f.repo}`);
  if (!RE_TAG.test(f.tag)) die(2, `vendor: invalid --tag: ${f.tag}`);
  if (!safeRel(f.src)) die(2, `vendor: invalid --src: ${f.src}`);
  if (!safeRel(f.dest) || path.posix.normalize(f.dest.replace(/\\/g, '/')).replace(/\/+$/, '') === '.') die(2, `vendor: invalid --dest: ${f.dest}`);
  const names = f.files === undefined ? null : f.files.split(',');
  if (names) {
    for (const n of names) if (!safeRel(n)) die(2, `vendor: invalid --files: ${f.files}`);
  }

  const base = process.env.VENDOR_GIT_BASE || 'https://github.com/';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-'));
  let stage = null;
  const cleanup = () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (stage) fs.rmSync(stage, { recursive: true, force: true });
  };
  try {
    const clone = spawnSync(
      'git',
      ['-c', 'core.autocrlf=false', 'clone', '--quiet', '--depth', '1', '--branch', f.tag, `${base}${f.repo}.git`, tmp],
      { encoding: 'utf8' },
    );
    if (clone.status !== 0) {
      cleanup();
      die(1, `vendor: git clone failed for ${f.repo}@${f.tag}: ${(clone.stderr || '').trim()}`);
    }
    const head = spawnSync('git', ['-C', tmp, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
    const sha = (head.stdout || '').trim();
    if (head.status !== 0 || !/^[0-9a-f]{40}$/.test(sha)) {
      cleanup();
      die(1, `vendor: cannot read commit of ${f.repo}@${f.tag}`);
    }

    const srcDir = path.join(tmp, f.src);
    let list;
    if (names) {
      list = [...names].sort();
      for (const n of list) {
        const p = path.join(srcDir, n);
        if (!fs.existsSync(p) || !fs.statSync(p).isFile()) {
          cleanup();
          die(1, `vendor: ${f.src}/${n} not found at ${f.tag}`);
        }
      }
    } else {
      if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
        cleanup();
        die(1, `vendor: ${f.src} not found at ${f.tag}`);
      }
      list = walk(srcDir);
    }

    const dest = path.resolve(f.dest);
    stage = `${dest}.tmp-${process.pid}`;
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    const hashes = {};
    for (const n of list) {
      const bytes = fs.readFileSync(path.join(srcDir, n));
      fs.mkdirSync(path.dirname(path.join(stage, n)), { recursive: true });
      fs.writeFileSync(path.join(stage, n), bytes);
      hashes[n] = sha256(bytes);
    }
    const manifest = { repo: f.repo, tag: f.tag, sha, src: f.src, files: hashes };
    fs.writeFileSync(path.join(stage, 'VENDORED.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(stage, dest);
    cleanup();
    console.log(`vendor: ${f.repo}@${f.tag} (${sha.slice(0, 7)}) -> ${f.dest} (${list.length} files)`);
  } catch (e) {
    cleanup();
    throw e;
  }
}

function checkCmd(args) {
  let dests = args.map((a) => a.replace(/\\/g, '/').replace(/\/+$/, ''));
  if (dests.length === 0) {
    if (fs.existsSync('vendor') && fs.statSync('vendor').isDirectory()) {
      dests = walk('vendor', '', false)
        .filter((p) => p === 'VENDORED.json' || p.endsWith('/VENDORED.json'))
        .map((p) => path.posix.dirname(`vendor/${p}`));
    }
  }
  const sets = dests.filter((d) => fs.existsSync(`${d}/VENDORED.json`));
  if (dests.length === 0 || (args.length === 0 && sets.length === 0)) {
    console.error('vendor:check: nothing vendored under ./vendor');
    process.exit(1);
  }

  const problems = [];
  let nSets = 0;
  let nFiles = 0;
  for (const d of dests) {
    const mp = `${d}/VENDORED.json`;
    if (!fs.existsSync(mp)) {
      problems.push(`vendor:check: ${mp} invalid: file not found`);
      continue;
    }
    let m;
    try {
      m = JSON.parse(fs.readFileSync(mp, 'utf8'));
    } catch (e) {
      problems.push(`vendor:check: ${mp} invalid: ${e.message}`);
      continue;
    }
    if (!m || typeof m !== 'object' || !m.files || typeof m.files !== 'object' || Array.isArray(m.files)) {
      problems.push(`vendor:check: ${mp} invalid: "files" must be an object`);
      continue;
    }
    nSets++;
    const listed = Object.keys(m.files);
    nFiles += listed.length;
    for (const n of listed) {
      if (!safeRel(n)) {
        problems.push(`vendor:check: ${mp} invalid: bad file name ${n}`);
        continue;
      }
      const p = `${d}/${n}`;
      if (!fs.existsSync(p) || !fs.statSync(p).isFile()) {
        problems.push(`vendor:check: ${p} missing`);
        continue;
      }
      const found = sha256(fs.readFileSync(p));
      if (found !== m.files[n]) {
        problems.push(`vendor:check: ${p} sha256 mismatch (expected ${String(m.files[n]).slice(0, 12)}, found ${found.slice(0, 12)})`);
      }
    }
    for (const n of walk(d, '', true)) {
      if (n === 'VENDORED.json' || n in m.files) continue;
      problems.push(`vendor:check: ${d}/${n} unexpected (not in VENDORED.json)`);
    }
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`vendor:check: ok (${nSets} sets, ${nFiles} files)`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'fetch') fetchCmd(rest);
else if (cmd === 'check') checkCmd(rest);
else die(2, USAGE);
