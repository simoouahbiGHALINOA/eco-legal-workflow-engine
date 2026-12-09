import { access, readFile } from "node:fs/promises";

await import("../src/domain.mjs");
await import("../src/server.mjs");
await access(new URL("../docs/index.html", import.meta.url));
await readFile(new URL("../docs/architecture.md", import.meta.url), "utf8");
console.log("Application modules and Pages documentation are ready.");
