// What a reader's text is, as the pair shows it: a type is one row here, its badge's word and what draws it. What a judge
// reads of it: `apps/gbench/src/compare/read-forms.ts`.
import type { ReadForm, ReadText } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { Explained } from "../lib/explained";
import { JsonViewer } from "../lib/json-viewer";
import { MarkdownText } from "./markdown-text";
import "../lib/facts-tip.css";
import "./read-forms.css";

type Form = ReadForm | "text";

const READ_FORMS: Record<
	Form,
	{ word: string; draw: (text: string, name: string) => ReactNode }
> = {
	text: {
		word: "Text",
		draw: (text) => <pre className="xd-output">{text}</pre>,
	},
	markdown: { word: "Markdown", draw: (text) => <MarkdownText text={text} /> },
	json: {
		word: "JSON",
		draw: (text, name) => (
			<div className="xd-readable">
				<JsonViewer value={JSON.parse(text)} path={name} openDepth={3} />
			</div>
		),
	},
};

/** A type's word inside a sentence. */
const saidOf = (form: Form) =>
	form === "text" ? "text" : READ_FORMS[form].word;

/** `text, Markdown or JSON`. */
const EVERY_FORM = (Object.keys(READ_FORMS) as Form[])
	.map(saidOf)
	.join(", ")
	.replace(/, ([^,]+)$/, " or $1");

/** The project's reader that made a text. */
export interface ReadBy {
	/** As the experiment's file names it. */
	reader: string;
	step: string;
	/** The step's whole output stands under the text, in a fold of its own. */
	isOverOutput: boolean;
}

/** `./readers/reply.mjs` → `reply`. */
const readerNameOf = (reader: string) =>
	(reader.split(/[\\/]/).at(-1) ?? reader).replace(/\.\w+$/, "");

/** What a reader is, for who sees two texts that don't look like their workflow's output. */
export const ReaderTip = ({ by, form }: { by: ReadBy; form: Form }) => (
	<div className="facts-tip" data-component="ReaderTip">
		<b>Your workflow's output, prepared for judging</b>
		<p>
			This comes from what <code>{by.step}</code> gave.{" "}
			<code>{readerNameOf(by.reader)}</code>, a reader file in your project,
			keeps the part to judge, as {EVERY_FORM}: here, {saidOf(form)}. The judges
			read the same content.
		</p>
		<p>
			{by.isOverOutput ? (
				<>
					The full output is below, under <strong>{by.step}'s output</strong>.
				</>
			) : (
				<>
					The full output is at the step <code>{by.step}</code>.
				</>
			)}
		</p>
	</div>
);

/** A text as its judges read it, drawn by its type; one a reader made under its badge. */
export function TextRead(props: {
	read: Pick<ReadText, "text" | "form">;
	/** None: the output as it is. */
	by?: ReadBy | undefined;
}) {
	const { read, by } = props;
	const form = read.form ?? "text";
	const { word, draw } = READ_FORMS[form];
	if (!by) return draw(read.text, "output");
	const name = readerNameOf(by.reader);
	return (
		<>
			<div className="read-by" data-component="ReadBy">
				<Explained className="xp-tag" says={<ReaderTip by={by} form={form} />}>
					{word}
				</Explained>
				<span className="xp-faint" title={by.reader}>
					{name}
				</span>
			</div>
			{draw(read.text, name)}
		</>
	);
}
