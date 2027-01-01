// What a reader may say its text is, beside a plain text: a type is one row here, what it accepts and the text a judge reads
// of it. What draws it on the page: `apps/page/src/experiment/read-forms.tsx`.
import type { ReadForm } from "@graph-bench/contracts";

const READ_FORMS: Record<
	ReadForm,
	{
		/** As a reader gives it. */
		given: string;
		/** What a judge reads of it; undefined: it is not one. */
		textOf: (value: unknown) => string | undefined;
	}
> = {
	markdown: {
		given: '{ markdown: "…" }',
		textOf: (value) => (typeof value === "string" ? value : undefined),
	},
	json: {
		given: "{ json: <value> }",
		textOf: (value) => JSON.stringify(value, null, 2),
	},
};

/** Everything a reader may give, in words. */
export const READER_GIVES = `${["a text", ...Object.values(READ_FORMS).map(({ given }) => given)].join(", ")} or { leftOut: "<why>" }`;

const isForm = (name: string): name is ReadForm =>
	Object.hasOwn(READ_FORMS, name);

/** A reader's answer that says what it is, `{ <type>: value }` and nothing beside it; undefined for any other. */
export function textInForm(
	answer: unknown,
): { text: string; form: ReadForm } | undefined {
	if (typeof answer !== "object" || answer === null) return undefined;
	const [[form = "", value] = [], ...more] = Object.entries(answer);
	if (more.length || !isForm(form)) return undefined;
	const text = READ_FORMS[form].textOf(value);
	return text === undefined ? undefined : { text, form };
}
