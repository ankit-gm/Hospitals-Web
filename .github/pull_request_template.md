## Summary

Describe the change, linked issue/phase, and scope across `apps/web`, `apps/api`, `apps/cms`, or `packages/shared`.

## Verification Checklist

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass locally
- [ ] Unit, contract, or Playwright E2E tests added/updated for behavioral changes
- [ ] Zero secrets, `.env` files, certificates (`*.pem`, `*.key`), DB dumps, or real patient data included
- [ ] Any dependency or container exception has an owner, reason, and expiry documented in `docs/SECURITY_EXCEPTIONS.md`
- [ ] Docs/wiki updated if behavior changed
