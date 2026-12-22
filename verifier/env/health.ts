// bun verifier/env/health.ts --env <env.json>: whether the prepared environment serves what it says: every process it
// started alive, every port answering, each project's bench up, each fixture in the records. Prints `ok`, else each
// thing missing; exit 0 or 1. Reads only: it starts nothing but the bench a `gbench` line starts.
import { readEnv } from "./env-json";
import {
	answers,
	flagOf,
	gbenchIn,
	isAlive,
	preparedOf,
	projectOfFixture,
} from "./prepared";

const file = flagOf(process.argv, "env");
if (!file) {
	console.error("health: --env <env.json>");
	process.exit(2);
}
const env = readEnv(file);
const prepared = preparedOf(env);
const missing: string[] = [];
const checked: string[] = [];

for (const [role, pid] of Object.entries(prepared.processes))
	if (!isAlive(pid)) missing.push(`process ${role} (pid ${pid}) is gone`);
const urls = {
	page: `http://127.0.0.1:${env.ports.page}/`,
	py: `http://127.0.0.1:${env.ports.py}/ok`,
	js: `http://127.0.0.1:${env.ports.js}/ok`,
	stub: `http://127.0.0.1:${env.ports.stub}/`,
};
for (const [name, url] of Object.entries(urls))
	if (await answers(url)) checked.push(`${name} ${url}`);
	else missing.push(`${name}: nothing answers on ${url}`);
for (const project of ["py", "js"] as const) {
	const doctor = gbenchIn(prepared, project, ["doctor"]);
	if (doctor.code === 0) checked.push(`doctor in ${project}`);
	else
		missing.push(
			`doctor in ${project} exits ${doctor.code}: ${doctor.out.trim().split("\n")[0]}`,
		);
}
const all = {
	...env.fixtures.runs,
	...env.fixtures.experiments,
	...env.fixtures.labs,
};
for (const [name, address] of Object.entries(all)) {
	// a refused seed is a file given, never a record
	if (name === "store-seed-refused") continue;
	const shown = gbenchIn(prepared, projectOfFixture(address), [
		"show",
		address,
	]);
	if (shown.code === 0) checked.push(`fixture ${name} ${address}`);
	else
		missing.push(
			`fixture ${name} (${address}): show exits ${shown.code}: ${shown.out.trim().split("\n")[0]}`,
		);
}
const wanted = [
	"agent",
	"store-record",
	"store-seeded-thread",
	"app-intake",
	"exp-finished",
	"exp-judging",
	"exp-call",
];
for (const name of wanted)
	if (!(name in all)) missing.push(`fixture ${name}: not in env.json`);

for (const line of checked) console.log(`ok   ${line}`);
for (const line of missing) console.log(`MISS ${line}`);
console.log(missing.length ? `${missing.length} missing` : "ok");
process.exit(missing.length ? 1 : 0);
