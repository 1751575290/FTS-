# Implementation status — 2026-12-16

Development is on `codex/fts-platform` in the attached isolated worktree. The authorized GitHub delivery contains application code, template definitions and synthetic fixtures only. Private source files, financial values and credentials remain outside Git.

| Workstream | Verified state |
| --- | --- |
| Development workflow | Superpowers 6.3.0 installed/enabled; test-first business behavior, independent review and fresh verification used. Specification/workflow commit `903c583`. |
| Fixed templates and legacy normalization | 12 manifests, complete dictionary/crosswalk, deterministic preservation; 23 Python tests and independent review passed. `d98c5f9`. |
| Accounts, permissions and master data | 28 real PostgreSQL tests plus independent adversarial HTTP review passed. `90e54c1`. |
| Core workspace, import and master UI | 33 initial behavior tests plus focused independent review passed; included in the latest 85-test frontend suite. `817dd2b`. |
| Durable imports | 51 tests and 87 independent adversarial assertions passed after scope, parent and header fixes. `961a439`. |
| Datasets and analytics | Accepted semantic fixes in `961a439`; narrowed pagination, complete financial preaggregation, source units and V004 indexes in `919ea04`. Latest independent performance review: 41 targeted tests and 48 boundary probes passed. |
| Releases, views and exports | 32 PostgreSQL tests, independent re-review and complete HTTP lifecycle passed. `f0e7f80`. |
| Interactive dashboards and publication UI | 85 frontend tests, type/build/format checks and 22 independent probes passed. Fresh browser checks at actual 1366×768 and 1440×900. `7118568`. |
| Full backend | 152 PostgreSQL/unit tests passed without failure, error or skip. |
| Source rehearsal | Six workbooks, 35 sheets, 75,757 candidates preserved and independently audited; 13 imports INVALID, zero active private facts because business context remains unresolved. |
| Scale and export | Ten 100k-row imports completed. In a million-row database with 10 sessions, common-month detail/dashboard p95 0.199/0.466 seconds; full ten-month scope 1.203/3.369 seconds. Million-row export generated in 46.960 seconds and independently reconciled. |
| Operations | Native start/stop/restart and isolated backup/recovery verified, including stored file hashes and historical replay. Independent delivery review closed startup and Nginx configuration findings. |
| External deployment | Compose/CI supplied and reviewed; Docker absent locally. GitLab/SSH parameters not yet supplied, so no external deployment is claimed. |

Detailed commands, evidence, performance limits and business gaps are in [verification.md](verification.md); setup, backup and rollback are in [operations.md](operations.md). Tax, consolidation, entity operations and impairment remain the explicitly approved prototypes; AI risk remains an entry-only explanation.
