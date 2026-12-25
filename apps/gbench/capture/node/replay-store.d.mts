// The replay store is imported as text by the instance (`with { type: "text" }`), so that Bun embeds it in the binary.
declare const replayStoreSource: string;
export default replayStoreSource;
