// The dialog in front of every purge and delete on the index (prototype #1108 `purge-confirm`): it names the scope
// and the cutoff; Cancel has the focus; Esc or a click outside closes it.
import { useEffect, useRef } from "react";

export interface Confirming {
	title: string;
	body: string;
	ok: string;
	run: () => void;
}

export function PurgeConfirm(props: {
	asked: Confirming;
	onClose: () => void;
}) {
	const cancel = useRef<HTMLButtonElement>(null);
	const { onClose } = props;
	useEffect(() => {
		cancel.current?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onClose]);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the backdrop's click closes, as Esc does
		// biome-ignore lint/a11y/useKeyWithClickEvents: Esc is handled on the document
		<div
			className="hubdlgbg"
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div
				className="hubdlg"
				role="dialog"
				aria-modal="true"
				aria-labelledby="hubdlgtitle"
				data-component="purge-confirm"
			>
				<b id="hubdlgtitle">{props.asked.title}</b>
				<div className="f">{props.asked.body}</div>
				<div className="hubdlgb">
					<button type="button" className="btn" ref={cancel} onClick={onClose}>
						Cancel
					</button>
					<button
						type="button"
						className="btn danger"
						onClick={() => {
							props.asked.run();
							onClose();
						}}
					>
						{props.asked.ok}
					</button>
				</div>
			</div>
		</div>
	);
}
