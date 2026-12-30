import test from 'node:test';
import assert from 'node:assert/strict';
import { fileApiBuild, transportAccountBuild } from './file-api.js';
import { answerIsNoRoom, callGateBuild } from './file-gate.js';

const noRoom = { code: -1, message: 'answered 503 without a result', data: { httpStatus: 503 } };
const good = { code: 0, message: '', data: {} };
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('no more than so many at once; small pictures never take every place, and wait for what is opened', async () => {
	const gate = callGateBuild({ countMax: 4, backgroundMax: 2 });
	const nowList = []; const endByName = {};
	const ask = (api, name) => gate(api, () => new Promise((resolve) => { nowList.push(name); endByName[name] = () => { nowList.splice(nowList.indexOf(name), 1); resolve(good); }; }));
	const all = [...['t1', 't2', 't3', 't4'].map((name) => ask('thumbGet', name)), ...['u1', 'u2', 'u3'].map((name) => ask('fileUrlGet', name))];
	await tick();
	assert.deepEqual(nowList, ['t1', 't2', 'u1', 'u2']);
	endByName.t1(); await tick();
	assert.deepEqual(nowList, ['t2', 'u1', 'u2', 'u3'], 'the file opened before the next small picture');
	for (const name of ['u1', 'u2', 'u3', 't2']) { endByName[name](); await tick(); }
	assert.deepEqual(nowList, ['t3', 't4']);
	endByName.t3(); endByName.t4();
	assert.equal((await Promise.all(all)).length, 7);
});

test('a read that found no room is asked again, a change never; what is refused for itself is not asked again', async () => {
	const waitList = [];
	const gate = callGateBuild({ retryMsList: [100, 200], wait: async (ms) => { waitList.push(ms); } });
	const countOf = async (api, answerList) => { let count = 0; const result = await gate(api, async () => { count += 1; return answerList[Math.min(count, answerList.length) - 1]; }); return [count, result.code]; };
	assert.deepEqual(await countOf('fileUrlGet', [noRoom, { code: -4, message: '', data: { reason: 'providerUnreachable' } }, good]), [3, 0]);
	assert.deepEqual(await countOf('fileUrlGet', [noRoom]), [3, -1], 'given up in the end');
	assert.ok(waitList[0] >= 80 && waitList[0] <= 120 && waitList[1] >= 160 && waitList[1] <= 240);
	for (const api of ['entryDelete', 'entryCopy', 'textWrite', 'uploadEnd', 'bookmarkSet', 'agentCall']) assert.deepEqual(await countOf(api, [noRoom, good]), [1, -1], api);
	assert.deepEqual(await countOf('dirList', [{ code: -4, message: '', data: { reason: 'agentAway' } }, good]), [1, -4]);
	assert.equal(answerIsNoRoom({ code: -8, data: null }), false);
});

test('one that fails gives its place back', async () => {
	const gate = callGateBuild({ countMax: 1 });
	await assert.rejects(gate('dirList', async () => { throw new Error('gone'); }));
	assert.equal((await gate('dirList', async () => good)).code, 0);
});

test('the account asks through it: a file whose address found no room is answered all the same', async () => {
	let count = 0;
	let ensureCount = 0;
	const api = fileApiBuild(transportAccountBuild({ serviceStore: {
		instanceOfTemplateEnsure: async () => { ensureCount += 1; return ensureCount === 1 ? noRoom : { code: 0, message: '', data: { instance: { serviceId: 's1' } } }; },
		apiCall: async () => { count += 1; return count === 1 ? noRoom : { code: 0, message: '', data: { entryList: [] } }; },
	} }));
	assert.equal((await api.dirList('d1', '')).code, 0);
	assert.deepEqual([count, ensureCount], [2, 2]);
});
