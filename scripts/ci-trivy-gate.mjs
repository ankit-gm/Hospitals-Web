import fs from 'node:fs';

const file = process.argv[2];
const targetLabel = process.argv[3] || file;
const exceptionsPath = 'docs/SECURITY_EXCEPTIONS.json';

if (!file || !fs.existsSync(file)) {
  console.error(`Missing Trivy JSON file: ${file}`);
  process.exit(1);
}

const { exceptions = [], trivyExceptions = [] } = JSON.parse(
  fs.readFileSync(exceptionsPath, 'utf8'),
);

const now = Date.now();
const activeMap = new Map();
const expired = [];

for (const ex of [...exceptions, ...trivyExceptions]) {
  const expMs = Date.parse(`${ex.expiresAt}T23:59:59Z`);
  if (!Number.isFinite(expMs) || expMs <= now) {
    expired.push(ex);
  } else {
    if (ex.ghsa) activeMap.set(ex.ghsa, ex);
    if (ex.cve) activeMap.set(ex.cve, ex);
    if (ex.package) activeMap.set(`pkg:${ex.package}`, ex);
  }
}

if (expired.length > 0) {
  for (const e of expired) {
    console.log(`::error::Expired security exception ${e.ghsa || e.cve || e.package} (expired ${e.expiresAt}, owner ${e.owner})`);
  }
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(file, 'utf8'));
const results = Array.isArray(report.Results) ? report.Results : [];
const allFindings = [];

for (const res of results) {
  for (const v of res.Vulnerabilities || []) {
    if (v.Severity === 'HIGH' || v.Severity === 'CRITICAL') {
      allFindings.push({
        target: res.Target,
        id: v.VulnerabilityID,
        pkg: v.PkgName,
        installed: v.InstalledVersion,
        fixed: v.FixedVersion || 'unfixed',
        severity: v.Severity,
        title: v.Title || '',
      });
    }
  }
}

const blocking = [];
const exempted = [];

for (const f of allFindings) {
  const matched =
    activeMap.get(f.id) ||
    (f.pkg && activeMap.get(`pkg:${f.pkg}`) && activeMap.get(`pkg:${f.pkg}`).allowTrivyPkg
      ? activeMap.get(`pkg:${f.pkg}`)
      : null);
  if (matched) {
    exempted.push({ f, matched });
  } else {
    blocking.push(f);
  }
}

console.log(
  `[${targetLabel}] Trivy HIGH/CRITICAL findings: ${allFindings.length} total (${exempted.length} documented exceptions, ${blocking.length} blocking).`,
);

for (const { f, matched } of exempted.slice(0, 15)) {
  console.log(
    `[EXEMPTED until ${matched.expiresAt}] ${f.severity} ${f.id} ${f.pkg}@${f.installed} (fixed: ${f.fixed}) target=${f.target}`,
  );
}

for (const f of blocking.slice(0, 25)) {
  console.log(
    `::error::[${targetLabel}] ${f.severity} ${f.id} in ${f.pkg}@${f.installed} (fixed: ${f.fixed}) on ${f.target}`,
  );
}

if (blocking.length > 0) {
  process.exit(1);
}

