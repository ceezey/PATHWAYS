# Role-aware migration replay

This runbook validates the active Prisma history in a fresh loopback-only
PostgreSQL cluster. It is not a deployment command and never reads a hosted
credential or environment file.

The active history is:

1. `0001_init`
2. `0002_pathways_foundation`
3. `0003_pathways_projects_collection`
4. `0004_pathways_finance_evaluation_decisions`
5. `0005_supabase_security_adapter`
6. `0006_auth_session_liveness`

Migrations 0001-0004 run as the synthetic `prisma` owner. Migrations 0005 and
0006 run as synthetic local `postgres`, matching their reviewed administrator
preflights. The replay requires all 39 `pathways` tables, all 15 legacy
`public` application tables and their data to remain present, the exact six-row
completed ledger, the Auth foreign key, the restricted liveness helper and no
direct runtime access to `auth.sessions`.

Run from this directory:

```powershell
.\Replay-Local.ps1
```

Success prints `PHASE6_LOCAL_REPLAY=PASS`,
`LEGACY_TABLE_PRESERVATION=PASS`, and `DISPOSABLE_LOCAL_CLEANUP=PASS`.
The runner removes only its validated `.tmp/pathways-phase6-*` directory after
the disposable cluster is stopped. An uncertain stop preserves the directory
and fails.

Migration `0095_retire_legacy_public_tables` drops those 15 legacy `public`
tables. It runs only in the `-MigrationBaseline` forward chain, which therefore
prints no `LEGACY_TABLE_PRESERVATION=PASS`; the historical modes still require
the 15 tables through 0025.

Migration `0096_audit_tamper_evidence` makes `pathways.audit_logs` append-only
and hash-chained per organization. The `-MigrationBaseline` chain runs
`audit-tamper-runtime.sql` and, on a throwaway clone it drops afterwards, the
200-insert race `audit-tamper-concurrency.mjs`.

Migration `0097_publication_checklist` makes publication and public media
approval require the approver's checklist, and moves the public view body into
`p97_view_payload` so the approver's review read and the public page compute the
same figures. The `-MigrationBaseline` chain runs `publication-checklist-runtime.sql`.

Migration `0098_rate_limiting` adds the fixed-window request counters behind the
sign-in, public analytics and public media limits (`pathways.rate_limit_hit`).
`Verify-Forward.ps1` checks the table and function grants and, as
`pathways_runtime`, that the limit holds and only hashes are stored.

Migration `0099_org_template_rule_save` replaces
`pathways_rules_internal.configuration_operation` under `rules_config_owner`
with typed scalar variables (`admitted_gen`, `admitted_wm`) instead of an
unassigned `record`, fixing cold-session organization template rule saves.
`Verify-Forward.ps1` checks the replaced function inventory and proves
cold-session template create, draft, duplicate-code refusal, activation
refusal, idempotency replay and copy-to-project on a fresh `psql` connection.

Session liveness ships as migration-managed SQL; its historical deployment runner was removed on 2026-10-09 and remains in git history.

## Replay through Project/Activity creation-contract migration 0025

Run the complete current history and the P08 source-only acceptance suite with:

```powershell
.\Replay-Local.ps1 -ProjectActivityCreationRepair
```

This mode replays migrations `0001` through
`0025_project_activity_creation_contract`, expects 46 `pathways` tables and 25
finished Prisma ledger rows, and runs the existing feature/dashboard regressions
plus `project-activity-creation-contract-runtime.sql`. A successful run adds
`PROJECT_ACTIVITY_CREATION_CONTRACT_RUNTIME=PASS` before the legacy-preservation
and cleanup markers. It remains disposable/local only and does not authorize a
managed migration.

## Defense demo wipe (hosted PATHWAYS-devV2)

Clears all domain data before a reseed and keeps users and reference data.

- `hosted-defense-demo-wipe-dry-run.sql` prints row counts per table (KEEP or WIPE), proves `postgres` can truncate every target table through temporary owner-role membership, then rolls back.
- `hosted-defense-demo-wipe.sql` runs one `TRUNCATE ... RESTART IDENTITY` (no CASCADE) over every `pathways` and `pathways_rules_internal` table except the keep list, resets `sweep_cursor`, revokes the temporary memberships, verifies the wiped tables are empty and commits.

Run order: dry run, then wipe, both in the Supabase SQL editor as `postgres`. Set `RULES_DISPATCH_ENABLED=false` and let the scheduler stop first. Preview and Production share devV2, so the wipe hits both. `audit_logs` and `audit_chain_heads` are cleared (the TRUNCATE runs under the replica role, since 0096 blocks it otherwise) and `storage.objects` is not touched. Kept tables: `pathways` organizations, roles, permissions, role_permissions, system_users, user_step_up_pins, signin_lockouts and `pathways_rules_internal` source_operation_catalog, calendar_configuration, sweep_cursor. `node --test scripts/db/defense/demo-wipe.test.mjs` checks the list against the migrations.
