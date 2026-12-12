// One call opened inline (calls#D21, prototype v17 `callDetail`): its header with the model and a parameters button,
// its facts, then the context collapsed beside the response.
import {
	type Block,
	type CachedPrefixEnd,
	type CallDetail,
	type CallLab,
	type CallTools,
	type CapturedCallFacts,
	type ContextCopy,
	isLiveRow,
	type LabChangeKind,
	matchWordsOf,
	TOOLS_FROM_TOOL_USE,
} from "@graph-bench/contracts";
import { Fragment, useState } from "react";
import { dollarsOf, MISSING, tokensOf } from "../lib/amount-words";
import { JsonViewer } from "../lib/json-viewer";
import { jsonInText, readJson } from "../lib/read-json";
import { foldedText, foldsText, sameAsOf } from "./block-reading";
import { CaptureTag } from "./capture-tag";
import {
	CapturedHeaders,
	exchangeRowsOf,
	RequestNotCaptured,
	requestParametersOf,
	ToolDefinitions,
} from "./captured-request";
import "./call-view.css";
import { localTimeOf } from "../lib/local-time";

const clockOf = (iso: string) => localTimeOf(iso);
const msOf = (ms: number | undefined) =>
	ms === undefined ? "—" : `${ms.toLocaleString()} ms`;
const countOf = (value: number | undefined) =>
	value === undefined ? "—" : value.toLocaleString();
const blocksCountOf = (blocks: Block[]) =>
	`${blocks.length} block${blocks.length === 1 ? "" : "s"}`;

/** The call's model; a state call whose state kept none says so, as its row does (US4, U21, V4-4). */
const modelOf = (call: CallDetail) =>
	call.parameters.model ??
	call.row.model ??
	(call.row.source === "state" ? "not in state" : "—");

export function CallView(props: {
	call: CallDetail;
	/** Opens a lab of this call on the Experiments screen (call-labs#D27). */
	onOpenLab?: (name: string) => void;
}) {
	const { call } = props;
	const { row } = call;
	const fromState = row.source === "state";
	const [parametersOpen, setParametersOpen] = useState(false);
	return (
		<div className="callv" data-component="call-view" data-testid="call-view">
			<div className="callh">
				<div className="callt" data-component="call-model">
					<b>{row.path.join(" › ") || row.node}</b>
					<code className="callmodel">{modelOf(call)}</code>
					<button
						type="button"
						className="pbtn"
						aria-expanded={parametersOpen}
						title="all the call's parameters"
						data-testid="call-parameters-button"
						onClick={() => setParametersOpen((open) => !open)}
					>
						parameters <span aria-hidden="true">▾</span>
					</button>
					{row.address && <span className="mu mono">{row.address}</span>}
					<CaptureTag capture={call.capture} />
					{(call.labs ?? []).map((lab) => (
						<CallLabLink key={lab.name} lab={lab} onOpen={props.onOpenLab} />
					))}
				</div>
				{parametersOpen && <CallParameters call={call} />}
				<div className="callf">
					<Fact name="sent" value={row.sentAt ? clockOf(row.sentAt) : "—"} />
					<Fact name="took" value={fromState ? "—" : msOf(row.tookMs)} />
					<Fact name="first token" value={msOf(row.firstTokenMs)} />
					<Fact name="in" value={countOf(row.inputTokens)} />
					<Fact name="cache read" value={tokensOf(row.read)} />
					<Fact name="cache written" value={writtenWordsOf(call)} />
					<Fact name="out" value={countOf(row.outputTokens)} />
					<Fact name="cost" value={costWordsOf(call)} />
					<Fact name="stop" value={call.stopReason ?? "—"} />
					{call.captured && <CapturedFacts captured={call.captured} />}
					{row.error && <Fact name="failed" value={row.error} />}
					{call.cause && <Fact name="cause" value={call.cause} />}
					{call.outputFrom === "provider" && (
						<span className="f" data-testid="output-from-provider">
							output from the provider's usage
						</span>
					)}
				</div>
			</div>
			<div className="callb">
				<section
					className="callreq"
					aria-label="request"
					data-component="call-request"
				>
					{fromState ? (
						<p className="f" data-testid="request-missing">
							the request is not in the run's state; a run the bench starts
							carries it
						</p>
					) : (
						<>
							{call.capture !== "exact" && <RequestNotCaptured />}
							<details
								className="xc ctx"
								data-component="call-context"
								data-testid="call-context"
							>
								<summary className="xch">
									<span className="xcl">Context</span>
									<span className="xcn">
										{blocksCountOf(call.context)} · in{" "}
										{countOf(row.inputTokens)}
									</span>
								</summary>
								<ToolsLine
									tools={call.tools}
									captured={call.captured !== undefined}
								/>
								<ContextBlocks
									blocks={call.context}
									prefixEnd={call.cachedPrefixEnd}
									copyFrom={row.address}
									labsOfCall={(call.labs ?? []).map((lab) => lab.name)}
								/>
							</details>
						</>
					)}
				</section>
				<section
					className="callans"
					aria-label="response"
					data-component="call-reply"
				>
					{call.response.length > 0 ? (
						<div className="xc">
							<ContextBlocks blocks={call.response} />
							<ReplyFooter call={call} />
						</div>
					) : (
						<NoResponse call={call} />
					)}
				</section>
			</div>
		</div>
	);
}

/**
 * Cache written with its split (cost-cache#D21, large-state US10): `N (5m)`, the 1h part only when not 0, or "split
 * not reported".
 */
export function writtenWordsOf(
	call: Pick<CallDetail, "row" | "split">,
): string {
	const written = call.row.written;
	if (written === null || written === undefined) return MISSING;
	if (written === 0 || !call.split) return tokensOf(written);
	if (call.split === "not reported")
		return `${tokensOf(written)} · split not reported`;
	const { fiveMin, oneHour } = call.split;
	if (oneHour === 0) return `${tokensOf(written)} (5m)`;
	if (fiveMin === 0) return `${tokensOf(written)} (1h)`;
	return `${tokensOf(written)} (5m ${tokensOf(fiveMin)} · 1h ${tokensOf(oneHour)})`;
}

/** The tools the call could use (large-state#D7): the request's definitions, or the names `tool_use` asked for, said so. */
function ToolsLine(props: { tools: CallTools; captured: boolean }) {
	const { tools } = props;
	// a captured request is the whole request: no tool in it is none, never "definitions not captured" (US3)
	const noneInRequest =
		props.captured &&
		(tools.from === "request"
			? tools.definitions.length === 0
			: tools.names.length === 0);
	return (
		<>
			<p className="f toolsl" data-testid="call-tools">
				{noneInRequest
					? "tools: none in the request"
					: tools.from === "request"
						? `tools: ${tools.definitions.length} defined in the request`
						: `${TOOLS_FROM_TOOL_USE}: ${tools.names.length ? tools.names.join(", ") : "none"}`}
			</p>
			{tools.from === "request" && (
				<ToolDefinitions definitions={tools.definitions} />
			)}
		</>
	);
}

/** A call with no response blocks: still answering, or failed (its status and the error the API gave), or none. */
function NoResponse(props: { call: CallDetail }) {
	const { call } = props;
	if (isLiveRow(call.row)) return <p className="f">answering…</p>;
	const error = call.captured?.error ?? call.row.error;
	if (call.row.state !== "failed" && !error)
		return <p className="f">no response</p>;
	const status = call.captured?.status;
	return (
		<p className="f callerr" data-testid="call-error">
			failed{status === undefined ? "" : ` · status ${status}`}
			{error ? ` · ${error}` : ""}
		</p>
	);
}

/** The reply ends as the API's does: its stop_reason and usage, the cache write with its 5m and 1h split (US7, US3). */
function ReplyFooter(props: { call: CallDetail }) {
	const { call } = props;
	const { row } = call;
	const split = call.split;
	const withSplit = typeof split === "object" && split !== null;
	return (
		<p
			className="f replyf"
			data-component="reply-footer"
			data-testid="reply-footer"
		>
			stop <code>{call.stopReason ?? "—"}</code> · usage{" "}
			<FooterFact name="input" value={row.inputTokens} /> ·{" "}
			<FooterFact name="output" value={row.outputTokens} /> ·{" "}
			<FooterFact name="cache read" value={row.read ?? undefined} /> ·{" "}
			<FooterFact name="cache written" value={row.written ?? undefined} />
			{withSplit && (
				<>
					{" "}
					(5m {split.fiveMin.toLocaleString()} · 1h{" "}
					{split.oneHour.toLocaleString()})
				</>
			)}
		</p>
	);
}

function FooterFact(props: { name: string; value: number | undefined }) {
	return (
		<>
			{props.name} <code>{countOf(props.value)}</code>
		</>
	);
}

/** The cost, or its why when it has none (cost-cache §6). */
const costWordsOf = (call: CallDetail): string =>
	call.row.cost === null || call.row.cost === undefined
		? (call.costWhy ?? MISSING)
		: dollarsOf(call.row.cost);

/** What the hook saw of the answer, in the header's facts: its status, and how many times the SDK sent the request again. */
function CapturedFacts(props: { captured: CapturedCallFacts }) {
	const { captured } = props;
	const retries = captured.attempts.length - 1;
	return (
		<>
			<Fact name="status" value={captured.status?.toString() ?? "—"} />
			{retries > 0 && <Fact name="retries" value={retries.toString()} />}
			{captured.error && <Fact name="hook saw" value={captured.error} />}
		</>
	);
}

function Fact(props: { name: string; value: string }) {
	return (
		<span>
			{props.name}
			<b>{props.value}</b>
		</span>
	);
}

/** The parameters the stream carries and what it does not (calls#D14), shown when the header's button opens them. */
function CallParameters(props: { call: CallDetail }) {
	const { parameters } = props.call;
	const shown: [string, string][] = [
		["model", modelOf(props.call)],
		["provider", parameters.provider ?? "—"],
		["max_tokens", parameters.maxTokens?.toString() ?? "—"],
		["temperature", parameters.temperature?.toString() ?? "—"],
		...(props.call.captured ? requestParametersOf(parameters) : []),
		...(props.call.captured ? exchangeRowsOf(props.call.captured) : []),
	];
	return (
		<div
			className="ppanel"
			data-component="call-parameters"
			data-testid="call-parameters"
		>
			<dl>
				{shown.map(([name, value]) => (
					<div key={name}>
						<dt>{name}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{props.call.captured && (
				<CapturedHeaders captured={props.call.captured} />
			)}
			{parameters.notInStream.length > 0 && (
				<p className="f">
					not in the stream: {parameters.notInStream.join(", ")}
				</p>
			)}
		</div>
	);
}

/** "call lab ↗ <name>", marked when its match differs (call-labs#D27). */
function CallLabLink(props: { lab: CallLab; onOpen?: (name: string) => void }) {
	const differs = props.lab.match?.verdict === "differs";
	return (
		<button
			type="button"
			className={differs ? "lablink differs" : "lablink"}
			title={props.lab.match ? matchWordsOf(props.lab.match) : "not sent yet"}
			data-testid="call-lab-link"
			data-differs={differs}
			onClick={() => props.onOpen?.(props.lab.name)}
		>
			call lab ↗ {props.lab.name}
			{differs && <span className="labdiff">differs</span>}
		</button>
	);
}

/** A block, with its change against a parent when a lab's round draws it (call-labs#D26). */
export type ContextBlock = Block & {
	change?: LabChangeKind;
	parentText?: string;
	/** A lab's own file drawn as a block (`tools.json`): named by it, never by a role. */
	file?: string;
};

/** What Copy ↑ said: copied, with its why when the context is not sendable, or why it could not copy (call-labs#D6, D35 (6)). */
const copyWordsOf = (copy: ContextCopy, labsOfCall: string[]): string => {
	const added = copy.added.length ? ` · added: ${copy.added.join(", ")}` : "";
	const labs = labsOfCall.length
		? ` · this call's ${labsOfCall.length === 1 ? "lab" : "labs"}: ${labsOfCall.join(", ")}`
		: "";
	return copy.sendable
		? `copied${added}`
		: `copied · context, not sendable: ${copy.why}${labs}${added}`;
};

/** `<graph>/<run>/<0001>` and a block's address: the copy route (call-labs#D23). */
const copyPathOf = (callAddress: string, block: string): string => {
	const [graphId = "", run = "", call = ""] = callAddress.split("/");
	return `/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(run)}/calls/${call}/copy?block=${encodeURIComponent(block)}`;
};

/**
 * The context component (G3-D21): one card per block; Copy ↑ on each when `copyFrom` names the call (D27);
 * a lab's change marks and the text diff against its parent when the blocks carry them (D26).
 */
export function ContextBlocks(props: {
	blocks: ContextBlock[];
	/** The call's address; absent, no Copy ↑. */
	copyFrom?: string;
	/** The call's labs: a copy that is not sendable points at them, where its tools can be filled (experience-fixes#D16, v2-X16). */
	labsOfCall?: string[];
	/** A changed block shows its diff against the parent. */
	diff?: (block: ContextBlock) => React.ReactNode;
	/** Blocks an ask added to the context (call-labs#D21): each tagged `added`. */
	added?: boolean;
	/** Long texts read whole, never folded: a lab round's context. */
	whole?: boolean;
	/** Where the cached prefix ends (large-state#D8), marked after its block. */
	prefixEnd?: CachedPrefixEnd;
}) {
	const sameAs = sameAsOf(props.blocks);
	return props.blocks.map((block) => (
		<Fragment key={block.address}>
			<details
				className={block.change || props.added ? "xb changed" : "xb"}
				open
				data-component="call-block"
				data-testid="call-block"
				data-change={block.change}
			>
				<summary className="xbh">
					<b>{block.file ? block.file.replace(/\.json$/, "") : block.role}</b>
					<span className="mono">{block.address}</span>
					<span>{block.type}</span>
					<span>{block.chars.toLocaleString()} ch</span>
					{block.cacheControl && <span className="bp">▲ cache_control</span>}
					{(block.change || props.added) && (
						<span className="chg" data-testid="block-change">
							{props.added ? "added" : block.change}
						</span>
					)}
					{props.copyFrom && (
						<CopyUpTo
							callAddress={props.copyFrom}
							block={block.address}
							labsOfCall={props.labsOfCall ?? []}
						/>
					)}
				</summary>
				{block.change &&
				(block.parentText !== undefined || block.change === "fill") &&
				props.diff ? (
					props.diff(block)
				) : (
					<BlockBody
						address={block.address}
						text={block.text}
						whole={props.whole}
						sameAs={sameAs.get(block.address)}
					/>
				)}
			</details>
			{props.prefixEnd?.address === block.address && (
				<p className="prefixend" data-testid="cached-prefix-end">
					◆ cached prefix ends here
					{props.prefixEnd.inferred ? " (inferred from token counts)" : ""}
				</p>
			)}
		</Fragment>
	));
}

/**
 * A block's text as it reads (US9): "same as <path>" for a repeat until shown, JSON in the page's viewer, a long text
 * folded with "show all" unless `whole`.
 */
function BlockBody(props: {
	address: string;
	text: string;
	whole?: boolean;
	sameAs?: string;
}) {
	const [shown, setShown] = useState(false);
	if (props.sameAs && !shown)
		return (
			<p className="f same" data-testid="block-same-as">
				same as <code>{props.sameAs}</code>{" "}
				<button
					type="button"
					className="showall"
					onClick={() => setShown(true)}
				>
					show
				</button>
			</p>
		);
	const json = jsonInText(props.text);
	if (json)
		return (
			<div className="blockjson">
				{json.prefix && <pre>{json.prefix}</pre>}
				<JsonViewer value={json.value} path={props.address} />
			</div>
		);
	const folds = !props.whole && foldsText(props.text) && !shown;
	return (
		<>
			<pre>{folds ? foldedText(props.text) : props.text}</pre>
			{folds && (
				<button
					type="button"
					className="showall"
					data-testid="block-show-all"
					onClick={() => setShown(true)}
				>
					show all · {props.text.length.toLocaleString()} ch
				</button>
			)}
		</>
	);
}

/** Copy ↑: the context up to this block as `{headers, body}`, copied even when not sendable, with its why (D35 (6)). */
function CopyUpTo(props: {
	callAddress: string;
	block: string;
	labsOfCall: string[];
}) {
	const [said, setSaid] = useState<string>();
	const copy = async (event: React.MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		const reading = await readJson<ContextCopy>(
			copyPathOf(props.callAddress, props.block),
		);
		if ("problem" in reading) {
			setSaid(`could not copy: ${reading.problem}`);
			return;
		}
		const copied = reading.value;
		const text = JSON.stringify(
			{ headers: copied.headers, body: copied.body },
			null,
			2,
		);
		try {
			await navigator.clipboard.writeText(text);
			setSaid(copyWordsOf(copied, props.labsOfCall));
		} catch {
			setSaid(
				`the browser refused the clipboard · ${copyWordsOf(copied, props.labsOfCall)}`,
			);
		}
	};
	return (
		<>
			<button
				type="button"
				className="copyup"
				title="copy the context up to this block, as {headers, body}"
				data-testid="copy-up-to"
				onClick={copy}
			>
				Copy ↑
			</button>
			{said && (
				<span className="copysaid" data-testid="copy-said">
					{said}
				</span>
			)}
		</>
	);
}
