// What was read of files, kept on this device so that it is not asked again: the bytes of a picture or
// a document, the text of a text file, a small picture, and (in memory alone) the address of something
// too large to keep (a film). The store asks here FIRST, whatever source the drive is asked through;
// what is not here is asked of the source and put here. A person reads something again from the disk by
// asking so (the ↻ of the viewer): the entry is dropped and asked anew.
//
// AN ENTRY IS A STATE OF A FILE. Its key says the drive, the path, and the size and the time of change
// the folder listed: a file that changed on the disk has another key, so what is kept is never stale by
// itself. (A file changed without its size or time changing is the one case ↻ is for.)
//
//   cacheBuild({ keep, storage, … }) -> cache
//     cache.keyOf(driveId, path, entry, more = '')     the key of a state of a file ('' when the entry says no size or time)
//     cache.bytesGet(key) -> Promise<{ url, size } | null>          an address of the kept bytes (of this page: an object URL)
//     cache.bytesTake(key, url, { signal, type }) -> Promise<{ url, size, isKept }>
//         the bytes at an address read once, kept, and answered as an address of this page. bytes that are not
//         read (the network, a refusal) or too many to keep: the address itself is answered (isKept false)
//     cache.jsonGet(key) -> Promise<value | null>      cache.jsonPut(key, value)
//     cache.addressGet(key) -> value | null             cache.addressPut(key, value, lifeMs)        memory alone
//     cache.drop(key)        every form of one entry      cache.clear() -> Promise        everything
//     cache.stat() -> { count, size, sizeMax }
//
// WHERE: the bytes and the texts in the Cache storage of the browser (it outlives the page; a page without
// one, and a test, keep them in memory alone); which entries there are, with their sizes and when each
// was last used, in the keep of the host (a small index). When the bytes kept pass sizeMax, the entries
// used longest ago go first.

const STORAGE_NAME = 'file-remote-bytes-v1';
const KEEP_INDEX = 'cache-index';
const URL_BASE = 'https://file-remote.cache.invalid/';
export const CACHE_SIZE_MAX = 600 * 1024 * 1024;
export const CACHE_ITEM_SIZE_MAX = 64 * 1024 * 1024;
const INDEX_COUNT_MAX = 6000;
// how many addresses of this page (object URLs) are held at once: each holds its bytes in memory
const OBJECT_URL_MAX = 400;
const INDEX_SAVE_MS = 1500;

export function cacheBuild({
	keep = null, storage = globalThis.caches, fetchFn = (...args) => globalThis.fetch(...args), sizeMax = CACHE_SIZE_MAX, itemSizeMax = CACHE_ITEM_SIZE_MAX,
	objectUrlMake = (blob) => URL.createObjectURL(blob), objectUrlDrop = (url) => URL.revokeObjectURL(url), now = () => Date.now(),
} = {}) {
	// key -> [size, time last used]
	let index = {};
	const kept = keep?.get?.(KEEP_INDEX);
	if (kept && typeof kept === 'object') for (const [key, value] of Object.entries(kept)) if (Array.isArray(value)) index[key] = [Number(value[0]) || 0, Number(value[1]) || 0];
	// what is held in memory: key -> { url, size } (an object URL), key -> blob (no storage), key -> { value, timeEnd }
	const objectByKey = new Map();
	const blobByKey = new Map();
	const addressByKey = new Map();
	const pendingByKey = new Map();
	let storePromise = null;
	let saveTimer = null;

	const store = () => {
		if (!storage?.open) return Promise.resolve(null);
		storePromise ??= Promise.resolve().then(() => storage.open(STORAGE_NAME)).catch(() => null);
		return storePromise;
	};
	const requestOf = (key) => `${URL_BASE}${encodeURIComponent(key)}`;
	const indexSave = () => {
		if (!keep?.set || saveTimer) return;
		saveTimer = setTimeout(() => { saveTimer = null; keep.set(KEEP_INDEX, index); }, INDEX_SAVE_MS);
		saveTimer?.unref?.();
	};
	const used = (key, size) => {
		index[key] = [size ?? index[key]?.[0] ?? 0, now()];
		indexSave();
	};
	const objectHold = (key, blob) => {
		const before = objectByKey.get(key);
		if (before) { objectByKey.delete(key); objectByKey.set(key, before); return before; }
		const held = { url: objectUrlMake(blob), size: blob.size };
		objectByKey.set(key, held);
		// the addresses made longest ago are let go: what still shows one keeps showing it, and asks again when drawn anew
		while (objectByKey.size > OBJECT_URL_MAX) {
			const [oldKey, old] = objectByKey.entries().next().value;
			objectByKey.delete(oldKey);
			try { objectUrlDrop(old.url); } catch { /* an address that is gone already */ }
		}
		return held;
	};
	const blobRead = async (key) => {
		if (blobByKey.has(key)) return blobByKey.get(key);
		const cache = await store();
		if (!cache) return null;
		try {
			const answer = await cache.match(requestOf(key));
			return answer ? await answer.blob() : null;
		} catch {
			return null;
		}
	};
	const blobWrite = async (key, blob, type) => {
		const cache = await store();
		if (!cache) { blobByKey.set(key, blob); return; }
		try {
			await cache.put(requestOf(key), new Response(blob, { headers: { 'Content-Type': type || blob.type || 'application/octet-stream', 'Content-Length': String(blob.size) } }));
		} catch {
			// a storage that is full or forbidden: the bytes stay in memory for this page
			blobByKey.set(key, blob);
		}
	};
	const entryRemove = async (key) => {
		delete index[key];
		blobByKey.delete(key);
		addressByKey.delete(key);
		const held = objectByKey.get(key);
		if (held) { objectByKey.delete(key); try { objectUrlDrop(held.url); } catch { /* gone */ } }
		const cache = await store();
		try { await cache?.delete(requestOf(key)); } catch { /* not there */ }
	};
	// the entries used longest ago go until what is kept fits
	const trim = async () => {
		const keyList = Object.keys(index);
		let total = keyList.reduce((sum, key) => sum + index[key][0], 0);
		if (total <= sizeMax && keyList.length <= INDEX_COUNT_MAX) return;
		keyList.sort((a, b) => index[a][1] - index[b][1]);
		let count = keyList.length;
		for (const key of keyList) {
			if (total <= sizeMax * 0.9 && count <= INDEX_COUNT_MAX * 0.9) break;
			total -= index[key][0];
			count -= 1;
			await entryRemove(key);
		}
		indexSave();
	};

	const cache = {
		keyOf(driveId, path, entry, more = '') {
			const size = entry?.size;
			const time = entry?.mtimeMs;
			if (!driveId || size === undefined || size === null || !time) return '';
			return `${driveId}\n${String(path ?? '')}\n${Number(size)}\n${Number(time)}${more ? `\n${more}` : ''}`;
		},

		async bytesGet(key) {
			if (!key) return null;
			const held = objectByKey.get(key);
			if (held) { used(key); return held; }
			if (!index[key] && !blobByKey.has(key)) return null;
			const blob = await blobRead(key);
			if (!blob) { delete index[key]; indexSave(); return null; }
			used(key, blob.size);
			return objectHold(key, blob);
		},

		// the bytes at an address read once and kept. asked twice at once for one key: read once
		bytesTake(key, url, { signal, type } = {}) {
			if (!key) return Promise.resolve({ url, size: 0, isKept: false });
			if (pendingByKey.has(key)) return pendingByKey.get(key);
			const run = (async () => {
				try {
					const answer = await fetchFn(url, signal ? { signal } : undefined);
					if (!answer?.ok) return { url, size: 0, isKept: false };
					const blob = await answer.blob();
					if (blob.size > itemSizeMax) return { url, size: blob.size, isKept: false };
					await blobWrite(key, blob, type || answer.headers?.get?.('Content-Type') || '');
					used(key, blob.size);
					const held = objectHold(key, blob);
					void trim();
					return { url: held.url, size: blob.size, isKept: true };
				} catch {
					return { url, size: 0, isKept: false };
				} finally {
					pendingByKey.delete(key);
				}
			})();
			pendingByKey.set(key, run);
			return run;
		},

		async jsonGet(key) {
			if (!key || (!index[key] && !blobByKey.has(key))) return null;
			const blob = await blobRead(key);
			if (!blob) return null;
			try {
				used(key, blob.size);
				return JSON.parse(await blob.text());
			} catch {
				return null;
			}
		},

		async jsonPut(key, value) {
			if (!key) return;
			const blob = new Blob([JSON.stringify(value)], { type: 'application/json' });
			if (blob.size > itemSizeMax) return;
			await blobWrite(key, blob, 'application/json');
			used(key, blob.size);
			void trim();
		},

		addressGet(key) {
			const held = key ? addressByKey.get(key) : null;
			if (!held) return null;
			if (held.timeEnd && held.timeEnd <= now()) { addressByKey.delete(key); return null; }
			return held.value;
		},

		addressPut(key, value, lifeMs = 0) {
			if (key) addressByKey.set(key, { value, timeEnd: lifeMs > 0 ? now() + lifeMs : 0 });
		},

		async drop(key) {
			if (!key) return;
			await entryRemove(key);
			indexSave();
		},

		// every entry of a state of a file, whatever was kept of it (its bytes, its text, its small picture)
		async dropOf(keyStart) {
			if (!keyStart) return;
			const keyList = [...new Set([...Object.keys(index), ...blobByKey.keys(), ...addressByKey.keys(), ...objectByKey.keys()])].filter((key) => key === keyStart || key.startsWith(`${keyStart}\n`));
			for (const key of keyList) await entryRemove(key);
			indexSave();
		},

		async clear() {
			for (const held of objectByKey.values()) { try { objectUrlDrop(held.url); } catch { /* gone */ } }
			objectByKey.clear();
			blobByKey.clear();
			addressByKey.clear();
			index = {};
			keep?.set?.(KEEP_INDEX, index);
			storePromise = null;
			try { await storage?.delete?.(STORAGE_NAME); } catch { /* none */ }
		},

		stat() {
			const sizeList = Object.values(index);
			return { count: sizeList.length, size: sizeList.reduce((sum, one) => sum + one[0], 0), sizeMax };
		},
	};
	return cache;
}
