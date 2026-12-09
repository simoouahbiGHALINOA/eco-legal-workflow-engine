import test from "node:test";
import assert from "node:assert/strict";
import { applyWorkflowAction, createWorkflow, workflowSnapshot } from "../src/domain.mjs";
import { createApp } from "../src/server.mjs";

const tasks = [
  { id: "review", title: "Review draft", type: "review", dependsOn: [] },
  { id: "approval", title: "Approve filing", type: "approval", dependsOn: ["review"] },
  { id: "filing", title: "File approved document", type: "filing", dependsOn: ["approval"] },
];

function fixture() {
  return createWorkflow({ id: "workflow-1", matterId: "matter-1", title: "Answer filing", tasks }, "2026-01-01T00:00:00Z");
}

function complete(workflow, taskId) {
  workflow = applyWorkflowAction(workflow, { type: "task.started", taskId });
  return applyWorkflowAction(workflow, { type: "task.completed", taskId });
}

test("requires explicit review, approval, filing dependencies and rejects cycles", () => {
  assert.throws(() => createWorkflow({
    id: "bad", matterId: "m", title: "bad", tasks: [
      tasks[0], { ...tasks[1], dependsOn: [] }, tasks[2],
    ],
  }), /must depend on a review/);
  assert.throws(() => createWorkflow({
    id: "cycle", matterId: "m", title: "cycle", tasks: [
      { ...tasks[0], dependsOn: ["filing"] }, tasks[1], tasks[2],
    ],
  }), /must not contain cycles/);
  assert.throws(() => createWorkflow({
    id: "missing", matterId: "m", title: "missing", tasks: [
      tasks[0], tasks[1], { ...tasks[2], dependsOn: ["absent"] },
    ],
  }), /unknown task/);
});

test("dependencies gate review, approval, and filing progression", () => {
  let workflow = fixture();
  assert.equal(workflowSnapshot(workflow).tasks.find((task) => task.id === "review").ready, true);
  assert.throws(() => applyWorkflowAction(workflow, { type: "task.started", taskId: "approval" }), /waiting for review/);
  workflow = complete(workflow, "review");
  workflow = complete(workflow, "approval");
  workflow = complete(workflow, "filing");
  assert.equal(workflowSnapshot(workflow).status, "completed");
  assert.equal(workflow.history.filter((event) => event.type === "task.completed").length, 3);
});

test("workflow and task holds block work until explicitly released", () => {
  let workflow = fixture();
  workflow = applyWorkflowAction(workflow, { type: "workflow.hold", id: "court-order", reason: "Court-ordered pause" });
  assert.throws(() => applyWorkflowAction(workflow, { type: "task.started", taskId: "review" }), /workflow hold/);
  workflow = applyWorkflowAction(workflow, { type: "workflow.release", id: "court-order" });
  workflow = applyWorkflowAction(workflow, { type: "task.hold", taskId: "review", id: "conflict", reason: "Conflict check" });
  assert.throws(() => applyWorkflowAction(workflow, { type: "task.started", taskId: "review" }), /task hold/);
  workflow = applyWorkflowAction(workflow, { type: "task.release", taskId: "review", id: "conflict" });
  workflow = complete(workflow, "review");
  assert.equal(workflow.tasks[0].status, "completed");
});

test("HTTP API creates workflows, reports blockers, and applies actions", async (t) => {
  let records = [];
  const app = createApp({
    store: { load: async () => structuredClone(records), save: async (value) => { records = structuredClone(value); } },
    clock: () => "2026-01-01T00:00:00.000Z",
  });
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.address().port}`;
  const created = await fetch(`${base}/workflows`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "api-flow", matterId: "matter-1", title: "Answer filing", tasks }),
  });
  assert.equal(created.status, 201);
  const snapshot = await created.json();
  assert.deepEqual(snapshot.tasks.find((task) => task.id === "filing").blockers, ["waiting for approval task approval"]);
  const action = await fetch(`${base}/workflows/api-flow/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "task.started", taskId: "review" }),
  });
  assert.equal(action.status, 200);
  assert.equal((await action.json()).tasks[0].status, "in_progress");
});
