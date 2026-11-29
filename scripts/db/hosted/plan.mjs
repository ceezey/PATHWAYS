// The ordered build plan for scripts/db/hosted/build.mjs, kept separate and
// pure (no I/O) so it can be unit tested in isolation. Mirrors the sequence
// in scripts/db/local/reset.mjs, staged for a hosted, non-Docker target.

export const BASELINE = '0000_pathways_baseline_through_0026'

// The exact 74-row migration ledger (baseline plus 0027-0057 and 0058-0099) this script must produce, in order. This is
// the repository's own migration directory listing (apps/api/prisma/migrations),
// asserted against the real directory in hosted/plan.test.mjs so this literal
// list can never silently drift from the repo.
export const MIGRATIONS_IN_ORDER = Object.freeze([
  BASELINE,
  '0027_revised_csv_rbac',
  '0028_revised_aggregate_permission_guards',
  '0029_core_registration_and_import_support',
  '0030_core_profile_partners',
  '0031_f10_f11_rules_runtime',
  '0032_core_workflow_actor_locks',
  '0033_core_canonical_activity_review_guard',
  '0034_core_feature_completion',
  '0035_admin_read_access',
  '0036_import_pdf_file_type',
  '0037_step_up_pin',
  '0038_import_smart_mapping',
  '0039_project_partner_backfill',
  '0040_default_registration_form',
  '0041_activity_media_evidence',
  '0042_proof_session_beneficiary_count',
  '0043_activity_overdue_explanation',
  '0044_activity_progress_review',
  '0045_f9_descriptive_aggregates',
  '0046_signin_lockout',
  '0047_revoke_sa_journeys_read',
  '0048_identity_review_grant',
  '0049_journey_event_note',
  '0050_import_value_map',
  '0051_indicator_library',
  '0052_signin_password_hook',
  '0053_expense_submit_race',
  '0054_p09_role_allows_grants',
  '0055_rbac_v4_grants',
  '0056_indicator_type',
  '0057_f9_survey_period_release',
  '0058_rules_decision_status_auto_resolved',
  '0059_rules_recommendation_auto_resolve',
  '0060_rules_budget_beneficiary_survey_metrics',
  '0061_activity_extension_requests',
  '0062_rules_escalated_alert_list',
  '0063_rules_scope_memo',
  '0064_evaluation_write_path',
  '0065_zone_check_memo',
  '0066_beneficiary_reach_kpi_values',
  '0067_beneficiary_progress_read',
  '0068_timeline_final_position',
  '0069_evaluation_auto_scoring',
  '0070_activity_escalations',
  '0071_assessment_score_entry',
  '0072_severity_classification',
  '0073_rules_kpi_assessment_metrics',
  '0074_indicator_measurement_lookup',
  '0075_indicator_summary_measurement_lookup',
  '0076_saddd_exact_counts',
  '0077_saddd_by_place',
  '0078_form_field_intake_metadata',
  '0079_import_date_order_and_sheet',
  '0080_participant_file_import',
  '0081_submission_check_once',
  '0082_permission_check_plpgsql',
  '0083_stage_import',
  '0084_smart_mapping_v4',
  '0085_public_tracker_live_revision',
  '0086_public_tracker_media',
  '0087_public_tracker_analytics',
  '0088_smart_mapping_v5',
  '0089_project_map_pins',
  '0090_test_case_gap_closure',
  '0091_backup_recovery',
  '0092_rules_outcomes_freshness',
  '0093_alert_outcome_notes',
  '0094_session_management',
  '0095_retire_legacy_public_tables',
  '0096_audit_tamper_evidence',
  '0097_publication_checklist',
  '0098_rate_limiting',
  '0099_org_template_rule_save',
])

function range(from, to) {
  return MIGRATIONS_IN_ORDER.filter((name) => {
    const n = Number.parseInt(name.slice(0, 4), 10)
    return n >= from && n <= to
  })
}

// Ordered plan. Each step is one unit of work for the orchestrator's
// injectable IO. `type` drives dispatch; the rest is step-specific detail.
export function buildPlan() {
  return [
    { type: 'create-role' },
    { type: 'apply-baseline', migration: BASELINE },
    { type: 'resolve-baseline', migration: BASELINE },
    { type: 'deploy', migrations: range(27, 30) },
    { type: 'preprovision', name: 'rules', file: 'hosted-rules-preprovision.sql' },
    { type: 'deploy', migrations: range(31, 31) },
    {
      type: 'cleanup',
      name: 'rules',
      file: 'hosted-rules-cleanup.sql',
      needsOriginalPrismaDatabaseCreate: true,
    },
    { type: 'deploy', migrations: range(32, 33) },
    { type: 'preprovision', name: 'core', file: 'hosted-core-preprovision.sql' },
    { type: 'deploy', migrations: range(34, 34) },
    { type: 'cleanup', name: 'core', file: 'hosted-core-cleanup.sql' },
    { type: 'deploy', migrations: range(35, 36) },
    { type: 'preprovision', name: 'step-up-pin', file: 'hosted-step-up-pin-preprovision.sql' },
    { type: 'deploy', migrations: range(37, 40) },
    {
      type: 'preprovision',
      name: 'activity-media',
      file: 'hosted-activity-media-preprovision.sql',
    },
    { type: 'deploy', migrations: range(41, 41) },
    { type: 'cleanup', name: 'activity-media', file: 'hosted-activity-media-cleanup.sql' },
    // 0042 needs no preprovision: prisma already owns pathways.activity_updates and
    // pathways.p08_activity_beneficiaries_reached from the 0000 baseline.
    { type: 'deploy', migrations: range(42, 42) },
    // 0043 needs no preprovision: prisma already owns pathways.project_activities,
    // pathways.projects, pathways.organizations, pathways.system_users and
    // pathways.p05_has_project_permission from the 0000 baseline.
    { type: 'deploy', migrations: range(43, 43) },
    // 0044 replaces two rules-owned SECURITY DEFINER functions (owners rules_enqueue_owner and
    // rules_source_proof_owner), so it needs a temporary SET-only owner chain, like 0041.
    {
      type: 'preprovision',
      name: 'activity-review',
      file: 'hosted-activity-review-preprovision.sql',
    },
    { type: 'deploy', migrations: range(44, 44) },
    { type: 'cleanup', name: 'activity-review', file: 'hosted-activity-review-cleanup.sql' },
    // 0045 needs no preprovision: it adds two functions only, and prisma already owns
    // pathways.p06_can, pathways.assessment_results, pathways.project_activities and
    // pathways.project_milestones from the 0000 baseline.
    { type: 'deploy', migrations: range(45, 45) },
    // 0046-0052 need no preprovision: prisma already owns every table and function they touch
    // (0046 adds its own table; 0047, 0048 and 0051 wrap pathways.p09_role_allows). One step each
    // so --resume after a partial ledger restarts at the first unapplied migration.
    ...range(46, 52).map((name) => ({ type: 'deploy', migrations: [name] })),
    // 0053 replaces pathways.p34_submit_expense, owned by finance_operation_owner, so it needs a
    // temporary SET-only membership for prisma, like 0044.
    {
      type: 'preprovision',
      name: 'expense-submit',
      file: 'hosted-expense-submit-preprovision.sql',
    },
    { type: 'deploy', migrations: range(53, 53) },
    { type: 'cleanup', name: 'expense-submit', file: 'hosted-expense-submit-cleanup.sql' },
    // 0054 needs no preprovision: prisma owns pathways.p09_role_allows and p09_role_allows_0048.
    { type: 'deploy', migrations: range(54, 54) },
    // 0055 needs no preprovision: prisma owns pathways.p09_role_allows.
    { type: 'deploy', migrations: range(55, 55) },
    // 0056 replaces two functions owned by rules_enqueue_owner, so it needs the same temporary
    // SET-only chain as 0041, through its own scripts.
    {
      type: 'preprovision',
      name: 'indicator-type',
      file: 'hosted-indicator-type-preprovision.sql',
    },
    { type: 'deploy', migrations: range(56, 56) },
    { type: 'cleanup', name: 'indicator-type', file: 'hosted-indicator-type-cleanup.sql' },
    // 0057 needs no preprovision: prisma owns p06_can, p10_f9_survey_aggregate and the source tables.
    { type: 'deploy', migrations: range(57, 57) },
    // 0058 needs no preprovision: it only adds one enum label owned by prisma.
    { type: 'deploy', migrations: range(58, 58) },
    // 0059 and 0060 replace rules-owned SECURITY DEFINER functions and change policies on rules_store_owner tables,
    // so one temporary SET-only owner chain covers both, like 0044.
    { type: 'preprovision', name: 'rules-catalog', file: 'hosted-rules-catalog-preprovision.sql' },
    { type: 'deploy', migrations: range(59, 59) },
    { type: 'deploy', migrations: range(60, 60) },
    { type: 'cleanup', name: 'rules-catalog', file: 'hosted-rules-catalog-cleanup.sql' },
    // 0061 needs no preprovision: prisma owns every table and helper it references.
    { type: 'deploy', migrations: range(61, 61) },
    // 0062 creates a function owned by rules_human_owner, so it needs a temporary SET-only membership, like 0053.
    {
      type: 'preprovision',
      name: 'rules-escalation',
      file: 'hosted-rules-escalation-preprovision.sql',
    },
    { type: 'deploy', migrations: range(62, 62) },
    { type: 'cleanup', name: 'rules-escalation', file: 'hosted-rules-escalation-cleanup.sql' },
    // 0063 replaces a function owned by rules_eligibility_owner under a rules_store_owner CREATE loan, so it needs a temporary SET-only chain to both.
    {
      type: 'preprovision',
      name: 'rules-scope-memo',
      file: 'hosted-rules-scope-memo-preprovision.sql',
    },
    { type: 'deploy', migrations: range(63, 63) },
    { type: 'cleanup', name: 'rules-scope-memo', file: 'hosted-rules-scope-memo-cleanup.sql' },
    // 0064 needs no preprovision: prisma owns the evaluation tables, policies and p3_guard_evaluation.
    { type: 'deploy', migrations: range(64, 64) },
    // 0065 needs no preprovision: prisma owns both p06 functions and the new helper.
    { type: 'deploy', migrations: range(65, 65) },
    // 0066 needs no preprovision: prisma owns every function and source table it reads.
    { type: 'deploy', migrations: range(66, 66) },
    // 0067 needs no preprovision: prisma owns the progress sources and the permission helper.
    { type: 'deploy', migrations: range(67, 67) },
    // 0068 needs no preprovision: prisma owns p06_can and project_activities.
    { type: 'deploy', migrations: range(68, 68) },
    // 0069 needs no preprovision: it only adds two enum values to a prisma-owned type.
    { type: 'deploy', migrations: range(69, 69) },
    // 0070 needs no preprovision: prisma owns every table and helper it references.
    { type: 'deploy', migrations: range(70, 70) },
    // 0071 needs no preprovision: prisma owns assessment_results, p09_role_allows and the permission helper.
    { type: 'deploy', migrations: range(71, 71) },
    // 0072 replaces functions owned by three rules owners (two more in its part 2) under a rules_store_owner schema loan,
    // so it needs a temporary SET-only chain to six roles, like 0059 and 0060.
    {
      type: 'preprovision',
      name: 'rules-severity',
      file: 'hosted-rules-severity-preprovision.sql',
    },
    { type: 'deploy', migrations: range(72, 72) },
    { type: 'cleanup', name: 'rules-severity', file: 'hosted-rules-severity-cleanup.sql' },
    // 0073 replaces functions owned by rules_projection_owner and rules_eligibility_owner and the rules_store_owner CHECK,
    // so it needs a temporary SET-only chain to those three roles.
    {
      type: 'preprovision',
      name: 'rules-metrics',
      file: 'hosted-rules-metrics-preprovision.sql',
    },
    { type: 'deploy', migrations: range(73, 73) },
    { type: 'cleanup', name: 'rules-metrics', file: 'hosted-rules-metrics-cleanup.sql' },
    // 0074 needs no preprovision: prisma owns p06_compute_indicator_value.
    { type: 'deploy', migrations: range(74, 74) },
    // 0075 replaces pathways.p34_compute_indicator_value, owned by report_projection_owner, so it needs a
    // temporary SET-only membership for prisma, like 0053.
    {
      type: 'preprovision',
      name: 'indicator-summary',
      file: 'hosted-indicator-summary-preprovision.sql',
    },
    { type: 'deploy', migrations: range(75, 75) },
    { type: 'cleanup', name: 'indicator-summary', file: 'hosted-indicator-summary-cleanup.sql' },
    // 0076 replaces functions owned by report_projection_owner and rules_projection_owner (in the rules_store_owner
    // schema), so it needs a temporary SET-only membership to those three roles.
    { type: 'preprovision', name: 'saddd-exact', file: 'hosted-saddd-exact-preprovision.sql' },
    { type: 'deploy', migrations: range(76, 76) },
    { type: 'cleanup', name: 'saddd-exact', file: 'hosted-saddd-exact-cleanup.sql' },
    // 0077 needs no preprovision: prisma owns the new p06_saddd_by_place.
    { type: 'deploy', migrations: range(77, 77) },
    // 0078 needs no preprovision: prisma owns the altered tables and the new p78_record_smart_mapping.
    { type: 'deploy', migrations: range(78, 78) },
    // 0079 needs no preprovision: prisma owns the altered tables and p03_guard_import_batch.
    { type: 'deploy', migrations: range(79, 79) },
    // 0080 needs no preprovision: prisma owns the altered tables and the replaced guards and ceiling.
    { type: 'deploy', migrations: range(80, 80) },
    // 0081 needs no preprovision: prisma owns p2_assert_submission.
    { type: 'deploy', migrations: range(81, 81) },
    // 0082 needs no preprovision: prisma owns p05_has_project_permission and the p09_role_allows chain.
    { type: 'deploy', migrations: range(82, 82) },
    // 0083 needs no preprovision: prisma owns the import batch guard, the survey subject guard and the assessment source guard.
    { type: 'deploy', migrations: range(83, 83) },
    // 0084 needs no preprovision: prisma owns p78_record_smart_mapping.
    { type: 'deploy', migrations: range(84, 84) },
    // 0085 needs no preprovision: prisma owns project_publications and p34_guard_publication.
    { type: 'deploy', migrations: range(85, 85) },
    // 0086 needs no preprovision: prisma owns evidence_media, p3_guard_public_evidence and p85_publication_media.
    { type: 'deploy', migrations: range(86, 86) },
    // 0087 needs no preprovision: prisma owns every replaced analytics function and every table it adds a policy to.
    { type: 'deploy', migrations: range(87, 87) },
    // 0088 needs no preprovision: prisma owns p78_record_smart_mapping.
    { type: 'deploy', migrations: range(88, 88) },
    // 0089 needs no preprovision: prisma owns project_publications and every replaced publication function.
    { type: 'deploy', migrations: range(89, 89) },
    // 0090 replaces configuration_operation, owned by rules_config_owner, under a rules_store_owner schema loan,
    // so it needs a temporary SET-only chain to those two roles.
    {
      type: 'preprovision',
      name: 'test-case-gaps',
      file: 'hosted-test-case-gaps-preprovision.sql',
    },
    { type: 'deploy', migrations: range(90, 90) },
    { type: 'cleanup', name: 'test-case-gaps', file: 'hosted-test-case-gaps-cleanup.sql' },
    // 0091 creates functions owned by pathways_backup_owner and widens two provisioning assertions, so it needs a temporary SET-only chain; its cleanup grants the backup owner its three permanent memberships.
    { type: 'preprovision', name: 'backup', file: 'hosted-backup-preprovision.sql' },
    { type: 'deploy', migrations: range(91, 91) },
    { type: 'cleanup', name: 'backup', file: 'hosted-backup-cleanup.sql' },
    // 0092 replaces functions owned by four rules owners and creates two more under rules_store_owner and prisma schema loans,
    // so it needs a temporary SET-only chain to six rules owner roles.
    {
      type: 'preprovision',
      name: 'rules-outcomes',
      file: 'hosted-rules-outcomes-preprovision.sql',
    },
    { type: 'deploy', migrations: range(92, 92) },
    { type: 'cleanup', name: 'rules-outcomes', file: 'hosted-rules-outcomes-cleanup.sql' },
    // 0093 replaces a rules_human_owner function and adds a rules_outcome_owner function and rules_store_owner policy,
    // so it needs a temporary SET-only chain to those three roles.
    { type: 'preprovision', name: 'alert-notes', file: 'hosted-alert-notes-preprovision.sql' },
    { type: 'deploy', migrations: range(93, 93) },
    { type: 'cleanup', name: 'alert-notes', file: 'hosted-alert-notes-cleanup.sql' },
    // 0094 needs no preprovision: prisma owns app_sessions, its functions and system_users.
    { type: 'deploy', migrations: range(94, 94) },
    // 0095 needs no preprovision: prisma owns the 15 legacy public tables it drops.
    { type: 'deploy', migrations: range(95, 95) },
    // 0096 needs no preprovision: prisma owns audit_logs and creates the chain table and functions.
    { type: 'deploy', migrations: range(96, 96) },
    // 0097 needs no preprovision: prisma owns project_publications, evidence_media and both guards it replaces.
    { type: 'deploy', migrations: range(97, 97) },
    // 0098 needs no preprovision: prisma creates the counter table and function and grants only pathways_runtime.
    { type: 'deploy', migrations: range(98, 98) },
    // 0099 replaces configuration_operation, owned by rules_config_owner, under a rules_store_owner schema loan,
    // so it needs a temporary SET-only chain to those two roles.
    {
      type: 'preprovision',
      name: 'org-template-rule',
      file: 'hosted-org-template-rule-preprovision.sql',
    },
    { type: 'deploy', migrations: range(99, 99) },
    {
      type: 'cleanup',
      name: 'org-template-rule',
      file: 'hosted-org-template-rule-cleanup.sql',
    },
    { type: 'alter-runtime-role' },
    { type: 'postconditions' },
  ]
}

// Flattens the plan's `deploy` steps back into per-migration order, purely to
// cross-check that every migration in MIGRATIONS_IN_ORDER is deployed exactly
// once, in order, across the whole plan (baseline handled separately).
export function planMigrationOrder() {
  const order = [BASELINE]
  for (const step of buildPlan()) {
    if (step.type === 'deploy') order.push(...step.migrations)
  }
  return order
}

// --resume support. `ledgerRows` are {migration_name, finished_at, rolled_back_at}
// rows from public._prisma_migrations. Returns the index into MIGRATIONS_IN_ORDER
// of the first migration NOT yet applied (0 if the ledger is empty), or throws
// if the ledger is not a clean, exact, finished prefix of MIGRATIONS_IN_ORDER.
export function assertResumablePrefix(ledgerRows) {
  for (const row of ledgerRows) {
    if (row.rolled_back_at || !row.finished_at) {
      throw new Error(
        `Migration ${row.migration_name} is unfinished or rolled back; --resume refuses a broken ledger`,
      )
    }
  }
  const names = ledgerRows.map((row) => row.migration_name)
  const nameSet = new Set(names)
  if (nameSet.size !== names.length) {
    throw new Error('Ledger has duplicate migration rows; --resume refuses it')
  }
  let appliedCount = 0
  for (const name of MIGRATIONS_IN_ORDER) {
    if (!nameSet.has(name)) break
    appliedCount++
  }
  if (appliedCount !== names.length) {
    throw new Error(
      'Ledger is not an exact finished prefix of the expected 0000-0099 migrations; --resume refuses it',
    )
  }
  return appliedCount
}

// Maps a count of already-applied migrations (from assertResumablePrefix) to
// the plan step index to resume at. Cleanup steps are not tracked by the
// Prisma ledger, so when resuming right after a migration that has a
// following cleanup step (0031, 0034, 0041, 0044, 0053, 0060, 0062, 0063, 0072, 0073, 0075, 0076, 0090, 0091, 0092, 0093, 0099), that cleanup step is re-run;
// each cleanup script's own preconditions reject a target that was already
// cleaned, surfacing a clear error rather than silently skipping it.
//
// Some ledgers are, alone, ambiguous, because a temporary owner-role chain (preprovision) is
// granted before and revoked after a deploy and the Prisma ledger cannot see either:
//  * 0041_activity_media_evidence and 0044_activity_progress_review are both (a) the terminal
//    state of a completed build (cleanup already ran) and (b) the state of a build that crashed
//    between the deploy and its own cleanup, which never ran (see the in-process catch in
//    runHostedBuild / hosted/build.mjs). Both have the same appliedCount.
//  * 0043_activity_overdue_explanation is (a) a plain ledger that still needs the 0044
//    preprovision, or (b) a build that crashed after that preprovision and before the 0044
//    deploy, whose temporary chain is still granted (the preprovision would refuse to run again).
//  * 0052_signin_password_hook and 0053_expense_submit_race follow the same two shapes for the 0053
//    expense-submit preprovision and cleanup (temporary finance_operation_owner membership).
//  * 0058_rules_decision_status_auto_resolved and 0060_rules_budget_beneficiary_survey_metrics follow the same
//    two shapes for the rules-catalog chain shared by 0059 and 0060; a ledger ending at 0059 always resumes at
//    the 0060 deploy, whose own precondition fails closed when the chain is not granted.
//  * 0061_activity_extension_requests and 0062_rules_escalated_alert_list follow the same two shapes for the
//    rules-escalation membership (temporary rules_human_owner SET chain) granted before and revoked after 0062.
//  * 0062_rules_escalated_alert_list and 0063_rules_scope_memo follow the same two shapes for the
//    rules-scope-memo membership (temporary rules_store_owner and rules_eligibility_owner SET chain) granted before and revoked after 0063.
//    A 0062 ledger with a residual chain resumes at the rules-escalation cleanup, whose own precondition rejects it
//    when the residual chain is the 0063 one.
//  * 0071_assessment_score_entry and 0072_severity_classification follow the same two shapes for the
//    rules-severity chain (temporary SET chain to six rules owner roles) granted before and revoked after 0072.
//  * 0072_severity_classification and 0073_rules_kpi_assessment_metrics follow the same two shapes for the
//    rules-metrics chain (temporary SET chain to three rules owner roles) granted before and revoked after 0073.
//    A 0072 ledger with a residual chain resumes at the rules-severity cleanup, whose own precondition rejects it
//    when the residual chain is the 0073 one.
//  * 0074_indicator_measurement_lookup and 0075_indicator_summary_measurement_lookup follow the same two shapes for the
//    indicator-summary membership (temporary report_projection_owner SET chain) granted before and revoked after 0075.
//  * 0075_indicator_summary_measurement_lookup and 0076_saddd_exact_counts follow the same two shapes for the
//    saddd-exact membership (temporary report, rules store and rules projection owner SET chain) granted before and
//    revoked after 0076. A 0075 ledger with a residual chain resumes at the indicator-summary cleanup, whose own
//    precondition rejects it when prisma still holds a rules owner membership (the 0076 chain); the operator then
//    runs hosted-saddd-exact-cleanup.sql by hand and resumes at the saddd-exact preprovision.
//  * 0089_project_map_pins and 0090_test_case_gap_closure follow the same two shapes for the test-case-gaps chain
//    (temporary rules_store_owner and rules_config_owner SET chain) granted before and revoked after 0090.
//  * 0090_test_case_gap_closure and 0091_backup_recovery follow the same two shapes for the backup chain (temporary SET chain
//    to the backup, rules store, rules context and report owners) granted before and revoked after 0091. A complete 0091
//    ledger without the chain resumes at the rules-outcomes preprovision, since its cleanup already granted the permanent memberships.
//  * 0091_backup_recovery and 0092_rules_outcomes_freshness follow the same two shapes for the rules-outcomes chain
//    (temporary SET chain to six rules owner roles) granted before and revoked after 0092.
//  * 0092_rules_outcomes_freshness and 0093_alert_outcome_notes follow the same two shapes for the alert-notes chain
//    (temporary SET chain to rules_store_owner, rules_outcome_owner and rules_human_owner) granted before and revoked after 0093.
//  * 0098_rate_limiting and 0099_org_template_rule_save follow the same two shapes for the org-template-rule chain
//    (temporary rules_store_owner and rules_config_owner SET chain) granted before and revoked after 0099.
// The caller therefore checks live database state (whether prisma still holds a temporary
// rules owner membership) and passes it in as `residualOwnerMemberships`.
// 0042_proof_session_beneficiary_count has no preprovision/cleanup pair (see buildPlan), so a
// ledger stopped exactly there is unambiguous and always resumes at the 0043 deploy.
const PRIOR_BUILD_COMPLETION_POINTS = [
  '0041_activity_media_evidence',
  '0042_proof_session_beneficiary_count',
  '0043_activity_overdue_explanation',
  '0044_activity_progress_review',
  '0052_signin_password_hook',
  '0053_expense_submit_race',
  '0055_rbac_v4_grants',
  '0056_indicator_type',
  '0058_rules_decision_status_auto_resolved',
  '0060_rules_budget_beneficiary_survey_metrics',
  '0061_activity_extension_requests',
  '0062_rules_escalated_alert_list',
  '0063_rules_scope_memo',
  '0071_assessment_score_entry',
  '0072_severity_classification',
  '0073_rules_kpi_assessment_metrics',
  '0074_indicator_measurement_lookup',
  '0075_indicator_summary_measurement_lookup',
  '0076_saddd_exact_counts',
  '0089_project_map_pins',
  '0090_test_case_gap_closure',
  '0091_backup_recovery',
  '0092_rules_outcomes_freshness',
  '0093_alert_outcome_notes',
  '0098_rate_limiting',
  '0099_org_template_rule_save',
]

// The migrations whose completion is ambiguous with a residual temporary owner chain, and the
// cleanup step that revokes it.
const RESIDUAL_CHAIN_CLEANUPS = Object.freeze({
  '0041_activity_media_evidence': 'activity-media',
  '0044_activity_progress_review': 'activity-review',
  '0053_expense_submit_race': 'expense-submit',
  '0056_indicator_type': 'indicator-type',
  '0060_rules_budget_beneficiary_survey_metrics': 'rules-catalog',
  '0062_rules_escalated_alert_list': 'rules-escalation',
  '0063_rules_scope_memo': 'rules-scope-memo',
  '0072_severity_classification': 'rules-severity',
  '0073_rules_kpi_assessment_metrics': 'rules-metrics',
  '0075_indicator_summary_measurement_lookup': 'indicator-summary',
  '0076_saddd_exact_counts': 'saddd-exact',
  '0090_test_case_gap_closure': 'test-case-gaps',
  '0091_backup_recovery': 'backup',
  '0092_rules_outcomes_freshness': 'rules-outcomes',
  '0093_alert_outcome_notes': 'alert-notes',
  '0099_org_template_rule_save': 'org-template-rule',
})
// Ledger counts at which the caller must read live owner-membership state.
export const RESIDUAL_CHAIN_MIGRATIONS = Object.freeze([
  '0041_activity_media_evidence',
  '0043_activity_overdue_explanation',
  '0044_activity_progress_review',
  '0052_signin_password_hook',
  '0053_expense_submit_race',
  '0055_rbac_v4_grants',
  '0056_indicator_type',
  '0058_rules_decision_status_auto_resolved',
  '0060_rules_budget_beneficiary_survey_metrics',
  '0061_activity_extension_requests',
  '0062_rules_escalated_alert_list',
  '0063_rules_scope_memo',
  '0071_assessment_score_entry',
  '0072_severity_classification',
  '0073_rules_kpi_assessment_metrics',
  '0074_indicator_measurement_lookup',
  '0075_indicator_summary_measurement_lookup',
  '0076_saddd_exact_counts',
  '0089_project_map_pins',
  '0090_test_case_gap_closure',
  '0091_backup_recovery',
  '0092_rules_outcomes_freshness',
  '0093_alert_outcome_notes',
  '0098_rate_limiting',
  '0099_org_template_rule_save',
])

export function planIndexForAppliedCount(appliedCount, { residualOwnerMemberships = false } = {}) {
  const plan = buildPlan()
  if (appliedCount === 0) return 0
  for (const migration of PRIOR_BUILD_COMPLETION_POINTS) {
    const migrationIndex = MIGRATIONS_IN_ORDER.indexOf(migration)
    if (migrationIndex !== -1 && appliedCount === migrationIndex + 1) {
      const cleanupName = RESIDUAL_CHAIN_CLEANUPS[migration]
      if (cleanupName && residualOwnerMemberships) {
        const cleanupStepIndex = plan.findIndex(
          (step) => step.type === 'cleanup' && step.name === cleanupName,
        )
        if (cleanupStepIndex === -1) {
          throw new Error(`Could not locate the ${cleanupName} cleanup step`)
        }
        return cleanupStepIndex
      }
      const nextMigration = MIGRATIONS_IN_ORDER[migrationIndex + 1]
      if (nextMigration === undefined) {
        const finalIndex = plan.findIndex((step) => step.type === 'alter-runtime-role')
        if (finalIndex === -1) throw new Error('Could not locate the alter-runtime-role step')
        return finalIndex
      }
      const nextStepIndex = plan.findIndex(
        (step) => step.type === 'deploy' && step.migrations.includes(nextMigration),
      )
      if (nextStepIndex === -1) {
        throw new Error(`Could not locate a deploy step for migration ${nextMigration}`)
      }
      // A deploy that is preceded by its own preprovision resumes at that preprovision, unless
      // the temporary chain is already granted (a crash after the preprovision): then the
      // preprovision would refuse to run again and the resume goes straight to the deploy.
      const previous = plan[nextStepIndex - 1]
      if (previous?.type === 'preprovision' && !residualOwnerMemberships) return nextStepIndex - 1
      return nextStepIndex
    }
  }
  const lastApplied = MIGRATIONS_IN_ORDER[appliedCount - 1]
  const stepIndex = plan.findIndex(
    (step) => step.type === 'deploy' && step.migrations.includes(lastApplied),
  )
  if (stepIndex === -1) {
    throw new Error(`Could not locate a deploy step for migration ${lastApplied}`)
  }
  return stepIndex + 1
}

// The ledger a build --through `through` must produce: MIGRATIONS_IN_ORDER up to and including it.
export function migrationsThrough(through) {
  if (!through) return MIGRATIONS_IN_ORDER
  const index = MIGRATIONS_IN_ORDER.indexOf(through)
  if (index === -1) throw new Error(`--through ${through} is not a known migration`)
  return MIGRATIONS_IN_ORDER.slice(0, index + 1)
}

// The steps of `plan` kept by --through: everything up to the deploy ending at `through` and its
// cleanups, then the runtime role and postconditions. Returns the same step objects as `plan`.
export function planThrough(through, plan = buildPlan()) {
  if (!through) return plan
  migrationsThrough(through)
  const deployIndex = plan.findIndex(
    (step) => step.type === 'deploy' && step.migrations.at(-1) === through,
  )
  if (deployIndex === -1) throw new Error(`--through ${through} does not end a deploy step`)
  let end = deployIndex + 1
  while (plan[end]?.type === 'cleanup') end += 1
  const finalSteps = plan.filter(
    (step) => step.type === 'alter-runtime-role' || step.type === 'postconditions',
  )
  return [...plan.slice(0, end), ...finalSteps]
}
