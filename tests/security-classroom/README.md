# Passive API security classroom submission

The repository's default-branch README identifies `acceptance/sprint-1` as the integrated Sprint 1 build. This suite archives and builds that branch at `7e41ee8eba72e73a894e566dc69b25eb84a08995` in a fresh directory. The submission SHA identifies the tests, workflow and Compose override. [Assignment source](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/tree/7e41ee8eba72e73a894e566dc69b25eb84a08995)

## Run settings

Use Git, Bash, OpenSSL, Python 3 and Docker Compose 2.24.4 or later. GitHub Actions uses Ubuntu 24.04. The Node 22 container builds Core from its npm lockfile. The stack uses Nginx 1.30 Alpine, PostgreSQL 17 Alpine, SeaweedFS 4.55 and Mailpit 1.27.4. The overlay pins ZAP 2.17.0 by multi-platform digest. The evidence records images and installed scanner add-ons. Application base images use the assignment's original tags.

The stack starts with fresh volumes, repository fixtures, synthetic `example.test` accounts and a fresh outbox key. Networks are internal. The overlay closes host ports and preserves the integrated Gateway routing and runtime policies. The scanner and client share the ZAP container's loopback. The client verifies the Gateway certificate directly and trusts the temporary ZAP CA for proxied traffic. Mailpit handles verification mail. ZAP runs in safe mode and observes fixed business traffic.

```sh
tests/security-classroom/run.sh product .local/zap-product
tests/security-classroom/run.sh product .local/zap-repeat
python3 tests/security-classroom/compare.py .local/zap-product .local/zap-repeat
tests/security-classroom/run.sh synthetic-fail .local/zap-failure
tests/security-classroom/run.sh synthetic-invalid .local/zap-invalid
```

Use a new evidence directory for each invocation. Exit `0` means `pass`, `1` means `check failed`, and `2` means `invalid`. Both synthetic gate jobs intentionally fail. CI uploads their evidence and compares the independent product jobs. The driver requires ZAP to witness each marked request and response once and waits for three consecutive samples with zero queued records and zero active tasks after the final transaction.

## Scope and priorities

Classification concerns the implemented, integrated Sprint 1 build. Source paths refer to the assignment SHA. Module paths are relative to `apps/core/src/modules/`. CWE is undetermined for the planned checks until an observed failure establishes a cause. [OWASP API Security Top 10:2023](https://api-security.owasp.org/editions/2023/en/0x11-t10/)

- **API1:2023 — Broken Object Level Authorization** · applicable. `profile/routes.ts` binds private profiles to the authenticated account, `posts/draft-store.ts` scopes drafts and `claims/verification-claims.ts` scopes claims. Prioritize private writes and public visibility. Claim participant reads and integrated draft/media writes remain gaps.
- **API2:2023 — Broken Authentication** · applicable. `identity/routes.ts` and `identity/service.ts` cover registration, verification, sessions and reset. Prioritize session isolation and revocation. Full password reset, resend and password-change journeys remain gaps.
- **API3:2023 — Broken Object Property Level Authorization** · applicable. `posts/feed.ts` and `posts/drafts.ts` project different fields. Public JSON must match its allowlist. Publish-time projection and upload metadata removal remain gaps.
- **API4:2023 — Unrestricted Resource Consumption** · applicable. `posts/feed.ts` caps page size. `identity/service.ts` maintains a lock window. Upload and worker paths consume disk and CPU. Aggregate rates, image budgets and service capacity need separate checks.
- **API5:2023 — Broken Function Level Authorization** · applicable. `profile/routes.ts` requires the administrator role and an explicit directory lookup grant. The integrated permission path remains a gap.
- **API6:2023 — Unrestricted Access to Sensitive Business Flows** · applicable. `claims/verification-claims.ts` applies eligibility, current questions and rolling quota for claim submission. Stateful concurrency, integrated claim ingress and mail-flow abuse controls remain gaps.
- **API7:2023 — Server Side Request Forgery** · not applicable to the locked build. `apps/core/src/api.ts` wires no external suggestions provider. `apps/core/src/worker.ts`, `identity/email-jobs.ts` and `media/storage.ts` use deployment-provided mailbox and storage endpoints. Request fields select local records or storage keys.
- **API8:2023 — Security Misconfiguration** · applicable. `infra/nginx/default.conf.template` handles TLS and CORS. Identity, profile and feed handlers specify private or uncached responses. Production proxies, deployment secrets and additional browser origins are outside the local profile.
- **API9:2023 — Improper Inventory Management** · applicable. `docs/api/core/v1/openapi.yaml` describes a broader surface than `apps/core/src/api.ts` registers. The workflow locks the application revision and Gateway routing. Full operation-to-route reconciliation and staging deployment inventory remain gaps.
- **API10:2023 — Unsafe Consumption of APIs** · applicable. `apps/core/src/worker.ts`, `identity/email-jobs.ts` and `media/storage.ts` consume local dependency results. External SMTP, production object storage and external AI integrations require separate evidence.

## Expected evidence and blocking checks

- **PUBLIC-FEED** · API1 and API8. A guest browses from the configured Admin origin. Only the two open, visible Found fixtures appear. The response is uncached and echoes the allowed origin. The result records status, cardinality and policy checks.
- **PUBLIC-DETAIL** · API3. The seeded Found keys response satisfies the pinned OpenAPI schema and omits the fixture's persisted private note. The result records status, cache policy and allowlist.
- **PAGE-LIMIT** · API4. A normal one-item page carries one row and a next-page cursor. The result omits the cursor value.
- **AUTH-GUEST**, **REGISTER-A/B**, **VERIFY-A/B**, **LOGIN-A/B**, **LOGOUT**, **SESSION-ENDED** · API2. The guest gets a Bearer challenge. New accounts receive private receipts, consume local verification mail and get uncached member sessions. A signed-out client receives the session-invalid response. The results record status, shape and policy signals.
- **PROFILE-BEFORE-B**, **PROFILE-WRITE-A**, **PROFILE-READ-A**, **PROFILE-AFTER-B** · API1 and API3. Two verified users read their own projections. An ordinary display-name edit persists for A and leaves B's separately read profile identical to its previous value.
- **GATEWAY-TLS** · API8. The Gateway certificate validates against the local CA on a negotiated TLS 1.2 or 1.3 connection. The result records the protocol and validation.
- **OBJ-DRAFT**, **PROP-DRAFT**, **PROP-PHOTO**, **AUTH-EXPIRY**, **AUTH-RESET**, **LIMIT-LOGIN**, **ROLE-LOOKUP**, **FLOW-CLAIM**, **DEP-MEDIA**, **DEP-AI** run the named assertions in [components.json](components.json) against the compiled application. The driver requires a matching named TAP record and test exit status. Test doubles constrain database and provider behavior. ROLE-LOOKUP checks both permission branches and database interactions.
- **VERDICT-CONTROL** checks a synthetic fixture state. The invalid control withholds the report after the journey and queue drain.
- **ZAP evidence gate** requires complete history, scanner and add-on metadata, a drained queue and a machine-readable report matching its recorded SHA-256. High risk alerts block the run. Other levels remain available for review.

## Review the outputs

Open each `classroom-*` artifact and read `verdict.json`. `results.json` and `components.json` show per-check outcomes. `zap-history.json` holds the minimized transaction witnesses and `zap-metadata.json` holds scanner configuration and queue samples. `zap-report.json` preserves the scanner structure and all alert instances with known synthetic credentials and session values redacted. Startup, build, service-state and cleanup files describe infrastructure failures. `classroom-comparison` requires matching assertions, verdict, alert rule IDs and risks. It records instance counts from both product jobs, including any differences.

## Round 2 regression scope

The application build remains at the original assignment SHA. The SQL fixture preprovisions two verified directory accounts, attaches the baseline public Found item to its synthetic author, and adds one question and a private note sentinel to the item. The ordinary member accounts still complete registration by way of Mailpit. Fixture changes are confined to disposable data.

- **PUBLIC-FEED**, **PUBLIC-DETAIL**, **PUBLIC-HIDDEN-DETAIL** and **LOST-PUBLIC-VISIBILITY** exercise API1 and API3. The pinned `PublicPostPage`, `PublicPost` and `PublicPhoto` schemas constrain the emitted public view at every nested field. The independent fixture regression rejects missing required fields and undeclared top-level and nested properties. The public journeys require the private sentinel to stay absent and the restricted fixtures to return the product's resource-not-found problem. The related Lost owner location must remain available to its owner.
- **DIRECTORY-MEMBER**, **DIRECTORY-ADMIN-NO-GRANT**, **DIRECTORY-ALLOWED** and **STATE-DIRECTORY** exercise API5. A normal member and an admin without a lookup grant must receive the application forbidden problem without a directory payload. An admin with the explicit grant must receive exactly the selected synthetic record within the field contract. The database must contain exactly one successful directory audit, attributable to the granted admin.
- **QUESTION-EDIT**, **CLAIM-QUESTIONS**, **CLAIM-SUBMIT**, **CLAIM-READ-SENDER**, **CLAIM-READ-AUTHOR**, **CLAIM-RETRY**, **QUESTION-LOCK** and **STATE-CLAIM** exercise API1 and API6. An author replaces the question before a claim. The claimant sees the current question and the author and claimant can read the pending claim. A repeated submission and a later author edit must reach their specified business-state conflict responses. The database must contain one question revision, claim, answer and event, with the publication locked for question edits. Full cross-account ownership and concurrent claim behavior still require evidence.
- **DRAFT-CREATE**, **DRAFT-EDIT**, **PUBLISH-INCOMPLETE**, **PUBLISH-LOST**, **PUBLISH-RETRY**, **LOST-OWNER-LOCATION** and **STATE-PUBLICATION** exercise API1 and API6. A synthetic owner creates a Lost draft. A publication before location entry must fail with the specified field problem. After the owner completes the location, one private Lost post, location and outbox event must be persisted and a repeat must be blocked. The database counts all publications and related effects for the owner independently of the draft's post link. Found publication with processed media remains a release coverage gap.
- **PASSWORD-SAME**, **PASSWORD-CHANGE**, **PASSWORD-OTHER-ENDED**, **PASSWORD-CURRENT-KEPT**, **PASSWORD-NEW-LOGIN**, **RESET-REQUEST**, **RESET-CONSUME**, **RESET-LINK-ENDED**, **RESET-SESSION-ENDED**, **RESET-NEW-LOGIN** and **STATE-CREDENTIALS** exercise API2. A self-service password change keeps its current session, revokes the other session and allows a fresh login. The Mailpit reset flow consumes a single-use link, revokes the old session and permits recovery login. The read-only database evidence must show one self-service audit and notification, the expected total owner revocations including logout, and one reset consumption and revocation.
- **PUBLIC-CORS-DIFFERENT-ORIGIN** exercises API8. A normal public GET with a second browser origin must return the public response without granting that browser cross-origin access.
- **ZAP scope and response observations.** The runtime must report Safe mode and an in-scope context limited to the internal Gateway API, with passive scanning restricted to that context. The scanner witnesses response-policy signals for each test ID. The database proof uses read-only fixed queries before and after the journey. The artifact contains per-property expected and observed counts without identifiers or secrets.

HTTP expectations and PostgreSQL witness definitions are recorded in the driver and the verdict program. The check-linked observations retain documented API behavior, and only the fixed journeys on disposable test data go through ZAP. The suite and application remain independent of production systems.

### Passive alert disposition

The release gate blocks High risk passive alerts. Low header observations remain product findings in the exercised Gateway profile. Rule 10036 indicates Gateway version disclosure. Rule 10035 reports absent HSTS, while the direct Gateway TLS proof independently confirms an encrypted local connection. Rule 10021 indicates missing MIME-sniffing protection. Missing headers warrant deployment review, especially on browser-facing routes. Informational rules 10111 and 10112 identify expected authentication and session messages, and 10015 requires checking the actual response policy. For the sampled private journeys the suite requires `no-store`. Rule 10024 flags the documented directory search when an email address is placed in its query. The Gateway access log format omits the query string. URL handling outside that log remains a privacy consideration, and the retained report redacts both literal and encoded synthetic email values. Per-transaction policy booleans and the full sanitized alert report provide the supporting evidence. Unobserved production proxies and browser/media paths remain gaps.

### Coverage deferred after this revision

The integrated suite now establishes selected persisted changes and denials. It still needs end-to-end coverage for media uploads and the private media edge, Found publication with redacted media, draft ownership across unrelated sessions, moderation and session expiry at ingress, claim concurrency and exhaustion of quotas, active dependency failure handling, and a complete deployed route/method inventory. These leave material release questions around unauthorized writes, media exposure and production readiness. The component checks retain narrower evidence for related application decisions.
