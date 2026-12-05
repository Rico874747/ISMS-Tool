-- ISMS-Tool · Funktions- und Mandantentest MVP-Schema
-- Ausfuehren als nicht-privilegierte Login-Rolle mit Mitgliedschaft in isms_app (nie als Superuser, sonst greift RLS nicht).
-- Voraussetzung: Schema + Seed geladen, zweiter Mandant 00000000-0000-0000-0000-00000000bbbb angelegt.
\set ON_ERROR_STOP 1
SET search_path = isms, public;
SET app.tenant_id = 'f1a11c23-9987-532c-b38d-a9a8a06eb45f';
-- Stammdaten
INSERT INTO scale(id,tenant_id,name,type) VALUES
 ('00000000-0000-0000-0000-0000000000a1',current_tenant(),'Wahrscheinlichkeit','likelihood'),
 ('00000000-0000-0000-0000-0000000000a2',current_tenant(),'Auswirkung','impact'),
 ('00000000-0000-0000-0000-0000000000a3',current_tenant(),'Schutzbedarf','classification');
INSERT INTO scale_level(tenant_id,scale_id,value,label)
 SELECT current_tenant(), s, v, 'Stufe '||v FROM unnest(array['00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a3']::uuid[]) s, generate_series(1,5) v;
INSERT INTO classification_scheme(id,tenant_id,name) VALUES ('00000000-0000-0000-0000-0000000000b1',current_tenant(),'Schutzbedarf');
INSERT INTO classification_dimension(id,tenant_id,scheme_id,code,name,scale_id) VALUES ('00000000-0000-0000-0000-0000000000b2',current_tenant(),'00000000-0000-0000-0000-0000000000b1','C','Vertraulichkeit','00000000-0000-0000-0000-0000000000a3');
INSERT INTO asset_group(id,tenant_id,code,name,sort_order) VALUES
 ('00000000-0000-0000-0000-0000000000c1',current_tenant(),'process','Prozesse',1),
 ('00000000-0000-0000-0000-0000000000c3',current_tenant(),'application','Applikationen',3),
 ('00000000-0000-0000-0000-0000000000c4',current_tenant(),'system','Systeme',4);
INSERT INTO asset_relation_type(id,tenant_id,source_group_id,target_group_id,name) VALUES
 ('00000000-0000-0000-0000-0000000000d1',current_tenant(),'00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c3','nutzt'),
 ('00000000-0000-0000-0000-0000000000d2',current_tenant(),'00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000c4','laeuft auf'),
 ('00000000-0000-0000-0000-0000000000d3',current_tenant(),'00000000-0000-0000-0000-0000000000c4','00000000-0000-0000-0000-0000000000c1','unterstuetzt');
INSERT INTO asset(id,tenant_id,legal_entity_id,asset_group_id,name) SELECT x.id::uuid, current_tenant(), (SELECT id FROM legal_entity LIMIT 1), x.g::uuid, x.n FROM (VALUES
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000c1','Lohnbuchhaltung'),
 ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000c3','HR-Software'),
 ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000c4','DB-Server')) x(id,g,n);
INSERT INTO asset_classification(tenant_id,asset_id,dimension_id,own_level_id) VALUES
 (current_tenant(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b2',(SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a3' AND value=4)),
 (current_tenant(),'00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000b2',(SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a3' AND value=2));
INSERT INTO asset_relation(tenant_id,source_asset_id,target_asset_id,relation_type_id) VALUES
 (current_tenant(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000d1'),
 (current_tenant(),'00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000d2');
\echo '--- Test 1: Vererbung Schutzbedarf (erwartet: alle effektiv 4, DB-Server eigen 2)'
SELECT a.name, v.own_level, v.inherited_level, v.effective_level FROM v_asset_protection_need v JOIN asset a ON a.id=v.asset_id ORDER BY a.name;
\echo '--- Test 2: Zyklus verhindern (erwartet: Fehler)'
\set ON_ERROR_STOP 0
INSERT INTO asset_relation(tenant_id,source_asset_id,target_asset_id,relation_type_id) VALUES
 (current_tenant(),'00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000d3');
\set ON_ERROR_STOP 1
-- Risiko
INSERT INTO risk_model(id,tenant_id,name,likelihood_scale_id,impact_scale_id,matrix,status) VALUES
 ('00000000-0000-0000-0000-0000000000f1',current_tenant(),'Standard 5x5','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2','{}','active');
INSERT INTO risk_analysis(id,tenant_id,legal_entity_id,name,risk_model_id) VALUES ('00000000-0000-0000-0000-0000000000f2',current_tenant(),(SELECT id FROM legal_entity LIMIT 1),'Risikoanalyse 2026','00000000-0000-0000-0000-0000000000f1');
INSERT INTO risk(id,tenant_id,legal_entity_id,title,scenario_text) VALUES ('00000000-0000-0000-0000-0000000000f3',current_tenant(),(SELECT id FROM legal_entity LIMIT 1),'Ransomware auf HR-Systemen','Verschluesselung der Lohndaten durch Ransomware');
INSERT INTO risk_asset(tenant_id,risk_id,asset_id) VALUES (current_tenant(),'00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000e3');
INSERT INTO risk_assessment(tenant_id,risk_id,risk_analysis_id,type,likelihood_level_id,impact_level_id,score) VALUES
 (current_tenant(),'00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f2','gross',
  (SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a1' AND value=4),(SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a2' AND value=4),16);
INSERT INTO control(id,tenant_id,name,control_type) VALUES ('00000000-0000-0000-0000-0000000000f4',current_tenant(),'Offline-Backup','corrective');
INSERT INTO control_implementation(tenant_id,control_id,asset_id,fulfillment_pct,status) VALUES (current_tenant(),'00000000-0000-0000-0000-0000000000f4','00000000-0000-0000-0000-0000000000e3',50,'partial');
INSERT INTO risk_control(tenant_id,risk_id,control_id,effect,expected_reduction) VALUES (current_tenant(),'00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f4','both',2);
\echo '--- Test 3: Netto-Vorschlag (erwartet: 4x4 brutto, 50% von Reduktion 2 -> 3x3 = 9)'
SELECT l_gross, i_gross, l_net_suggested, i_net_suggested, score_net_suggested FROM v_risk_net_suggestion;
\echo '--- Test 4: Uebersteuerung ohne Begruendung (erwartet: Fehler)'
\set ON_ERROR_STOP 0
INSERT INTO risk_assessment(tenant_id,risk_id,risk_analysis_id,type,likelihood_level_id,impact_level_id,score,suggested_score) VALUES
 (current_tenant(),'00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f2','net',
  (SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a1' AND value=2),(SELECT id FROM scale_level WHERE scale_id='00000000-0000-0000-0000-0000000000a2' AND value=3),6,9);
\echo '--- Test 5: Mandant B sieht nichts von Demo AG (erwartet: 0 | 0 | 0)'
SET app.tenant_id = '00000000-0000-0000-0000-00000000bbbb';
SELECT (SELECT count(*) FROM asset) assets, (SELECT count(*) FROM requirement) iso_controls, (SELECT count(*) FROM v_asset_protection_need) view_rows;
\echo '--- Test 6: Mandant B schreibt in Demo AG (erwartet: RLS-Fehler)'
INSERT INTO control(tenant_id,name) VALUES ('f1a11c23-9987-532c-b38d-a9a8a06eb45f','Fremdeintrag');
\echo '--- Test 7: Audit-Log nicht aenderbar (erwartet: permission denied)'
UPDATE audit_log SET action = action;
\echo '--- Test 8: Audit-Log Demo AG'
SET app.tenant_id = 'f1a11c23-9987-532c-b38d-a9a8a06eb45f';
SELECT object_type, action, count(*) FROM audit_log WHERE object_type IN ('asset','risk','control') GROUP BY 1,2 ORDER BY 1;
