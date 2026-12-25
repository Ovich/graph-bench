// Where the runs come from, in one quiet line at the menu's foot: the app, the servers, how many are stopped; each
// one's words on hover. The project's only source says its own whole (runs-cases-waves#D21).
import {
	type AgentServerState,
	type CliStatus,
	type GraphServingState,
	type InstanceState,
	isAppServer,
	OLDER_HOOK_WORDS,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { useKeyboardTip } from "../lib/explained";
import { isAppUp, isRunning } from "../lib/server-running";
import {
	attachSourceWordsOf,
	captureStatusWordsOf,
} from "./server-status-words";

/** A server's or a graph's state in a word. */
export const SERVING_WORD: Record<GraphServingState, string> = {
	up: "up",
	reloading: "no answer",
	"cant-reach": "stopped",
	unhealthy: "unhealthy",
	"not-agent-server": "not an Agent Server",
	"needs-credentials": "credentials",
	gone: "gone",
	"not-attached": "not attached",
};

const STANDINGS = ["up", "stopped", "to restart", "to look at"] as const;
type Standing = (typeof STANDINGS)[number];

const NO_APP_RUNNING = "the app is not running";

interface Source {
	standing: Standing;
	/** Alone at the foot. */
	whole: string;
	facts: string;
}

/** All that is known of a source, in one line. */
export const factsOf = (server: AgentServerState, status?: CliStatus) =>
	sourceOf(server, status).facts;

function sourceOf(server: AgentServerState, status?: CliStatus): Source {
	if (isAppServer(server)) {
		const isUp = isRunning(server);
		const { name } = server.checkout ?? {};
		return {
			standing: isUp ? "up" : "stopped",
			whole: isUp ? "the app" : NO_APP_RUNNING,
			facts: `the app${name ? ` in ${name}` : ""}: ${isUp ? "running" : "not running"}`,
		};
	}
	const name = server.url.replace(/^https?:\/\//, "");
	const said = status?.servers[server.url];
	const word = SERVING_WORD[server.state ?? (server.up ? "up" : "cant-reach")];
	const capture = said?.capture ?? captureStatusWordsOf(server);
	const isOlder = capture?.includes(OLDER_HOOK_WORDS) ?? false;
	const facts = [
		`${name}: ${word}`,
		server.language,
		capture,
		said?.notServed,
		said?.lastSeen,
		attachSourceWordsOf(server),
	]
		.filter(Boolean)
		.join(" · ");
	if (word !== "up")
		return {
			standing: ["stopped", "no answer"].includes(word)
				? "stopped"
				: "to look at",
			whole: said?.state ?? `${name} · ${word}`,
			facts,
		};
	const isRecorded = !isOlder && capture?.startsWith("capture active");
	return {
		standing: isOlder ? "to restart" : "up",
		whole: capture && !isRecorded ? `${name} · ${capture}` : name,
		facts,
	};
}

export function SourcesLine(props: { state: InstanceState }) {
	const { servers, status, langgraphConfig } = props.state;
	const sources = servers.map((server) => sourceOf(server, status));
	const [only] = sources;
	const hasNoRun =
		props.state.runs?.length === 0 &&
		isAppUp(servers.filter(({ graphs }) => !graphs.length));
	const words =
		only === undefined
			? (status?.appProject ??
				(langgraphConfig === null ? "the app" : "no server attached"))
			: sources.length === 1
				? only.whole
				: severalWordsOf(servers, sources);
	const facts = sources.map((each) => each.facts).join("\n") || words;
	const { reached, tip } = useKeyboardTip(facts);
	return (
		<span
			className="srvsum"
			data-testid="sources"
			title={facts}
			{...reached}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a line whose detail the keyboard reaches
			tabIndex={0}
		>
			<i className={lightOf(sources.map(({ standing }) => standing))} />
			<span>
				{words}
				{hasNoRun && " · no run yet"}
			</span>
			{tip}
		</span>
	);
}

/** The app where it runs, by its checkout's name where several have one: `the app in main and fix-refunds`. */
function appWordsOf(apps: AgentServerState[]): string {
	const running = apps.filter(isRunning);
	if (!running.length) return NO_APP_RUNNING;
	const names = running.flatMap(({ checkout }) => checkout?.name ?? []);
	return apps.length > 1 && names.length
		? `the app in ${names.join(" and ")}`
		: "the app";
}

/** `the app · 1 server stopped`, `2 servers up`: an app is no server. */
function severalWordsOf(
	servers: AgentServerState[],
	sources: Source[],
): string {
	const apps = servers.filter(isAppServer);
	return [
		...(apps.length ? [appWordsOf(apps)] : []),
		...STANDINGS.flatMap((standing) => {
			const count = sources.filter(
				(each, at) =>
					each.standing === standing && !apps.includes(servers[at] as never),
			).length;
			return count ? [`${countOf(count, "server")} ${standing}`] : [];
		}),
	].join(" · ");
}

/** Amber only when something has to be done; nothing up, grey. */
const lightOf = (standings: Standing[]): string =>
	standings.some((each) => each.startsWith("to "))
		? "dot some-down"
		: standings.includes("up")
			? "dot"
			: "dot off";
