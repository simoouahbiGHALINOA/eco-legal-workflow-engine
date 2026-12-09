# eco-legal-workflow-engine

A dependency-free JavaScript workflow engine for matter-linked legal review, approval, and filing coordination. Explicit DAG dependencies and auditable workflow/task holds prevent downstream work from advancing prematurely.

## Run and validate

Requires Node.js 20 or later.

```sh
npm ci
npm run lint
npm test
npm run build
npm start
```

The local server listens on `127.0.0.1:4173`. Configure `PORT` and `ECO_DATA_DIR` to change the listener and JSON persistence directory.

## Create a review-to-filing workflow

`POST /workflows` accepts a workflow record with a review, approval, and filing task. Approval must depend on review; filing must depend on approval. Dependencies must reference existing tasks and be acyclic.

```json
{
  "id": "wf-2026-001",
  "matterId": "matter-2026-001",
  "title": "Prepare and submit answer",
  "tasks": [
    { "id": "review-draft", "title": "Review draft", "type": "review", "dependsOn": [] },
    { "id": "approve-draft", "title": "Approve final draft", "type": "approval", "dependsOn": ["review-draft"] },
    { "id": "file-answer", "title": "File approved answer", "type": "filing", "dependsOn": ["approve-draft"] }
  ]
}
```

Use `POST /workflows/{id}/actions` to start/complete tasks or place/release a workflow/task hold. A task cannot start or complete while dependencies are incomplete or a hold remains active. Workflow snapshots report blockers and readiness.

## API and scope

- `GET /health`
- `GET /workflows`, `POST /workflows`
- `GET /workflows/{id}`
- `POST /workflows/{id}/actions`

See [architecture](docs/architecture.md) and the [project page](docs/index.html). This engine coordinates administrative work; it does not provide legal advice or perform e-filing. The local JSON store is a prototype without production security, access control, or multi-writer guarantees.
