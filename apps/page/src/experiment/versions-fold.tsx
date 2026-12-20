// The list of versions, folded to a strip of its names while a case is open: the same list, each name where it stands when
// whole. Pointed at, or given the keyboard, it opens whole over the page, and nothing under it moves.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useDismiss } from "../lib/dismiss";

/** Long enough that a pointer crossing the strip opens nothing. */
const OPENS_AFTER = 180;
const FOLDS_AFTER = 260;

export function VersionsFold(props: {
	isFolded: boolean;
	isShown: boolean;
	children: ReactNode;
}) {
	const { isFolded } = props;
	const frame = useRef<HTMLElement>(null);
	const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
	const [isWanted, setWanted] = useState(false);
	const turn = (isOpen: boolean, after = 0) => {
		clearTimeout(waiting.current);
		if (after) waiting.current = setTimeout(() => setWanted(isOpen), after);
		else setWanted(isOpen);
	};
	useEffect(() => {
		if (!isFolded) setWanted(false);
		return () => clearTimeout(waiting.current);
	}, [isFolded]);
	const isOpen = isFolded && isWanted;
	useDismiss(isOpen, frame, () => turn(false));
	const state = isOpen ? " folded open" : isFolded ? " folded" : "";
	return (
		<nav
			ref={frame}
			aria-label="the experiment's versions"
			className={`xp-side${state}`}
			data-component="VersionsFold"
			hidden={!props.isShown}
			onPointerEnter={(event) => {
				if (isFolded && event.pointerType !== "touch") turn(true, OPENS_AFTER);
			}}
			onPointerLeave={(event) => {
				if (isFolded && event.pointerType !== "touch") turn(false, FOLDS_AFTER);
			}}
			onFocus={(event) => {
				if (isFolded && event.target.matches(":focus-visible")) turn(true);
			}}
			onBlur={({ relatedTarget }) => {
				if (relatedTarget && !frame.current?.contains(relatedTarget))
					turn(false);
			}}
		>
			{props.children}
			{isFolded && !isOpen && (
				// for a finger, which points at nothing; a keyboard opens it from any of its names
				<button
					type="button"
					className="xp-unfold"
					tabIndex={-1}
					aria-label="open the list of versions"
					onClick={() => turn(true)}
				/>
			)}
		</nav>
	);
}
