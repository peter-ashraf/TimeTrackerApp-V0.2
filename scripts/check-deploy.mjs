#!/usr/bin/env node
// Pre-deploy guard. Usage: node scripts/check-deploy.mjs [--write-meta]
//   (default)      run safety checks before the build
//   --write-meta   after the build, write dist/deploy-meta.json
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { evaluateDeploy, FORCE_HINT } from './deploy-guard-lib.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (...args) => { try { return git(...args); } catch { return null; } };
const isAncestor = (a, b) => {
  try { execFileSync('git', ['merge-base', '--is-ancestor', a, b], { stdio: 'ignore' }); return true; } catch { return false; }
};
const force = process.env.DEPLOY_FORCE === '1';

if (process.argv.includes('--write-meta')) {
  const meta = {
    commit: git('rev-parse', 'HEAD'),
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    builtAt: new Date().toISOString(),
  };
  mkdirSync('dist', { recursive: true });
  writeFileSync('dist/deploy-meta.json', JSON.stringify(meta, null, 2) + '\n');
  console.log(`[deploy-guard] wrote dist/deploy-meta.json (${meta.commit})`);
  process.exit(0);
}

try {
  git('fetch', 'origin', 'main', 'gh-pages');
} catch (e) {
  if (!force) {
    console.error(`[deploy-guard] git fetch origin main gh-pages failed: ${e.stderr || e.message}\n${FORCE_HINT}`);
    process.exit(1);
  }
  console.warn('[deploy-guard] fetch failed, continuing because DEPLOY_FORCE=1');
}

const head = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain', '--untracked-files=no').length > 0;
const originMain = tryGit('rev-parse', 'origin/main');
const headContainsOriginMain = !!originMain && isAncestor(originMain, head);

const metaRaw = tryGit('show', 'origin/gh-pages:deploy-meta.json');
let lastDeployed = null;
if (metaRaw) {
  try { lastDeployed = JSON.parse(metaRaw).commit || null; } catch { console.warn('[deploy-guard] deploy-meta.json on gh-pages is not valid JSON; ignoring.'); }
} else {
  console.warn('[deploy-guard] No deploy-meta.json on origin/gh-pages (first guarded deploy); skipping last-deploy check.');
}
const headContainsLastDeployed = !lastDeployed || isAncestor(lastDeployed, head);

const errors = evaluateDeploy({ dirty, headContainsOriginMain, lastDeployed, headContainsLastDeployed });
if (errors.length) {
  console.error('[deploy-guard] Refusing to deploy:\n' + errors.map(e => `  - ${e}`).join('\n') + `\n${FORCE_HINT}`);
  if (!force) process.exit(1);
  console.warn('[deploy-guard] DEPLOY_FORCE=1 set, continuing anyway.');
}
console.log(`[deploy-guard] OK to deploy ${head}`);
