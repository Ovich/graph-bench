import { intakeWith, appStore } from "./graphs.mjs";
const store = await appStore();
const graph = intakeWith(store);
const out: { notes: string[] } = await graph.invoke({ userId: "u1" }, { metadata: { label: "spike-tsx" } }) as any;
console.log("notes:", JSON.stringify(out.notes));
