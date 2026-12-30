import test from 'node:test';
import assert from 'node:assert/strict';
import { fileApiBuild } from './file-api.js';
import { nodeDir, nodeFile, transportMemoryBuild } from './file-api-memory.js';
import { deviceMemoryBuild } from './file-device-memory.js';
import { DEVICE_DRIVE_ID } from './file-format.js';
import { worldSample } from './file-sample.js';
import { sourceCloudBuild } from './file-source.js';
import { nameNumbered, transferRun } from './file-transfer.js';

function make() {
	const world = worldSample({ stepMs: 2 });
	const api = fileApiBuild(transportMemoryBuild(world));
	const cloud = sourceCloudBuild(api, { pollMs: 3, put: world.uploadPut });
	const device = deviceMemoryBuild({ cloudWorld: world, stepMs: 2, pollMs: 3, root: nodeDir('', [nodeDir('Download', [nodeFile('here.txt', 'already here\n')]), nodeDir('DCIM', [nodeFile('a.jpg', 'aaaa'), nodeDir('trip', [nodeFile('b.jpg', 'bb')])])]) });
	const item = (driveId, path, isDir = false, size = 0) => ({ driveId, path, name: path.split('/').pop(), isDir, entry: { name: path.split('/').pop(), isDir, size } });
	return { world, cloud, device, phone: device.deviceHost.source, item };
}

test('a name that is taken gets a number', () => {
	assert.equal(nameNumbered('a.txt', 2), 'a (2).txt');
	assert.equal(nameNumbered('folder', 3), 'folder (3)');
});

test('down: a file and a folder of a drive of the cloud arrive on the device, counted as they go', async () => {
	const { cloud, device, phone, item } = make();
	const seen = [];
	const ended = await transferRun({
		from: cloud, to: phone, target: { driveId: DEVICE_DRIVE_ID, path: 'Download' }, pollMs: 3,
		itemList: [item('drive-data', 'readme.txt', false, 70), item('drive-data', 'project', true)],
		onChange: (change) => seen.push(change),
	});
	assert.equal(ended.state, 'done');
	assert.deepEqual(ended.result.failList, []);
	assert.deepEqual(ended.result.pathList, ['Download/readme.txt', 'Download/project']);
	assert.ok(device.world.nodeAt(DEVICE_DRIVE_ID, 'Download/project/web-slide/README.md'));
	assert.ok(device.world.nodeAt(DEVICE_DRIVE_ID, 'Download/project/todo.txt'));
	const last = seen[seen.length - 1];
	assert.equal(last.itemDone, last.itemTotal);
	assert.equal(last.itemTotal, 8);   // readme, project, web-slide, its 2 files, rust-apps, its file, todo.txt
	assert.ok(last.byteDone > 0 && last.byteDone === last.byteTotal);
});

test('up: things of the device arrive on a drive of the cloud; a move takes them away from the device', async () => {
	const { world, cloud, device, phone, item } = make();
	const ended = await transferRun({ from: phone, to: cloud, target: { driveId: 'drive-data', path: 'empty' }, pollMs: 3, isMove: true, itemList: [item(DEVICE_DRIVE_ID, 'DCIM', true)] });
	assert.equal(ended.state, 'done');
	assert.deepEqual(ended.result.failList, []);
	assert.ok(world.nodeAt('drive-data', 'empty/DCIM/a.jpg'));
	assert.ok(world.nodeAt('drive-data', 'empty/DCIM/trip/b.jpg'));
	assert.equal(device.world.nodeAt(DEVICE_DRIVE_ID, 'DCIM'), null, 'what arrived whole is removed from where it was');
});

test('a name that is taken: refused and said, or numbered, or written over, as asked', async () => {
	const { cloud, device, phone, item } = make();
	const run = (onExist) => transferRun({ from: cloud, to: phone, target: { driveId: DEVICE_DRIVE_ID, path: 'Download' }, pollMs: 3, itemList: [{ ...item('drive-data', 'readme.txt', false, 70), name: 'here.txt' }], onExistOf: () => onExist });
	const refused = await run('refuse');
	assert.equal(refused.state, 'failed');
	assert.equal(refused.result.failList[0].reason, 'targetExists');
	const numbered = await run('rename');
	assert.deepEqual(numbered.result.pathList, ['Download/here (2).txt']);
	const replaced = await run('replace');
	assert.equal(replaced.state, 'done');
	assert.deepEqual(replaced.result.pathList, ['Download/here.txt']);
	assert.ok(device.world.nodeAt(DEVICE_DRIVE_ID, 'Download/here (2).txt'));
});

test('given up: what was not carried yet is not; a drive that refuses says so for each thing', async () => {
	const { cloud, phone, item } = make();
	const abort = new AbortController();
	const running = transferRun({ from: cloud, to: phone, target: { driveId: DEVICE_DRIVE_ID, path: 'Download' }, pollMs: 3, signal: abort.signal, itemList: [item('drive-media', 'many', true)], onChange: (change) => { if (change.itemDone >= 3) abort.abort(); } });
	assert.equal((await running).state, 'cancelled');
	// into a drive that is read only: every thing is refused, and the whole says so
	const refused = await transferRun({ from: phone, to: cloud, target: { driveId: 'drive-multi', path: '' }, pollMs: 3, itemList: [item('device', 'DCIM/a.jpg', false, 4)] });
	assert.equal(refused.state, 'failed');
	assert.equal(refused.result.failList.length, 1);
});
