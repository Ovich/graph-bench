// T94b: a recorded configurable keeps no secret: keys like a token's dropped and values like one redacted, at any depth.
import { expect, test } from "bun:test";
import { configurableOf, itemsUnder } from "./node/store-capture.mjs";

const JWT =
	"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJlLW9mLXRoZS10b2tlbg";

test("T94b: shop and userId kept; apiKey, access_token, a nested auth.token and a JWT-shaped value dropped or redacted", () => {
	const dropped: string[] = [];
	expect(
		configurableOf(
			{
				shop: "acme",
				userId: "u1",
				thread_id: "t1",
				apiKey: "sk-1",
				access_token: "a",
				profile: { auth: { token: "t" }, name: "Ada", seen: JWT },
				header: "Bearer abc.def",
				key: "0123456789abcdef0123456789abcdef",
				id: "1b4e28ba-2fa1-11d2-883f-0016d3cca427",
				authorization: "x",
			},
			dropped,
		),
	).toEqual({
		shop: "acme",
		userId: "u1",
		profile: { name: "Ada", seen: "<redacted>" },
		header: "<redacted>",
		// a hex hash of 40 characters or fewer is an id (T113)
		key: "0123456789abcdef0123456789abcdef",
		// a UUID is an id, never redacted
		id: "1b4e28ba-2fa1-11d2-883f-0016d3cca427",
	});
	expect(dropped).toEqual([]);
});

test("T94c: author, session_id and sessionId kept; auth, authToken and session_token dropped; an id's secret-shaped value redacted", () => {
	expect(
		configurableOf(
			{
				author: "Ada",
				Author: "Ada",
				session_id: "s1",
				sessionId: "s2",
				tokenId: JWT,
				auth: "a",
				authToken: "t",
				session_token: "st",
				oauth_state: "o",
			},
			[],
		),
	).toEqual({
		author: "Ada",
		Author: "Ada",
		session_id: "s1",
		sessionId: "s2",
		tokenId: "<redacted>",
		oauth_state: "o",
	});
});

const PEM =
	"-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n";

test("T113: private, signing and access keys, Basic, authentication, userAuth and known tokens left out, each path told; ids kept", () => {
	const leftOut: string[] = [];
	expect(
		configurableOf(
			{
				private_key: PEM,
				signingKey: "s",
				aws_access_key_id: "AKIAIOSFODNN7EXAMPLE",
				userAuth: "Basic dXNlcjpwYXNz",
				authentication: "a",
				llm: {
					key: "sk-proj-Ab3_dEf-123456",
					model: "claude-3-5-sonnet-20241022",
				},
				github: "ghp_exampleNotARealToken",
				slack: "xoxb-123-456-abc",
				aws: "AKIAIOSFODNN7EXAMPLE",
				pem: PEM,
				opaque: "dGhpcy1pcy1hLXNlY3JldC1rZXktb2YtYW4tYXBp_x9",
				commit: "da8fc04c21a15e0a46901819dbdc056f6ef9b236",
				uuid: "1b4e28ba-2fa1-11d2-883f-0016d3cca427",
				prompt: "customer_support_triage_assistant_v2",
				user_id: "u1",
			},
			[],
			leftOut,
		),
	).toEqual({
		llm: { key: "<redacted>", model: "claude-3-5-sonnet-20241022" },
		github: "<redacted>",
		slack: "<redacted>",
		aws: "<redacted>",
		pem: "<redacted>",
		opaque: "<redacted>",
		commit: "da8fc04c21a15e0a46901819dbdc056f6ef9b236",
		uuid: "1b4e28ba-2fa1-11d2-883f-0016d3cca427",
		prompt: "customer_support_triage_assistant_v2",
		user_id: "u1",
	});
	expect(leftOut).toEqual([
		"configurable.private_key",
		"configurable.signingKey",
		"configurable.aws_access_key_id",
		"configurable.userAuth",
		"configurable.authentication",
		"configurable.llm.key",
		"configurable.github",
		"configurable.slack",
		"configurable.aws",
		"configurable.pem",
		"configurable.opaque",
	]);
});

test("T113: a declared prefix's walk reads one item past the cap, never a page more", async () => {
	const walked = (size: number) => {
		let read = 0;
		const store = {
			search: async (
				_: string[],
				{ limit, offset }: { limit: number; offset: number },
			) => {
				const page = Array.from(
					{ length: Math.max(0, Math.min(limit, size - offset)) },
					(_, at) => offset + at,
				);
				read += page.length;
				return page;
			},
		};
		return itemsUnder(store, ["profiles"]).then((under) => ({
			...under,
			read,
		}));
	};
	const over = await walked(5_000);
	expect(over.cut).toBe(true);
	expect(over.items).toHaveLength(2_000);
	expect(over.read).toBe(2_001);
	const at = await walked(2_000);
	expect(at.cut).toBe(false);
	expect(at.items).toHaveLength(2_000);
});
