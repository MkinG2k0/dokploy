# DeployBox: upstream v0.32.1 migration candidate

## Branch and scope
- Upstream base: `f864942374b81c29e8c19553690b1c7092171267` (Dokploy v0.32.1).
- Legacy source: `MkinG2k0/dokploy` main at `1cd120477a8b5bfb53eea65d3e17fc00fec4f59e` (DeployBox v0.31.0).
- Migration branch: `deploybox/upstream-v0.32.1`. Existing main is not changed. The 604-path direct-merge conflict was avoided by porting behavior onto upstream rather than reintroducing Next.js.

## Ported
- Russian/English locale selector (browser preference + persistent selection); original dictionaries preserved, exact-match JSX translations and updated navigation. Unmatched new upstream phrases use English as a fallback; a complete translation of all new routes remains separate work.
- Optional T-Bank billing (Free 1 server, Pro 399 RUB / 10 servers, Agency 999 RUB / 50 servers per 30 days), signed webhook, pending payment intents, server quotas, payment history, cancel auto-renewal, separate gated renewal worker. Existing Stripe integration remains upstream-compatible while T-Bank is not enabled. Refunds are recorded and must be reconciled by an administrator; automated refund entitlement reversal is not enabled. Cancel/renewal behavior needs real gateway sandbox regression tests.
- Platform admin reads all users only for configured root ids, excludes API-key/impersonated sessions, permits manual subscription and expiry changes following upstream sensitive verification, and audits mutations. The change disables rebill rather than inventing payment consent.
- Four-step DeployBox wizard, simulated test server/deployment (no remote resources), own VPS connection, public and configured GitHub/GitLab/Bitbucket/Gitea source types, project/build configuration, deployment status/log view and completion. Browser refresh revalidates choices; only step is persisted. Git provider setup uses existing Dokploy provider components; real private-provider OAuth workflows need end-to-end testing.
- Aeza tariff configuration + T-Bank VPS checkout; an order is permitted only after its matched payment is confirmed. Paid provider automation is disabled by default; exact provider catalog, SSH and setup behavior require vendor sandbox validation.
- Additive migration 0229, migration adapter for exact legacy schema and history, candidate image workflow. No release or live Docker image was published.

## Build and tests
Use Node `26.15.1` and pnpm `10.34.9` (pinned by upstream). `pnpm install --frozen-lockfile`, then `NODE_OPTIONS=--max-old-space-size=6144 pnpm --filter dokploy run typecheck`, `pnpm --filter dokploy exec vitest run --config __test__/deploybox/vitest.config.ts`, and `pnpm --filter dokploy run build`. A restricted cloud environment may require `--ignore-scripts` for compile-only checks; production must build the native Docker/terminal dependencies normally.

On an empty PostgreSQL-compatible PGlite database, run `scripts/deploybox/check-migration.mjs` with `PGLITE_MODULE` pointing to an installed @electric-sql/pglite module. It executes 230 upstream+DeployBox migrations and checks reapplying 0229. The legacy fixture check executes 164 old migrations and 77 missing new ones with an existing user, subscription and payment, plus preserves the onboarding step. These checks do **not** substitute for running on a copy of the real PostgreSQL database.

## Existing DeployBox database: migration is intentionally not an automatic production startup
The two histories share migrations 0000–0152 and then diverge. Drizzle's normal timestamp-based migration can skip upstream changes if run directly on the old fork database. Under maintenance, disable all app/worker processes, take a complete database backup, restore it to a disposable database, then execute the generated `scripts/deploybox/legacy-upgrade.sql` using `psql -v ON_ERROR_STOP=1 -f ...`. The script requires the exact old migration hashes and rejects unrecognized history. It preserves the legacy onboarding boolean/integer data, adds upstream migrations one at a time, records their real hashes, and applies 0229. Rehearse on restored production data, compare table/row counts, inspect subscription and server ownership, verify all application paths, and only then schedule a production change with rollback backup. Do not mix this bridge with an already modified legacy schema. A fresh database uses normal upstream migration entry point.

## Activation (staging first)
Set `IS_CLOUD=true`, `DEPLOYBOX_BILLING_PROVIDER=tbank`, `DEPLOYBOX_APP_URL=https://...`, `TINKOFF_TERMINAL_KEY`, `TINKOFF_PASSWORD`; configure webhook `/api/webhooks/tinkoff`. Never put keys in source or build artifacts. Default Stripe flow remains unchanged without this explicit setting. Self-hosted test wizard can be enabled separately with `DEPLOYBOX_ONBOARDING_ENABLED=true`.

Keep `DEPLOYBOX_AUTORENEW_ENABLED=false` and `DEPLOYBOX_AEZA_ENABLED=false` until payment, retry/allocation, cancellation, refund and real provisioning flows are validated with sandbox credentials. For Aeza, set the three confirmed tariff prices in integer kopeks via environment and configure `AEZA_API_TOKEN` only on the backend. Do not assume prices from older code still apply. Root admin access is based on upstream `USER_ADMIN_ID`.

## Remaining acceptance checks
- Review all untranslated new upstream UI strings; verify both languages visually in a running signed-in browser.
- Full native Docker image build/run; live Postgres and Redis; verify cloud and self-hosted workflows, real deployment logs and private Git OAuth; payment gateway sandbox (including repeated webhook, network loss, cancellation/refund, recurring retries and T-Bank/Aeza provisioning). Rehearse the bridge on real backup data, including any schema drift.
- Run CI on the feature branch. If approved, manually publish a candidate tag, not `latest`. Never upgrade an existing production DB merely by running the new image.
