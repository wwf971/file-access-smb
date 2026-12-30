import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directHostBuild, pathEncode } from './direct-host.js';

// a plugin made up: every call recorded, answered as asked
function pluginMake(answerByMethod = {}) {
	const callList = [];
	const listenerList = [];
	const plugin = new Proxy({}, {
		get(_target, method) {
			if (method === 'addListener') {
				return async (name, fn) => {
					listenerList.push({ name, fn });
					return { remove: async () => { listenerList.splice(listenerList.findIndex((one) => one.fn === fn), 1); } };
				};
			}
			return async (params) => {
				callList.push({ method, params });
				const answer = answerByMethod[method];
				if (answer instanceof Error) throw answer;
				return typeof answer === 'function' ? answer(params) : answer ?? { code: 0, message: '', data: {} };
			};
		},
	});
	return { plugin, callList, listenerList };
}

test('a path is encoded name by name', () => {
	assert.equal(pathEncode('a b/c#d/é'), 'a%20b/c%23d/%C3%A9');
	assert.equal(pathEncode(''), '');
});

test('probe asks the smb port of the host, and is false for what is no smb drive', async () => {
	const { plugin, callList } = pluginMake({ probe: { code: 0, message: '', data: { isReached: true } } });
	const host = directHostBuild({ plugin });
	assert.equal(await host.probe({ kind: 'smb', host: '192.168.1.10', port: 445 }), true);
	assert.deepEqual(callList[0], { method: 'probe', params: { host: '192.168.1.10', port: 445, timeoutMs: 1500 } });
	assert.equal(await host.probe(null), false);
	assert.equal(await host.probe({ kind: 'local' }), false);
	assert.equal(callList.length, 1);
});

test('open hands the plugin the access, and a source asks with the id of the drive', async () => {
	const { plugin, callList } = pluginMake({ dirList: { code: 0, message: '', data: { entryList: [{ name: 'a', isDir: true, size: 0, mtimeMs: 1 }], cursor: null, total: 1, path: '' } } });
	const host = directHostBuild({ plugin });
	await host.open('d1', { host: 'nas', port: 445, share: 'media', path: 'data', user: 'u', password: 'p', domain: '' });
	assert.deepEqual(callList[0].params, { driveId: 'd1', host: 'nas', port: 445, share: 'media', path: 'data', user: 'u', password: 'p', domain: '' });
	const listed = await host.source.dirList('d1', 'x', { limit: 1, cursor: undefined, isReverse: undefined });
	assert.equal(listed.code, 0);
	assert.deepEqual(callList[1], { method: 'dirList', params: { driveId: 'd1', path: 'x', limit: 1 } });
	assert.equal(host.source.kind, 'direct');
});

test('a plugin that throws is a drive that is not reached, never an exception', async () => {
	const { plugin } = pluginMake({ entryGet: new Error('not implemented') });
	const result = await directHostBuild({ plugin }).source.entryGet('d1', 'a');
	assert.equal(result.code, -4);
	assert.equal(result.data.reason, 'driveUnreached');
});

test('a refusal of the plugin is handed on as it is', async () => {
	const { plugin } = pluginMake({ textWrite: { code: -2, message: 'changed', data: { reason: 'fileChanged', entry: { name: 'a.txt' } } } });
	const result = await directHostBuild({ plugin }).source.textWrite('d1', 'a.txt', 'x', { base: { mtimeMs: 1, size: 2 } });
	assert.deepEqual(result, { code: -2, message: 'changed', data: { reason: 'fileChanged', entry: { name: 'a.txt' } } });
});

test('an upload is put at the address of the plugin, and its answer is the job', async () => {
	const { plugin } = pluginMake({ serverGet: { code: 0, message: '', data: { url: 'http://127.0.0.1:5000/tok' } }, entryGet: (params) => (params.path === 'a b/c/taken.txt' ? { code: 0, message: '', data: { entry: {} } } : { code: -3, message: 'nothing', data: { reason: 'entryMissing' } }) });
	const sentList = [];
	const xhrMake = () => {
		const request = {
			upload: {},
			open(method, url) { this.method = method; this.url = url; },
			send(body) {
				sentList.push({ method: this.method, url: this.url, body });
				this.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 3 });
				this.status = 200;
				this.responseText = JSON.stringify({ code: 0, message: '', data: { jobId: 'direct.abc' } });
				this.onload();
			},
		};
		return request;
	};
	const progressList = [];
	const result = await directHostBuild({ plugin, xhrMake }).source.upload('d1', 'a b/c', { name: 'new file.txt', size: 3 }, { onExist: 'rename', onProgress: (one) => progressList.push(one) });
	assert.equal(result.data.jobId, 'direct.abc');
	assert.equal(sentList[0].method, 'PUT');
	assert.equal(sentList[0].url, 'http://127.0.0.1:5000/tok/upload/d1/a%20b/c?name=new%20file.txt&onExist=rename');
	assert.deepEqual(progressList, [{ byteDone: 3, byteTotal: 3 }]);
	// a name that is taken is refused before a byte is sent, unless it is to be renamed or replaced
	const taken = await directHostBuild({ plugin, xhrMake }).source.upload('d1', 'a b/c', { name: 'taken.txt', size: 3 }, {});
	assert.equal(taken.code, -8);
	assert.equal(taken.data.reason, 'targetExists');
	assert.equal(sentList.length, 1);
});

test('a network that changed is told once it settled, and no more after stop', async () => {
	const { plugin, listenerList } = pluginMake();
	let count = 0;
	const stop = directHostBuild({ plugin }).changeListen(() => { count += 1; });
	await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal(listenerList.length, 1);
	listenerList[0].fn();
	listenerList[0].fn();
	await new Promise((resolve) => setTimeout(resolve, 1400));
	assert.equal(count, 1);
	stop();
	await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal(listenerList.length, 0);
});

// ------------------------------------------------------------------- the storage of the phone

test('the storage of the phone is a drive of the same source, with the id the package names', async () => {
	const { DEVICE_DRIVE_ID: packageId } = await import('../../../package/comp-mdx/file/file-format.js');
	const { DEVICE_DRIVE_ID } = await import('./direct-host.js');
	const { plugin, callList } = pluginMake({ dirList: { code: -8, message: 'allow it first', data: { reason: 'accessNeeded' } } });
	const host = directHostBuild({ plugin });
	assert.equal(DEVICE_DRIVE_ID, packageId);
	assert.equal(host.deviceHost.source, host.source);
	assert.deepEqual(host.deviceHost.drive, { driveId: 'device', name: 'This phone' });
	const refused = await host.deviceHost.source.dirList('device', '', {});
	assert.deepEqual(refused, { code: -8, message: 'allow it first', data: { reason: 'accessNeeded' } });
	assert.deepEqual(callList[0], { method: 'dirList', params: { driveId: 'device', path: '' } });
});

test('accessGet and accessAsk are calls of the plugin; a change of what is allowed is told until it is stopped', async () => {
	const { plugin, callList, listenerList } = pluginMake({
		accessGet: { code: 0, message: '', data: { isGranted: false, way: 'allFiles' } },
		accessAsk: { code: 0, message: '', data: { isGranted: true, way: 'allFiles' } },
	});
	const { deviceHost } = directHostBuild({ plugin });
	assert.equal((await deviceHost.accessGet()).data.isGranted, false);
	assert.equal((await deviceHost.accessAsk()).data.isGranted, true);
	assert.deepEqual(callList.map((one) => one.method), ['accessGet', 'accessAsk']);
	const toldList = [];
	const stop = deviceHost.accessListen((change) => toldList.push(change));
	await new Promise((resolve) => { setTimeout(resolve, 0); });
	assert.equal(listenerList[0].name, 'accessChange');
	listenerList[0].fn({ isGranted: true, way: 'allFiles' });
	assert.deepEqual(toldList, [{ isGranted: true }]);
	stop();
	await new Promise((resolve) => { setTimeout(resolve, 0); });
	assert.equal(listenerList.length, 0);
});

test('urlTake and urlPut hand the plugin the address and what goes with it, each a job', async () => {
	const { plugin, callList } = pluginMake({ urlTake: { code: 0, message: '', data: { jobId: 'direct.t1' } }, urlPut: { code: 0, message: '', data: { jobId: 'direct.p1' } } });
	const { source } = directHostBuild({ plugin });
	const taken = await source.urlTake('device', 'Download', { name: 'a.bin', url: 'https://bucket.invalid/k?sig', size: 12, onExist: 'rename' });
	assert.equal(taken.data.jobId, 'direct.t1');
	assert.deepEqual(callList[0], { method: 'urlTake', params: { driveId: 'device', path: 'Download', name: 'a.bin', url: 'https://bucket.invalid/k?sig', size: 12, onExist: 'rename' } });
	const put = await source.urlPut('device', 'Download/a.bin', { url: 'https://bucket.invalid/up', method: 'PUT', headerByName: { 'Content-Type': 'application/octet-stream' } });
	assert.equal(put.data.jobId, 'direct.p1');
	assert.deepEqual(callList[1], { method: 'urlPut', params: { driveId: 'device', path: 'Download/a.bin', url: 'https://bucket.invalid/up', method: 'PUT', headerByName: { 'Content-Type': 'application/octet-stream' } } });
	// what is left out is not sent: the phone takes the size from the address, and refuses a name that is taken
	await source.urlTake('device', '', { name: 'b.bin', url: 'https://bucket.invalid/k2' });
	assert.deepEqual(callList[2].params, { driveId: 'device', path: '', name: 'b.bin', url: 'https://bucket.invalid/k2' });
});
