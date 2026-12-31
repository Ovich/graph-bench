// Loaded in a page's thread by `ended-page.fixture.ts`: it is kept busy as a heavy reading would, for as long as told.
new BroadcastChannel("busy").onmessage = (event) =>
	Bun.sleepSync((event as MessageEvent<number>).data);
