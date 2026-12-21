# FTS development rules

## Authority and scope

- The approved specification is `docs/specification.md`; implement the full accepted scope. Do not substitute static dashboards for working financial data flows.
- Financial source workbooks are private inputs outside Git. Commit synthetic fixtures only. Never place credentials, personal data, original financial amounts, source screenshots, or downloaded source files in Git.
- The user authorized implementation and pushing to `https://github.com/1751575290/FTS-.git`. GitLab and SSH deployment inputs will arrive separately. No force pushes or destructive resets.
- Preserve existing work and unrelated files. Work on the current feature branch. The coordinator serializes commits and integration.

## Superpowers

Superpowers is installed and enabled as `superpowers@openai-api-curated`, plugin version 6.3.0, installed cache revision `b81fd9eb`.

Read relevant installed skills from `/Users/gavinwang/.codex/plugins/cache/openai-api-curated/superpowers/b81fd9eb/skills/`. Use test-driven-development for business behavior, systematic-debugging for failures, requesting-code-review for independent review, and verification-before-completion for every completion claim.

The design and execution are already approved. Do not repeat brainstorming or ask permission to continue routine work. Host developer instructions govern worktree placement, agent model selection, tool use, and parallel work. Do not change global model or security settings.

## Engineering

- Java 21, Spring Boot, PostgreSQL, Flyway, JDBC; React + TypeScript + Vite + Ant Design + TanStack Query + ECharts.
- Keep business domains in small cohesive packages. Do not concentrate the application in a single service, controller, or React component.
- Use server-side authorization for every API, file, task, export, and aggregate. Company and module scopes apply to all paths.
- Financial amounts are BigDecimal/PostgreSQL NUMERIC; decimal API values are strings. Never sum monetary values in binary floating point.
- Source data is immutable. Keep original file, row, column, raw values, formulas/caches, template, batch and rule version lineage. Template normalization must never silently remove a provided financial field.
- Fixed, versioned templates only. No AI parsing or AI validation. No arbitrary SQL or uploaded formulas executed.
- A blocking row error prevents the whole batch from becoming active. Replacement switches version pointers atomically; never delete old rows before the new batch succeeds.
- Query, sorting, totals, charts, and exports operate on authorized active/released versions in the server. Do not download all rows to implement browser filtering.
- Database jobs persist state, leases and checkpoints; retries are idempotent. Filesystem paths use application-generated identifiers and validated storage roots.
- API shapes are in `docs/api-contract.md`. Changes to shared interfaces must be coordinated and documented before consumers change.

## Tests and evidence

- Write and run a failing test before new financial, import, authorization, versioning, publication or query behavior; then implement and run it green. Tests exercise real behavior and independent expected values.
- Use a real PostgreSQL integration database. Do not claim PostgreSQL behavior from H2 or mocks.
- UI behavior tests target filters, import correction, navigation/drilldown and permissions. Styling and scaffolding use build/browser checks, not tests that grep source strings.
- Record verification commands, outcomes and residual limitations in the execution ledger. A test failure must be explained and fixed, not suppressed.
- Independent task review covers both specification compliance and code quality. Resolve important findings before calling a task complete.

## Product

- Chinese interface; dense, legible financial workspace; restrained color, clear dividers and few cards. Use mature controls with a custom layout.
- Missing data, zero, pending rules, prototype modules and incomplete months have distinct honest states.
- Facts change by revised imports; mapping and rule changes are versioned. No silent fuzzy entity matching.
- Confirmed scope: functional revenue/cost, expense, investment, master data, imports, dashboards, views and monthly publication; prototypes for consolidation, entity reports, impairment and tax; AI risk is an entry only.
