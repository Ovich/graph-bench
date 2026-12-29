// One call opened inline (calls#D21, prototype v17 `callDetail`): its header with the model and a parameters button,
// its facts, then the context collapsed beside the response.

import {
	type Block,
	type CachedPrefixEnd,
	type CacheMarker,
	type CallDetail,
	type CallLab,
	type CallTools,
	type CapturedCallFacts,
	type ContextCopy,
	isLiveRow,
	matchWordsOf,
	TOOLS_FROM_TOOL_USE,
} from "@graph-bench/contracts";
import { Fragment, useState } from "react";
import { dollarsOf, MISSING, tokensOf } from "../lib/amount-words";
import { JsonViewer } from "../lib/json-viewer";
import { piecesOf, readJson } from "../lib/read-json";
import { callOfAddress, runPathOf } from "../lib/run-address";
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

const msOf = (ms: number | undefined) =>
	ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`;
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
	/** What the cache gave is said above, on Cache: not again here. */
	withoutCache?: boolean;
}) {
	const { call } = props;
	const { row } = call;
	// the tools are the line over the context here
	const context = call.context.filter((block) => block.role !== "tool");
	const fromState = row.source === "state";
	const [parametersOpen, setParametersOpen] = useState(false);
	return (
		<div className="callv" data-component="call-view" data-testid="call-view">
			<div className="callh">
				<div className="callt" data-component="call-model">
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
					<CaptureTag capture={call.capture} />
					{(call.labs ?? []).map((lab) => (
						<CallLabLink key={lab.name} lab={lab} onOpen={props.onOpenLab} />
					))}
				</div>
				{parametersOpen && <CallParameters call={call} />}
				<div className="callf">
					<Fact name="took" value={fromState ? "—" : msOf(row.tookMs)} />
					<Fact name="first token" value={msOf(row.firstTokenMs)} />
					<Fact name="cost" value={costWordsOf(call)} />
					<Fact
						name="stop"
						value={call.stopReason ?? "—"}
						warn={row.stopAbnormal}
					/>
					<Fact name="tokens in" value={countOf(row.inputTokens)} />
					{!props.withoutCache && (
						<>
							<Fact name="cache read" value={tokensOf(row.read)} />
							<Fact name="cache written" value={writtenWordsOf(call)} />
						</>
					)}
					<Fact name="tokens out" value={countOf(row.outputTokens)} />
					<Fact
						name="sent"
						value={row.sentAt ? localTimeOf(row.sentAt) : "—"}
					/>
					{call.captured && <CapturedFacts captured={call.captured} />}
					{call.cause && !props.withoutCache && (
						<Fact name="cache" value={call.cause} />
					)}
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
										{blocksCountOf(context)} · in {countOf(row.inputTokens)}
									</span>
								</summary>
								<ToolsLine
									tools={call.tools}
									captured={call.captured !== undefined}
								/>
								<ContextBlocks
									blocks={context}
									folded
									prefixEnd={call.cachedPrefixEnd}
									copyFrom={
										row.address
											? (block) => copyPathOf(row.address as string, block)
											: undefined
									}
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
function writtenWordsOf(call: Pick<CallDetail, "row" | "split">): string {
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

function Fact(props: { name: string; value: string; warn?: boolean }) {
	return (
		<span className={props.warn ? "warn" : undefined}>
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
	const { graphId, run, call } = callOfAddress(callAddress);
	return `${runPathOf(graphId, run)}/calls/${call}/copy?block=${encodeURIComponent(block)}`;
};

/**
 * The context component (G3-D21): one card per block; Copy ↑ on each when `copyFrom` says where it is copied from (D27).
 */
export function ContextBlocks(props: {
	blocks: Block[];
	/** The read that copies the context up to a block; absent, no Copy ↑. */
	copyFrom?: (block: string) => string;
	/** The call's labs: a copy that is not sendable points at them, where its tools can be filled (experience-fixes#D16, v2-X16). */
	labsOfCall?: string[];
	/** Every text whole, never folded nor told by a repeat's path: a lab's context. */
	whole?: boolean;
	/** Where the cached prefix ends (large-state#D8), marked after its block. */
	prefixEnd?: CachedPrefixEnd;
	/** Each block starts folded, opened one by one: a request card. */
	folded?: boolean;
	/** Folded but for the last one: what the model was asked at the end. */
	opensLast?: boolean;
}) {
	const sameAs = props.whole ? undefined : sameAsOf(props.blocks);
	return props.blocks.map((block, at) => (
		<Fragment key={block.address}>
			<BlockCard
				startsOpen={
					!props.folded ||
					(props.opensLast === true && at === props.blocks.length - 1)
				}
			>
				<summary className="xbh">
					<b>{block.role}</b>
					<span className="mono">{block.address}</span>
					<span>{typeWordsOf(block)}</span>
					<span>{block.chars.toLocaleString()} ch</span>
					{block.cacheMarker && <CacheMark mark={block.cacheMarker} />}
					{props.copyFrom && (
						<CopyUpTo
							path={props.copyFrom(block.address)}
							labsOfCall={props.labsOfCall ?? []}
						/>
					)}
				</summary>
				<BlockBody
					address={block.address}
					text={block.text}
					whole={props.whole}
					sameAs={sameAs?.get(block.address)}
				/>
			</BlockCard>
			{props.prefixEnd?.address === block.address && (
				<p className="prefixend" data-testid="cached-prefix-end">
					◆ cached prefix ends here
					{props.prefixEnd.inferred ? " (inferred from token counts)" : ""}
				</p>
			)}
		</Fragment>
	));
}

/** Opened or not as it first stood: a block that stops being the last one is not closed under the reader. */
function BlockCard(props: { startsOpen: boolean; children: React.ReactNode }) {
	const [open] = useState(props.startsOpen);
	return (
		<details
			className="xb"
			open={open}
			// closed from its title pinned over a long text: the reader stays at this block, not thrown into a later one
			onToggle={({ currentTarget }) => {
				if (!currentTarget.open)
					currentTarget.scrollIntoView({ block: "nearest" });
			}}
			data-component="call-block"
			data-testid="call-block"
		>
			{props.children}
		</details>
	);
}

/** A tool's block says the tool; its call and its result, the tool beside the type. */
const typeWordsOf = (block: Block): string =>
	block.role === "tool"
		? (block.toolName ?? block.type)
		: [block.type, block.toolName].filter(Boolean).join(" · ");

function CacheMark(props: { mark: CacheMarker }) {
	const { ttl, isAutomatic } = props.mark;
	return (
		<span
			className="cachemark"
			data-component="CacheMark"
			title={
				isAutomatic
					? "cache_control on the request itself: the API sets the marker on the last block"
					: "cache_control on this block"
			}
		>
			cache marker · {ttl === "1h" ? "1 h" : "5 min"}
			{isAutomatic ? " · automatic" : ""}
		</span>
	);
}

/**
 * A block's text as it reads (US9): "same as <path>" for a repeat until shown, each JSON in it in the page's viewer,
 * one line until opened where words stand around it.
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
	const pieces = piecesOf(props.text);
	if (pieces.some((each) => "json" in each))
		return (
			<div className="blockjson pieces">
				{pieces.map((each, at) =>
					"json" in each ? (
						<JsonViewer
							// biome-ignore lint/suspicious/noArrayIndexKey: a text's pieces are its order.
							key={at}
							value={each.json}
							path={props.address}
							openDepth={pieces.length === 1 ? 1 : 0}
							uncut={props.whole}
						/>
					) : (
						// biome-ignore lint/suspicious/noArrayIndexKey: a text's pieces are its order.
						<Words key={at} text={each.words} whole={props.whole} />
					),
				)}
			</div>
		);
	return <Words text={props.text} whole={props.whole} />;
}

/** A long text folded with "show all" unless `whole`. */
function Words(props: { text: string; whole?: boolean }) {
	const [shown, setShown] = useState(false);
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
function CopyUpTo(props: { path: string; labsOfCall: string[] }) {
	const [said, setSaid] = useState<string>();
	const copy = async (event: React.MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		const reading = await readJson<ContextCopy>(props.path);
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
