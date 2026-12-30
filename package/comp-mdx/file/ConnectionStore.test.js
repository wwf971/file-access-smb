import assert from 'node:assert/strict';
import test from 'node:test';
import { fileApiBuild } from './file-api.js';
import { transportMemoryBuild } from './file-api-memory.js';
import { CONFLICT_CHANGE, DIALOG_ADD, DIALOG_EXPORT, DIALOG_FOLDER_REMOVE, DIALOG_IMPORT, DIALOG_REMOVE, DIALOG_SECRET, IMPORT_DONE, IMPORT_PICK, IMPORT_SECRET, STATE_DIFFERS, STATE_NEW, STATE_SAME } from './ConnectionStore.js';
import { FileStore } from './FileStore.js';
import { SAMPLE_PASSWORD, worldSample } from './file-sample.js';

// The connections of an account, over the service kept in the memory of the page: the model the portal
// Files and the portal Manage both hold (ConnectionStore.js), here as the store of Files holds it.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (isDone, text) => {
	const end = Date.now() + 4000;
	while (!isDone()) {
		if (Date.now() > end) throw new Error(`not within 4 s: ${text}`);
		await wait(5);
	}
};

async function opened({ worldChange = null } = {}) {
	const world = worldSample({ stepMs: 4 });
	worldChange?.(world);
	const api = fileApiBuild(transportMemoryBuild(world));
	const savedList = [];
	const pickedList = [];
	const byKey = new Map();
	const store = new FileStore({
		jobPollMs: 5, api,
		host: {
			kind: 'page', directHost: null, deviceHost: null, keep: { get: (key) => byKey.get(key), set: (key, value) => byKey.set(key, value) }, fileSave: async () => ({ code: 0, message: '', data: null }),
			textSave: async (asked) => { savedList.push(asked); return { code: 0, message: '', data: { says: `${asked.fileList.length} written` } }; },
			textPick: async () => pickedList.splice(0), linkUrlBuild: () => '', backListen: () => () => {}, account: null,
		},
	});
	await store.load();
	return { world, api, store, model: store.connection, savedList, pickedList };
}

test('the connections of the account are read with the space, and stand as a tree: folders, connections, the machine of each agent', async () => {
	const { model, store } = await opened();
	assert.equal(model.isServed, true);
	assert.equal(model.changeWhy, '');
	assert.equal(model.addWhy, '');
	assert.deepEqual(model.treeItemList.map((item) => item.id), [
		'folder:office', 'folder:office/old', 'connection:conn-backup', 'connection:conn-dav', 'connection:conn-nas', 'connection:conn-scanner', 'machine:agent2', 'machine:agent1',
	]);
	assert.deepEqual(model.shownList.map((one) => [one.name, one.kind, one.state.state]), [['nas', 'smb', 'ready'], ['Scanner', 'ftp', 'ready'], ['Documents (WebDAV)', 'webdav', 'secretNeeded'], ['Backup', 'nfs', 'ready']]);
	// its access points; the folders of a machine need no connection
	assert.deepEqual(model.driveListOf(model.connectionGet('conn-nas')).map((one) => one.name), ['Data', 'media', 'Multimedia']);
	model.open('machine:agent2');
	assert.equal(model.isOpen, true);
	assert.deepEqual(model.selected.driveList.map((one) => one.name), ['Office scans']);
	// the back button: the page of a thing, then the view itself
	assert.equal(store.backPress(), true);
	assert.equal(model.selectedId, '');
	assert.equal(store.backPress(), true);
	assert.equal(model.isOpen, false);
	store.stop();
});

test('a folder is made at once with its name typed where it stands; things are renamed and put into folders, each change the answer of the service', async () => {
	const { model, world } = await opened();
	const path = await model.folderAdd('');
	assert.equal(path, 'Folder');
	assert.equal(model.renameAskId, 'folder:Folder');
	assert.deepEqual(world.connectionFolderList, ['Folder', 'office', 'office/old']);
	// its name typed: the folder is the same folder under another path
	await model.rename(model.treeItemGet('folder:Folder'), 'home');
	assert.deepEqual(world.connectionFolderList, ['home', 'office', 'office/old']);
	// a second one takes the next free name
	assert.equal(await model.folderAdd(''), 'Folder');
	assert.equal(await model.folderAdd(''), 'Folder 2');
	// a connection let go on a folder; renamed in its place
	await model.move(model.treeItemGet('connection:conn-nas'), { parentId: 'folder:home' });
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-nas').folder, 'home');
	assert.equal(model.treeItemGet('connection:conn-nas').parentId, 'folder:home');
	await model.rename(model.treeItemGet('connection:conn-nas'), ' NAS at home ');
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-nas').name, 'NAS at home');
	// a folder put into another: the connections in it follow
	await model.move(model.treeItemGet('folder:office'), { parentId: 'folder:home' });
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-scanner').folder, 'home/office');
	assert.deepEqual(world.connectionFolderList, ['Folder', 'Folder 2', 'home', 'home/office', 'home/office/old']);
	// back to the top of the tree
	await model.move(model.treeItemGet('connection:conn-nas'), { parentId: null });
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-nas').folder, '');
	// a name that is there, a folder into itself: said, nothing written
	const notices = [];
	model.given.noticeSet = (tone, text) => notices.push([tone, text]);
	await model.rename(model.treeItemGet('folder:Folder 2'), 'Folder');
	assert.match(notices.at(-1)[1], /already/);
	assert.deepEqual(world.connectionFolderList, ['Folder', 'Folder 2', 'home', 'home/office', 'home/office/old']);
	// a folder that holds nothing goes at once; one that holds something asks, and what it holds stands above
	model.folderRemoveAsk('Folder 2');
	await until(() => !model.folderList.includes('Folder 2') && !model.isAnyPending, 'the empty folder gone');
	assert.equal(world.connectionFolderList.includes('Folder 2'), false);
	model.folderRemoveAsk('home/office');
	assert.deepEqual([model.dialog.kind, model.dialog.connectionCount, model.dialog.folderCount], [DIALOG_FOLDER_REMOVE, 2, 1]);
	await model.folderRemove('home/office');
	assert.equal(model.dialog, null);
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-scanner').folder, 'home');
	assert.deepEqual(world.connectionFolderList, ['Folder', 'home', 'home/old']);
});

test('the page of a connection: its fields a draft written by Save, checked now, direct mode a state written at once', async () => {
	const { model, world } = await opened();
	model.open('connection:conn-nas');
	assert.equal(model.isDraftDirty, false);
	model.draftSet({ domain: 'WORKGROUP' });
	assert.equal(model.isDraftDirty, true);
	assert.deepEqual(model.draftPatch, { domain: 'WORKGROUP' });
	// renamed in the tree meanwhile: what was typed stays, what was not touched follows the connection
	await model.rename(model.treeItemGet('connection:conn-nas'), 'NAS');
	assert.equal(model.draft.value.name, 'NAS');
	assert.deepEqual(model.draftPatch, { domain: 'WORKGROUP' });
	// the space read again keeps the draft too
	model.spaceApply((await model.api.spaceGet()).data);
	assert.deepEqual(model.draftPatch, { domain: 'WORKGROUP' });
	// what cannot be kept is said, and not written
	model.draftSet({ host: '' });
	assert.match(model.draftWhy, /address of the machine/);
	assert.equal(await model.draftSave(), null);
	model.draftCancel();
	assert.equal(model.isDraftDirty, false);
	model.draftSet({ domain: 'WORKGROUP' });
	await model.draftSave();
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-nas').domain, 'WORKGROUP');
	assert.equal(model.isDraftDirty, false);
	// an address nothing answers at: saved, tried at once, and said
	model.draftSet({ host: '192.168.1.99' });
	await model.draftSave();
	await until(() => model.checkById['conn-nas']?.state === 'ready', 'checked');
	assert.equal(model.checkById['conn-nas'].detail, 'hostUnreached');
	assert.equal(model.connectionGet('conn-nas').state.state, 'unreached');
	model.draftSet({ host: '192.168.1.10' });
	await model.draftSave();
	const says = await model.check('conn-nas');
	assert.deepEqual([says.isReached, says.shareList], [true, ['Data', 'media', 'Multimedia']]);
	assert.equal(model.connectionGet('conn-nas').state.state, 'ready');
	await model.directSet('conn-nas', false);
	assert.equal(world.connectionList.find((one) => one.connectionId === 'conn-nas').isDirectOffered, false);
});

test('a password: asked at once where it is missing, typed once, handed to the agent in the secret of the call, kept nowhere on the page', async () => {
	const { model, world, store } = await opened();
	assert.equal(model.dialog, null);
	model.open('connection:conn-dav');
	// its agent keeps none for it: asked for when it is opened, once a visit
	assert.deepEqual([model.dialog.kind, model.dialog.connectionId], [DIALOG_SECRET, 'conn-dav']);
	model.dialogClose();
	model.select('');
	model.select('connection:conn-dav');
	assert.equal(model.dialog, null);
	// refused: said, and the connection says it is not reached
	const refused = await model.secretSet('conn-dav', 'guess');
	assert.equal(refused.isReached, false);
	assert.match(refused.text, /account or the password was refused/);
	assert.equal(model.connectionGet('conn-dav').state.state, 'unreached');
	const reached = await model.secretSet('conn-dav', SAMPLE_PASSWORD);
	assert.equal(reached.isReached, true);
	assert.equal(model.connectionGet('conn-dav').state.state, 'ready');
	// no parameter of a call, no state of the store and no answer holds it
	const everything = JSON.stringify([world.askedList, model.connectionList, model.checkById, model.dialog, model.draft, store.driveList, store.agentList]);
	assert.equal(everything.includes('guess'), false);
	assert.equal(everything.includes(SAMPLE_PASSWORD), false);
	assert.equal(world.secretOf('conn-dav'), SAMPLE_PASSWORD);
	// an agent that is away takes nothing: said, since the password is kept nowhere else
	world.agentAwaySet('agent1', true);
	const away = await model.secretSet('conn-dav', 'later');
	assert.match(away.text, /agent is away, so the password was not taken/);
	assert.equal(world.secretOf('conn-dav'), SAMPLE_PASSWORD);
});

test('a connection is removed: refused while an access point names it, unless they go with it', async () => {
	const { model, world, store } = await opened();
	model.open('connection:conn-nas');
	model.removeAsk('conn-nas');
	assert.deepEqual([model.dialog.kind, model.dialog.isDeep], [DIALOG_REMOVE, false]);
	const refused = await model.remove('conn-nas');
	assert.equal(refused.code, -8);
	assert.match(model.dialog.said, /Data, media, Multimedia are reached through it/);
	assert.equal(world.connectionList.some((one) => one.connectionId === 'conn-nas'), true);
	await model.remove('conn-nas', { isDeep: true });
	assert.equal(model.dialog, null);
	assert.equal(model.selectedId, '');
	assert.equal(model.connectionGet('conn-nas'), null);
	assert.deepEqual(world.driveList.map((one) => one.name), ['Office scans']);
	// Home follows: the space is read again
	await until(() => store.driveList.length === 1, 'the tiles gone');
	// one that nothing lies on goes alone
	await model.remove('conn-backup');
	assert.equal(world.connectionList.some((one) => one.connectionId === 'conn-backup'), false);
});

test('Export…: an item, several, or a folder, each written as a file of its own through the host; no password in any', async () => {
	const { model, savedList } = await opened();
	model.exportOpen(['connection:conn-nas']);
	assert.equal(model.dialog.kind, DIALOG_EXPORT);
	assert.deepEqual(model.exportFileList.map((one) => one.fileName), ['nas.connection.yaml']);
	await model.exportRun();
	assert.equal(model.dialog, null);
	assert.deepEqual(savedList[0].fileList.map((one) => one.name), ['nas.connection.yaml']);
	assert.match(savedList[0].fileList[0].text, /^kind: file-remote\.connection\nversion: 1\nname: nas\nfolder: ""\nagent: raspi 5\nconnection: \{ kind: smb, host: 192\.168\.1\.10, port: 445, user: me, domain: "", isDirectOffered: true \}\naccessPointList:\n {2}- \{ name: Data, share: Data, path: "", isEditable: true, isDisabled: false \}/);
	assert.equal(savedList[0].fileList[0].text.includes(SAMPLE_PASSWORD), false);
	// a folder: everything in it, ticked; a thing ticked beside it; a name of a file typed
	model.exportOpen(['folder:office']);
	assert.deepEqual(model.dialog.tickedIdList, ['connection:conn-dav', 'connection:conn-scanner']);
	assert.equal(model.exportTickOf(model.treeItemGet('folder:office')), true);
	model.exportTick(model.treeItemGet('machine:agent2'), true);
	model.exportTick(model.treeItemGet('connection:conn-dav'), false);
	assert.equal(model.exportTickOf(model.treeItemGet('folder:office')), 'some');
	model.exportNameSet('connection:conn-scanner', 'scanner of the office');
	assert.deepEqual(model.exportFileList.map((one) => one.fileName), ['scanner of the office.connection.yaml', "Folders of office box's machine.connection.yaml"]);
	// a name no disk takes is said, and nothing is written
	model.exportNameSet('connection:conn-scanner', 'a/b');
	assert.match(model.exportFileList[0].problem, /holds none of/);
	assert.equal(await model.exportRun(), null);
	model.exportNameSet('connection:conn-scanner', 'scanner');
	await model.exportRun();
	assert.deepEqual(savedList[1].fileList.map((one) => one.name), ['scanner.connection.yaml', "Folders of office box's machine.connection.yaml"]);
	assert.match(savedList[1].folderName, /^connections \d{4}-\d{2}-\d{2}$/);
	assert.match(savedList[1].fileList[1].text, /connection: \{ kind: local \}\naccessPointList:\n {2}- \{ name: Office scans, path: \/srv\/scan, isEditable: true, isDisabled: false \}/);
});

test('Import…: each file said against what is there, made with its access points, its password asked after; back as it was', async () => {
	const { model, world, store, savedList, pickedList } = await opened();
	model.exportOpen(['connection:conn-nas', 'connection:conn-scanner', 'machine:agent2']);
	await model.exportRun();
	const fileList = savedList[0].fileList;
	// the connection goes with its access points; then the files are taken in
	await model.remove('conn-nas', { isDeep: true });
	pickedList.push(...fileList, { name: 'broken.yaml', text: 'kind: nothing' });
	await model.importPick();
	assert.deepEqual([model.dialog.kind, model.dialog.phase], [DIALOG_IMPORT, IMPORT_PICK]);
	assert.deepEqual(model.dialog.rowList.map((row) => [row.fileName, model.importSaidOf(row).state, row.isTicked, row.agentId]), [
		['nas.connection.yaml', STATE_NEW, true, 'agent1'], ['Scanner.connection.yaml', STATE_SAME, false, 'agent1'], ["Folders of office box's machine.connection.yaml", STATE_SAME, false, 'agent2'], ['broken.yaml', '', false, ''],
	]);
	assert.match(model.dialog.rowList[3].why, /no file of a connection/);
	assert.equal(model.importWhy, '');
	await model.importRun();
	// made, with its three access points as they were (their names, read only or editable); its password is asked
	assert.equal(model.dialog.phase, IMPORT_SECRET);
	const made = model.importSecretConnection;
	assert.deepEqual([made.name, made.kind, made.agentId, made.state.state], ['nas', 'smb', 'agent1', 'secretNeeded']);
	assert.match(model.dialog.rowList[0].result.text, /Made, with 3 access points/);
	assert.deepEqual(world.driveList.filter((one) => one.access.connectionId === made.connectionId).map((one) => [one.name, one.access.share, one.setting.isEditable]), [['Data', 'Data', true], ['media', 'media', true], ['Multimedia', 'Multimedia', false]]);
	// a wrong one stays asked; the right one is tried at once
	await model.importSecretSet('wrong');
	assert.equal(model.dialog.phase, IMPORT_SECRET);
	assert.match(model.dialog.secretSaid, /refused/);
	await model.importSecretSet(SAMPLE_PASSWORD);
	assert.equal(model.dialog.phase, IMPORT_DONE);
	assert.equal(model.connectionGet(made.connectionId).state.state, 'ready');
	await until(() => store.driveList.some((one) => one.name === 'Data' && one.state?.state === 'ready'), 'the tiles there again');
	model.dialogClose();
	// taken in again: the same as here, nothing to take
	pickedList.push(fileList[0]);
	await model.importPick();
	assert.equal(model.importSaidOf(model.dialog.rowList[0]).state, STATE_SAME);
	assert.match(model.importWhy, /here already/);
	model.dialogClose();
	// different here: kept beside under its name with a number, or the one here made as the file says
	await model.api.connectionSet(made.connectionId, { host: '192.168.1.44' });
	await store.load();
	pickedList.push(fileList[0]);
	await model.importPick();
	assert.equal(model.importSaidOf(model.dialog.rowList[0]).state, STATE_DIFFERS);
	model.importConflictSet(CONFLICT_CHANGE);
	await model.importRun();
	assert.equal(model.dialog.rowList[0].result.state, 'changed');
	assert.equal(world.connectionList.find((one) => one.connectionId === made.connectionId).host, '192.168.1.10');
	assert.equal(world.connectionList.filter((one) => one.name === 'nas').length, 1);
	// changed: its password stays the one its agent keeps, none is asked
	assert.equal(model.dialog.phase, IMPORT_DONE);
	model.dialogClose();
	await model.api.connectionSet(made.connectionId, { host: '192.168.1.44' });
	await store.load();
	pickedList.push(fileList[0]);
	await model.importPick();
	await model.importRun();
	assert.match(model.dialog.rowList[0].result.text, /Made as nas 2, with 3 access points/);
	// its password left out: it says so until it is set
	assert.equal(model.dialog.phase, IMPORT_SECRET);
	model.importSecretSkip();
	assert.equal(model.dialog.phase, IMPORT_DONE);
	assert.equal(model.shownList.find((one) => one.name === 'nas 2').state.state, 'secretNeeded');
});

test('a new connection alone (New connection…): made, tried at once, kept in the list and chosen', async () => {
	const { model, world } = await opened();
	model.addOpen({ folder: 'office' });
	assert.equal(model.dialog.kind, DIALOG_ADD);
	const flow = model.add;
	flow.set({ kind: 'nfs' });
	flow.draftSet({ host: '192.168.1.10', export: 'volume1/backup', name: 'Second backup' });
	await flow.connect({});
	assert.equal(flow.isReached, true);
	const made = flow.finish();
	assert.equal(model.dialog, null);
	assert.equal(model.selectedId, `connection:${made.connectionId}`);
	assert.deepEqual([made.name, made.folder, made.kind, made.export], ['Second backup', 'office', 'nfs', '/volume1/backup']);
	// one that is not reached may be kept as it is: it says so in the list
	model.addOpen();
	flow.set({ kind: 'smb' });
	flow.draftSet({ host: '10.9.9.9', user: 'me' });
	await flow.connect({ password: 'x' });
	assert.equal(flow.isReached, false);
	const kept = flow.finish();
	assert.equal(model.connectionGet(kept.connectionId).state.state, 'unreached');
	// given up before Connect now: nothing was made
	const count = world.connectionList.length;
	model.addOpen();
	flow.set({ kind: 'ftp' });
	model.dialogClose();
	assert.equal(world.connectionList.length, count);
});

test('a space of the version before: the places its agents know stand for the connections, and what would change one is greyed, saying why', async () => {
	const { model, store, world } = await opened({ worldChange: (one) => { one.isConnectionServed = false; } });
	assert.equal(store.status, 'ready');
	assert.equal(model.isServed, false);
	assert.match(model.changeWhy, /version before/);
	assert.equal(model.addWhy, model.changeWhy);
	// the smb places of its agents, by their names; a drive names its place by its name
	assert.deepEqual(model.shownList.map((one) => [one.connectionId, one.name, one.isLegacy]), [['place:agent1:nas', 'nas', true]]);
	assert.deepEqual(store.driveGet('drive-data').access, { kind: 'smb', location: 'nas', share: 'Data', path: '' });
	assert.deepEqual(model.driveListOf(model.shownList[0]).map((one) => one.name), ['Data', 'media', 'Multimedia']);
	// nothing is made, moved or taken in: each says why
	const said = [];
	model.given.noticeSet = (tone, text) => said.push(text);
	model.addOpen();
	assert.equal(model.dialog, null);
	assert.equal(await model.folderAdd(''), null);
	await model.importPick();
	assert.deepEqual(said.map((text) => /version before/.test(text)), [true, true, true]);
	assert.equal(model.canChange(model.treeItemGet('connection:place:agent1:nas')), false);
	assert.equal(world.askedList.some((one) => one.api.startsWith('connection')), false);
	// an access point is still made on a place, as before: its share typed, looked into through its agent
	store.driveAddOpen();
	const add = store.driveAdd;
	assert.match(add.newWhy, /version before/);
	add.set({ sourceId: 'conn:place:agent1:nas' });
	await add.browse(['Data', 'project']);
	assert.deepEqual(add.access, { kind: 'smb', location: 'nas', share: 'Data', path: 'project' });
	const result = await add.finish();
	assert.equal(result.code, 0);
	assert.equal(store.driveList.some((one) => one.name === 'project'), true);
	store.stop();
});
