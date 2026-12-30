#!/usr/bin/env node
/* ==========================================================================
   Upload the site to github.com/aixntpu/aixntpu.github.io (GitHub Pages).

     npm run deploy:preview   list what would change; uploads nothing
     npm run deploy           same list, then asks before uploading
     npm run deploy:check     compare the live site with this folder

   Only files matched by ALLOW are ever copied, so a new local file or folder
   stays local until someone adds it here. BLOCK wins over ALLOW. Nothing is
   deleted on GitHub: files that exist only there are listed for a person to
   decide. CNAME and README.md on GitHub are never touched.
   ========================================================================== */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://ai4x.ntpu.edu.tw/';
const BRANCH = 'main';
// The two variables exist for testing against a throwaway repository.
const REMOTE = process.env.AI4X_DEPLOY_REMOTE || 'https://github.com/aixntpu/aixntpu.github.io.git';
const CLONE = resolve(process.env.AI4X_DEPLOY_DIR || join(ROOT, '..', 'aixntpu.github.io'));
const ON_GITHUB = REMOTE.startsWith('https://github.com/');

/* ---- what may be uploaded ------------------------------------------------ */
const ALLOW = [
  /^[\w-]+\.html$/,
  /^(llms|robots)\.txt$/, /^sitemap\.xml$/, /^package\.json$/,
  /^zh\/[\w-]+\.html$/,
  /^(zh\/)?news\/[\w-]+\.html$/,
  /^(zh\/)?members\/(aquila\/)?[\w-]+\.html$/,
  /^scripts\/[\w-]+\.mjs$/,
  /^assets\/[\w@.-]+\.(css|js|png|jpe?g|webp|svg|ico|pdf|eps|ai)$/,
  /^assets\/css\/[\w-]+\.css$/,
  /^assets\/js\/([\w.-]+\/)*[\w.-]+\.m?js$/,
  /^assets\/data\/[\w.-]+\.json$/,
  /^assets\/(images|faculty|aquila)\/([\w@.-]+\/)*[\w@.-]+\.(png|jpe?g|webp|svg|gif)$/,
  /^assets\/logo\/([\w@.-]+\/)*[\w@.-]+\.(png|jpe?g|webp|svg|pdf|eps|ai)$/,
  /^assets\/brand\/[\w-]+\.zip$/,
  /^assets\/downloads\/[\w-]+\.(pdf|html)$/
];

/* ---- what never is, even inside an allowed folder ------------------------ */
const BLOCK = [
  /(^|\/)\./,                                        // .env, .DS_Store, .claude/ ...
  /(^|\/)z_/i,                                       // z_ = set aside
  /(^|\/)(references|backup|_deploy_missing|worker|apps-script|docs|node_modules)\//i,
  /\.(xlsx?|docx?|pptx?|csv|tsv|pem|key|p12|pfx|env|sql|log|bak)$/i,
  /(secret|credential|password|private)/i
];

const SECRETS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['OpenAI / Anthropic key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['Google OAuth secret', /\bGOCSPX-[0-9A-Za-z_-]{20,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abprs]-[0-9A-Za-z-]{10,}/]
];

const TEXT = /\.(html|css|m?js|json|txt|xml|svg)$/;
const KEPT_ON_GITHUB = new Set(['CNAME', 'README.md']);

const stop = message => { console.error(`\n✗ 已停止，沒有上傳任何檔案。\n  ${message}`); process.exit(1); };
process.on('uncaughtException', error => stop(String(error.stderr || error.message).trim()));
const git = (...args) => execFileSync('git', ['-C', CLONE, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const allowed = path => ALLOW.some(rule => rule.test(path)) && !BLOCK.some(rule => rule.test(path));
const list = (title, paths, max = 30) => {
  if (!paths.length) return;
  console.log(`\n${title}（${paths.length}）`);
  paths.slice(0, max).forEach(path => console.log(`  ${path}`));
  if (paths.length > max) console.log(`  … 其餘 ${paths.length - max} 個，加上 --all 可全部列出`);
};

/** Every regular file below the site folder; symbolic links are not followed. */
function walk(dir = '') {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) return ['node_modules', '.git'].includes(entry.name) ? [] : walk(path);
    return entry.isFile() ? [path] : [];
  });
}

function run(label, args) {
  const result = spawnSync('npm', ['run', '-s', ...args], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error((result.stdout + result.stderr).trim().split('\n').slice(-25).join('\n'));
    stop(`${label}沒有通過。`);
  }
  console.log(`✓ ${label}`);
}

/** Brings the working copy up to date without ever discarding anything in it. */
function syncClone() {
  if (!existsSync(CLONE)) {
    console.log(`第一次使用，正在複製儲存庫到 ${CLONE}`);
    execFileSync('git', ['clone', '-q', '--branch', BRANCH, REMOTE, CLONE], { stdio: 'inherit' });
  }
  if (!existsSync(join(CLONE, '.git'))) stop(`${CLONE} 已存在，但不是 Git 儲存庫。`);
  if (git('remote', 'get-url', 'origin') !== REMOTE) stop(`${CLONE} 連到的不是 ${REMOTE}。`);
  if (git('branch', '--show-current') !== BRANCH) stop(`${CLONE} 目前不在 ${BRANCH} 分支。`);
  // Finder leaves untracked .DS_Store files behind when the folder is opened; they are never committed.
  const dirty = git('status', '--porcelain', '--untracked-files=all').split('\n').filter(line => line && !/^\?\? (.*\/)?\.DS_Store$/.test(line));
  if (dirty.length) stop(`${CLONE} 裡有尚未提交的變更，請先處理。`);
  git('fetch', '-q', 'origin', BRANCH);
  if (git('rev-list', '--count', `origin/${BRANCH}..HEAD`) !== '0') {
    stop(`${CLONE} 裡有尚未推送的提交，可能是上次推送失敗。`);
  }
  git('merge', '-q', '--ff-only', `origin/${BRANCH}`);
  console.log('✓ 已取得 GitHub 最新版本');
}

function findSecrets(paths) {
  return paths.filter(path => TEXT.test(path)).flatMap(path => {
    const text = readFileSync(join(ROOT, path), 'utf8');
    return SECRETS.filter(([, rule]) => rule.test(text)).map(([name]) => `${path}：疑似 ${name}`);
  });
}

/** Links and images on uploaded pages whose file would not be on the site. */
function findMissing(uploads, onGitHub) {
  const present = new Set([...uploads, ...onGitHub]);
  const missing = new Set();
  for (const page of uploads.filter(path => path.endsWith('.html') && path !== '404.html')) {
    const html = readFileSync(join(ROOT, page), 'utf8').replace(/<script\b(?![^>]*\bsrc=)[\s\S]*?<\/script>/g, '');
    for (const [, url] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(url)) continue;
      const clean = decodeURIComponent(url.split(/[?#]/)[0]);
      if (!clean) continue;
      let target = clean.startsWith('/') ? clean.slice(1) : posix.normalize(posix.join(posix.dirname(page), clean));
      if (target === '' || target === '.' || target.endsWith('/')) target = posix.join(target, 'index.html');
      if (!present.has(target)) missing.add(`${target}（${page}）`);
    }
  }
  return [...missing];
}

/** `unread` collects files that could not be downloaded, which says nothing
    about whether they match. */
async function compareLive(paths, unread = []) {
  const queue = [...paths];
  const differing = [];
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let path; (path = queue.shift());) {
      try {
        const response = await fetch(`${SITE}${path.split('/').map(encodeURIComponent).join('/')}?v=${Date.now()}`, { signal: AbortSignal.timeout(30000) });
        const body = Buffer.from(await response.arrayBuffer());
        if (!response.ok || !body.equals(readFileSync(join(ROOT, path)))) differing.push(path);
      } catch { unread.push(path); }
    }
  }));
  return differing.sort();
}

/** Public commits carry GitHub's no-reply address, never a personal email. */
function identity() {
  if (!ON_GITHUB) return ['test', 'test@example.invalid'];
  const result = spawnSync('gh', ['api', 'user', '--jq', '[.login, .id] | @tsv'], { encoding: 'utf8' });
  if (result.error || result.status !== 0) stop('尚未登入 GitHub，請先執行：gh auth login --hostname github.com --git-protocol https --web');
  const [login, id] = result.stdout.trim().split('\t');
  return [login, `${id}+${login}@users.noreply.github.com`];
}

/* ---- main ---------------------------------------------------------------- */
const flags = new Set(process.argv.slice(2));
const unknown = [...flags].filter(flag => !['--push', '--check', '--all', '--yes', '--overwrite'].includes(flag));
if (unknown.length) stop(`不認得的選項：${unknown.join(' ')}`);
const max = flags.has('--all') ? Infinity : 30;

if (flags.has('--check')) {
  const uploads = walk().filter(allowed);
  let unread = [];
  const differing = await compareLive(uploads, unread);
  if (unread.length) {
    const retry = unread;
    unread = [];
    differing.push(...await compareLive(retry, unread));
  }
  list('官網和本機不一致', differing, max);
  list('下載逾時，無法確認是否一致，請稍後再試', unread, max);
  if (!differing.length) console.log(`✓ 已比對的 ${uploads.length - unread.length} 個檔案，官網和本機一致`);
  process.exit(differing.length || unread.length ? 1 : 0);
}

run('重新產生網頁', ['build:news']);
run('測試', ['test']);
syncClone();

const files = walk();
const uploads = files.filter(allowed);
const onGitHub = git('-c', 'core.quotepath=off', 'ls-files').split('\n');
const known = new Set(onGitHub);
const added = uploads.filter(path => !known.has(path));
const changed = uploads.filter(path => known.has(path) && !readFileSync(join(ROOT, path)).equals(readFileSync(join(CLONE, path))));
const todo = [...added, ...changed];
const localOnly = files.filter(path => !allowed(path) && !path.endsWith('.DS_Store'));

const secrets = findSecrets(uploads);
if (secrets.length) stop(`發現疑似金鑰：\n  ${secrets.join('\n  ')}`);
console.log('✓ 沒有發現金鑰');
const missing = findMissing(uploads, onGitHub);
if (missing.length) stop(`網頁引用的檔案不在上傳清單，也不在 GitHub：\n  ${missing.join('\n  ')}`);
console.log('✓ 網頁引用的檔案都齊全');

list('新增', added, max);
list('修改', changed, max);
list('只在 GitHub 上（不會刪除）', onGitHub.filter(path => !uploads.includes(path) && !KEPT_ON_GITHUB.has(path)), max);

// Folders that are wholly local are named once; stray files are named one by one.
const localFolders = new Map();
const strays = [];
for (const path of localOnly) {
  const top = path.split('/')[0];
  if (path.includes('/') && !uploads.some(other => other.startsWith(`${top}/`))) localFolders.set(top, (localFolders.get(top) || 0) + 1);
  else if (!KEPT_ON_GITHUB.has(path)) strays.push(path);
}
list('只留在本機，不會上傳', [...[...localFolders].map(([name, count]) => `${name}/（${count} 個檔案）`), ...strays], Infinity);

// Edits made on GitHub since the last upload from here would be overwritten.
let last = '';
try { last = git('config', '--get', 'ai4x.lastdeploy'); } catch { /* first upload */ }
if (last && todo.length) {
  const theirs = new Set(git('-c', 'core.quotepath=off', 'diff', '--name-only', last, 'HEAD').split('\n'));
  const clash = changed.filter(path => theirs.has(path));
  list('注意：上次上傳後，這些檔案在 GitHub 上被改過', clash, Infinity);
  if (clash.length && flags.has('--push') && !flags.has('--overwrite')) stop('請先確認上面的檔案。若要以本機版本為準，請加上 --overwrite。');
}

if (!todo.length) { console.log('\n✓ GitHub 已是最新版本，不需要上傳。'); process.exit(0); }
console.log(`\n共 ${todo.length} 個檔案：新增 ${added.length}、修改 ${changed.length}`);
if (!flags.has('--push')) { console.log('這是預覽，沒有上傳任何檔案。要上傳請執行：npm run deploy'); process.exit(0); }

const [name, email] = identity();
if (!flags.has('--yes')) {
  if (!process.stdin.isTTY) stop('需要在終端機中確認後才能上傳。');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`\n以 ${name} 的身分公開上傳到官網？請輸入 yes：`);
  prompt.close();
  if (answer.trim().toLowerCase() !== 'yes') stop('您沒有輸入 yes。');
}

for (const path of todo) {
  mkdirSync(dirname(join(CLONE, path)), { recursive: true });
  copyFileSync(join(ROOT, path), join(CLONE, path));
}
git('add', '--', ...todo);
const staged = git('-c', 'core.quotepath=off', 'diff', '--cached', '--name-only', '--no-renames').split('\n').filter(Boolean);
const surprise = staged.filter(path => !todo.includes(path));
if (surprise.length) stop(`準備提交的內容有清單以外的檔案：\n  ${surprise.join('\n  ')}`);
git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `Update site (${staged.length} files)`);
const auth = ON_GITHUB ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : [];
try { git(...auth, 'push', '-q', 'origin', BRANCH); }
catch (error) { stop(`推送失敗：${String(error.stderr || error.message).trim()}\n  提交仍保留在 ${CLONE}，尚未公開。`); }
git('config', 'ai4x.lastdeploy', git('rev-parse', 'HEAD'));
console.log(`\n✓ 已推送 ${staged.length} 個檔案`);

if (ON_GITHUB) {
  console.log('等待官網更新，最多 5 分鐘…');
  let waiting = staged;
  for (const until = Date.now() + 300000; waiting.length && Date.now() < until;) {
    await new Promise(done => setTimeout(done, 15000));
    const unread = [];
    waiting = [...await compareLive(waiting, unread), ...unread];
  }
  if (waiting.length) list('官網尚未更新，請稍後執行 npm run deploy:check', waiting, max);
  else console.log('✓ 官網已更新，和本機一致');
}
