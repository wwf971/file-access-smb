import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_ANYONE, bookmarkKeptMake, bookmarkKeptRead, driveKeptMake, driveKeptRead } from './file-keep.js';

const drive = {
	driveId: 'd1', name: 'Data', agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'Data', path: 'sub', password: 'never' }, setting: { isEditable: true, isDisabled: false, more: 1 },
	timeCreatedMs: 5, isAgentOnline: true, isEditable: true, state: { state: 'ready', message: '' },
	direct: { kind: 'smb', host: '192.168.1.10', port: 445, share: 'Data', path: '', user: 'me', domain: '', isOffered: true }, token: 'never',
};

test('only what a tile says is kept of a drive', () => {
	const kept = driveKeptMake({ owner: 'u1', driveList: [drive, { driveId: 'device', name: 'This phone', isDevice: true }, null], agentList: [{ agentId: 'a1', name: 'raspi 5', isOnline: true, state: { secret: 1 } }], timeMs: 9 });
	assert.deepEqual(kept, {
		owner: 'u1', timeMs: 9,
		driveList: [{
			driveId: 'd1', name: 'Data', agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'Data', path: 'sub' }, setting: { isEditable: true, isDisabled: false },
			timeCreatedMs: 5, isAgentOnline: true, isEditable: true, state: { state: 'ready', message: '' }, direct: null,
		}],
		agentList: [{ agentId: 'a1', name: 'raspi 5', isOnline: true }],
	});
	const text = JSON.stringify(kept);
	for (const word of ['never', '192.168.1.10', 'secret', 'This phone']) assert.ok(!text.includes(word), word);
	// a folder of the machine of an agent
	assert.deepEqual(driveKeptMake({ owner: 'u1', driveList: [{ driveId: 'd2', name: 'Scans', access: { kind: 'local', path: '/srv/scan' }, setting: { isDisabled: true } }], agentList: [] }).driveList[0].access, { kind: 'local', path: '/srv/scan' });
});

test('kept for an owner: read by that owner alone', () => {
	const kept = JSON.parse(JSON.stringify(driveKeptMake({ owner: 'u1', driveList: [drive, drive], agentList: [], timeMs: 9 })));
	assert.equal(driveKeptRead(kept, 'u1').driveList.length, 1, 'a drive listed twice is one');
	assert.equal(driveKeptRead(kept, 'u1').timeMs, 9);
	assert.equal(driveKeptRead(kept, 'u2'), null);
	assert.equal(driveKeptRead(kept, ''), null);
	assert.equal(driveKeptRead(null, 'u1'), null);
	assert.equal(driveKeptRead({ owner: 'u1' }, 'u1'), null);
	assert.equal(driveKeptMake({ owner: '', driveList: [drive], agentList: [] }), null, 'nothing is kept for nobody');
	// a place that signs nobody in keeps for whoever uses the device
	assert.equal(driveKeptRead(driveKeptMake({ owner: OWNER_ANYONE, driveList: [drive], agentList: [] }), OWNER_ANYONE).driveList.length, 1);
	// what a later version, or anything else, wrote into a drive is not read
	assert.equal(driveKeptRead({ owner: 'u1', driveList: [{ ...drive, direct: drive.direct, extra: 1 }], agentList: [] }, 'u1').driveList[0].direct, null);
});

test('the bookmarks kept', () => {
	const itemList = [{ id: 'b1', kind: 'place', name: 'project', driveId: 'd1', path: 'project', parentId: '' }, { id: '', kind: 'place' }];
	const kept = JSON.parse(JSON.stringify(bookmarkKeptMake({ owner: 'u1', itemList, version: 3 })));
	assert.deepEqual(bookmarkKeptRead(kept, 'u1'), { itemList: [{ id: 'b1', kind: 'place', name: 'project', parentId: '', driveId: 'd1', path: 'project' }], version: 3 });
	assert.equal(bookmarkKeptRead(kept, 'u2'), null);
	assert.equal(bookmarkKeptMake({ owner: '', itemList, version: 3 }), null);
});
