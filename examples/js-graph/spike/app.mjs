import { intakeWith, appStore } from "./graphs.mjs";
const store = await appStore();
const graph = intakeWith(store);
const mode = process.argv[2] ?? "app";
const out = await graph.invoke({ userId: "u1" }, mode === "replay" ? { metadata: { gbench_replay: "r-1" } } : { metadata: { label: "spike" } });
console.log("notes:", JSON.stringify(out.notes));
const after = await store.search(["profile_writes", "u1"]);
console.log("app store profile_writes/u1 after:", after.map((i) => i.key).join(","));
