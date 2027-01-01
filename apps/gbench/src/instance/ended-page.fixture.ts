// An instance served for the test beside it, its page's thread ended or kept busy on a line of its input: `end`, `block <ms>`.
import { serveInstance } from ".";
import { actingPageThreads } from "./page-thread-acts.fixture";

const pageThreads = actingPageThreads();
const folder = process.argv[2] as string;
await serveInstance(folder, folder);
for await (const line of console) {
	const [act, ms] = line.split(" ");
	if (act === "end") pageThreads.end();
	else await pageThreads.act({ block: Number(ms) });
	console.log("told");
}
