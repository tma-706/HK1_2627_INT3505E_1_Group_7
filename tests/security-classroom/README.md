# Passive API security classroom submission

The repository's default-branch README identifies `acceptance/sprint-1` as the integrated Sprint 1 build. This suite archives and builds that branch at `7e41ee8eba72e73a894e566dc69b25eb84a08995` in a fresh directory. The submission SHA identifies the tests, workflow and Compose override. [Assignment source](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/tree/7e41ee8eba72e73a894e566dc69b25eb84a08995)

## Run settings

Use Git, Bash, OpenSSL, Python 3 and Docker Compose 2.24.4 or later. GitHub Actions uses Ubuntu 24.04. The Node 22 container builds Core from its npm lockfile. The stack uses Nginx 1.30 Alpine, PostgreSQL 17 Alpine, SeaweedFS 4.55 and Mailpit 1.27.4. The overlay pins ZAP 2.17.0 by multi-platform digest. The evidence records images and installed scanner add-ons. Application base images use the assignment's original tags.

The stack starts with fresh volumes, repository fixtures, two synthetic `example.test` accounts and a fresh outbox key. Networks are internal. The overlay closes host ports and preserves the integrated Gateway routing and runtime policies. The scanner and client share the ZAP container's loopback. The client verifies the Gateway certificate directly and trusts the temporary ZAP CA for proxied traffic. Mailpit handles verification mail. ZAP runs in safe mode and observes fixed business traffic.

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
- **PUBLIC-DETAIL** · API3. The seeded Found keys response stays within the public schema and exposes only this fixture author's display name. The result records status, cache policy and allowlist.
- **PAGE-LIMIT** · API4. A normal one-item page carries one row and a next-page cursor. The result omits the cursor value.
- **AUTH-GUEST**, **REGISTER-A/B**, **VERIFY-A/B**, **LOGIN-A/B**, **LOGOUT**, **SESSION-ENDED** · API2. The guest gets a Bearer challenge. New accounts receive private receipts, consume local verification mail and get uncached member sessions. A signed-out client receives the session-invalid response. The results record status, shape and policy signals.
- **PROFILE-BEFORE-B**, **PROFILE-WRITE-A**, **PROFILE-READ-A**, **PROFILE-AFTER-B** · API1 and API3. Two verified users read their own projections. An ordinary display-name edit persists for A and leaves B's separately read profile identical to its previous value.
- **GATEWAY-TLS** · API8. The Gateway certificate validates against the local CA on a negotiated TLS 1.2 or 1.3 connection. The result records the protocol and validation.
- **OBJ-DRAFT**, **PROP-DRAFT**, **PROP-PHOTO**, **AUTH-EXPIRY**, **AUTH-RESET**, **LIMIT-LOGIN**, **ROLE-LOOKUP**, **FLOW-CLAIM**, **DEP-MEDIA**, **DEP-AI** run the named assertions in [components.json](components.json) against the compiled application. The driver requires a matching named TAP record and test exit status. Test doubles constrain database and provider behavior. ROLE-LOOKUP checks both permission branches and database interactions.
- **VERDICT-CONTROL** checks a synthetic fixture state. The invalid control withholds the report after the journey and queue drain.
- **ZAP evidence gate** requires complete history, scanner and add-on metadata, a drained queue and a machine-readable report matching its recorded SHA-256. High risk alerts block the run. Other levels remain available for review.

## Review the outputs

Open each `classroom-*` artifact and read `verdict.json`. `results.json` and `components.json` show per-check outcomes. `zap-history.json` holds the minimized transaction witnesses and `zap-metadata.json` holds scanner configuration and queue samples. `zap-report.json` preserves the scanner structure and all alert instances with known synthetic credentials and session values redacted. Startup, build, service-state and cleanup files describe infrastructure failures. `classroom-comparison` requires matching assertions, verdict, alert rule IDs and risks. It records instance counts from both product jobs, including any differences.
