// Where a project's judging panel is reached: a named pipe or a unix socket, held by the process that keeps the panel up
// and let go however that one ends. One JSON line asked, one answered, whenever the answer is there.
import { rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type PanelAsk =
	/** A line at work has files for judges: its experiment's number, and not a word more. */
	| { ask: "judge"; n: number }
	/** Started again by its line: what it had stopped on is tried once more. One of another version ends instead. */
	| { ask: "again"; version: string }
	/** The panel's agent: the next request to give an orchestrator. */
	| { ask: "next" }
	/** What `gbench judge` just told an orchestrator: files, given or still with its judges, a wait for more (exit 3), or its end. */
	| { ask: "gave"; n: number; files: number; exit: number; text: string }
	/** The panel's agent: that request's orchestrator came back; what stopped it, when something did. */
	| { ask: "done"; id: number; why?: string }
	/** The bench was stopped: the panel ends with it. */
	| { ask: "end" };

export type PanelSays = {
	/** `judge`: nobody was at work on it, so no file of it is with a judge, whatever the records say. */
	isNew?: boolean;
	/** `again`: what it had stopped on. */
	why?: string;
	/** `next`: a request's number, and the experiment it is about; none when none came yet. */
	id?: number;
	n?: number;
	/** `again`: it ends, being of another version; `next`: no request is left; `gave`: a line that gave nothing for so long is waited for no more. */
	isOver?: boolean;
};

export const panelPlaceOf = (project: { recordsFolder: string }): string => {
	const name = `gbench-panel-${Bun.hash(project.recordsFolder).toString(36)}`;
	return process.platform === "win32"
		? `\\\\.\\pipe\\${name}`
		: join(tmpdir(), `${name}.sock`);
};

/** Asks and waits for the answer; undefined when no panel is there, or it ended without one. */
export const askPanel = (
	place: string,
	asked: PanelAsk,
): Promise<PanelSays | undefined> =>
	new Promise((settle) => {
		let said = "";
		const line = connect(place, () => line.write(`${JSON.stringify(asked)}\n`));
		line.setEncoding("utf8");
		line.on("data", (text) => {
			said += text;
		});
		line.on("error", () => settle(undefined));
		line.on("close", () => settle(said ? JSON.parse(said) : undefined));
	});

export const isPanelUp = (place: string): Promise<boolean> =>
	new Promise((settle) => {
		const line = connect(place, () => {
			line.destroy();
			settle(true);
		});
		line.on("error", () => settle(false));
	});

/** Listens there, each ask answered by `answer`; undefined when another panel holds the place. */
export async function holdPanelPlace(
	place: string,
	answer: (asked: PanelAsk) => Promise<PanelSays>,
): Promise<Server | undefined> {
	const listen = () =>
		new Promise<Server | undefined>((settle) => {
			const server = createServer((line) => {
				let heard = "";
				line.setEncoding("utf8");
				// one that asked and left
				line.on("error", () => {});
				line.on("data", (text) => {
					heard += text;
					if (!heard.endsWith("\n")) return;
					const asked = JSON.parse(heard) as PanelAsk;
					heard = "";
					void answer(asked).then((said) => line.end(JSON.stringify(said)));
				});
			});
			server.on("error", () => settle(undefined));
			// loopback-guard: a panel's place, a named pipe or a unix socket: no interface at all
			server.listen(place, () => settle(server));
		});
	const held = await listen();
	if (held || process.platform === "win32" || (await isPanelUp(place)))
		return held;
	// a socket's file outlives the process that made it
	rmSync(place, { force: true });
	return listen();
}
