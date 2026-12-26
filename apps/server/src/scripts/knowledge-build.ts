import { setup } from "./cli";

// Build
const started = Date.now();
const { registry } = await setup();
console.log(`done: ${registry.size} businesses in ${Date.now() - started} ms`);
