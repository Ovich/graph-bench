// Beside an open case, the versions as a menu: their names alone, the one open marked, a dot on the one confirmed. Pointed at or
// reached by the keyboard, a name tells what the version changed; nothing opens until it is pressed.
import type {
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { type KeyboardEvent, type ReactNode, useId } from "react";
import { Tip, type TipPlace, useTip } from "../lib/explained";
import { everyVersionOf } from "./every-version";
import type { ExperimentPlace } from "./experiment-places";
import { placeOf, VersionTags, versionsListed } from "./version-list";
import "./version-menu.css";

const isConfirmed = ({ decided }: OverviewVersion) =>
	decided?.kind === "confirmed";

const STEP: Record<string, 1 | -1> = { ArrowDown: 1, ArrowUp: -1 };

/** ↑ and ↓ go from one to the next: the case beside it is stepped by them only from elsewhere. */
function stepIn(event: KeyboardEvent<HTMLElement>) {
	const by = STEP[event.key];
	if (!by) return;
	event.preventDefault();
	const items = [...event.currentTarget.querySelectorAll("button")];
	const at = items.indexOf(document.activeElement as HTMLButtonElement);
	items[at + by]?.focus();
}

export function VersionMenu(props: {
	experiment: OverviewExperiment;
	/** The version the case open is of. */
	shown?: string;
	onPlace: (place: ExperimentPlace) => void;
	/** The list again, the case closed: its button, the version open, or "…" where there are more. */
	onList: () => void;
}) {
	const { experiment, shown } = props;
	const { listed, earlier } = versionsListed(everyVersionOf(experiment), shown);
	const tip = useTip<TipPlace & { of: string }>();
	const tipId = useId();
	const told = listed.find(({ name }) => name === tip.at?.of);
	/** What an item is told by, at its right, at once. */
	const telling = (of: string) => {
		const show = ({ currentTarget }: { currentTarget: HTMLElement }) => {
			const { right, top } = currentTarget.getBoundingClientRect();
			tip.show({ of, left: right + 12, top: top - 2 }, currentTarget);
		};
		return {
			onMouseEnter: show,
			onMouseLeave: tip.hide,
			onFocus: show,
			onBlur: tip.hide,
			"aria-describedby": tip.at?.of === of ? tipId : undefined,
		};
	};
	const says: Record<string, ReactNode> = {
		list: "Open the list of versions",
		more: `${earlier} more in the list`,
	};
	return (
		<nav
			className="version-menu"
			aria-label="versions"
			data-component="VersionMenu"
			onKeyDown={stepIn}
		>
			<button
				type="button"
				className="to-list"
				aria-label="open the list of versions"
				onClick={props.onList}
				{...telling("list")}
			>
				<svg viewBox="0 0 16 16" aria-hidden="true">
					<rect x="1.5" y="2.5" width="13" height="11" rx="2" />
					<path d="M6 2.5v11M9 6l2 2-2 2" />
				</svg>
			</button>
			{listed.flatMap((version) => {
				const { name } = version;
				const place = placeOf(experiment, version);
				return place
					? [
							<button
								type="button"
								key={name}
								className={isConfirmed(version) ? "confirmed" : undefined}
								aria-current={name === shown ? "true" : undefined}
								data-testid={`menu-${name}`}
								onClick={() =>
									name === shown ? props.onList() : props.onPlace(place)
								}
								{...telling(name)}
							>
								{name}
							</button>,
						]
					: [];
			})}
			{earlier > 0 && (
				<button
					type="button"
					aria-label={`${earlier} more versions, in the list`}
					onClick={props.onList}
					{...telling("more")}
				>
					…
				</button>
			)}
			{tip.at && (
				<Tip id={tipId} at={{ left: tip.at.left, top: tip.at.top ?? 0 }}>
					{told ? (
						<span className="version-told">
							{told.why} <VersionTags version={told} />
						</span>
					) : (
						says[tip.at.of]
					)}
				</Tip>
			)}
		</nav>
	);
}
