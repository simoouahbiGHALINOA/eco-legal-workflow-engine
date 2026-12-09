# Legal review and filing workflow architecture

## Purpose and boundary

This dependency-free Node.js service coordinates administrative review, approval, and filing tasks linked to a matter identifier. It is an auditable workflow engine, not a document management system, legal advice tool, court e-filing client, or substitute for human review.

## Domain model

A workflow has an identifier, matter identifier, title, version, history, workflow-level holds, and ordered task records. Every workflow has at least one task of each required type:

1. **Review** records completion of the designated review task.
2. **Approval** must explicitly depend on a review task.
3. **Filing** must explicitly depend on an approval task.

Each task has a unique ID, type, status (`pending`, `in_progress`, or `completed`), dependency IDs, and optional holds. Dependencies must exist and form an acyclic directed graph. A task may start or complete only after every dependency has completed and all workflow/task holds have been released. A filing task therefore cannot bypass the configured review and approval path.

## Components and API

- `src/domain.mjs` owns creation validation, graph validation, eligibility checks, holds, state transitions, and append-only action history.
- `src/server.mjs` exposes `GET /health`, `GET /workflows`, `POST /workflows`, `GET /workflows/{id}`, and `POST /workflows/{id}/actions`.
- JSON snapshots are persisted using a temporary sibling file and atomic rename. Configure storage with `ECO_DATA_DIR` and the listener with `PORT`.
- Each workflow snapshot includes derived task blockers and readiness, so callers can explain why work is waiting.

Actions are `task.started`, `task.completed`, `workflow.hold`, `workflow.release`, `task.hold`, and `task.release`. Holds require a reason and unique ID; release must identify the active hold. Every accepted action increments the workflow version and appends an audit record.

## Operational cautions

The starter is single-process local storage without authentication, authorization, multi-writer locking, encryption, or retention management. Add those controls and verify applicable court, client, and organizational requirements before production use. Due dates and legal decisions are intentionally outside this engine's scope.
