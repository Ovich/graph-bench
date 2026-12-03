// The JS tracer's side of the runs-batch probe: one traced parent with a traced child, the child given two
// attachments (a text and a PNG's bytes), sent to the receiver at argv[2]. Uses the langsmith package of
// examples/js-graph (no install of its own).
import { createRequire } from "node:module";

const requireFromExample = createRequire(`${import.meta.dir}/../../examples/js-graph/package.json`);
const { Client } = requireFromExample("langsmith");
const { traceable } = requireFromExample("langsmith/traceable");

const client = new Client({ apiUrl: process.argv[2], apiKey: "probe-placeholder", autoBatchTracing: true });
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

const describeFile = traceable(async (_note, _image, question) => `answered: ${question}`, {
  name: "describe_file", run_type: "tool", client, tracingEnabled: true,
  extractAttachments: (note, image, question) => [{ note: ["text/plain", new TextEncoder().encode(note)], image: ["image/png", image] }, { question }],
});
const parent = traceable(async (question) => describeFile("a short note", PNG_BYTES, question), { name: "probe_parent", client, tracingEnabled: true });

await parent("what is in the file?");
await client.awaitPendingTraceBatches();
console.log("js traced");
