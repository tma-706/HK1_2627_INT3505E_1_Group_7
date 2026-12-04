---
name: design-api-spec
description: Review and incrementally revise an existing API contract against a written use case, project decisions, domain rules, and applicable SEC/PERF requirements. Trace contract references and consumers, identify conflicts, and assess compatibility and versioning.
---

# Review and revise API contracts

## Establish the baseline

For Lost & Found, use the [project context](../../lost-and-found-context.md) to locate sources and read the applicable sections before proposing changes. Use the working checkout, including existing edits, and record each source's path and relevant section, version or revision. Note local edits and approval status where they affect the review.

1. **Read the behavior and decisions.** Read the current UC or SRS, related specification and acceptance scenarios, including alternate and exception flows. Follow the [scope decisions and UC-to-operation map](../../../docs/core-api/scope.md), [domain rules](../../../docs/core-api/domain-rules.md), and applicable SEC/PERF analysis. Read companion UI or sequence documents when a flow depends on caller-visible outcomes, navigation, retries or asynchronous transitions. Check the linked document's actual version against any version named in the notes.
2. **Read the effective HTTP contract.** Start at [Core REST v1](../../../docs/api/core/v1/openapi.yaml) and follow the affected path and nested `$ref` chains through parameters, schemas, responses, headers and examples. Check top-level defaults and operation overrides, especially effective security. Read the relevant [v1 handoff notes](../../../docs/api/core/v1-notes.md) and identify related operations and UCs sharing those components.
3. **Read the architecture and implementation evidence.** Use the [software architecture](../../../docs/project-overview.md#kiến-trúc-phần-mềm) to identify the enforcement layer. Read the relevant [data model and migrations](../../../docs/core-api/data-model.md) for constraints and state changes, [internal integration contracts](../../../docs/core-api/integration-contracts.md) for Worker, Media or Matching, and [GEO v1](../../../docs/core-api/geo.md) for location. Check applicable [acceptance tests](../../../docs/core-api/acceptance-tests.md), route registration, handlers and client consumers in the target checkout to confirm which behavior is implemented. Trace offline APK behavior through its adapter when in scope. Core HTTP, offline APK and background work each need evidence from their own path. Keep readiness and internal interfaces outside the public operation inventory unless the agreed scope exposes them.

Use the UC and confirmed decisions for intended product behavior, OpenAPI for the published or proposed HTTP guarantee, and source and tests as evidence of implementation status. Treat draft and historical material according to the version and approval applicable to the task. If sources disagree on permissions, data, states or observable behavior, record both sources and the affected scenario and caller. Request a decision for the affected behavior and continue independent work.

Outside Lost & Found, use the supplied contract and sources. If the expected baseline is missing, locate it or report which changes cannot be grounded. Design a new contract when the user requests one.

## Review the UC against the contract

1. Map each relevant flow, alternative, exception, and acceptance criterion to existing operations using `x-use-cases` and the actual definitions. Check actor and effective authorization, inputs and schemas, responses and headers, errors, timing and limits, and observable state transitions. Identify requirements enforced by Core or another layer, including background processing and UI behavior.
2. Record each mismatch or gap with its UC step or SCN, operation or enforcing layer, source sections, and affected callers or other UCs. Identify whether the change belongs in the contract, implementation, companion documentation or an open product decision. For example, rejecting creation of a duplicate account can coexist with a generic acceptance response. Establish whether the UC also requires an explicit caller-visible error before proposing a contract change.
3. Identify the smallest supported edits and any open decisions. Use the [criteria selection guide](references/service-operations.md#select-criteria-for-each-operation) for relevant SEC/PERF obligations. When the UC and contract give conflicting caller-visible guarantees and the intended behavior is unclear, surface the decision and continue independent changes. Apply unambiguous changes when the request calls for edits. For a review-only request, report findings and proposed edits. Draft an Execution Prompt when requested or when the work needs a separately approved handoff.

## Assess compatibility and versioning

- Compare the proposed contract with the working baseline for existing consumers, including Mobile types and shared schemas. Check paths and operation IDs, required fields, validation, response fields and enums, status codes, permissions, ordering and defaults, and observable behavior. A change can affect consumers even when the YAML schema stays the same.
- For incremental pre-release revisions, keep the current path and `info.version` by default. Record the UC, changed operations, decisions, and Git revision when available. If changes are uncommitted, identify the working diff without assigning it a new commit. Follow any established release policy for a published revision or intentional version bump.
- When a breaking change affects a supported consumer, identify the affected behavior and consumers. Prefer a compatible evolution when it satisfies the requirement. If consumers need the old and new contracts to coexist, propose a new API version and a migration and retirement plan. Implement that version only when the decision is in scope. Use [lifecycle guidance](references/api-product.md) for the handoff. The root `openapi` field identifies the specification format and changes only when intentionally migrating that format.

## Apply and verify

- Update the affected Core v1 paths, components, examples, and relevant notes or UC mappings in place. Check all operations that reuse a changed component. Add an operation only for a requirement that existing operations cannot reasonably cover. Preserve stable interfaces outside the requested change.
- Trace changed behavior back to the UC or decision and test impacted references, schemas, examples, permissions, and operation IDs. Use the repository's OpenAPI lint and bundle commands where available. Check affected callers and generated types when assessing compatibility. Record what was verified through the contract or mock and what still needs a check through the live route or offline adapter.
- Hand off the findings, files and operations changed, verification results, compatibility and versioning decision, and unresolved points. Identify the exact revised contract and revision for downstream UC specification work.
