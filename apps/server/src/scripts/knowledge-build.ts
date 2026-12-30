import { setup } from "./cli";

const started = Date.now();
const { registry } = await setup();
console.log(`done: ${registry.size} businesses in ${Date.now() - started} ms`);
