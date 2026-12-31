# P1 consolidated review: PR inventory (2026-12-18)

> Historical review. Preserve the evidence for the revision described below. Use the [current consolidation record](../release/consolidation.md) for branch decisions.

**Review only — no merge, no deployment, no authorization.**

GitHub snapshot: 32 open draft PRs; 29 continuous canonical PRs, 3 alternate drafts. All reported mergeable against individual bases; this is not approval. Main at `1c72cef9fa4a42641b4fe4d518214bcc856b3c5e`, PR #72 head `bfff5d7547414976ae1ef538cd7a1e958e4251a5`, 121 commits ahead / 0 behind main. New consolidated candidate starts from that exact head. No merge commits from alternate branches.

| PR | Status / decision | Head commit | Title |
|---|---|---|---|
| #41 | canonical; aggregate candidate | `61cc5a33b4e6c01acf3b12a01f7b24ac9541fe12` | G0: synthetic-first development foundation (WA-001–006) |
| #42 | canonical; aggregate candidate | `ba06b981029937b8061a8078dba948cc0ab5faca` | G1: synthetic ingestion and processing engine (WA-007–010) |
| #43 | canonical; aggregate candidate | `e390d38e7fdfb6c986d1f81b4586efb8ffd397c4` | G1: waste KPI intelligence and automated investigations (WA-012, 013, 015) |
| #44 | canonical; aggregate candidate | `b5df8263070d7ec770ee51d31635497459a4283f` | G1: interactive dashboard and investigation workspace (WA-018, 020, 022) |
| #45 | canonical; aggregate candidate | `9499d38185d63d044424b7c552ac76b8a4527497` | G1: simulated Waste Agent and Technical Agent workflow (WA-024, WA-026) |
| #46 | canonical; aggregate candidate | `682d85aabdde6d985ff884dd91a4d81626f076b8` | G2: quality analytics, administration and measured verification (WA-014, 017, 019, 023) |
| #47 | canonical; aggregate candidate | `aff2b1f86b7f4c879c7d3d4e49d5f1d482f52ab1` | G2: predictive analytics and measured action outcomes (WA-021, 028, 029, 030) |
| #48 | alternate; human disposition | `b12c45f6cd412babea5a592d199adc51e7373880` | G2: Azure infrastructure and offline Microsoft integration (WA-031, 032, 011, 016, 033) |
| #49 | alternate; human disposition | `6e64e2d016e8979ecbfed98ba42879b17cfe7cff` | G2: Copilot connector and reviewed troubleshooting library (WA-025, WA-027) |
| #50 | canonical; aggregate candidate | `1452fe80c8b7c99b02c0ae22ddff877f54b5ee5e` | G2: Microsoft integration foundation and recovery (WA-031, 032, 011, 016, 033) |
| #51 | canonical; aggregate candidate | `b63d08a0a87d2eba77665593f5464a3773aac6ac` | G2: Copilot integration contracts and production-readiness sandbox (WA-025, 027, 032, 031) |
| #52 | canonical; aggregate candidate | `104bbfc7432b6565ebb6ba64891b47248aabef34` | G3: synthetic pre-UAT, security and performance validation (WA-034–037) |
| #53 | canonical; aggregate candidate | `77981ab92f7aa32fdd7f18009f17b352d5cac975` | G4: release candidate packaging, rollback rehearsal and handover (WA-038–040) |
| #54 | canonical; aggregate candidate | `b1610378ea1bfdddbfe39e45c35ad59939894727` | Consolidated audit and synthetic candidate hardening (WA-025, 026, 035, 038) |
| #55 | canonical; aggregate candidate | `3740eef40e2324ba0a761743d7ab5c9bfb6582ba` | G5: private-dev production integration preparation (WA-011/016/025/031/032/033) |
| #56 | canonical; aggregate candidate | `045b0d397e7ad553c4cb4c98f92296e9a8850c4d` | G5: controlled private-dev activation and ingestion orchestration (WA-011/016/025/031/032/033) |
| #57 | canonical; aggregate candidate | `eaf989a63621f03a29dfb6d2d0d212fd0658393e` | G5: private deployment review package and historical integration rehearsal (WA-011/016/025/031/032/033/039) |
| #58 | canonical; aggregate candidate | `7a66235a637af949652403579a766892b429d1e8` | G5: consolidated release candidate review and exact-CI evidence gate (WA-034–040) |
| #59 | canonical; aggregate candidate | `b8d6951338df05183f051d9528b38231a05242fe` | G5: final candidate validation, analytics performance remediation and UAT runbook |
| #60 | canonical; aggregate candidate | `c4ee74145e2f31be36e5c6f9713fe68dec64e34b` | G5: CI stabilization and exact-candidate final engineering gate |
| #61 | canonical; aggregate candidate | `4f254c2bdacc2993d0538d28adc38ce45b8114e3` | QA: frozen candidate scale, recovery and operational rehearsal (WA-037/040) |
| #62 | alternate; human disposition | `870056acbac395800d453e2b53e1ebc56a0f1e3b` | G5 security: runtime patches, mandatory SBOM and image requalification |
| #63 | canonical; aggregate candidate | `ef3a3b9c9782227ce7bae1f52869e3ba8a023c0b` | P0 security: remediate image packages and enforce exact-image SBOM gates |
| #64 | canonical; aggregate candidate | `e3b55cf598ff7fbfb9176f517375b20b8da83cca` | WA-008/010: native source reconciliation and offline intelligence staging |
| #65 | canonical; aggregate candidate | `de564b2bbe00c43c6928b44eee425be5729efcb0` | Native operational evidence: versioned ingestion and verified dashboard/Copilot reads |
| #66 | canonical; aggregate candidate | `084bba21d6b635044ed7e613a712e3917480d2ce` | Native evidence UAT, legacy isolation and security remediation candidate |
| #67 | canonical; aggregate candidate | `ff767fae9a2b4375a11ac6b67a47488309ab3e1e` | WA-037 — Minimize private API ODBC runtime and verify exact-image connectivity |
| #68 | canonical; aggregate candidate | `068e2f37a1b8dc9715d1009d0d195c4f623e1e23` | WA-037: Azure Linux security comparison and internal sandbox test handoff |
| #69 | canonical; aggregate candidate | `60caf6f609e65fb90f70e3a8f3fcd9a0be9ce0c0` | WA-037: adopt verified Azure Linux API images and require scan coverage |
| #70 | canonical; aggregate candidate | `026d17334a94b8ea99d06a0f8cf1fdff6d3b2916` | WA-034: P1 independent data, model evidence, forecast and authorization hardening |
| #71 | canonical; aggregate candidate | `c2aaddafae72096b5d22663dfb1292e74fc52066` | P2 — recovery rehearsal, operational handover and client UAT |
| #72 | canonical; aggregate candidate | `bfff5d7547414976ae1ef538cd7a1e958e4251a5` | P0 — managed Functions code-only security alternative (review-only) |

## Alternate branch disposition

Compare used #47→#49 and #60→#62 plus all individual PR patches. #49/#72 diverge (91 canonical commits vs 8 alternate); #62/#72 diverge (36 canonical vs 14 alternate). These are alternatives, not missing ancestors.

| Alternate files / scope | Canonical treatment |
|---|---|
| #48 backend/integrations/{__init__,__main__,graph,identity,mock,poll,secure_api}.py; backend/main.py; tests/test_integration.py | backend/microsoft/{graph,identity,mock,pipeline,sandbox,backfill,orchestrator}.py and verified routes; mock checkpoints, throttle/redirect, scope, recovery, backfill and role tests. No duplicate API surface. Separate legacy CLI/folder semantics not merged; actual source selection/mapping awaits approved source configuration. |
| #48 backend/integrations/backup.py | Reviewed backup/restore pathway in qa/p2_recovery.py and release handoff; actual Azure PITR remains pending. |
| #48 backend/migrations/versions/0006_connector.py | Canonical 0006/0007/0008 chain; do not replay competing migrations. |
| #48 functions/function_app.py, functions/local.settings.example.json, infra/main.bicep, infra/what-if.sh, scripts/package-functions.sh, requirements.txt, .github/workflows/ci.yml, docs/azure-integration.md | Canonical Functions/infra/CI/config, infra/package-functions.sh, release docs and dependency locks. Operator what-if remains an approval-gated activity, not run. |
| #49 backend/agents/{imports,library,service}.py, backend/integrations/{copilot,library_api,secure_api}.py, backend/migrations/versions/0007_library_review.py, fixtures/synthetic/procedure-import.json, tests/test_copilot_library.py | Canonical agent import/review/publish/withdraw and verified scoped current-guidance API. Tests cover explicit confirmation, unapproved/withdrawn procedures, independent review and redacted projection. Alternate migration/API rejected. Actual procedure mapping and path-by-path SME review are still required; no claim of identical alternate UI. |
| #49 copilot/connector.swagger.json, copilot/topic-plan.json, docs/copilot-integration.md | Canonical connector/topics and maker instructions; this candidate separates read-only and synthetic profiles, fixes missing evidence schema fields and tests actual API dispatch. No actual Studio import. |
| #62 .github/workflows/ci.yml, Dockerfile, Dockerfile.functions-private-dev, Dockerfile.private-dev, infra/patch-runtime.sh, docs/release/security-requalification.md | Canonical exact-image and signed-package security review and managed Functions study; do not reintroduce unverified patch script or change exact-image gates. Functions host security remains blocked; no accepted exception. |
| #62 qa/rehearse_functions.sh, qa/security_triage.py, release/build.sh, release/private-build.sh, release/review_evidence.py | Canonical host, vulnerability/scan coverage, build, manifest and review receipt checks; no reuse of older image results as clearance for new code. |
| #62 qa/test_deployment_rehearsal.py | Canonical rehearsal exercises eight modules, five months, 15 invented defects, restart/escalation, concurrent reads/ingestion and interrupted connector state; run fresh in CI. |

Recommend keeping #48/#49/#62 available for explicit owner disposition; do not merge or close them. For canonical changes choose **one** strategy: this aggregate draft against main, or sequential review of the existing stack. Never merge both. Recompare before review; retain legacy issues and require reviewed evidence, not a bulk close. Repository privacy and main protection require owner confirmation before handling client material. The aggregate draft is not itself permission to merge.

## Copilot offline / tenant acceptance

See [maker handoff](../../copilot/README.md). Two placeholder-only bundles are generated by `python -m backend.microsoft.copilot_bundle --profile synthetic --output /tmp/copilot-synthetic-review` and `python -m backend.microsoft.copilot_bundle --profile private-dev --output /tmp/copilot-private-review`. Neither is a Power Platform managed solution. Check manifest hashes and exact operation sets. Recreate using trusted reviewed commit; populate real configuration privately only after authorization. Test per-user connector and actual conversation/tool traces using all C01–C12 in the P1 prompt matrix; answers, scope denial, confirmation and replay/withdrawal must be independently witnessed. A valid synthetic token is not a real Entra login. No client records, real tokens, private evidence or solutions in this public repository.

Qamar: separate authorized synthetic sandbox, private network and verified API/Entra setup before any real agent configuration. AI engineer: maker implementation and channel/connection policy. Ukasha: independent C01–C12, real user isolation, negative cases and evidence. Arif: maintain approvals, track all open acceptance and collect go/no-go. No production import or deployment; security, IT and actual UAT gates remain unchanged.

No schema migration or new domain behavior. Roll back to the prior reviewed code and connector/topic pair, not a mixed version; no data deletion or migration downgrade. Keep mutations disabled in private-dev.
