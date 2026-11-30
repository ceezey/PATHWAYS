-- 0099 organization template rule save (cr-pathways-org-template-rule-save); forward migration.
-- Replaces pathways_rules_internal.configuration_operation(uuid,jsonb,text) so organization template writes
-- (project IS NULL on RULE_CREATE and RULE_DRAFT) no longer read fields of an unassigned PL/pgSQL record on
-- cold database sessions (which raised 55000 and was relabeled as 42501).
-- Replaces the untyped `admitted record` variable with two typed `bigint` variables (`admitted_gen`, `admitted_wm`),
-- keeping signature, owner, ACL, security mode, volatility, empty search_path and all other behavior unchanged.
-- DBA prerequisite: run hosted-org-template-rule-preprovision.sql first and hosted-org-template-rule-cleanup.sql
-- afterwards (after a failure, run prisma migrate resolve --rolled-back first). rules_store_owner lends schema
-- CREATE for the replace.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ DECLARE fn record; BEGIN
 IF current_user <> 'prisma' OR NOT EXISTS(SELECT FROM public._prisma_migrations WHERE migration_name='0098_rate_limiting'
  AND finished_at IS NOT NULL AND rolled_back_at IS NULL)
 THEN RAISE EXCEPTION '0099 requires the verified 0098 state and migration identity'; END IF;
 IF NOT pg_catalog.pg_has_role('prisma','rules_store_owner','SET') OR NOT pg_catalog.pg_has_role('prisma','rules_config_owner','SET')
 THEN RAISE EXCEPTION '0099 requires the temporary rules owner SET chain (run hosted-org-template-rule-preprovision.sql)'; END IF;
 IF (SELECT pg_catalog.pg_get_userbyid(nspowner) FROM pg_catalog.pg_namespace WHERE nspname='pathways_rules_internal')<>'rules_store_owner'
  OR pg_catalog.has_schema_privilege('rules_config_owner','pathways_rules_internal','CREATE')
 THEN RAISE EXCEPTION '0099 requires the reviewed rules schema owner and no earlier schema CREATE'; END IF;
 -- Only the reviewed 0090 definition may be replaced; prisma has no schema USAGE, so the function is found by its text signature.
 SELECT p.* INTO fn FROM pg_catalog.pg_proc p WHERE p.oid::pg_catalog.regprocedure::pg_catalog.text='pathways_rules_internal.configuration_operation(uuid,jsonb,text)';
 IF NOT FOUND OR pg_catalog.pg_get_userbyid(fn.proowner)<>'rules_config_owner' OR NOT fn.prosecdef OR fn.provolatile<>'v'
  OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=""'] OR pg_catalog.md5(fn.prosrc)<>'9c27a063e27d3b2b05321f357b590329'
 THEN RAISE EXCEPTION '0099 requires the reviewed definition of pathways_rules_internal.configuration_operation(uuid,jsonb,text)'; END IF;
 PERFORM pg_catalog.set_config('pathways_0099.acl_rules',coalesce(fn.proacl::text,''),true);
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(505005,99);

-- Replace configuration_operation under rules_config_owner with a temporary schema CREATE loan from rules_store_owner.
SET LOCAL ROLE rules_store_owner;
GRANT CREATE ON SCHEMA pathways_rules_internal TO rules_config_owner;
RESET ROLE;
SET LOCAL ROLE rules_config_owner;
CREATE OR REPLACE FUNCTION pathways_rules_internal.configuration_operation(wanted uuid,input jsonb,operation text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid;actor uuid;project uuid;permission text;admitted_gen bigint;admitted_wm bigint;target uuid;logical uuid;
 old_rule pathways.alert_rules;new_rule pathways.alert_rules;predecessor pathways.alert_rules;
 receipt pathways_rules_internal.configuration_receipts;moment timestamptz(3);op uuid;hash bytea;result jsonb;
 recommendation jsonb;templates jsonb:='[]';template pathways.alert_rule_recommendations;capacity integer;
BEGIN
 PERFORM pathways_rules_internal.assert_runtime_provisioned();
 org:=nullif(pg_catalog.current_setting('app.organization_id',true),'')::uuid;actor:=nullif(pg_catalog.current_setting('app.user_id',true),'')::uuid;
 permission:=CASE operation WHEN 'RULE_CREATE' THEN 'rules.create' WHEN 'RULE_ACTIVATE' THEN 'rules.activate'
  WHEN 'RULE_DRAFT' THEN 'rules.update' WHEN 'RULE_ARCHIVE' THEN 'rules.update' ELSE NULL END;
 IF session_user<>'pathways_runtime' OR org IS NULL OR actor IS NULL OR permission IS NULL
  OR pathways.p09_can(permission) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Project rule configuration is unavailable under your current authority.' USING ERRCODE='42501'; END IF;
 IF operation='RULE_CREATE' THEN project:=(input->>'projectId')::uuid;
 ELSE SELECT r.project_id INTO project FROM pathways.alert_rules r WHERE r.id=wanted
  AND r.organization_id=org AND r.runtime_contract_version='f10.v1';
  IF NOT FOUND THEN RAISE EXCEPTION 'Project rule configuration is unavailable under your current authority.' USING ERRCODE='42501'; END IF;
 END IF;
 -- This must precede all candidate validation, capacity and receipt behavior.
 IF project IS NOT NULL THEN
  PERFORM pathways.f10_bootstrap_project(project,operation);
  SELECT a.admitted_generation,a.admitted_watermark INTO admitted_gen,admitted_wm
   FROM pathways_rules_internal.configuration_admission(org,project,operation) a;
 END IF;
 PERFORM pathways_rules_internal.validate_configuration_input(input,operation);
 op:=(input->>'clientOperationId')::uuid;hash:=pg_catalog.sha256(pg_catalog.convert_to(
  pg_catalog.jsonb_build_object('resourceId',wanted,'body',input)::text,'UTF8'));
 SELECT o.* INTO receipt FROM pathways_rules_internal.configuration_receipts o
  WHERE o.organization_id=org AND o.actor_id=actor AND o.client_operation_id=op;
 IF FOUND THEN
  IF receipt.operation_code IS DISTINCT FROM operation OR receipt.project_id IS DISTINCT FROM project
   OR (operation<>'RULE_CREATE' AND receipt.rule_id IS DISTINCT FROM wanted AND operation<>'RULE_DRAFT')
   OR receipt.canonical_request_hash IS DISTINCT FROM hash THEN
   RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001'; END IF;
  -- Current resource exposure is still required before returning old response.
  IF project IS NOT NULL AND pathways_rules_internal.rule_exposure_allowed(receipt.rule_id) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Project rule configuration is unavailable under your current authority.' USING ERRCODE='42501'; END IF;
  RETURN receipt.safe_result;
 END IF;
 -- 0090: a new rule may not reuse the code of a live rule in the same organization and project scope.
 IF operation='RULE_CREATE' THEN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('f10-rule-code:'||org::text||':'||coalesce(project::text,'')||':'||(input->>'code'),0));
  IF EXISTS(SELECT FROM pathways.alert_rules r WHERE r.organization_id=org AND r.project_id IS NOT DISTINCT FROM project
   AND r.runtime_contract_version='f10.v1' AND r.display_code=input->>'code' AND r.status<>'ARCHIVED') THEN
   RAISE EXCEPTION 'Another rule already uses this code.' USING ERRCODE='42710'; END IF;
 END IF;
 IF operation<>'RULE_CREATE' THEN
  SELECT r.* INTO old_rule FROM pathways.alert_rules r WHERE r.id=wanted AND r.organization_id=org
   AND r.project_id IS NOT DISTINCT FROM project AND r.runtime_contract_version='f10.v1' FOR NO KEY UPDATE;
  IF NOT FOUND OR old_rule.version<>(input->>'expectedVersion')::integer THEN
   RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001'; END IF;
 END IF;
 moment:=pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp());target:=CASE WHEN operation IN ('RULE_CREATE','RULE_DRAFT') THEN pg_catalog.gen_random_uuid() ELSE wanted END;
 logical:=CASE WHEN operation='RULE_CREATE' THEN pg_catalog.gen_random_uuid() ELSE old_rule.logical_rule_id END;
 IF operation='RULE_CREATE' AND input ? 'templateId' AND NOT EXISTS(SELECT FROM pathways.alert_rules r
  WHERE r.id=(input->>'templateId')::uuid AND r.organization_id=org AND r.project_id IS NULL AND r.runtime_contract_version='f10.v1') THEN
  RAISE EXCEPTION 'Resource access is unavailable.' USING ERRCODE='42501'; END IF;
 IF operation IN ('RULE_ACTIVATE','RULE_ARCHIVE') AND project IS NULL THEN
  RAISE EXCEPTION 'Copy an organization template into a project before activation.' USING ERRCODE='22023'; END IF;
 IF operation='RULE_ACTIVATE' THEN
  IF old_rule.status<>'DRAFT' OR old_rule.activated_at IS NOT NULL THEN
   RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001'; END IF;
  SELECT r.* INTO predecessor FROM pathways.alert_rules r WHERE r.organization_id=org AND r.project_id=project
   AND r.logical_rule_id=logical AND r.status='ACTIVE' AND r.runtime_contract_version='f10.v1' FOR NO KEY UPDATE;
  SELECT count(*)::integer INTO capacity FROM pathways.alert_rules r WHERE r.organization_id=org AND r.project_id=project AND r.status='ACTIVE';
  IF capacity>20 OR (capacity=20 AND predecessor.id IS NULL) THEN
   RAISE EXCEPTION 'The project already has 20 active rules.' USING ERRCODE='54000'; END IF;
  IF pathways_rules_internal.rule_exposure_allowed(wanted) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'The rule source changed. Create a new draft.' USING ERRCODE='40001'; END IF;
 ELSIF operation='RULE_ARCHIVE' AND old_rule.status<>'ACTIVE' THEN
  RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001';
 END IF;
 INSERT INTO pathways_rules_internal.configuration_context
 (transaction_id,backend_pid,login_name,organization_id,project_id,actor_id,operation_id,operation_code,
 target_rule_id,predecessor_rule_id,canonical_request_hash,admitted_generation,admitted_watermark)
 VALUES(pg_catalog.pg_current_xact_id(),pg_catalog.pg_backend_pid(),session_user,org,project,actor,op,operation,
  target,predecessor.id,hash,admitted_gen,admitted_wm);
 IF operation IN ('RULE_CREATE','RULE_DRAFT') THEN
  new_rule.id:=target;new_rule.organization_id:=org;new_rule.project_id:=project;new_rule.logical_rule_id:=logical;
  new_rule.runtime_contract_version:='f10.v1';new_rule.code:=CASE WHEN project IS NULL THEN 'F10T:'||logical::text ELSE 'F10P:'||project::text||':'||logical::text END;
  new_rule.display_code:=CASE WHEN operation='RULE_CREATE' THEN input->>'code' ELSE old_rule.display_code END;
  new_rule.version:=CASE WHEN operation='RULE_CREATE' THEN 1 ELSE old_rule.version+1 END;
  new_rule.template_origin_id:=CASE WHEN operation='RULE_CREATE' THEN (input->>'templateId')::uuid ELSE old_rule.template_origin_id END;
  new_rule.name:=pg_catalog.btrim(input->>'name');new_rule.type:='COMBINED_CONDITION';
  new_rule.match_mode:=CASE WHEN input->'conditions'->>'mode'='OR' THEN 'ANY' ELSE 'ALL' END;
  new_rule.severity:=(input->>'severity')::pathways.alert_severity;new_rule.status:='DRAFT';new_rule.conditions_json:=input->'conditions';
  new_rule.expected_score_improvement:=(input->'expectations'->>'expectedScoreImprovement')::numeric;
  new_rule.manageable_follow_up_percent:=(input->'expectations'->>'manageableFollowUpPercent')::numeric;
  new_rule.created_by_id:=actor;new_rule.created_at:=moment;new_rule.updated_at:=moment;
  FOR recommendation IN SELECT value FROM pg_catalog.jsonb_array_elements(input->'recommendations') LOOP
   templates:=templates||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',pg_catalog.gen_random_uuid(),
    'title',pg_catalog.btrim(recommendation->>'title'),'text',pg_catalog.btrim(recommendation->>'text')));
  END LOOP;
  new_rule.definition_digest:=pg_catalog.sha256(pg_catalog.convert_to((pg_catalog.jsonb_build_object(
   'name',new_rule.name,'severity',new_rule.severity,'conditions',new_rule.conditions_json,'recommendations',templates)
   -- Expectations join the digest only when set, so a digest without them keeps its pre-0072 form.
   ||CASE WHEN new_rule.expected_score_improvement IS NOT NULL OR new_rule.manageable_follow_up_percent IS NOT NULL
    THEN pg_catalog.jsonb_build_object('expectations',pg_catalog.jsonb_build_object(
     'expectedScoreImprovement',pg_catalog.trim_scale(new_rule.expected_score_improvement)::text,
     'manageableFollowUpPercent',pg_catalog.trim_scale(new_rule.manageable_follow_up_percent)::text))
    ELSE '{}'::jsonb END)::text,'UTF8'));
  PERFORM pathways_rules_internal.install_configuration_intent('pathways.alert_rules'::regclass,NULL,pg_catalog.to_jsonb(new_rule));
  INSERT INTO pathways.alert_rules SELECT (new_rule).*;
  FOR recommendation IN SELECT value FROM pg_catalog.jsonb_array_elements(templates) LOOP
   template.id:=(recommendation->>'id')::uuid;template.organization_id:=org;template.rule_id:=target;
   template.title:=recommendation->>'title';template.text:=recommendation->>'text';template.type:='SUGGESTED_ACTION';
   template.created_by_id:=actor;template.created_at:=moment;template.updated_at:=moment;
   PERFORM pathways_rules_internal.install_configuration_intent('pathways.alert_rule_recommendations'::regclass,NULL,pg_catalog.to_jsonb(template));
   INSERT INTO pathways.alert_rule_recommendations SELECT (template).*;
  END LOOP;
  IF project IS NOT NULL THEN PERFORM pathways_rules_internal.build_configuration_bindings(); END IF;
 ELSE
  IF predecessor.id IS NOT NULL THEN
   new_rule:=predecessor;new_rule.status:='ARCHIVED';new_rule.archived_at:=moment;new_rule.updated_at:=moment;
   PERFORM pathways_rules_internal.install_configuration_intent('pathways.alert_rules'::regclass,pg_catalog.to_jsonb(predecessor),pg_catalog.to_jsonb(new_rule));
   UPDATE pathways.alert_rules SET status='ARCHIVED',archived_at=moment,updated_at=moment
    WHERE id=predecessor.id AND organization_id=org AND project_id=project AND status='ACTIVE';
   IF NOT FOUND THEN RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001'; END IF;
  END IF;
  new_rule:=old_rule;new_rule.updated_at:=moment;
  IF operation='RULE_ACTIVATE' THEN new_rule.status:='ACTIVE';new_rule.activated_by_id:=actor;new_rule.activated_at:=moment;
  ELSE new_rule.status:='ARCHIVED';new_rule.archived_at:=moment; END IF;
  PERFORM pathways_rules_internal.install_configuration_intent('pathways.alert_rules'::regclass,pg_catalog.to_jsonb(old_rule),pg_catalog.to_jsonb(new_rule));
  UPDATE pathways.alert_rules SET status=new_rule.status,activated_by_id=new_rule.activated_by_id,
   activated_at=new_rule.activated_at,archived_at=new_rule.archived_at,updated_at=moment
   WHERE id=target AND organization_id=org AND project_id=project AND status=old_rule.status;
  IF NOT FOUND THEN RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001'; END IF;
 END IF;
 result:=pathways_rules_internal.rule_json(target);
 INSERT INTO pathways_rules_internal.configuration_receipts
 (organization_id,project_id,actor_id,client_operation_id,operation_code,rule_id,canonical_request_hash,safe_result,private_note,occurred_at)
 VALUES(org,project,actor,op,operation,target,hash,result,CASE WHEN operation='RULE_ARCHIVE' THEN pg_catalog.btrim(input->>'note') ELSE NULL END,moment);
 IF operation IN ('RULE_ACTIVATE','RULE_ARCHIVE') THEN
  PERFORM pathways_rules_internal.enqueue_configuration_work();
  IF predecessor.id IS NOT NULL THEN PERFORM pathways_rules_internal.supersede_rule_evaluations(predecessor.id); END IF;
  IF operation='RULE_ARCHIVE' THEN PERFORM pathways_rules_internal.supersede_rule_evaluations(target); END IF;
 END IF;
 INSERT INTO pathways.audit_logs(organization_id,actor_user_id,project_id,action,entity_type,entity_id,changes)
 VALUES(org,actor,project,'rule.'||pg_catalog.lower(pg_catalog.substring(operation,6)),'AlertRule',target,
  pg_catalog.jsonb_build_object('version',new_rule.version,'status',new_rule.status,'templateOriginId',new_rule.template_origin_id));
 IF pathways.p09_can(permission) IS DISTINCT FROM true OR (project IS NOT NULL AND pathways.p06_can(permission,project) IS DISTINCT FROM true) THEN
  RAISE EXCEPTION 'Configuration context unavailable' USING ERRCODE='42501'; END IF;
 DELETE FROM pathways_rules_internal.configuration_context c WHERE c.transaction_id=pg_catalog.pg_current_xact_id()
  AND c.backend_pid=pg_catalog.pg_backend_pid() AND c.login_name=session_user AND c.actor_id=actor AND c.operation_id=op;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configuration context unavailable' USING ERRCODE='42501'; END IF;
 RETURN result;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'The resource changed. Reload before retrying.' USING ERRCODE='40001';
 WHEN object_not_in_prerequisite_state THEN
  RAISE EXCEPTION 'Project rule configuration is unavailable under your current authority.' USING ERRCODE='42501';
 WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'Invalid typed rules request.' USING ERRCODE='22023';
END $$;
RESET ROLE;
SET LOCAL ROLE rules_store_owner;
REVOKE CREATE ON SCHEMA pathways_rules_internal FROM rules_config_owner;
RESET ROLE;

-- Postconditions: kept owner, mode, volatility, search_path, ACL, new body and no schema CREATE left.
DO $$ DECLARE fn record; BEGIN
 SELECT p.* INTO fn FROM pg_catalog.pg_proc p WHERE p.oid::pg_catalog.regprocedure::pg_catalog.text='pathways_rules_internal.configuration_operation(uuid,jsonb,text)';
 IF NOT FOUND OR pg_catalog.pg_get_userbyid(fn.proowner)<>'rules_config_owner' OR NOT fn.prosecdef OR fn.provolatile<>'v'
  OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=""']
  OR coalesce(fn.proacl::text,'') IS DISTINCT FROM pg_catalog.current_setting('pathways_0099.acl_rules')
  OR pg_catalog.md5(fn.prosrc)<>'3d64999ce786efdb1acd7ce86cd082db'
  OR pg_catalog.has_schema_privilege('rules_config_owner','pathways_rules_internal','CREATE')
 THEN RAISE EXCEPTION '0099 configuration_operation postcondition failed'; END IF;
END $$;
COMMIT;
