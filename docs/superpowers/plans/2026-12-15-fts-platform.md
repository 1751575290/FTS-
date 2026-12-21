# FTS Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox syntax for tracking. The design and execution have already been approved.

**Goal:** Deliver the accepted financial import, data, analytics and monthly publication platform with a working Java backend and polished Chinese interface.

**Architecture:** Modular Spring Boot application and durable worker with PostgreSQL, immutable source storage and atomic partition version activation. React consumes authorized paginated/aggregated API results. All financial rules and publication snapshots are versioned.

**Tech Stack:** Java 21, Spring Boot, JDBC, Flyway, Apache POI, PostgreSQL, React/TypeScript/Vite, Ant Design, TanStack Query, ECharts.

**Spec:** `docs/specification.md`; shared interfaces in `docs/api-contract.md`.

## Global Constraints

- Preserve every provided financial field and source lineage. Never commit private workbooks or financial values.
- Fixed versioned templates; no AI parsing, arbitrary SQL, uploaded formula execution or silent fuzzy matching.
- Any blocking error prevents the whole import batch from becoming active. Replace only declared partitions atomically and keep prior versions.
- Java BigDecimal/PostgreSQL NUMERIC and decimal-string APIs; explicit units/currencies/periods.
- Server authorization by company and module applies to every query, aggregate, task and file.
- Functional modules: revenue/cost, expense, investment, master, imports, releases, accounts and views. Other financial modules are prototypes; AI risk is entry only.
- Approved metric/rule definitions only. Unconfirmed business rules are a real pending state, not invented data.
- Work in the attached feature worktree; coordinator integrates and commits. Host instructions take priority over skill process conflicts.

---

### Task 1: Runtime, application foundation and accounts

**Files:** `backend/pom.xml`, `backend/src/main/java/com/youzu/fts/FtsApplication.java`, packages `common/`, `auth/`, `master/`; `backend/src/main/resources/application.yml`, `db/migration/V001__platform.sql`; matching tests; `scripts/` and deployment config owned by coordinator.

**Interfaces:** Implement shared CurrentUser, AccessPolicy and ApiException exactly as in the API contract. Provide local session authentication/CSRF, company/module grants, admin user management, versioned master records/rules, audit and readiness health endpoints. Bootstrap production secrets come only from environment. Core schema is owned by this task.

- [ ] Write an HTTP integration test which logs in two users with different company grants and proves an unauthorized company request returns 403, a permitted request succeeds and logout revokes access.
- [ ] Run it before implementing behavior and record RED; scaffolding build checks are sufficient for configuration.
- [ ] Implement the smallest complete session/security/master boundary, using real PostgreSQL. Example assertions:

```java
assertThat(responseFor("viewer-b", "COMPANY_A").statusCode()).isEqualTo(403);
assertThat(responseFor("viewer-a", "COMPANY_A").statusCode()).isEqualTo(200);
assertThat(masterVersionsAfterRename()).hasSize(2);
```

- [ ] Run all foundation tests and package the backend; record commands, counts and actual schema columns for downstream tasks.
- [ ] Obtain independent spec/quality review; coordinator commits the reviewed foundation.

### Task 2: Complete field inventory and versioned template manifests

**Files:** `backend/src/main/resources/templates/*.json`, `docs/data-dictionary.md`, `docs/template-crosswalk.md`, `scripts/migrate-legacy-workbooks.py`, synthetic fixture generator; parser/manifest tests under `backend/src/test/` only after agreeing parser interface with Task 3.

**Interfaces:** Catalog dataset IDs and manifest fields follow the API contract. Expense retains 29 original columns; revenue detail retains 23. Irregular fund sheets have explicit source-sheet/column/row-kind mappings. Runtime manifests expose all original fields as source evidence even where separately normalized. Legacy migration writes separate local outputs and discrepancy reports, never modifies sources or silently supplies unknown units/periods.

- [ ] Read every source header and preserve field position for duplicated or blank headers; produce exhaustive crosswalk with target dataset/key, source/derived classification and subtotal handling.
- [ ] Define fixed metadata/header signatures, instructions, data types, explicit partitions and configurable required fields. Use snapshot datasets for different investment grains.
- [ ] Add deterministic migration behavior tests using synthetic merged layouts: two rounds plus a subtotal produce two facts and retained reconciliation evidence, not three additive facts.
- [ ] Run RED, implement migration, run GREEN; verify original fixture hash unchanged.
- [ ] Independently review coverage of every source field and hand over manifests to import implementation.

### Task 3: Durable import, validation and annotated feedback

**Files:** packages `imports/`, `storage/`, `jobs/`; `db/migration/V002__imports.sql`; integration tests; template download generator. Own import schemas from the API contract.

**Interfaces:** HTTP template/import routes and batch states as contracted. Consume AccessPolicy, manifests and versioned master data. Produce immutable import rows, issues, typed fts_data_row projection, partition versions and active pointers. Publish exact schema to Task 4 before analytics integration.

- [ ] Add a real XLSX + PostgreSQL test: upload 3 source rows with one invalid account code; verify INVALID, 0 active facts, and a downloaded feedback XLSX retaining all values and identifying the offending original cell.
- [ ] Run RED; implement streaming parsing, batched staging, rules, progress and lease-safe jobs; run GREEN.
- [ ] Add replacement/concurrency tests before implementing apply: previous active data remains while parsing; one invalid partition blocks all; valid apply switches all partitions once; stale expected version, closed month and unauthorized company fail.
- [ ] Implement bounded feedback generation with original sheet/row/column positions, added errors and summary; source files remain byte-identical. Treat system failure separately from invalid finance data.
- [ ] Test retry/restart idempotency, idempotency key conflicts, empty files, ZIP/file bounds, formula cells and scope checks on all downloads.
- [ ] Independently review and commit the complete import loop.

### Task 4: Data browser and financial analytics

**Files:** packages `datasets/`, `analytics/`; `db/migration/V003__analytics_indexes.sql`; real PostgreSQL query/metric tests.

**Interfaces:** Query/lineage/analytics response shapes in the API contract. Use only active partition versions or the explicit release manifest. Support all standard source columns via manifests and allowlisted field mappings; display source and normalized values distinctly.

- [ ] Add tests with two companies and two data versions proving filter/sort/pagination, full-filter totals, scope restrictions, release replay and source lineage.
- [ ] Add independently calculated fixtures: revenue `150.00`, cost `90.00` -> gross profit `60.00`, margin `40%`; zero revenue -> undefined ratio; mixed unconverted currencies -> separated totals, not a misleading sum.
- [ ] Run RED, implement parameterized SQL and financial aggregates, run GREEN. Keep expenses and cost source overlap separate until a confirmed rule selects a source.
- [ ] Implement revenue/cost trends and dimensions, expense composition and special topics, investment asset mix/P&L/concentration/fund drilldown; metric definitions and pending states accompany results.
- [ ] Review query plans and indexes, verify charts never request the full fact table, obtain independent review and commit.

### Task 5: Monthly release, saved views and asynchronous exports

**Files:** packages `releases/`, `views/`, `exports/`; migrations if required; integration tests.

**Interfaces:** Contracted checklist, release/reopen, saved view and export routes. Release manifest pins dataset versions and confirmed rules. Export uses the identical query and scope logic as the data browser.

- [ ] Test incomplete checklist and pending rules reject publication; MAINTAINER cannot publish; REVIEWER can publish a complete month; closed month blocks imports; reopen requires reason; older release remains reproducible.
- [ ] Test private views cannot be loaded/changed by another user and current grants still constrain a previously saved view.
- [ ] Test an export contains the whole authorized filtered result with metadata, survives worker restart and is denied after access revocation.
- [ ] Run RED/GREEN for each behavior, independently review and commit.

### Task 6: Financial workspace, imports and master UI

**Files:** `frontend/package.json`, `src/app/`, `src/api/`, `src/features/auth/`, `imports/`, `datasets/`, `master/`, `src/styles/`, behavior tests.

**Interfaces:** Consume docs/api-contract.md directly; same-origin `/api`, credentials and CSRF. Do not implement fake production endpoints or silently fall back to mock data. Synthetic demos must be explicitly labeled and seeded through real server paths.

- [ ] Establish layout/design tokens and core controls; verify build and keyboard behavior. Navigation covers every agreed module.
- [ ] Test applied filter state versus draft editing, latest-request consistency, query encoding and return-from-drilldown state before implementing these behaviors.
- [ ] Implement login, task-aware import wizard/list/detail, error filtering, feedback/source download, successful apply, full row browser with columns/totals/export/source drawer, and master data editing/version views.
- [ ] Add loading/empty/error/forbidden states and financial decimal formatting. Use layout and tables instead of nested decorative cards.
- [ ] Run component behavior tests, typecheck and build; independently review and commit.

### Task 7: Interactive dashboards, publication UI and prototypes

**Files:** `frontend/src/features/analytics/`, `releases/`, `views/`, `admin/`, `prototypes/`; shared chart/table components; browser acceptance scenarios.

**Interfaces:** Contracted analytics, release, admin and saved view APIs. All displayed components share the applied filter scope and data version.

- [ ] Test metric selection, chart/table mode, dimension changes, linked drilldown, saved view restoration, permission-filtered navigation and publish/reopen forms.
- [ ] Implement prebuilt revenue, expense and investment analysis with restrained visual hierarchy, clearly labeled units/comparison basis, definition tooltips and source links.
- [ ] Complete month checklist/release history and user grants management. Prototype modules show their expected workflow and data-template gap honestly; AI risk stays entry-only.
- [ ] Verify desktop sizes and keyboard core flows in the browser; independently review and commit.

### Task 8: Integration, real source rehearsal and scale verification

**Files:** `backend/src/test/`, `frontend/e2e/`, `scripts/benchmark-*`, `docs/verification.md`; private rehearsal output under ignored `.local/`.

**Interfaces:** Exercise public APIs and persisted facts, not direct test-only repository bypasses. Source rehearsal stays local; unresolved business inputs become explicit feedback.

- [ ] Run a complete synthetic workflow through HTTP/browser: template download, invalid upload, annotated repair, valid revised upload/apply, data/dashboard, export, monthly publication, lock rejection, reopen and preserved old release.
- [ ] Rehearse each supplied workbook with the deterministic migration and field-coverage audit. Preserve hashes and document accepted/pending findings; do not claim unconfirmed metrics reconciled.
- [ ] Generate 100k rows/1m accumulated facts and run import/query/aggregate/concurrent workloads; report elapsed, memory, p95, indexes and hardware. Fix material bottlenecks before acceptance.
- [ ] Run all tests/builds, an independent whole-branch review and scoped regression review after fixes. Record any externally blocked delivery items separately from implementation completeness.

### Task 9: Repository delivery and test deployment

**Files:** `compose.yaml`, `deploy/`, `scripts/dev-*`, `scripts/backup-*`, `.github/workflows/ci.yml`, `.gitlab-ci.yml`, `docs/operations.md`, final README.

**Interfaces:** Environment-configured database, storage and bootstrap secrets; health/readiness, same-origin web/API routing and durable volumes. Same commit goes to both remotes when provided.

- [ ] Build reproducible frontend/backend artifacts and validate CI locally where possible; exercise backup/restore on synthetic data and startup/shutdown smoke tests.
- [ ] Review staged paths for secrets and private workbooks; commit only application/docs/synthetic fixtures. Push the authorized GitHub branch and verify remote SHA.
- [ ] When GitLab/SSH inputs arrive, inspect the target environment, deploy the tested commit, run authenticated import/query smoke checks and record URLs, version and recovery instructions.
- [ ] Final completion audit checks every specification acceptance item and named deliverable; incomplete external deployment inputs keep the overall goal active without blocking independent application work.
