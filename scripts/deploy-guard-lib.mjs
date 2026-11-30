// Pure decision helpers for the deploy guard (unit tested in tests/deployGuard.test.mjs).

export const FORCE_HINT = 'To override (not recommended), re-run with DEPLOY_FORCE=1.';

/** Returns an array of error strings; empty means OK. */
export function evaluateDeploy({ dirty, headContainsOriginMain, lastDeployed, headContainsLastDeployed }) {
  const errors = [];
  if (dirty) {
    errors.push('Working tree has uncommitted changes to tracked files. Commit or stash them first.');
  }
  if (!headContainsOriginMain) {
    errors.push('HEAD does not contain origin/main. Merge or rebase onto origin/main first, or you may deploy a build that drops recent work.');
  }
  if (lastDeployed && !headContainsLastDeployed) {
    errors.push(`HEAD does not contain the last deployed commit (${lastDeployed}). Deploying would overwrite newer work on gh-pages.`);
  }
  return errors;
}
