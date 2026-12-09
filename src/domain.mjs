export const taskTypes = Object.freeze(["review", "approval", "filing"]);
export const actionTypes = Object.freeze([
  "task.started",
  "task.completed",
  "workflow.hold",
  "workflow.release",
  "task.hold",
  "task.release",
]);

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required`);
  return value.trim();
}

function validateDependencyGraph(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new Error("task dependencies must not contain cycles");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id).dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const task of tasks) visit(task.id);
  return byId;
}

export function createWorkflow(input, now = new Date().toISOString()) {
  const id = requiredText(input.id, "id");
  const tasksInput = input.tasks;
  if (!Array.isArray(tasksInput) || tasksInput.length < 3) throw new Error("workflow requires review, approval, and filing tasks");
  const tasks = tasksInput.map((task, index) => {
    const type = task?.type;
    if (!taskTypes.includes(type)) throw new Error(`tasks[${index}].type must be review, approval, or filing`);
    const dependsOn = task.dependsOn ?? [];
    if (!Array.isArray(dependsOn) || dependsOn.some((dependency) => typeof dependency !== "string")) {
      throw new Error(`tasks[${index}].dependsOn must be an array of task ids`);
    }
    return {
      id: requiredText(task.id, `tasks[${index}].id`),
      title: requiredText(task.title, `tasks[${index}].title`),
      type,
      dependsOn: [...new Set(dependsOn)],
      status: "pending",
      holds: [],
    };
  });
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) throw new Error("task ids must be unique");
  const taskIds = new Set(tasks.map((task) => task.id));
  for (const task of tasks) {
    for (const dependency of task.dependsOn) {
      if (!taskIds.has(dependency)) throw new Error(`task ${task.id} depends on unknown task ${dependency}`);
    }
  }
  const byId = validateDependencyGraph(tasks);
  for (const task of tasks) {
    if (task.type === "approval" && !task.dependsOn.some((id) => byId.get(id).type === "review")) {
      throw new Error(`approval task ${task.id} must depend on a review task`);
    }
    if (task.type === "filing" && !task.dependsOn.some((id) => byId.get(id).type === "approval")) {
      throw new Error(`filing task ${task.id} must depend on an approval task`);
    }
  }
  if (!tasks.some((task) => task.type === "review") ||
      !tasks.some((task) => task.type === "approval") ||
      !tasks.some((task) => task.type === "filing")) {
    throw new Error("workflow requires review, approval, and filing tasks");
  }
  const at = new Date(now).toISOString();
  return {
    id,
    matterId: requiredText(input.matterId, "matterId"),
    title: requiredText(input.title, "title"),
    tasks,
    holds: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
    history: [{ type: "workflow.created", at, details: { taskIds: tasks.map((task) => task.id) } }],
  };
}

function getTask(workflow, taskId) {
  const task = workflow.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`task ${taskId} was not found`);
  return task;
}

export function taskBlockers(workflow, task) {
  const blockers = [];
  if (workflow.holds.length) blockers.push(...workflow.holds.map((hold) => `workflow hold: ${hold.reason}`));
  if (task.holds.length) blockers.push(...task.holds.map((hold) => `task hold: ${hold.reason}`));
  for (const dependencyId of task.dependsOn) {
    const dependency = getTask(workflow, dependencyId);
    if (dependency.status !== "completed") blockers.push(`waiting for ${dependency.type} task ${dependency.id}`);
  }
  return blockers;
}

export function workflowSnapshot(workflow) {
  const tasks = workflow.tasks.map((task) => ({
    ...task,
    blockers: taskBlockers(workflow, task),
    ready: task.status === "pending" && taskBlockers(workflow, task).length === 0,
  }));
  return {
    ...workflow,
    status: workflow.holds.length ? "held" : tasks.every((task) => task.status === "completed") ? "completed" : "active",
    tasks,
  };
}

export function applyWorkflowAction(workflow, action, now = new Date().toISOString()) {
  if (!actionTypes.includes(action.type)) throw new Error("action type is invalid");
  const at = new Date(now).toISOString();
  const updated = structuredClone(workflow);
  const details = {};
  const hold = (target, id, reason) => {
    const holdId = requiredText(id, "hold id");
    if (target.holds.some((item) => item.id === holdId)) throw new Error("hold id already exists");
    const entry = { id: holdId, reason: requiredText(reason, "hold reason"), placedAt: at };
    target.holds.push(entry);
    details.hold = entry;
  };
  const release = (target, id) => {
    const holdId = requiredText(id, "hold id");
    const index = target.holds.findIndex((item) => item.id === holdId);
    if (index < 0) throw new Error("hold was not found");
    const [entry] = target.holds.splice(index, 1);
    details.hold = { ...entry, releasedAt: at };
  };

  if (action.type === "workflow.hold") {
    hold(updated, action.id, action.reason);
  } else if (action.type === "workflow.release") {
    release(updated, action.id);
  } else {
    const task = getTask(updated, requiredText(action.taskId, "taskId"));
    if (action.type === "task.hold") {
      hold(task, action.id, action.reason);
      details.taskId = task.id;
    } else if (action.type === "task.release") {
      release(task, action.id);
      details.taskId = task.id;
    } else {
      const blockers = taskBlockers(updated, task);
      if (blockers.length) throw new Error(`task is blocked: ${blockers.join("; ")}`);
      if (action.type === "task.started") {
        if (task.status !== "pending") throw new Error("only pending tasks can be started");
        task.status = "in_progress";
      } else {
        if (task.status !== "in_progress") throw new Error("only in-progress tasks can be completed");
        task.status = "completed";
      }
      details.taskId = task.id;
    }
  }
  updated.version += 1;
  updated.updatedAt = at;
  updated.history.push({ type: action.type, at, details });
  return updated;
}
