import assert from 'node:assert/strict';
import test from 'node:test';
import { DIALOG_DRIVE_ADD, DIALOG_INSTALL, DIALOG_LINK_FOLDER, ManageStore } from './ManageStore.js';

// a made-up service of one space: what the store asks, answered as the contract says
// (@file-access-smb/doc/file-remote-data.md), each call kept in askedList
function apiMake() {
	const ok = (data = {}) => ({ code: 0, message: '', data });
	const world = {
		agentList: [{ agentId: 'a1', name: 'Agent', isOnline: true, timeSeenMs: 1, state: { locationList: [{ name: 'nas', host: '192.168.1.10', port: 445, user: 'me', isDirectOffered: true }], capability: { smb: { isSupported: true }, local: { isSupported: true, isWritable: false } } } }],
		driveList: [{ driveId: 'd1', name: 'Data', agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'Data', path: '' }, setting: { isEditable: false }, isAgentOnline: true, state: { state: 'ready' } }],
		linkList: [{ linkId: 'l1', token: 'tok1', target: { driveId: 'd1', path: 'a' }, permissionList: ['read'], state: 'active' }],
		isAgentTold: true,
	};
	const askedList = [];
	const asked = (name, ...args) => { askedList.push([name, ...args]); };
	const api = {
		world, askedList,
		instanceGet: async () => ok({ serviceId: 'svc' }),
		spaceGet: async () => { asked('spaceGet'); return ok({ agentList: world.agentList, driveList: world.driveList, limit: {}, timeMs: 1 }); },
		linkList: async (params) => { asked('linkList', params); return ok({ linkList: world.linkList, describe: {} }); },
		agentCreate: async (name) => { asked('agentCreate', name); const agent = { agentId: 'a2', name, isOnline: false, timeSeenMs: 0, state: null }; world.agentList = [...world.agentList, agent]; return ok({ agent, joinToken: 'join-a2' }); },
		agentJoinTokenGet: async (agentId) => ok({ joinToken: `join-${agentId}` }),
		agentRename: async (agentId, name) => { asked('agentRename', agentId, name); world.agentList = world.agentList.map((one) => (one.agentId === agentId ? { ...one, name } : one)); return ok({}); },
		agentRemove: async (agentId) => { asked('agentRemove', agentId); world.agentList = world.agentList.filter((one) => one.agentId !== agentId); return ok({}); },
		agentInfo: async (agentId) => { asked('agentInfo', agentId); return ok(world.agentList.find((one) => one.agentId === agentId)?.state ?? {}); },
		locationList: async (agentId) => { asked('locationList', agentId); return ok({ locationList: (world.agentList.find((one) => one.agentId === agentId)?.state?.locationList ?? []).map((one) => ({ ...one, hasPassword: true })) }); },
		locationSet: async (agentId, location) => {
			asked('locationSet', agentId, location);
			const agent = world.agentList.find((one) => one.agentId === agentId);
			const { password, ...kept } = location;
			agent.state = { ...agent.state, locationList: [...agent.state.locationList.filter((one) => one.name !== location.name), kept] };
			return ok({ location: kept });
		},
		locationRemove: async (agentId, name) => { asked('locationRemove', agentId, name); return ok({}); },
		lookList: async (agentId, access, path) => {
			asked('lookList', agentId, access, path);
			if (access.kind === 'smb' && access.share === 'nope') return { code: -4, message: 'the share nope does not answer', data: { reason: 'driveUnreached' } };
			return ok({ entryList: path ? [{ name: 'deep', isDir: true }] : [{ name: 'films', isDir: true }, { name: 'note.txt', isDir: false }], path });
		},
		driveCreate: async (params) => { asked('driveCreate', params); const drive = { driveId: 'd2', ...params, isAgentOnline: true, state: { state: 'unknown' } }; world.driveList = [...world.driveList, drive]; return ok({ drive, isAgentTold: world.isAgentTold, agentMessage: '' }); },
		driveSet: async (driveId, change) => {
			asked('driveSet', driveId, change);
			world.driveList = world.driveList.map((one) => (one.driveId === driveId ? { ...one, ...change, setting: { ...one.setting, ...(change.setting ?? {}) } } : one));
			return ok({ drive: world.driveList.find((one) => one.driveId === driveId), isAgentTold: world.isAgentTold, agentMessage: '' });
		},
		driveRemove: async (driveId) => { asked('driveRemove', driveId); world.driveList = world.driveList.filter((one) => one.driveId !== driveId); return ok({}); },
		driveCheck: async (driveId) => { asked('driveCheck', driveId); return ok({ isReached: true, message: '', isWritable: false }); },
		dirList: async (driveId, path, option) => { asked('dirList', driveId, path, option); return ok({ entryList: [{ name: 'sub', isDir: true, size: 0, mtimeMs: 1 }, { name: 'a.txt', isDir: false, size: 3, mtimeMs: 1 }], cursor: null, total: 2, path }); },
	};
	return api;
}

async function storeMake() {
	const api = apiMake();
	const goneList = [];
	const copiedList = [];
	const store = new ManageStore({ api, clipboardWrite: async (text) => { copiedList.push(text); } });
	// the place of the portal follows where the store goes, as the page does it
	store.goSet((at) => { goneList.push(at); store.placeApply(at); });
	await store.load();
	return { api, store, goneList, copiedList };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the space is read: agents, drives, and every link with its key', async () => {
	const { store } = await storeMake();
	assert.equal(store.status, 'ready');
	assert.deepEqual(store.treeItemList.map((one) => one.id), ['agent/a1', 'drive/d1']);
	assert.equal(store.linkList[0].key, 'svc.tok1');
	assert.equal(store.linkListOfDrive('d1').length, 1);
	assert.equal(store.linkListOfDrive('d9').length, 0);
});

test('a space that is not read says why', async () => {
	const api = apiMake();
	api.spaceGet = async () => ({ code: -9, message: 'offline', data: null });
	const store = new ManageStore({ api });
	await store.load();
	assert.equal(store.status, 'error');
	assert.match(store.refusal.text, /not reached/);
});

test('an agent is made with the next free name, and the way to install it is shown', async () => {
	const { api, store, goneList } = await storeMake();
	await store.agentAdd();
	assert.deepEqual(api.askedList.find((one) => one[0] === 'agentCreate'), ['agentCreate', 'Agent 2']);
	assert.equal(store.dialog.kind, DIALOG_INSTALL);
	assert.equal(store.dialog.joinToken, 'join-a2');
	assert.equal(goneList.at(-1), 'agent/a2');
	assert.equal(store.agentList.length, 2);
});

test('the place of an agent reads what it says of itself, and its places with whether a password is kept', async () => {
	const { store } = await storeMake();
	store.placeApply('agent/a1');
	await settle();
	assert.equal(store.agentDetailById.a1.state, 'ready');
	assert.equal(store.locationListOf('a1')[0].hasPassword, true);
});

test('a network place: kept with its password in what is handed over only when typed; direct mode alone changed', async () => {
	const { api, store } = await storeMake();
	await store.placeSave('a1', { name: 'office', host: '10.0.0.2', port: 445, user: 'u', domain: '', password: 'pw', isDirectOffered: true }, true);
	const made = api.askedList.find((one) => one[0] === 'locationSet');
	assert.equal(made[2].password, 'pw');
	assert.match(store.notice.text, /office is known/);
	await store.placeDirectSet('a1', store.locationListOf('a1').find((one) => one.name === 'nas'), false);
	const changed = api.askedList.filter((one) => one[0] === 'locationSet').at(-1)[2];
	assert.equal(changed.isDirectOffered, false);
	assert.equal('password' in changed, false);
	assert.equal(changed.host, '192.168.1.10');
	assert.equal(store.locationListOf('a1').find((one) => one.name === 'nas').isDirectOffered, false);
});

// the made-up service above answers no connectionList: a space of the version before. The network places
// its agents know stand for the connections, a place is named by its name, and looked into through its agent
test('a space of the version before: a new access point of a share of a place, the share typed, a folder walked to', async () => {
	const { api, store, goneList } = await storeMake();
	assert.equal(store.connection.isServed, false);
	assert.match(store.connection.changeWhy, /version before/);
	assert.deepEqual(store.connection.shownList.map((one) => [one.name, one.kind, one.isLegacy]), [['nas', 'smb', true]]);
	store.driveAddOpen();
	assert.equal(store.dialog.kind, DIALOG_DRIVE_ADD);
	assert.deepEqual(store.driveAddSourceList.map((one) => one.id), ['conn:place:a1:nas', 'local:a1']);
	// no connection is made there: the row of a new one is greyed, saying why
	assert.match(store.driveAddFlow.newWhy, /version before/);
	store.driveAddSet({ sourceId: 'conn:place:a1:nas' });
	// no share named yet: nothing is looked into
	assert.match(store.driveAddFlow.folderWhy, /share/);
	await store.browse([]);
	assert.equal(api.askedList.some((one) => one[0] === 'lookList'), false);

	await store.browse(['nope']);
	assert.equal(store.driveAdd.browse.state, 'error');
	assert.match(store.driveAdd.browse.message, /does not answer/);
	assert.match(store.driveAddFlow.folderWhy, /not read/);

	await store.browse(['/media/']);
	assert.deepEqual(api.askedList.filter((one) => one[0] === 'lookList').at(-1), ['lookList', 'a1', { kind: 'smb', location: 'nas', share: 'media', path: '' }, '']);
	// folders alone are listed, and the access point is named after where it is rooted
	assert.deepEqual(store.driveAdd.browse.entryList.map((one) => one.name), ['films']);
	assert.equal(store.driveAdd.name, 'media');
	await store.browse(['media', 'films']);
	assert.equal(store.driveAdd.name, 'films');
	assert.deepEqual(store.driveAddAccess, { kind: 'smb', location: 'nas', share: 'media', path: 'films' });

	// a name typed stays
	store.driveAddSet({ name: 'Films of home', isNameTyped: true, isEditable: true });
	await store.browse(['media']);
	assert.equal(store.driveAdd.name, 'Films of home');
	assert.equal(store.driveAddFlow.folderWhy, '');

	const result = await store.driveAddFinish();
	assert.equal(result.code, 0);
	assert.deepEqual(api.askedList.find((one) => one[0] === 'driveCreate')[1], { name: 'Films of home', agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'media', path: '' }, setting: { isEditable: true } });
	assert.equal(store.dialog, null);
	assert.equal(store.driveAdd, null);
	assert.equal(goneList.at(-1), 'drive/d2');
});

test('a new access point of a folder of the machine is looked into from its root', async () => {
	const { api, store } = await storeMake();
	store.driveAddOpen();
	store.driveAddSet({ sourceId: 'local:a1' });
	// the whole machine is no access point
	await store.browse([]);
	assert.match(store.driveAddFlow.folderWhy, /whole machine/);
	await store.browse(['srv']);
	assert.deepEqual(api.askedList.filter((one) => one[0] === 'lookList').at(-1), ['lookList', 'a1', { kind: 'local', path: '/' }, 'srv']);
	assert.deepEqual(store.driveAddAccess, { kind: 'local', path: '/srv' });
	assert.equal(store.driveAddFlow.folderWhy, '');
});

test('where an access point lies is changed: the questionnaire starts at its folder, and only its place is written', async () => {
	const { api, store } = await storeMake();
	store.driveAddOpen({ driveId: 'd1' });
	assert.equal(store.driveAdd.sourceId, 'conn:place:a1:nas');
	assert.deepEqual(store.driveAdd.partList, ['Data']);
	assert.equal(store.driveAdd.isLookAuto, true);
	assert.equal(store.driveAdd.stepStart, 'folder');
	await store.browse(['Data', 'films']);
	api.world.isAgentTold = false;
	await store.driveAddFinish();
	assert.deepEqual(api.askedList.find((one) => one[0] === 'driveSet'), ['driveSet', 'd1', { agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'Data', path: 'films' } }]);
	// an agent that was away is said
	assert.match(store.notice.text, /away/);
});

test('whether a drive is changed is a draft, written once by Save', async () => {
	const { api, store } = await storeMake();
	store.placeApply('drive/d1');
	assert.deepEqual(store.settingDraft, { isEditable: false, isDisabled: false });
	assert.equal(store.isSettingDirty, false);
	store.settingDraftSet({ isEditable: true });
	assert.equal(store.isSettingDirty, true);
	// the space asked again meanwhile keeps the draft
	await store.load({ isQuiet: true });
	assert.equal(store.settingDraft.isEditable, true);
	store.settingDraftCancel();
	assert.equal(store.isSettingDirty, false);
	store.settingDraftSet({ isEditable: true });
	await store.settingSave();
	assert.deepEqual(api.askedList.find((one) => one[0] === 'driveSet'), ['driveSet', 'd1', { setting: { isEditable: true } }]);
	assert.equal(store.driveShown.setting.isEditable, true);
	assert.equal(store.isSettingDirty, false);
	assert.match(store.notice.text, /editable/);
});

test('a drive is turned off and on: a draft written by Save on its page, at once from its menu', async () => {
	const { api, store } = await storeMake();
	store.placeApply('drive/d1');
	store.settingDraftSet({ isDisabled: true });
	assert.equal(store.isSettingDirty, true);
	await store.settingSave();
	assert.deepEqual(api.askedList.find((one) => one[0] === 'driveSet'), ['driveSet', 'd1', { setting: { isDisabled: true } }]);
	assert.equal(store.driveShown.setting.isDisabled, true);
	assert.match(store.notice.text, /turned off: nothing reads it/);
	assert.deepEqual(store.settingDraft, { isEditable: false, isDisabled: true });
	// both at once are one write
	store.settingDraftSet({ isDisabled: false, isEditable: true });
	await store.settingSave();
	assert.deepEqual(api.askedList.filter((one) => one[0] === 'driveSet').at(-1), ['driveSet', 'd1', { setting: { isEditable: true, isDisabled: false } }]);
	assert.match(store.notice.text, /in use again.*editable/);
	// the menu of a drive in the tree writes at once
	await store.driveDisabledSet('d1', true);
	assert.deepEqual(api.askedList.filter((one) => one[0] === 'driveSet').at(-1), ['driveSet', 'd1', { setting: { isDisabled: true } }]);
	assert.equal(store.driveGet('d1').setting.isDisabled, true);
	assert.equal(store.settingDraft.isDisabled, true);
	await store.driveDisabledSet('d1', false);
	assert.equal(store.driveGet('d1').setting.isDisabled, false);
});

test('a drive is checked, renamed and removed', async () => {
	const { api, store, goneList } = await storeMake();
	store.placeApply('drive/d1');
	await store.driveCheck('d1');
	assert.equal(store.checkById.d1.state, 'ready');
	assert.equal(store.checkById.d1.value.isWritable, false);
	await store.rename('drive', 'd1', '  Data of home ');
	assert.deepEqual(api.askedList.find((one) => one[0] === 'driveSet'), ['driveSet', 'd1', { name: 'Data of home' }]);
	await store.remove('drive', 'd1');
	assert.equal(store.driveList.length, 0);
	// the place shown was the drive: its agent is shown instead
	assert.equal(goneList.at(-1), 'agent/a1');
});

test('one write at a time, and a refusal is said and keeps what is shown', async () => {
	const { api, store } = await storeMake();
	api.agentRename = async () => ({ code: -8, message: 'not yours', data: { reason: 'x' } });
	const result = await store.rename('agent', 'a1', 'New');
	assert.equal(result.code, -8);
	assert.equal(store.notice.isError, true);
	assert.equal(store.notice.text, 'not yours');
	assert.equal(store.busy, '');
	let release;
	api.agentRename = () => new Promise((resolve) => { release = () => resolve({ code: 0, message: '', data: {} }); });
	const first = store.rename('agent', 'a1', 'One');
	const second = await store.rename('agent', 'a1', 'Two');
	assert.equal(second.code, -1);
	release();
	assert.equal((await first).code, 0);
});

test('a folder of a drive chosen for a new link: its folders listed as a page reads them, its dialog opened once', async () => {
	const { api, store } = await storeMake();
	store.placeApply('drive/d1');
	store.linkFolderOpen('d1');
	await settle();
	assert.equal(store.dialog.kind, DIALOG_LINK_FOLDER);
	assert.deepEqual(api.askedList.find((one) => one[0] === 'dirList').slice(0, 3), ['dirList', 'd1', '']);
	assert.deepEqual(store.dialog.browse.entryList.map((one) => one.name), ['sub']);
	await store.linkFolderBrowse(['sub']);
	store.linkFolderChoose();
	assert.equal(store.dialog, null);
	assert.deepEqual(store.linkFolderNew, { driveId: 'd1', path: 'sub', isIssueWanted: true });
	store.linkFolderIssueDone();
	assert.equal(store.linkFolderNew.isIssueWanted, false);
	// another place: the folder chosen is forgotten
	store.placeApply('');
	assert.equal(store.linkFolderNew, null);
});

test('what is copied is said', async () => {
	const { store, copiedList } = await storeMake();
	store.copy('abc', 'the join token');
	await settle();
	assert.deepEqual(copiedList, ['abc']);
	assert.equal(store.notice.text, 'Copied the join token.');
});
