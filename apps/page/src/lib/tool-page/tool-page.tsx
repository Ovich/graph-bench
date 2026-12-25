// The one way to make a list page (redesign#D6): its facts line, the filter and its keys, the list, and the pane
// docked beside or under the list for the row opened. A page says what its rows are and what the pane shows; the keys
// (`/`, arrows, `j` `k`, Enter, Esc, `c`, `y`), the docking and the way back to the row are here.
import { type ReactNode, useState } from "react";
import { SideBySide } from "../side-by-side";
import { DevRow, DevTool, matchesFilter } from "./dev-tool";
import {
	InspectorHead,
	type PaneSteps,
	PaneStepsTold,
	usePaneKeys,
} from "./pane";

export { DevRow as ToolRow, matchesFilter };

const NO_STEPS: PaneSteps = { at: -1, of: 0, go: () => undefined };

export function ToolPage<Item>(props: {
	/** `cache`: its parts are named `cache-bar` and `cache-facts`. */
	name: string;
	facts: ReactNode;
	placeholder: string;
	/** Told what is typed, for a page that has it searched elsewhere. */
	onFilter?: (filter: string) => void;
	/** Enter in the filter. */
	onFilterEnter?: () => void;
	extra?: ReactNode;
	/** The filter before `extra`, as the Store's prototype draws its bar (D1-1). */
	filterFirst?: boolean;
	/** What the filter leaves, in the order shown: the order the arrows step through. */
	items: (filter: string) => Item[];
	keyOf: (item: Item) => string;
	/** The item itself: it stays open when the filter hides its row; the arrows are then off. */
	opened: Item | undefined;
	onOpen: (item: Item | undefined) => void;
	pane: {
		label: string;
		/** Its width until the person chooses one; the narrowest, unless said. */
		start?: number;
		/** A short list: docked under the rows it leaves them the larger part. */
		short?: boolean;
		/** What it shows has rows of its own, said by `usePaneSteps`: its arrows and ↑ ↓ go through them, `j` `k` through the list. */
		inside?: string;
		title: (item: Item) => ReactNode;
		body: (item: Item, filter: string) => ReactNode;
	};
	children: (
		shown: Item[],
		filter: string,
		clearFilter: () => void,
	) => ReactNode;
}) {
	const { opened, onOpen, keyOf, pane } = props;
	const [told, tell] = useState<PaneSteps>();
	const inside = pane.inside && { what: pane.inside, ...NO_STEPS, ...told };
	usePaneKeys(opened && inside ? inside : undefined);
	return (
		<DevTool
			name={props.name}
			className={`${props.name}-tool fill`}
			testId={`${props.name}-tool`}
			followsKeys={opened !== undefined}
			facts={props.facts}
			placeholder={props.placeholder}
			onFilter={props.onFilter}
			onFilterEnter={props.onFilterEnter}
			extra={props.extra}
			filterFirst={props.filterFirst}
		>
			{(filter, clearFilter) => {
				const shown = props.items(filter);
				const openedKey = opened && keyOf(opened);
				const at = shown.findIndex((item) => keyOf(item) === openedKey);
				const beside =
					at < 0
						? NO_STEPS
						: {
								at,
								of: shown.length,
								go: (by: 1 | -1) => onOpen(shown[at + by]),
							};
				return (
					<SideBySide
						start={pane.start}
						short={pane.short}
						label={pane.label}
						onClose={() => onOpen(undefined)}
						sideKey={openedKey}
						side={
							opened && (
								<>
									<InspectorHead
										title={pane.title(opened)}
										steps={inside || beside}
										onClose={() => onOpen(undefined)}
									/>
									<PaneStepsTold value={tell}>
										{pane.body(opened, filter)}
									</PaneStepsTold>
								</>
							)
						}
					>
						{props.children(shown, filter, clearFilter)}
					</SideBySide>
				);
			}}
		</DevTool>
	);
}
