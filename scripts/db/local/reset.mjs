// Rebuilds the LOCAL Supabase database (supabase/config.toml) from the Prisma
// migration ledger, then writes the synthetic seed. Loopback container only: it
// never reads hosted credentials or env files.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { localDatabase } from './target.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const migrationsDir = path.join(root, 'apps', 'api', 'prisma', 'migrations')
const phase6Dir = path.join(root, 'infra', 'supabase', 'replay')
const stageDir = path.join(root, '.tmp', 'local-db', 'migrations')
const seedDir = path.join(root, '.tmp', 'local-seed')
const isCredentialsFile = (name) => /^credentials-\d+\.json$/.test(name)
// Auth accounts outlive a reset, as hosted ones do, so the same passwords and authenticators keep working.
const authTables = ['auth.users', 'auth.identities', 'auth.mfa_factors']

const baseline = '0000_pathways_baseline_through_0026'
// Migrations that require DBA role preprovisioning before they run, mapped to
// the reviewed phase 6 script that provisions those roles.
const preprovision = {
  '0031_f10_f11_rules_runtime': 'hosted-rules-preprovision.sql',
  '0034_core_feature_completion': 'hosted-core-preprovision.sql',
  '0037_step_up_pin': 'hosted-step-up-pin-preprovision.sql',
  '0041_activity_media_evidence': 'hosted-activity-media-preprovision.sql',
  '0044_activity_progress_review': 'hosted-activity-review-preprovision.sql',
  '0053_expense_submit_race': 'hosted-expense-submit-preprovision.sql',
  // 0056 replaces two rules_enqueue_owner functions through its own SET-only chain, as hosted-plan does.
  '0056_indicator_type': 'hosted-indicator-type-preprovision.sql',
  // One chain to six rules owner roles covers both 0059 and 0060.
  '0059_rules_recommendation_auto_resolve': 'hosted-rules-catalog-preprovision.sql',
  '0062_rules_escalated_alert_list': 'hosted-rules-escalation-preprovision.sql',
  '0063_rules_scope_memo': 'hosted-rules-scope-memo-preprovision.sql',
  // 0072 replaces rules-owned functions through a SET-only chain to six rules owner roles.
  '0072_severity_classification': 'hosted-rules-severity-preprovision.sql',
  // 0073 replaces rules-owned functions and the bindings CHECK through a SET-only chain to three rules owner roles.
  '0073_rules_kpi_assessment_metrics': 'hosted-rules-metrics-preprovision.sql',
  // 0075 replaces a report_projection_owner function through a SET-only membership, like 0053.
  '0075_indicator_summary_measurement_lookup': 'hosted-indicator-summary-preprovision.sql',
  // 0076 replaces report and rules owner functions through a SET-only chain to three owner roles.
  '0076_saddd_exact_counts': 'hosted-saddd-exact-preprovision.sql',
  // 0090 replaces a rules_config_owner function through a SET-only chain to that role and rules_store_owner.
  '0090_test_case_gap_closure': 'hosted-test-case-gaps-preprovision.sql',
  // 0091 creates the backup owner and job roles and a SET-only chain to the backup, rules and report owner roles.
  '0091_backup_recovery': 'hosted-backup-preprovision.sql',
  // 0092 replaces and adds rules-owned functions through a SET-only chain to six rules owner roles.
  '0092_rules_outcomes_freshness': 'hosted-rules-outcomes-preprovision.sql',
  // 0093 replaces and adds rules-owned functions through a SET-only chain to three rules owner roles.
  '0093_alert_outcome_notes': 'hosted-alert-notes-preprovision.sql',
  // 0099 replaces a rules_config_owner function through a SET-only chain to that role and rules_store_owner.
  '0099_org_template_rule_save': 'hosted-org-template-rule-preprovision.sql',
}
// Hosted DBAs revoke the temporary owner-role memberships right after 0031 and 0034 (and the later pairs).
// Local runs the same reviewed cleanups at the same points, so later migrations (0037's
// definers in particular) see the hosted role state instead of a stronger prisma.
// The local prerequisite database CREATE grant to prisma is preserved.
const cleanup = {
  '0031_f10_f11_rules_runtime': [
    'hosted-rules-cleanup.sql',
    ['-v', 'original_prisma_database_create=true'],
  ],
  '0034_core_feature_completion': ['hosted-core-cleanup.sql', []],
  // 0041's temporary SET chain to rules_store_owner/rules_enqueue_owner is revoked right after it.
  '0041_activity_media_evidence': ['hosted-activity-media-cleanup.sql', []],
  // 0044's temporary SET chain to the rules owner roles is revoked right after it.
  '0044_activity_progress_review': ['hosted-activity-review-cleanup.sql', []],
  // 0053's temporary SET membership to finance_operation_owner is revoked right after it.
  '0053_expense_submit_race': ['hosted-expense-submit-cleanup.sql', []],
  // 0056's temporary chain is revoked right after it.
  '0056_indicator_type': ['hosted-indicator-type-cleanup.sql', []],
  // The shared 0059/0060 rules-catalog chain is revoked right after 0060.
  '0060_rules_budget_beneficiary_survey_metrics': ['hosted-rules-catalog-cleanup.sql', []],
  // 0062's temporary SET membership to rules_human_owner is revoked right after it.
  '0062_rules_escalated_alert_list': ['hosted-rules-escalation-cleanup.sql', []],
  // 0063's temporary SET chain to rules_store_owner and rules_eligibility_owner is revoked right after it.
  '0063_rules_scope_memo': ['hosted-rules-scope-memo-cleanup.sql', []],
  // 0072's temporary SET chain to the six rules owner roles is revoked right after it.
  '0072_severity_classification': ['hosted-rules-severity-cleanup.sql', []],
  // 0073's temporary SET chain to the three rules owner roles is revoked right after it.
  '0073_rules_kpi_assessment_metrics': ['hosted-rules-metrics-cleanup.sql', []],
  // 0075's temporary SET membership to report_projection_owner is revoked right after it.
  '0075_indicator_summary_measurement_lookup': ['hosted-indicator-summary-cleanup.sql', []],
  // 0076's temporary SET chain to the report and rules owner roles is revoked right after it.
  '0076_saddd_exact_counts': ['hosted-saddd-exact-cleanup.sql', []],
  // 0090's temporary SET chain to rules_store_owner and rules_config_owner is revoked right after it.
  '0090_test_case_gap_closure': ['hosted-test-case-gaps-cleanup.sql', []],
  // 0091's temporary chain is revoked and the backup owner gets its three permanent memberships right after it.
  '0091_backup_recovery': ['hosted-backup-cleanup.sql', []],
  // 0092's temporary SET chain to six rules owner roles is revoked right after it.
  '0092_rules_outcomes_freshness': ['hosted-rules-outcomes-cleanup.sql', []],
  // 0093's temporary SET chain to three rules owner roles is revoked right after it.
  '0093_alert_outcome_notes': ['hosted-alert-notes-cleanup.sql', []],
  // 0099's temporary SET chain to rules_store_owner and rules_config_owner is revoked right after it.
  '0099_org_template_rule_save': ['hosted-org-template-rule-cleanup.sql', []],
}

function run(command, args, { input, env, label } = {}) {
  // The Windows shell splits unquoted arguments, so quote any that contain spaces.
  const shell = process.platform === 'win32'
  const quoted = shell ? args.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)) : args
  const result = spawnSync(command, quoted, {
    cwd: root,
    stdio: input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'],
    input,
    env: { ...process.env, MSYS_NO_PATHCONV: '1', ...env },
    shell,
  })
  if (result.status !== 0) throw new Error(`${label ?? command} failed (exit ${result.status})`)
}

function psql(sql, label, vars = []) {
  run(
    'docker',
    [
      'exec',
      '-i',
      localDatabase.container,
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
      '-U',
      'postgres',
      '-d',
      'postgres',
      ...vars,
    ],
    {
      input: sql,
      label,
    },
  )
}

function assertLocalContainer() {
  const published = execFileSync('docker', ['port', localDatabase.container, '5432/tcp'], {
    encoding: 'utf8',
  })
  if (!published.split(/\r?\n/).some((line) => line.trim().endsWith(`:${localDatabase.port}`))) {
    throw new Error(
      `${localDatabase.container} is not published on ${localDatabase.port}. Run pnpm db:local:start.`,
    )
  }
}

// The reviewed hosted preprovision scripts pin two hosted project refs. The local
// Supabase container has the same ordinary-postgres/supabase_admin role profile,
// so the body is reused unchanged except for that pin.
function runPreprovision(file, vars = []) {
  const sql = readFileSync(path.join(phase6Dir, file), 'utf8')
  const pin = ":'target_project_ref' IN ('mvzxitlbtkkyvubgbcmx','klbtoqdalmcsfjqophty')"
  if (!sql.includes(pin))
    throw new Error(`${file} target pin changed; review before reusing it locally`)
  psql(sql.replace(pin, ":'target_project_ref'='local'"), file, [
    ...vars,
    '-v',
    'target_project_ref=local',
    '-v',
    'expected_database=postgres',
  ])
}

// Prisma applies every pending migration it can see, so migrations are staged
// below .tmp (required by prisma.replay.config.ts) up to each preprovision point.
function deployStaged(names) {
  for (const name of names)
    cpSync(path.join(migrationsDir, name), path.join(stageDir, name), { recursive: true })
  run(
    'pnpm',
    [
      '--filter',
      '@pathways/api',
      'exec',
      'prisma',
      'migrate',
      'deploy',
      '--config',
      path.join(phase6Dir, 'prisma.replay.config.ts'),
    ],
    {
      env: {
        DIRECT_URL: localDatabase.prismaUrl,
        DATABASE_URL: localDatabase.prismaUrl,
        PATHWAYS_PHASE6_REPLAY_MIGRATIONS: stageDir,
      },
      label: 'prisma migrate deploy',
    },
  )
}

// The Auth accounts as SQL data, or null when there are none; held in memory only because it carries password hashes.
function saveAccounts() {
  const docker = (args) =>
    execFileSync('docker', ['exec', localDatabase.container, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  const count = docker([
    'psql',
    '-U',
    'postgres',
    '-d',
    'postgres',
    '-tAc',
    'SELECT count(*) FROM auth.users',
  ])
  if (Number(count.trim()) === 0) return null
  return docker([
    'pg_dump',
    '-U',
    'postgres',
    '-d',
    'postgres',
    '--data-only',
    ...authTables.flatMap((table) => ['--table', table]),
  ])
}

function main() {
  assertLocalContainer()
  const accounts = saveAccounts()
  run('npx', ['supabase', 'db', 'reset', '--local', '--no-seed'], { label: 'supabase db reset' })

  // Local stand-ins for the hosted DBA prerequisites the baseline expects.
  psql(
    `CREATE ROLE prisma LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${localDatabase.prismaPassword}';
GRANT prisma TO postgres WITH INHERIT TRUE, SET TRUE;
GRANT CREATE ON DATABASE postgres TO prisma;
GRANT USAGE, CREATE ON SCHEMA public TO prisma;
GRANT TEMPORARY ON DATABASE postgres TO prisma, authenticator, supabase_auth_admin, supabase_storage_admin,
  supabase_etl_admin, supabase_read_only_user, supabase_realtime_admin, supabase_replication_admin, supabase_privileged_role;
REVOKE TEMPORARY ON DATABASE postgres FROM PUBLIC;`,
    'local prerequisites',
  )

  // The baseline runs as the administrator on fresh databases only; Prisma then
  // registers it by checksum, exactly as on existing databases.
  psql(readFileSync(path.join(migrationsDir, baseline, 'migration.sql'), 'utf8'), baseline)
  rmSync(stageDir, { recursive: true, force: true })
  mkdirSync(stageDir, { recursive: true })
  cpSync(
    path.join(migrationsDir, 'migration_lock.toml'),
    path.join(stageDir, 'migration_lock.toml'),
  )
  cpSync(path.join(migrationsDir, baseline), path.join(stageDir, baseline), { recursive: true })
  run(
    'pnpm',
    [
      '--filter',
      '@pathways/api',
      'exec',
      'prisma',
      'migrate',
      'resolve',
      '--applied',
      baseline,
      '--config',
      path.join(phase6Dir, 'prisma.replay.config.ts'),
    ],
    {
      env: {
        DIRECT_URL: localDatabase.prismaUrl,
        DATABASE_URL: localDatabase.prismaUrl,
        PATHWAYS_PHASE6_REPLAY_MIGRATIONS: stageDir,
      },
      label: 'register baseline',
    },
  )

  const remaining = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== baseline)
    .map((entry) => entry.name)
    .sort()
  let batch = []
  for (const name of remaining) {
    if (preprovision[name]) {
      if (batch.length) deployStaged(batch)
      batch = []
      runPreprovision(preprovision[name])
    }
    batch.push(name)
    if (cleanup[name]) {
      deployStaged(batch)
      batch = []
      runPreprovision(...cleanup[name])
    }
  }
  if (batch.length) deployStaged(batch)

  // The API refuses owner connections; give the non-owner runtime role a
  // local-only login.
  psql(
    `ALTER ROLE pathways_runtime WITH LOGIN PASSWORD '${localDatabase.runtimePassword}';`,
    'runtime login',
  )

  // Restored in one transaction; if that fails the seed makes new accounts with new passwords instead.
  let kept = false
  if (accounts) {
    try {
      psql(accounts, 'restore accounts', ['--single-transaction'])
      kept = true
    } catch (error) {
      console.warn(`Accounts were not kept (${error.message}); the seed writes new passwords.`)
    }
  }
  // New accounts make every earlier passwords file stale.
  if (!kept) {
    mkdirSync(seedDir, { recursive: true })
    for (const name of readdirSync(seedDir).filter(isCredentialsFile)) {
      rmSync(path.join(seedDir, name))
    }
  }

  run('node', [path.join(root, 'scripts', 'db', 'local/seed.mjs')], {
    label: 'local synthetic seed',
  })
}

main()
