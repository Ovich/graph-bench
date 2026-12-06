// One changed channel (large-state US2; prototype #1108 `apRow`): a head with its badge, writer and tier; opened, the
// change in its shape or the value before and after, synced.
import type {
	RankedChange,
	StateViewChange,
	StateViewStep,
} from "@graph-bench/contracts";
import { useState } from "react";
import { BeforeAfter } from "./before-after";
import { badgeOf, OTHER_TIER_WORDS, shapeWordsOf } from "./changes-ranking";
import { ShapedDiff } from "./shaped-diff";

const TIER_WORDS: Record<RankedChange["tier"], string> = {
	read: "output or read by a model call",
	input: "input",
	other: OTHER_TIER_WORDS,
};

export function ChannelChange(props: {
	change: RankedChange;
	/** the value before the run and after it, for before | after */
	values: StateViewChange | undefined;
	address: string;
	turn: number;
	open: boolean;
	onToggle: () => void;
	onOpenChannel: () => void;
	/** Thread mode's log of this channel */
	onOpenLog: () => void;
	/** the step that last wrote the channel, when one is recorded */
	writerStep: StateViewStep | undefined;
	onOpenStep: (step: StateViewStep) => void;
}) {
	const { change } = props;
	const [beforeAfter, setBeforeAfter] = useState(false);
	return (
		<section
			className={props.open ? "ch-row open" : "ch-row"}
			id={`ch-${change.channel}`}
			data-testid="changes-row"
			data-component="channel-diff"
			data-channel={change.channel}
		>
			<button
				type="button"
				className="ch-head"
				data-row=""
				data-address={props.address}
				data-value={JSON.stringify(props.values?.new) ?? ""}
				tabIndex={-1}
				aria-expanded={props.open}
				title={props.address}
				onClick={props.onToggle}
			>
				<span className="ch-chev">{props.open ? "▾" : "▸"}</span>
				<code className="ch-name">{change.channel}</code>
				<span className="ch-badge">{badgeOf(change.shape)}</span>
				{change.writers.length > 0 && (
					<span className="ch-writer">{change.writers.join(", ")}</span>
				)}
				<span className="ch-space" />
				<span
					className={`ch-tier ${change.tier}`}
					title={TIER_WORDS[change.tier]}
				>
					{change.tier}
				</span>
			</button>
			{props.open && (
				<div className="ch-body">
					<div className="ch-tools">
						<span className="ch-seg" role="tablist">
							<button
								type="button"
								role="tab"
								aria-selected={!beforeAfter}
								onClick={() => setBeforeAfter(false)}
							>
								changes
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={beforeAfter}
								onClick={() => setBeforeAfter(true)}
							>
								before | after
							</button>
						</span>
						<span className="ch-words">{shapeWordsOf(change.shape)}</span>
						<code className="ch-addr">{props.address}</code>
						<button
							type="button"
							className="ch-details"
							onClick={props.onOpenChannel}
						>
							details ›
						</button>
						<button
							type="button"
							className="ch-details"
							title={`every write of ${change.channel} on this thread`}
							onClick={props.onOpenLog}
						>
							log ›
						</button>
						{props.writerStep && (
							<button
								type="button"
								className="ch-details"
								title="the step that wrote it: checkpoint, next, tasks"
								onClick={() =>
									props.writerStep && props.onOpenStep(props.writerStep)
								}
							>
								@{props.writerStep.step} ›
							</button>
						)}
					</div>
					{beforeAfter ? (
						<BeforeAfter
							before={props.values?.old}
							after={props.values?.new}
							path={change.channel}
							turn={props.turn}
						/>
					) : (
						<ShapedDiff shape={change.shape} path={change.channel} />
					)}
				</div>
			)}
		</section>
	);
}
