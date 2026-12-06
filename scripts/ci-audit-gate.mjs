import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const exceptionsPath = path.resolve(process.cwd(), 'docs/SECURITY_EXCEPTIONS.json');
const { exceptions = [] } = JSON.parse(fs.readFileSync(exceptionsPath, 'utf8'));

const now = Date.now();
const activeByGhsa = new Map();
const expired = [];

for (const ex of exceptions) {
  const expMs = Date.parse(`${ex.expiresAt}T23:59:59Z`);
  if (!Number.isFinite(expMs) || expMs <= now) {
    expired.push(ex);
  } else {
    activeByGhsa.set(ex.ghsa, ex);
  }
}

if (expired.length > 0) {
  console.error('EXPIRED SECURITY EXCEPTIONS DETECTED:');
  for (const e of expired) {
    console.error(` - ${e.ghsa} (${e.package}) expired on ${e.expiresAt} (owner: ${e.owner})`);
  }
  process.exit(1);
}

let rawJson = '';
try {
  rawJson = execSync('pnpm audit --prod --audit-level=high --json', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  // pnpm audit exits non-zero when advisories exist; parse stdout JSON
  rawJson = err.stdout ? String(err.stdout) : '';
}

if (!rawJson.trim()) {
  console.error('Failed to obtain JSON output from pnpm audit --prod --audit-level=high --json');
  process.exit(1);
}

const report = JSON.parse(rawJson);
const advisories = Object.values(report.advisories || {}).filter(
  (a) => a.severity === 'high' || a.severity === 'critical',
);

const blocking = [];
const exempted = [];

for (const adv of advisories) {
  const ex = activeByGhsa.get(adv.github_advisory_id);
  if (ex) {
    exempted.push({ adv, ex });
  } else {
    blocking.push(adv);
  }
}

console.log(
  `Production high/critical advisories: ${advisories.length} total, ${exempted.length} time-bound documented exceptions, ${blocking.length} unapproved.`,
);

for (const { adv, ex } of exempted) {
  console.log(
    `[EXEMPTED until ${ex.expiresAt}] ${adv.severity.toUpperCase()} ${adv.module_name} (${adv.github_advisory_id}) owner=${ex.owner}`,
  );
}

if (blocking.length > 0) {
  console.error('\nBLOCKING PRODUCTION VULNERABILITIES (no active exception):');
  for (const adv of blocking) {
    console.error(
      ` - ${adv.severity.toUpperCase()} ${adv.module_name} ${adv.vulnerable_versions} (${adv.github_advisory_id}): ${adv.title}`,
    );
  }
  process.exit(1);
}

console.log('pnpm audit --prod --audit-level=high gate PASSED (0 unapproved or expired advisories).');
