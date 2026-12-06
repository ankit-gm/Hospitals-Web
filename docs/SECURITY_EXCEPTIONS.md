# Documented Security Exceptions Register

CI enforces `pnpm audit --prod --audit-level=high --json` via [ci-audit-gate.mjs](file:///Users/ankityadav/Desktop/hospital-website/scripts/ci-audit-gate.mjs) and [SECURITY_EXCEPTIONS.json](file:///Users/ankityadav/Desktop/hospital-website/docs/SECURITY_EXCEPTIONS.json). Any unapproved or expired `high`/`critical` advisory **fails the CI build (`exit 1`)**.

Every Trivy `HIGH`/`CRITICAL` scan across the repository and all 3 container images (`api`, `cms`, `web`) likewise runs with `exit-code: "1"` (no silent `|| true`).

## Active Production Dependency Exceptions (All Expire `2027-03-06`)

| Package | Advisory / Scope | Severity | Owner | Reason & Compensating Controls | Expiry |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `next@15.4.11` | `GHSA-p293-qw3h-jr36`, `GHSA-2xp9-vwfh-vxw4`, `GHSA-2464-fhr4-w9xw` + 12 `high` advisories (`<15.5.28`) | Critical / High | `@ankit-gm` | `@payloadcms/next@3.94.2` peerDependencies strictly require Next `>=15.4.11 <15.5.0 \|\| >=16.4.5 <17.0.0`. Production runs Linux Alpine (not Windows), Cloudflare WAF guards perimeter, image remotePatterns are restricted, and all authorization/CSRF runs in NestJS BFF. Planned fix: coordinated Payload CMS + Next.js 16.4+ major upgrade PR. | `2027-03-06` |
| `sharp@0.33.5` | `GHSA-f88m-g3jw-g9cj`, `GHSA-rgj7-g3m4-5g8c`, `GHSA-wq5f-xc86-pv6w` | High | `@ankit-gm` | Transitive dependency of Payload CMS media handling; Payload CMS `/admin` is restricted to authenticated hospital editors behind VPN/IP allowlisting. | `2027-03-06` |
| `zod@3.24.1` | `GHSA-mrhx-c7xc-m3w5` (`<4.6.6`) | High | `@ankit-gm` | Patched in Zod v4 breaking major release; mitigated via Express/Nest request size limits and explicit max lengths on all Zod string/array schemas. | `2027-03-06` |
| `deepmerge-ts`, `effect` | `GHSA-ggr8-5vv4-36mx`, `GHSA-7589-6fvf-x4pw` | High | `@ankit-gm` | Pulled only by `@prisma/config` CLI migration tooling; never imported or executed in runtime HTTP request paths. | `2027-03-06` |
