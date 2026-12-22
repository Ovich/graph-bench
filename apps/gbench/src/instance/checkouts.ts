// The checkouts using the bench: one instance serves every checkout of a repository, each with its own attached server,
// record switch and watch over the same records. Says who still uses it when one leaves, and who a stop would cut.
import { existsSync } from "node:fs";
import type { RecordingSwitch, VerbName } from "@graph-bench/contracts";
import { Recording } from "../recording";
import { Records } from "../records";
import { Runs } from "../runs";
import type { InstanceContext } from "./verb-routes";

/** What runs for one checkout while it uses the bench. */
interface CheckoutWatch {
	stop(): void;
	/** Settles once its start attach and first checks are done, or at its bound (experience-fixes#D16). */
	startAttached: Promise<void>;
}

/** A checkout that still uses the bench, and what for. */
export interface CheckoutUse {
	folder: string;
	why: string;
}

interface KnownCheckout {
	context: InstanceContext;
	isInUse: boolean;
	/** Running while the checkout uses the bench. */
	watch?: CheckoutWatch;
	wasWatched: boolean;
	/** Its commands not answered yet, and its work that goes on past an answer. */
	inProgress: number;
	/** Those of them a stop would cut: all but a wait, which is asked again. */
	sending: number;
}

/** The records' key of the checkouts in use, so an instance that replaces this one goes on watching for them. */
const IN_USE_KEY = "checkouts_in_use";
const WAITING_VERBS: readonly VerbName[] = ["wait", "judge"];
const RUNS_LOOKED_AT = 50;

export class Checkouts {
	private readonly known = new Map<string, KnownCheckout>();

	constructor(
		/** The page's context: the project's records, its folder the checkout used last. */
		readonly page: InstanceContext,
		private readonly start: (
			context: InstanceContext,
			isFirst: boolean,
		) => CheckoutWatch,
	) {}

	/** At the instance's start: the checkouts an ended one left in use, then the one that starts it. */
	resume(startedFrom: string): void {
		const left = this.page.records.meta.get(IN_USE_KEY);
		const folders = [
			...(left ? (JSON.parse(left) as string[]) : []),
			startedFrom,
		].filter(existsSync);
		// all counted before the first one's watch starts: whether there are several decides what it attaches
		for (const folder of folders) this.made(folder).isInUse = true;
		for (const folder of folders) this.use(folder);
	}

	private use(folder: string): KnownCheckout {
		const checkout = this.made(folder);
		if (!checkout.watch) {
			checkout.isInUse = true;
			checkout.watch = this.start(checkout.context, !checkout.wasWatched);
			checkout.wasWatched = true;
			this.keepInUse();
		}
		this.page.folder = folder;
		const { project } = this.page.records;
		project.folder = folder;
		// the project's own folder may be a worktree that is gone: this checkout still says whose it is
		project.name = checkout.context.records.project.name;
		return checkout;
	}

	private made(folder: string): KnownCheckout {
		const held = this.known.get(folder);
		if (held) return held;
		const checkout: KnownCheckout = {
			context: {
				...this.page,
				folder,
				records: Records.at(this.page.records, folder),
				checkouts: this,
				holdFor: (work) => {
					this.page.holdFor?.(work);
					void this.during(checkout, true, () => work).catch(() => undefined);
				},
			},
			isInUse: false,
			wasWatched: false,
			inProgress: 0,
			sending: 0,
		};
		this.known.set(folder, checkout);
		return checkout;
	}

	private async during<T>(
		checkout: KnownCheckout,
		isSending: boolean,
		work: () => Promise<T>,
	): Promise<T> {
		checkout.inProgress++;
		if (isSending) checkout.sending++;
		try {
			return await work();
		} finally {
			checkout.inProgress--;
			if (isSending) checkout.sending--;
		}
	}

	/** A command's work in its own checkout; one that names no folder there (the index's) is the page's, and no use. */
	answer<T>(
		folder: string,
		verb: VerbName,
		work: (context: InstanceContext) => Promise<T>,
	): Promise<T> {
		if (!folder || !existsSync(folder)) return work(this.page);
		const checkout = this.use(folder);
		return this.during(checkout, !WAITING_VERBS.includes(verb), async () => {
			await checkout.watch?.startAttached;
			return work({ ...checkout.context, notes: [] });
		});
	}

	private inUse(): [string, KnownCheckout][] {
		for (const [folder, checkout] of this.known)
			if (checkout.isInUse && !existsSync(folder)) this.release(checkout);
		return [...this.known].filter(([, checkout]) => checkout.isInUse);
	}

	private release(checkout: KnownCheckout | undefined): void {
		if (!checkout) return;
		checkout.watch?.stop();
		checkout.watch = undefined;
		checkout.isInUse = false;
		this.keepInUse();
	}

	private keepInUse(): void {
		const folders = [...this.known].flatMap(([folder, checkout]) =>
			checkout.isInUse ? [folder] : [],
		);
		this.page.records.meta.set(IN_USE_KEY, JSON.stringify(folders));
	}

	/** The contexts of the checkouts in use, the one used last first; the page's own when there is none. */
	contexts(): InstanceContext[] {
		const contexts = this.inUse().map(([, { context }]) => context);
		const isLast = (each: InstanceContext) => each.folder === this.page.folder;
		return contexts.length
			? contexts.sort((one, other) => +isLast(other) - +isLast(one))
			: [this.page];
	}

	/** Every checkout's servers asked once since the bench started: until then their states are the last instance's. */
	async checked(): Promise<void> {
		await Promise.all(
			this.inUse().map(([, { watch }]) => watch?.startAttached),
		);
	}

	several(): boolean {
		return this.inUse().length > 1;
	}

	uses(folder: string): boolean {
		return this.known.get(folder)?.isInUse ?? false;
	}

	/** The checkouts recording with no command of their own: the hook.json this instance writes keeps their hooks on. */
	unwatched(): InstanceContext[] {
		return Records.everyCheckout(this.page.records).flatMap(
			({ project, recordings }) =>
				recordings.current() &&
				existsSync(project.folder) &&
				!this.known.get(project.folder)?.watch
					? [this.made(project.folder).context]
					: [],
		);
	}

	isUpElsewhere(folder: string, graphId: string): boolean {
		return this.inUse().some(
			([other, { context }]) =>
				other !== folder && context.records.graphs.get(graphId)?.state === "up",
		);
	}

	/** The checkout a server is attached from. */
	ownerOf(url: string): string | undefined {
		return this.contexts().find(({ records }) =>
			records.servers.list().some((server) => server.url === url),
		)?.folder;
	}

	/** `gbench --stop` from `folder`: its use ended; the others that still use the bench, which then stays up. */
	leave(folder: string): CheckoutUse[] {
		const others = this.inUse().flatMap(([other, checkout]) => {
			const why = other === folder ? undefined : usedFor(checkout);
			return why ? [{ folder: other, why }] : [];
		});
		if (others.length) this.release(this.known.get(folder));
		return others;
	}

	/** The checkouts whose work a stop now would cut. */
	sending(): string[] {
		// a run it follows is a line under way too: replaced, its recorded calls would be cut (T16, V1-6)
		return this.inUse().flatMap(([folder, checkout]) =>
			checkout.sending || runUnderWay(checkout.context) ? [folder] : [],
		);
	}

	/** Every use ended: the bench stops because it was asked to, or because nothing used it. */
	leaveAll(): void {
		for (const [, checkout] of this.inUse()) this.release(checkout);
	}

	/** The page's Record button, over every checkout in use; they may differ. */
	recording(): RecordingSwitch {
		const contexts = this.contexts();
		const switches = contexts.map(({ records }) => Recording.switchOf(records));
		const on = switches.filter((each) => each.on);
		return on.length === 0 || on.length === switches.length
			? (switches[0] as RecordingSwitch)
			: {
					on: false,
					partly: {
						on: on.length,
						of: switches.length,
						checkouts: contexts.map(({ records }, at) => ({
							name: Recording.checkoutWordsOf(records),
							on: switches[at]?.on === true,
						})),
					},
				};
	}

	record(isOn: boolean): void {
		for (const context of this.contexts())
			if (isOn) Recording.start(context);
			else Recording.stop(context, Runs.cutRecording);
	}
}

/** The checkout's run the bench follows that has not ended. */
const runUnderWay = ({ records, folder }: InstanceContext) =>
	records.runs
		.list({ checkout: folder, limit: RUNS_LOOKED_AT })
		.find((run) => run.status === "running" || run.status === "pending");

/** What a checkout uses the bench for now; undefined when nothing of its own goes on. */
function usedFor({ context, inProgress }: KnownCheckout): string | undefined {
	const { records } = context;
	if (inProgress) return "a command in progress";
	const running = runUnderWay(context);
	if (running) return `run ${running.graphId}/${running.name} in progress`;
	const server = records.servers.list().find((each) => each.state === "up");
	return server && `server ${server.url}`;
}
