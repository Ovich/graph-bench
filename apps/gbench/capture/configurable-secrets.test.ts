// T94b: a recorded configurable keeps no secret: keys like a token's dropped and values like one redacted, at any depth.
import { expect, test } from "bun:test";
import { configurableOf } from "./node/store-capture.mjs";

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
		key: "<redacted>",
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
