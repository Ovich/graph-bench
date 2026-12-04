// A GET of the instance's read API: its JSON, or the problem in words; never a throw.

export type JsonReading<T> = { value: T } | { problem: string };

export async function readJson<T>(path: string): Promise<JsonReading<T>> {
	try {
		const response = await fetch(path);
		if (!response.ok)
			return { problem: `${response.status} ${await response.text()}` };
		return { value: (await response.json()) as T };
	} catch (error) {
		return { problem: String(error) };
	}
}
