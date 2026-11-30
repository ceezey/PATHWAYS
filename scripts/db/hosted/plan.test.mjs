import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  BASELINE,
  MIGRATIONS_IN_ORDER,
  assertResumablePrefix,
  buildPlan,
  migrationsThrough,
  planIndexForAppliedCount,
  planMigrationOrder,
  planThrough,
} from './plan.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const migrationsDir = path.join(root, 'apps', 'api', 'prisma', 'migrations')

test('MIGRATIONS_IN_ORDER matches the real migrations directory exactly, in order', () => {
  const onDisk = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  assert.deepEqual([...MIGRATIONS_IN_ORDER].sort(), onDisk)
  // The migrations directory holds one folder per Prisma migration. 0000
  // squashes the original 0001-0026 into a single reviewed baseline, so the
  // ledger has 74 rows (baseline plus 0027-0057 and 0058-0099) even though the numbering has gaps.
  assert.equal(MIGRATIONS_IN_ORDER.length, 74)
  assert.equal(MIGRATIONS_IN_ORDER[0], BASELINE)
})

test('the dry-run plan order exactly matches the documented stop points', () => {
  const plan = buildPlan()
  const shape = plan.map((step) =>
    step.type === 'deploy'
      ? `deploy:${step.migrations.join(',')}`
      : step.type === 'preprovision' || step.type === 'cleanup'
        ? `${step.type}:${step.name}`
        : step.type,
  )
  assert.deepEqual(shape, [
    'create-role',
    'apply-baseline',
    'resolve-baseline',
    'deploy:0027_revised_csv_rbac,0028_revised_aggregate_permission_guards,0029_core_registration_and_import_support,0030_core_profile_partners',
    'preprovision:rules',
    'deploy:0031_f10_f11_rules_runtime',
    'cleanup:rules',
    'deploy:0032_core_workflow_actor_locks,0033_core_canonical_activity_review_guard',
    'preprovision:core',
    'deploy:0034_core_feature_completion',
    'cleanup:core',
    'deploy:0035_admin_read_access,0036_import_pdf_file_type',
    'preprovision:step-up-pin',
    'deploy:0037_step_up_pin,0038_import_smart_mapping,0039_project_partner_backfill,0040_default_registration_form',
    'preprovision:activity-media',
    'deploy:0041_activity_media_evidence',
    'cleanup:activity-media',
    'deploy:0042_proof_session_beneficiary_count',
    'deploy:0043_activity_overdue_explanation',
    'preprovision:activity-review',
    'deploy:0044_activity_progress_review',
    'cleanup:activity-review',
    'deploy:0045_f9_descriptive_aggregates',
    'deploy:0046_signin_lockout',
    'deploy:0047_revoke_sa_journeys_read',
    'deploy:0048_identity_review_grant',
    'deploy:0049_journey_event_note',
    'deploy:0050_import_value_map',
    'deploy:0051_indicator_library',
    'deploy:0052_signin_password_hook',
    'preprovision:expense-submit',
    'deploy:0053_expense_submit_race',
    'cleanup:expense-submit',
    'deploy:0054_p09_role_allows_grants',
    'deploy:0055_rbac_v4_grants',
    'preprovision:indicator-type',
    'deploy:0056_indicator_type',
    'cleanup:indicator-type',
    'deploy:0057_f9_survey_period_release',
    'deploy:0058_rules_decision_status_auto_resolved',
    'preprovision:rules-catalog',
    'deploy:0059_rules_recommendation_auto_resolve',
    'deploy:0060_rules_budget_beneficiary_survey_metrics',
    'cleanup:rules-catalog',
    'deploy:0061_activity_extension_requests',
    'preprovision:rules-escalation',
    'deploy:0062_rules_escalated_alert_list',
    'cleanup:rules-escalation',
    'preprovision:rules-scope-memo',
    'deploy:0063_rules_scope_memo',
    'cleanup:rules-scope-memo',
    'deploy:0064_evaluation_write_path',
    'deploy:0065_zone_check_memo',
    'deploy:0066_beneficiary_reach_kpi_values',
    'deploy:0067_beneficiary_progress_read',
    'deploy:0068_timeline_final_position',
    'deploy:0069_evaluation_auto_scoring',
    'deploy:0070_activity_escalations',
    'deploy:0071_assessment_score_entry',
    'preprovision:rules-severity',
    'deploy:0072_severity_classification',
    'cleanup:rules-severity',
    'preprovision:rules-metrics',
    'deploy:0073_rules_kpi_assessment_metrics',
    'cleanup:rules-metrics',
    'deploy:0074_indicator_measurement_lookup',
    'preprovision:indicator-summary',
    'deploy:0075_indicator_summary_measurement_lookup',
    'cleanup:indicator-summary',
    'preprovision:saddd-exact',
    'deploy:0076_saddd_exact_counts',
    'cleanup:saddd-exact',
    'deploy:0077_saddd_by_place',
    'deploy:0078_form_field_intake_metadata',
    'deploy:0079_import_date_order_and_sheet',
    'deploy:0080_participant_file_import',
    'deploy:0081_submission_check_once',
    'deploy:0082_permission_check_plpgsql',
    'deploy:0083_stage_import',
    'deploy:0084_smart_mapping_v4',
    'deploy:0085_public_tracker_live_revision',
    'deploy:0086_public_tracker_media',
    'deploy:0087_public_tracker_analytics',
    'deploy:0088_smart_mapping_v5',
    'deploy:0089_project_map_pins',
    'preprovision:test-case-gaps',
    'deploy:0090_test_case_gap_closure',
    'cleanup:test-case-gaps',
    'preprovision:backup',
    'deploy:0091_backup_recovery',
    'cleanup:backup',
    'preprovision:rules-outcomes',
    'deploy:0092_rules_outcomes_freshness',
    'cleanup:rules-outcomes',
    'preprovision:alert-notes',
    'deploy:0093_alert_outcome_notes',
    'cleanup:alert-notes',
    'deploy:0094_session_management',
    'deploy:0095_retire_legacy_public_tables',
    'deploy:0096_audit_tamper_evidence',
    'deploy:0097_publication_checklist',
    'deploy:0098_rate_limiting',
    'preprovision:org-template-rule',
    'deploy:0099_org_template_rule_save',
    'cleanup:org-template-rule',
    'alter-runtime-role',
    'postconditions',
  ])
})

test('planMigrationOrder covers every migration exactly once, in order', () => {
  assert.deepEqual(planMigrationOrder(), MIGRATIONS_IN_ORDER)
})

test('the rules cleanup step is flagged as needing the captured original_prisma_database_create value', () => {
  const plan = buildPlan()
  const rulesCleanup = plan.find((step) => step.type === 'cleanup' && step.name === 'rules')
  assert.ok(rulesCleanup.needsOriginalPrismaDatabaseCreate)
  const coreCleanup = plan.find((step) => step.type === 'cleanup' && step.name === 'core')
  assert.ok(!coreCleanup.needsOriginalPrismaDatabaseCreate)
})

test('planThrough without a migration keeps the whole plan', () => {
  const plan = buildPlan()
  assert.equal(planThrough(null, plan), plan)
  assert.equal(migrationsThrough(null), MIGRATIONS_IN_ORDER)
})

test('planThrough 0075 stops after its cleanup, then sets the runtime role and checks', () => {
  const through = '0075_indicator_summary_measurement_lookup'
  const steps = planThrough(through)
  const tail = steps.slice(-4).map((step) => `${step.type}:${step.name ?? step.migrations ?? ''}`)
  assert.deepEqual(tail, [
    `deploy:${through}`,
    'cleanup:indicator-summary',
    'alter-runtime-role:',
    'postconditions:',
  ])
  const deployed = steps.filter((step) => step.type === 'deploy').flatMap((step) => step.migrations)
  assert.deepEqual([BASELINE, ...deployed], migrationsThrough(through))
  assert.equal(migrationsThrough(through).at(-1), through)
})

test('planThrough keeps the same step objects so resume indexes still apply', () => {
  const plan = buildPlan()
  const kept = planThrough('0041_activity_media_evidence', plan)
  assert.ok(kept.every((step) => plan.includes(step)))
})

test('planThrough refuses an unknown migration or one inside a grouped deploy', () => {
  assert.throws(() => planThrough('0999_missing'), /not a known migration/)
  assert.throws(
    () => planThrough('0028_revised_aggregate_permission_guards'),
    /does not end a deploy step/,
  )
})

test('assertResumablePrefix accepts an empty ledger', () => {
  assert.equal(assertResumablePrefix([]), 0)
})

test('assertResumablePrefix accepts an exact finished prefix', () => {
  const ledger = MIGRATIONS_IN_ORDER.slice(0, 5).map((migration_name) => ({
    migration_name,
    finished_at: '2026-01-01T00:00:00Z',
    rolled_back_at: null,
  }))
  assert.equal(assertResumablePrefix(ledger), 5)
})

test('assertResumablePrefix refuses an unfinished row', () => {
  const ledger = [{ migration_name: BASELINE, finished_at: null, rolled_back_at: null }]
  assert.throws(() => assertResumablePrefix(ledger), /unfinished or rolled back/)
})

test('assertResumablePrefix refuses a rolled-back row', () => {
  const ledger = [
    { migration_name: BASELINE, finished_at: '2026-01-01', rolled_back_at: '2026-01-02' },
  ]
  assert.throws(() => assertResumablePrefix(ledger), /unfinished or rolled back/)
})

test('assertResumablePrefix refuses a ledger with a gap (not an exact prefix)', () => {
  const ledger = [
    { migration_name: BASELINE, finished_at: '2026-01-01', rolled_back_at: null },
    {
      migration_name: '0028_revised_aggregate_permission_guards',
      finished_at: '2026-01-01',
      rolled_back_at: null,
    },
  ]
  assert.throws(() => assertResumablePrefix(ledger), /not an exact finished prefix/)
})

test('assertResumablePrefix refuses duplicate rows', () => {
  const ledger = [
    { migration_name: BASELINE, finished_at: '2026-01-01', rolled_back_at: null },
    { migration_name: BASELINE, finished_at: '2026-01-01', rolled_back_at: null },
  ]
  assert.throws(() => assertResumablePrefix(ledger), /duplicate/)
})

test('assertResumablePrefix refuses an unknown migration name', () => {
  const ledger = [
    { migration_name: 'not_a_real_migration', finished_at: '2026-01-01', rolled_back_at: null },
  ]
  assert.throws(() => assertResumablePrefix(ledger), /not an exact finished prefix/)
})

test('planIndexForAppliedCount(0) resumes at the very first step', () => {
  assert.equal(planIndexForAppliedCount(0), 0)
})

test('planIndexForAppliedCount resumes right after the deploy step for the last applied migration', () => {
  const plan = buildPlan()
  // 5 applied: baseline + 0027..0030, i.e. right after the first deploy batch.
  const index = planIndexForAppliedCount(5)
  assert.equal(plan[index].type, 'preprovision')
  assert.equal(plan[index].name, 'rules')
})

test('planIndexForAppliedCount resumes right after the deploy step for 0034 (mid-sequence cleanup still re-runs)', () => {
  const plan = buildPlan()
  // 9 applied: baseline + 0027..0034, i.e. right after the core-feature-completion deploy.
  const index = planIndexForAppliedCount(9)
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'core')
})

test('planIndexForAppliedCount on a complete 0000-0041 ledger resumes directly at the 0042 deploy, skipping the already-run 0041 cleanup', () => {
  const plan = buildPlan()
  const appliedThrough0041 = MIGRATIONS_IN_ORDER.indexOf('0041_activity_media_evidence') + 1
  const index = planIndexForAppliedCount(appliedThrough0041, { residualOwnerMemberships: false })
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0042_proof_session_beneficiary_count'])
})

test('planIndexForAppliedCount on a 0000-0041 ledger with residual owner memberships resumes at the activity-media cleanup step instead', () => {
  const plan = buildPlan()
  const appliedThrough0041 = MIGRATIONS_IN_ORDER.indexOf('0041_activity_media_evidence') + 1
  const index = planIndexForAppliedCount(appliedThrough0041, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'activity-media')
})

test('planIndexForAppliedCount defaults residualOwnerMemberships to false when omitted', () => {
  const plan = buildPlan()
  const appliedThrough0041 = MIGRATIONS_IN_ORDER.indexOf('0041_activity_media_evidence') + 1
  const index = planIndexForAppliedCount(appliedThrough0041)
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0042_proof_session_beneficiary_count'])
})

test('planIndexForAppliedCount on a complete 0000-0042 ledger resumes directly at the 0043 deploy', () => {
  const plan = buildPlan()
  const appliedThrough0042 = MIGRATIONS_IN_ORDER.indexOf('0042_proof_session_beneficiary_count') + 1
  const index = planIndexForAppliedCount(appliedThrough0042)
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0043_activity_overdue_explanation'])
})

test('planIndexForAppliedCount on a clean 0000-0043 ledger resumes at the activity-review preprovision that precedes the 0044 deploy', () => {
  const plan = buildPlan()
  const appliedThrough0043 = MIGRATIONS_IN_ORDER.indexOf('0043_activity_overdue_explanation') + 1
  const index = planIndexForAppliedCount(appliedThrough0043)
  assert.equal(plan[index].type, 'preprovision')
  assert.equal(plan[index].name, 'activity-review')
  assert.deepEqual(plan[index + 1].migrations, ['0044_activity_progress_review'])
})

test('planIndexForAppliedCount on a 0000-0043 ledger whose temporary chain is already granted resumes at the 0044 deploy', () => {
  const plan = buildPlan()
  const appliedThrough0043 = MIGRATIONS_IN_ORDER.indexOf('0043_activity_overdue_explanation') + 1
  const index = planIndexForAppliedCount(appliedThrough0043, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0044_activity_progress_review'])
})

test('planIndexForAppliedCount on a clean 0000-0044 ledger resumes directly at the 0045 deploy', () => {
  const plan = buildPlan()
  const appliedThrough0044 = MIGRATIONS_IN_ORDER.indexOf('0044_activity_progress_review') + 1
  const index = planIndexForAppliedCount(appliedThrough0044)
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0045_f9_descriptive_aggregates'])
})

test('planIndexForAppliedCount on a 0000-0045 ledger resumes at the 0046 deploy', () => {
  const plan = buildPlan()
  const appliedThrough0045 = MIGRATIONS_IN_ORDER.indexOf('0045_f9_descriptive_aggregates') + 1
  const index = planIndexForAppliedCount(appliedThrough0045)
  assert.equal(plan[index].type, 'deploy')
  assert.deepEqual(plan[index].migrations, ['0046_signin_lockout'])
})

test('planIndexForAppliedCount on a 0000-0048 ledger resumes at the 0049 deploy', () => {
  const plan = buildPlan()
  const index = planIndexForAppliedCount(
    MIGRATIONS_IN_ORDER.indexOf('0048_identity_review_grant') + 1,
  )
  assert.deepEqual(plan[index].migrations, ['0049_journey_event_note'])
})

test('planIndexForAppliedCount on a 0000-0056 ledger resumes at the 0057 deploy', () => {
  const index = planIndexForAppliedCount(MIGRATIONS_IN_ORDER.indexOf('0056_indicator_type') + 1)
  assert.deepEqual(buildPlan()[index].migrations, ['0057_f9_survey_period_release'])
})

test('planIndexForAppliedCount on a 0000-0056 ledger with residual owner memberships resumes at the indicator-type cleanup', () => {
  const plan = buildPlan()
  const index = planIndexForAppliedCount(MIGRATIONS_IN_ORDER.indexOf('0056_indicator_type') + 1, {
    residualOwnerMemberships: true,
  })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'indicator-type')
})

test('planIndexForAppliedCount on a 0000-0055 ledger resumes at the 0056 preprovision', () => {
  const plan = buildPlan()
  const index = planIndexForAppliedCount(MIGRATIONS_IN_ORDER.indexOf('0055_rbac_v4_grants') + 1)
  assert.equal(plan[index].type, 'preprovision')
  assert.equal(plan[index].name, 'indicator-type')
})

test('planIndexForAppliedCount on a 0000-0054 ledger resumes at the 0055 deploy', () => {
  const index = planIndexForAppliedCount(
    MIGRATIONS_IN_ORDER.indexOf('0054_p09_role_allows_grants') + 1,
  )
  assert.deepEqual(buildPlan()[index].migrations, ['0055_rbac_v4_grants'])
})

test('planIndexForAppliedCount on a 0000-0057 ledger resumes at the 0058 deploy', () => {
  const index = planIndexForAppliedCount(
    MIGRATIONS_IN_ORDER.indexOf('0057_f9_survey_period_release') + 1,
  )
  assert.deepEqual(buildPlan()[index].migrations, ['0058_rules_decision_status_auto_resolved'])
})

test('planIndexForAppliedCount on a 0000-0058 ledger resumes at the rules-catalog preprovision, or at the 0059 deploy when its chain is granted', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0058_rules_decision_status_auto_resolved') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-catalog')
  assert.deepEqual(plan[fresh + 1].migrations, ['0059_rules_recommendation_auto_resolve'])
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0059_rules_recommendation_auto_resolve'])
})

test('planIndexForAppliedCount on a 0000-0059 ledger resumes at the 0060 deploy', () => {
  const index = planIndexForAppliedCount(
    MIGRATIONS_IN_ORDER.indexOf('0059_rules_recommendation_auto_resolve') + 1,
  )
  assert.deepEqual(buildPlan()[index].migrations, ['0060_rules_budget_beneficiary_survey_metrics'])
})

test('planIndexForAppliedCount on a 0000-0060 ledger resumes at the 0061 deploy, or at the rules-catalog cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0060_rules_budget_beneficiary_survey_metrics') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0061_activity_extension_requests',
  ])
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'rules-catalog')
})

test('planIndexForAppliedCount on a 0000-0044 ledger with residual owner memberships resumes at the activity-review cleanup step', () => {
  const plan = buildPlan()
  const appliedThrough0044 = MIGRATIONS_IN_ORDER.indexOf('0044_activity_progress_review') + 1
  const index = planIndexForAppliedCount(appliedThrough0044, {
    residualOwnerMemberships: true,
  })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'activity-review')
})

test('planIndexForAppliedCount on a 0000-0052 ledger resumes at the expense-submit preprovision, or at the 0053 deploy when its chain is granted', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0052_signin_password_hook') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'expense-submit')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0053_expense_submit_race'])
})

test('planIndexForAppliedCount on a 0000-0053 ledger resumes at the 0054 deploy, or at the expense-submit cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0053_expense_submit_race') + 1
  assert.equal(applied, 28)
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0054_p09_role_allows_grants',
  ])
  const index = planIndexForAppliedCount(applied, {
    residualOwnerMemberships: true,
  })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'expense-submit')
})

test('planIndexForAppliedCount on a 0000-0061 ledger resumes at the rules-escalation preprovision, or at the 0062 deploy when its chain is granted', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0061_activity_extension_requests') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-escalation')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0062_rules_escalated_alert_list'])
})

test('planIndexForAppliedCount on a 0000-0062 ledger resumes at the rules-scope-memo preprovision, or at the rules-escalation cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0062_rules_escalated_alert_list') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-scope-memo')
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'rules-escalation')
})

test('planIndexForAppliedCount on a 0000-0063 ledger resumes at the 0064 deploy, or at the rules-scope-memo cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0063_rules_scope_memo') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0064_evaluation_write_path',
  ])
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'rules-scope-memo')
})

test('planIndexForAppliedCount on a 0000-0064 ledger resumes at the 0065 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0064_evaluation_write_path') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0065_zone_check_memo',
  ])
})

test('planIndexForAppliedCount on a 0000-0065 ledger resumes at the 0066 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0065_zone_check_memo') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0066_beneficiary_reach_kpi_values',
  ])
})

test('planIndexForAppliedCount on a 0000-0066 ledger resumes at the 0067 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0066_beneficiary_reach_kpi_values') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0067_beneficiary_progress_read',
  ])
})

test('planIndexForAppliedCount on a 0000-0067 ledger resumes at the 0068 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0067_beneficiary_progress_read') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0068_timeline_final_position',
  ])
})

test('planIndexForAppliedCount on a 0000-0068 ledger resumes at the 0069 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0068_timeline_final_position') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0069_evaluation_auto_scoring',
  ])
})

test('planIndexForAppliedCount on a 0000-0069 ledger resumes at the 0070 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0069_evaluation_auto_scoring') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0070_activity_escalations',
  ])
})

test('planIndexForAppliedCount on a 0000-0070 ledger resumes at the 0071 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0070_activity_escalations') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0071_assessment_score_entry',
  ])
})

test('planIndexForAppliedCount on a 0000-0071 ledger resumes at the rules-severity preprovision, or at the 0072 deploy with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0071_assessment_score_entry') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-severity')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0072_severity_classification'])
})

test('planIndexForAppliedCount on a 0000-0072 ledger resumes at the rules-metrics preprovision, or at the rules-severity cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0072_severity_classification') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-metrics')
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'rules-severity')
})

test('planIndexForAppliedCount on a 0000-0073 ledger resumes at the 0074 deploy, or at the rules-metrics cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0073_rules_kpi_assessment_metrics') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0074_indicator_measurement_lookup',
  ])
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'rules-metrics')
})

test('planIndexForAppliedCount on a 0000-0074 ledger resumes at the indicator-summary preprovision, or at the 0075 deploy when its chain is granted', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0074_indicator_measurement_lookup') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'indicator-summary')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0075_indicator_summary_measurement_lookup'])
})

test('planIndexForAppliedCount on a 0000-0075 ledger resumes at the saddd-exact preprovision, or at the indicator-summary cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0075_indicator_summary_measurement_lookup') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'saddd-exact')
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'indicator-summary')
})

test('planIndexForAppliedCount on a 0000-0076 ledger resumes at the 0077 deploy, or at the saddd-exact cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0076_saddd_exact_counts') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0077_saddd_by_place'])
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'saddd-exact')
})

test('planIndexForAppliedCount on a 0000-0077 ledger resumes at the 0078 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0077_saddd_by_place') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0078_form_field_intake_metadata',
  ])
})

test('planIndexForAppliedCount on a 0000-0078 ledger resumes at the 0079 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0078_form_field_intake_metadata') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0079_import_date_order_and_sheet',
  ])
})

test('planIndexForAppliedCount on a 0000-0079 ledger resumes at the 0080 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0079_import_date_order_and_sheet') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0080_participant_file_import',
  ])
})

test('planIndexForAppliedCount on a 0000-0080 ledger resumes at the 0081 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0080_participant_file_import') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0081_submission_check_once',
  ])
})

test('planIndexForAppliedCount on a 0000-0081 ledger resumes at the 0082 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0081_submission_check_once') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0082_permission_check_plpgsql',
  ])
})

test('planIndexForAppliedCount on a 0000-0082 ledger resumes at the 0083 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0082_permission_check_plpgsql') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0083_stage_import'])
})

test('planIndexForAppliedCount on a 0000-0083 ledger resumes at the 0084 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0083_stage_import') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0084_smart_mapping_v4'])
})

test('planIndexForAppliedCount on a 0000-0084 ledger resumes at the 0085 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0084_smart_mapping_v4') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0085_public_tracker_live_revision',
  ])
})

test('planIndexForAppliedCount on a 0000-0085 ledger resumes at the 0086 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0085_public_tracker_live_revision') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0086_public_tracker_media',
  ])
})

test('planIndexForAppliedCount on a 0000-0086 ledger resumes at the 0087 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0086_public_tracker_media') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, [
    '0087_public_tracker_analytics',
  ])
})

test('planIndexForAppliedCount on a 0000-0087 ledger resumes at the 0088 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0087_public_tracker_analytics') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0088_smart_mapping_v5'])
})

test('planIndexForAppliedCount on a 0000-0088 ledger resumes at the 0089 deploy', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0088_smart_mapping_v5') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0089_project_map_pins'])
})

test('planIndexForAppliedCount on a 0000-0089 ledger resumes at the test-case-gaps preprovision, or at the 0090 deploy with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0089_project_map_pins') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'test-case-gaps')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0090_test_case_gap_closure'])
})

test('planIndexForAppliedCount on a 0000-0090 ledger resumes at the backup preprovision, or at the test-case-gaps cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0090_test_case_gap_closure') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'backup')
  const residual = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[residual].type, 'cleanup')
  assert.equal(plan[residual].name, 'test-case-gaps')
})

test('planIndexForAppliedCount on a 0000-0091 ledger resumes at the rules-outcomes preprovision, or at the backup cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0091_backup_recovery') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'rules-outcomes')
  const residual = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[residual].type, 'cleanup')
  assert.equal(plan[residual].name, 'backup')
})

test('planIndexForAppliedCount on a 0000-0092 ledger resumes at the alert-notes preprovision, or at the rules-outcomes cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0092_rules_outcomes_freshness') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'alert-notes')
  const residual = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[residual].type, 'cleanup')
  assert.equal(plan[residual].name, 'rules-outcomes')
})

test('planIndexForAppliedCount on a 0000-0093 ledger resumes at the 0094 deploy, or at the alert-notes cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0093_alert_outcome_notes') + 1
  assert.deepEqual(plan[planIndexForAppliedCount(applied)].migrations, ['0094_session_management'])
  const index = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.equal(plan[index].type, 'cleanup')
  assert.equal(plan[index].name, 'alert-notes')
})

test('planIndexForAppliedCount on a 0000-0094 ledger resumes at the 0095 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0094_session_management') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0095_retire_legacy_public_tables',
  ])
})

test('planIndexForAppliedCount on a 0000-0095 ledger resumes at the 0096 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0095_retire_legacy_public_tables') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0096_audit_tamper_evidence',
  ])
})

test('planIndexForAppliedCount on a 0000-0096 ledger resumes at the 0097 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0096_audit_tamper_evidence') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0097_publication_checklist',
  ])
})

test('planIndexForAppliedCount on a 0000-0097 ledger resumes at the 0098 deploy', () => {
  const applied = MIGRATIONS_IN_ORDER.indexOf('0097_publication_checklist') + 1
  assert.deepEqual(buildPlan()[planIndexForAppliedCount(applied)].migrations, [
    '0098_rate_limiting',
  ])
})

test('planIndexForAppliedCount on a 0000-0098 ledger resumes at the org-template-rule preprovision, or at the 0099 deploy with residual owner memberships', () => {
  const plan = buildPlan()
  const applied = MIGRATIONS_IN_ORDER.indexOf('0098_rate_limiting') + 1
  const fresh = planIndexForAppliedCount(applied)
  assert.equal(plan[fresh].type, 'preprovision')
  assert.equal(plan[fresh].name, 'org-template-rule')
  const granted = planIndexForAppliedCount(applied, { residualOwnerMemberships: true })
  assert.deepEqual(plan[granted].migrations, ['0099_org_template_rule_save'])
})

test('planIndexForAppliedCount on a complete 0000-0099 ledger resumes at alter-runtime-role, or at the org-template-rule cleanup with residual owner memberships', () => {
  const plan = buildPlan()
  assert.equal(
    plan[planIndexForAppliedCount(MIGRATIONS_IN_ORDER.length)].type,
    'alter-runtime-role',
  )
  const residual = planIndexForAppliedCount(MIGRATIONS_IN_ORDER.length, {
    residualOwnerMemberships: true,
  })
  assert.equal(plan[residual].type, 'cleanup')
  assert.equal(plan[residual].name, 'org-template-rule')
})
