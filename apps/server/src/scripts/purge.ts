import { purgeAll } from "../boot";
import { setup } from "./cli";

// Purge
const { registry, store } = await setup({ quiet: true });
await purgeAll(registry, store, new Date(), (m) => console.log(m));
console.log("purge finished");
