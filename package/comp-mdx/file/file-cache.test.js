import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheBuild } from './file-cache.js';

// a Cache storage of the browser, as much of it as the cache asks
function storageMake() {
	const byName = new Map();
	return {
		byName,
		open: async (name) => {
			if (!byName.has(name)) byName.set(name, new Map());
			const map = byName.get(name);
			return {
				match: async (request) => (map.has(request) ? map.get(request).clone() : undefined),
				put: async (request, response) => { map.set(request, response); },
				delete: async (request) => map.delete(request),
			};
		},
		delete: async (name) => byName.delete(name),
	};
}

function make({ sizeMax, itemSizeMax, storage = storageMake() } = {}) {
	const kept = new Map();
	const keep = { get: (key) => kept.get(key), set: (key, value) => kept.set(key, JSON.parse(JSON.stringify(value))) };
	const fetched = [];
	let clock = 1000;
	let seq = 0;
	const cache = cacheBuild({
		keep, storage, sizeMax, itemSizeMax, now: () => { clock += 1; return clock; },
		fetchFn: async (url) => { fetched.push(url); if (String(url).includes('refused')) return { ok: false }; return new Response(String(url).includes('big') ? 'x'.repeat(5000) : `bytes of ${url}`, { headers: { 'Content-Type': 'image/png' } }); },
		objectUrlMake: () => { seq += 1; return `blob:made-${seq}`; }, objectUrlDrop: () => {},
	});
	return { cache, fetched, storage, kept };
}

test('the key of an entry says a state of a file: a file that changed has another', () => {
	const { cache } = make();
	const key = cache.keyOf('d1', 'a/b.png', { size: 10, mtimeMs: 5 });
	assert.notEqual(key, cache.keyOf('d1', 'a/b.png', { size: 10, mtimeMs: 6 }));
	assert.notEqual(key, cache.keyOf('d1', 'a/b.png', { size: 11, mtimeMs: 5 }));
	assert.notEqual(key, cache.keyOf('d2', 'a/b.png', { size: 10, mtimeMs: 5 }));
	assert.equal(cache.keyOf('d1', 'a/b.png', { size: 10, mtimeMs: 5 }, 'thumb'), `${key}\nthumb`);
	assert.equal(cache.keyOf('d1', 'a/b.png', { name: 'b.png' }), '', 'an entry that says no size or time is not kept');
});

test('bytes are read once, kept, and answered again without asking; in another page too', async () => {
	const storage = storageMake();
	const { cache, fetched } = make({ storage });
	const key = cache.keyOf('d1', 'a.png', { size: 10, mtimeMs: 5 });
	assert.equal(await cache.bytesGet(key), null);
	const taken = await cache.bytesTake(key, 'https://x/a.png');
	assert.equal(taken.isKept, true);
	assert.match(taken.url, /^blob:made-/);
	const again = await cache.bytesGet(key);
	assert.equal(again.url, taken.url, 'the same address while the page lives');
	assert.equal(fetched.length, 1);
	// asked twice at once: read once
	const other = cache.keyOf('d1', 'b.png', { size: 1, mtimeMs: 1 });
	const [one, two] = await Promise.all([cache.bytesTake(other, 'https://x/b.png'), cache.bytesTake(other, 'https://x/b.png')]);
	assert.equal(one.url, two.url);
	assert.equal(fetched.length, 2);
	// a page opened later finds them in the storage (its index says so)
	const kept = new Map([['cache-index', { [key]: [taken.size, 1] }]]);
	const later = cacheBuild({ keep: { get: (name) => kept.get(name), set: () => {} }, storage, fetchFn: async () => { throw new Error('not asked'); }, objectUrlMake: () => 'blob:later', objectUrlDrop: () => {} });
	assert.equal((await later.bytesGet(key)).url, 'blob:later');
});

test('what is not read, or too large to keep, is answered by its own address', async () => {
	const { cache } = make({ itemSizeMax: 1000 });
	const refused = await cache.bytesTake(cache.keyOf('d', 'r', { size: 1, mtimeMs: 1 }), 'https://x/refused');
	assert.deepEqual([refused.url, refused.isKept], ['https://x/refused', false]);
	const big = await cache.bytesTake(cache.keyOf('d', 'b', { size: 1, mtimeMs: 1 }), 'https://x/big');
	assert.deepEqual([big.url, big.isKept], ['https://x/big', false]);
	assert.equal(cache.stat().count, 0);
});

test('past its size, what was used longest ago goes first', async () => {
	const { cache } = make({ sizeMax: 60 });
	const keyOf = (name) => cache.keyOf('d', name, { size: 1, mtimeMs: 1 });
	await cache.bytesTake(keyOf('one'), 'https://x/one');   // 22 bytes each
	await cache.bytesTake(keyOf('two'), 'https://x/two');
	await cache.bytesGet(keyOf('one'));                     // one is used after two
	await cache.bytesTake(keyOf('six'), 'https://x/six');
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.ok(cache.stat().size <= 60);
	assert.notEqual(await cache.bytesGet(keyOf('one')), null);
	assert.equal(await cache.bytesGet(keyOf('two')), null, 'the one used longest ago went');
});

test('a text is kept as it was read; dropping a state of a file drops every form of it; addresses end', async () => {
	const { cache } = make();
	const key = cache.keyOf('d', 'a.txt', { size: 3, mtimeMs: 9 });
	await cache.jsonPut(`${key}\ntext`, { text: 'abc' });
	await cache.bytesTake(`${key}\nthumb`, 'https://x/t');
	assert.deepEqual(await cache.jsonGet(`${key}\ntext`), { text: 'abc' });
	cache.addressPut(key, { url: 'u' }, 5);
	assert.deepEqual(cache.addressGet(key), { url: 'u' });
	for (let index = 0; index < 6; index += 1) cache.addressGet('x');
	await cache.dropOf(key);
	assert.equal(await cache.jsonGet(`${key}\ntext`), null);
	assert.equal(await cache.bytesGet(`${key}\nthumb`), null);
	assert.equal(cache.addressGet(key), null);
	cache.addressPut(key, { url: 'u' }, 2);
	cache.stat(); cache.stat();
	const { cache: plain } = make({ storage: null });
	await plain.bytesTake(key, 'https://x/mem');
	assert.notEqual(await plain.bytesGet(key), null, 'without a storage of the browser, kept in memory for this page');
	await plain.clear();
	assert.equal(await plain.bytesGet(key), null);
});
