import test from 'node:test';
import assert from 'node:assert/strict';
import { fileApiBuild } from './file-api.js';
import { transportMemoryBuild, transportMemoryLinkBuild } from './file-api-memory.js';
import { SAMPLE_PASSWORD, worldSample } from './file-sample.js';
import { sourceCloudBuild } from './file-source.js';
import { cacheBuild } from './file-cache.js';
import { deviceMemoryBuild } from './file-device-memory.js';
import { nodeDir, nodeFile, worldMemoryBuild } from './file-api-memory.js';
import { placeOf } from './file-tab.js';
import { DIRECT_ON, FileStore, LINK_DRIVE_ID } from './FileStore.js';
import { KEEP_BOOKMARK, KEEP_DRIVE } from './file-keep.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (isDone, text) => {
	const end = Date.now() + 4000;
	while (!isDone()) {
		if (Date.now() > end) throw new Error(`not within 4 s: ${text}`);
		await wait(5);
	}
};

function keepMake() {
	const byKey = new Map();
	return { byKey, get: (key) => byKey.get(key), set: (key, value) => { byKey.set(key, JSON.parse(JSON.stringify(value ?? null))); } };
}

function make({ host = {}, keep = keepMake(), isLink = false, linkKey = '', cache = null, transportWrap = null } = {}) {
	const world = make.world ?? worldSample({ stepMs: 4 });
	const transport = isLink ? transportMemoryLinkBuild(world, linkKey) : transportMemoryBuild(world);
	const api = fileApiBuild(transportWrap ? transportWrap(transport) : transport);
	const saved = [];
	const store = new FileStore({
		jobPollMs: 5,
		api, sourceCloud: sourceCloudBuild(api, { pollMs: 5, put: world.uploadPut }),
		host: { kind: 'page', directHost: null, keep, fileSave: async (file) => { saved.push(file); return { code: 0, message: '', data: null }; }, linkUrlBuild: (key) => `https://x/?link=${key}`, backListen: () => () => {}, account: null, ...host },
		...(cache ? { cache } : {}),
	});
	return { world, api, store, keep, saved };
}

async function opened(option) {
	const made = make(option);
	await made.store.load();
	made.store.start();
	return made;
}

test('the space is read; a tab goes into a folder, back, and keeps its place on the device', async () => {
	const { store, keep } = await opened();
	assert.equal(store.status, 'ready');
	assert.equal(store.driveList.length, 4);
	assert.equal(store.tabList.length, 1);
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'the root read');
	assert.deepEqual(store.folderActive.entryList.slice(0, 3).map((entry) => entry.name), ['empty', 'Note', 'photo']);
	assert.ok(!store.folderActive.entryList.some((entry) => entry.name === '.config'));
	store.entryOpen('drive-data', 'project', { name: 'project', isDir: true });
	await until(() => store.folderActive?.status === 'ready' && store.placeActive.path === 'project', 'project read');
	assert.equal(store.at, 'drive-data/project');
	assert.ok(store.canBack);
	store.back();
	assert.equal(store.at, 'drive-data');
	store.forward();
	assert.equal(store.at, 'drive-data/project');
	assert.equal(keep.get('tab').tabList[0].path, 'project');
	assert.equal(store.recent.placeList[0].path, 'project');
	// the address of the portal changed (Back of the browser): the tab follows
	store.placeApply('drive-media/film');
	assert.equal(store.placeActive.driveId, 'drive-media');
	store.stop();
});

test('hidden things, the sort and paging of a folder', async () => {
	const { store } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.hiddenShownSet(true);
	await until(() => store.folderActive.entryList.some((entry) => entry.name === '.config'), 'hidden shown');
	store.viewSet({ sort: 'size', isReverse: true });
	await until(() => store.folderActive.status === 'ready' && store.folderActive.entryList.find((entry) => !entry.isDir)?.name === 'backup-2026-12.tar.gz', 'sorted by size');
	store.viewSet({ sort: 'name', isReverse: false });
	store.go(placeOf('drive-media', 'many'));
	await until(() => store.folderActive?.status === 'ready', 'many read');
	assert.equal(store.folderActive.total, 1300);
	assert.equal(store.folderActive.entryList.length, 500);
	await store.folderMore('drive-media', 'many');
	assert.equal(store.folderActive.entryList.length, 1000);
	store.filterSet('file-000');
	assert.equal(store.entryShownList.length, 10);
	await store.countNeed('drive-media', '', ['data', 'film']);
	store.stop();
});

test('nothing is changed while Edit is off, or on a drive that is read only', async () => {
	const { store, world } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	// Edit is on unless it was switched off; switched off, nothing is changed, and that is kept on the device
	assert.equal(store.canChangeHere, true);
	store.editingSet(false);
	assert.match(store.changeWhy('drive-data'), /Edit is off/);
	assert.equal((await store.folderCreate('drive-data', '', 'x')).code, -1);
	assert.equal(world.nodeAt('drive-data', 'x'), null);
	store.editingSet(true);
	// a drive that is read only is not changed whatever the switch says, and says why
	store.go(placeOf('drive-multi'));
	assert.equal(store.canChangeHere, false);
	assert.match(store.changeWhy('drive-multi'), /read only/);
	assert.match(store.editWhy, /read only/);
	store.go(placeOf('drive-data'));
	assert.equal(store.canChangeHere, true);
	assert.equal((await store.folderCreate('drive-data', '', 'a/b')).code, -1);
	assert.equal((await store.folderCreate('drive-data', '', 'made')).code, 0);
	assert.ok(store.folderActive.entryList.some((entry) => entry.name === 'made'));
	store.stop();
});

test('rename, delete as a job, and the folder read again when it ends', async () => {
	const { store, world } = await opened();
	store.go(placeOf('drive-data', 'project'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.editingSet(true);
	// a tab below the folder renamed follows it
	store.tabNew(placeOf('drive-data', 'project/web-slide'));
	assert.equal((await store.rename('drive-data', 'project/web-slide', 'slide')).code, 0);
	assert.equal(store.placeActive.path, 'project/slide');
	store.tabClose();
	await until(() => store.folderActive?.entryList.some((entry) => entry.name === 'slide'), 'renamed shown');
	store.selectToggle('todo.txt');
	store.selectToggle('rust-apps');
	assert.equal(store.selectedItemList.length, 2);
	store.deleteAsk(store.selectedItemList);
	assert.equal(store.dialog.kind, 'delete');
	await store.deleteRun(store.dialog.itemList);
	assert.equal(store.dialog, null);
	await until(() => store.jobList[0]?.state === 'done', 'the delete done');
	await until(() => store.folderActive.entryList.length === 1, 'the folder read again');
	assert.equal(world.nodeAt('drive-data', 'project/todo.txt'), null);
	assert.match(store.notice.text, /Deleted 2 items/);
	store.stop();
});

test('copied in one tab, pasted in another; names that clash are asked about; a group is gone once it is put', async () => {
	const { store, world } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.selectToggle('readme.txt');
	store.clipboardAdd('copy', store.selectedItemList);
	assert.equal(store.clipboardList.length, 1);
	const group = store.clipboardList[0];
	assert.equal(group.itemList.length, 1);
	assert.equal(store.clipboardFromText(group), 'Data');
	// Edit off: not pasted, saying why
	store.editingSet(false);
	assert.match(store.pasteWhyOf(group), /Edit is off/);
	store.editingSet(true);
	store.tabNew(placeOf('drive-data', 'Note'));
	await until(() => store.folderActive?.status === 'ready', 'Note read');
	assert.equal(store.pasteWhyOf(group), '');
	store.paste(group.id);
	await until(() => store.jobList[0]?.state === 'done', 'the copy done');
	await until(() => store.folderActive.entryList.some((entry) => entry.name === 'readme.txt'), 'pasted shown');
	assert.equal(store.clipboardList.length, 0, 'a group that was put no longer waits');
	// again: the name is there now
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.selectToggle('readme.txt');
	store.clipboardAdd('copy', store.selectedItemList);
	store.go(placeOf('drive-data', 'Note'));
	await until(() => store.folderActive?.status === 'ready', 'Note read again');
	store.paste(store.clipboardList[0].id);
	assert.equal(store.dialog.kind, 'clash');
	await store.pasteRun(store.dialog.groupId, { 'readme.txt': 'both' });
	await until(() => world.nodeAt('drive-data', 'Note/readme (2).txt') !== null, 'kept beside');
	// move: taken out of where it lay, and its group is gone after
	store.selectionClear();
	await until(() => store.folderActive.entryList.some((entry) => entry.name === 'readme (2).txt'), 'both shown');
	store.selectToggle('readme (2).txt');
	store.clipboardAdd('move', store.selectedItemList);
	assert.equal(store.isWaitingToMove('drive-data', 'Note/readme (2).txt'), true);
	assert.match(store.pasteWhyOf(store.clipboardList[0]), /in this folder already/);
	store.go(placeOf('drive-data', 'empty'));
	await until(() => store.folderActive?.status === 'ready', 'empty read');
	store.paste(store.clipboardList[0].id);
	await until(() => world.nodeAt('drive-data', 'empty/readme (2).txt') !== null, 'moved');
	await until(() => store.clipboardList.length === 0, 'the group gone');
	// another agent's drive: refused before anything is asked
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.selectToggle('readme.txt');
	store.clipboardAdd('copy', store.selectedItemList);
	store.go(placeOf('drive-office'));
	assert.match(store.pasteWhyOf(store.clipboardList[0]), /different agents/);
	store.stop();
});

test('several groups wait at once, each put where the person says; a thing waits in one group', async () => {
	const { store, world } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.selectToggle('readme.txt');
	store.clipboardAdd('copy', store.selectedItemList);
	store.go(placeOf('drive-data', 'project'));
	await until(() => store.folderActive?.status === 'ready', 'project read');
	store.selectToggle('todo.txt');
	store.clipboardAdd('move', store.selectedItemList);
	assert.deepEqual(store.clipboardList.map((group) => group.mode), ['copy', 'move']);
	assert.equal(store.clipboardFromText(store.clipboardList[1]), 'project in Data');
	// taken again, a thing leaves the group it was in
	store.selectToggle('todo.txt');
	store.clipboardAdd('copy', store.selectedItemList);
	assert.deepEqual(store.clipboardList.map((group) => `${group.mode}:${group.itemList[0].name}`), ['copy:readme.txt', 'copy:todo.txt']);
	const [first, second] = store.clipboardList;
	store.go(placeOf('drive-data', 'empty'));
	await until(() => store.folderActive?.status === 'ready', 'empty read');
	store.paste(second.id);
	await until(() => world.nodeAt('drive-data', 'empty/todo.txt') !== null, 'the second put');
	assert.deepEqual(store.clipboardList.map((group) => group.id), [first.id]);
	store.paste(first.id);
	await until(() => world.nodeAt('drive-data', 'empty/readme.txt') !== null, 'the first put');
	await until(() => store.clipboardList.length === 0, 'none waits');
	store.clipboardAdd('copy', [store.itemOf('drive-data', 'readme.txt', { name: 'readme.txt', isDir: false })]);
	store.clipboardDrop(store.clipboardList[0].id);
	assert.equal(store.clipboardList.length, 0);
	store.stop();
});

test('an upload: the bytes put, then the job of the agent; a clash asked', async () => {
	const { store, world } = await opened();
	store.go(placeOf('drive-data', 'empty'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.editingSet(true);
	const file = (name, body) => ({ name, size: body.length, type: 'text/plain', lastModified: 5, text: async () => body });
	store.upload([file('a.txt', 'hello'), file('b.txt', 'bye')]);
	await until(() => world.nodeAt('drive-data', 'empty/a.txt') && world.nodeAt('drive-data', 'empty/b.txt'), 'uploaded');
	await until(() => store.folderActive.entryList.length === 2, 'shown');
	assert.ok(store.jobList.every((job) => !job.isLocal));
	store.upload([file('a.txt', 'other')]);
	assert.equal(store.dialog.kind, 'clash');
	await store.uploadRun(store.dialog.fileList, { 'a.txt': 'replace' });
	await until(() => world.nodeAt('drive-data', 'empty/a.txt').data === 'other', 'replaced');
	store.stop();
});

test('a text read, edited, saved; changed elsewhere meanwhile: both shown, mine kept or theirs taken', async () => {
	const { store, world, api } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	await store.viewerOpen('drive-data', 'readme.txt', store.folderActive.entryList.find((entry) => entry.name === 'readme.txt'));
	assert.equal(store.viewer.status, 'ready');
	assert.match(store.viewer.text, /backed up/);
	store.editingSet(true);
	store.viewerTextSet('mine\n');
	assert.ok(store.viewerIsDirty);
	store.viewerClose();
	assert.equal(store.dialog.kind, 'discard');
	store.dialogClose();
	await store.viewerSave();
	assert.equal(world.nodeAt('drive-data', 'readme.txt').data, 'mine\n');
	assert.ok(!store.viewerIsDirty);
	// someone else writes it
	await api.textWrite('drive-data', 'readme.txt', 'theirs\n');
	store.viewerTextSet('mine again\n');
	await store.viewerSave();
	assert.equal(store.dialog.kind, 'conflict');
	assert.equal(store.dialog.textTheirs, 'theirs\n');
	assert.ok(store.dialog.hunkList.length > 0);
	await store.viewerSave({ isForced: true });
	assert.equal(world.nodeAt('drive-data', 'readme.txt').data, 'mine again\n');
	assert.equal(store.dialog, null);
	await api.textWrite('drive-data', 'readme.txt', 'theirs 2\n');
	store.viewerTextSet('x');
	await store.viewerSave();
	store.viewerTakeTheirs();
	assert.equal(store.viewer.text, 'theirs 2\n');
	assert.ok(!store.viewerIsDirty);
	store.stop();
});

test('a large file is brought by a job that says how far it is; a download saves it', async () => {
	const { store, saved } = await opened();
	store.go(placeOf('drive-media', 'film'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	const entry = store.folderActive.entryList.find((one) => one.name === 'clip.mov');
	const seen = [];
	const opening = store.viewerOpen('drive-media', 'film/clip.mov', entry);
	const media = () => store.mediaOf('drive-media', 'film/clip.mov');
	await until(() => { if (media()?.progress) seen.push(media().progress.byteDone); return media()?.status === 'ready'; }, 'brought');
	await opening;
	assert.ok(seen.length > 0);
	assert.ok(media().url);
	await store.download([store.itemOf('drive-media', 'film/clip.mov', entry)]);
	assert.equal(saved.length, 1);
	assert.equal(saved[0].name, 'clip.mov');
	assert.equal(store.downloadWhy([{ isDir: true }]) !== '', true);
	store.stop();
});

test('the agent away: the folder says so, and reads again when it is back', async () => {
	const { store, world } = await opened();
	world.agentAwaySet('agent1', true);
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'error', 'refused');
	assert.ok(store.folderActive.refusal.isAway);
	assert.match(store.folderActive.refusal.text, /does not answer/);
	world.agentAwaySet('agent1', false);
	store.refresh();
	await until(() => store.folderActive?.status === 'ready', 'read again');
	store.stop();
});

test('bookmarks: added, filed, ordered, kept with a version; another device met', async () => {
	const { store, world, api } = await opened();
	await until(() => store.bookmark.status === 'ready', 'bookmarks read');
	store.bookmarkPlaceAdd('drive-data', 'photo');
	await until(() => world.bookmark.itemList.length === 1, 'kept');
	const folderId = store.bookmarkFolderAdd('Work');
	await until(() => world.bookmark.itemList.length === 2, 'folder kept');
	store.bookmarkMove(store.bookmarkList[0].id, { parentId: folderId });
	await until(() => world.bookmark.itemList.find((one) => one.kind === 'place')?.parentId === folderId, 'filed');
	// another device adds one behind the store's back
	const theirs = [...world.bookmark.itemList, { id: 'zz', kind: 'place', name: 'theirs', parentId: '', driveId: 'drive-media', path: '' }];
	await api.bookmarkSet(theirs, world.bookmark.version);
	store.bookmarkPlaceAdd('drive-data', 'Note');
	await until(() => world.bookmark.itemList.length === 4, 'made again on theirs');
	assert.ok(world.bookmark.itemList.some((one) => one.id === 'zz'));
	assert.equal(store.bookmarkList.length, 4);
	store.bookmarkPlaceToggle('drive-data', 'Note');
	await until(() => world.bookmark.itemList.length === 3, 'removed');
	store.stop();
});

test('public links of a folder: made, changed, revoked, removed', async () => {
	const { store } = await opened();
	await store.linkPanelOpen({ driveId: 'drive-data', path: 'photo' });
	assert.equal(store.linkPanel.status, 'ready');
	await store.linkCreate({ isDeep: false, expire: { durationSec: 3600 }, note: 'for mum' });
	const link = store.linkPanel.linkList[0];
	assert.equal(store.linkStateOf(link), 'active');
	assert.match(store.linkUrlOf(link), /\?link=memory\./);
	await store.linkSet(link, { isDeep: true });
	assert.ok(store.linkPanel.linkList[0].permissionList.includes('deep'));
	await store.linkRevoke(store.linkPanel.linkList[0]);
	assert.equal(store.linkStateOf(store.linkPanel.linkList[0]), 'revoked');
	await store.linkPanelOpen();
	assert.equal(store.linkPanel.linkList.length, 1);
	await store.linkRemove(store.linkPanel.linkList[0]);
	assert.equal(store.linkPanel.linkList.length, 0);
	store.stop();
});

test('a link: one folder, read only; one that is not deep enters no folder', async () => {
	const world = worldSample({ stepMs: 4 });
	make.world = world;
	try {
		const owner = fileApiBuild(transportMemoryBuild(world));
		const made = await owner.linkCreate('drive-data', 'project', { permissionList: ['read'], expire: 'none' });
		const { store } = await opened({ isLink: true, linkKey: made.data.link.key });
		store.placeHeadSet(made.data.link.key);
		assert.equal(store.driveList[0].driveId, LINK_DRIVE_ID);
		assert.equal(store.link.name, 'project');
		await until(() => store.folderActive?.status === 'ready', 'the folder of the link read');
		assert.deepEqual(store.folderActive.entryList.map((entry) => entry.name), ['rust-apps', 'web-slide', 'todo.txt']);
		store.entryOpen(LINK_DRIVE_ID, 'web-slide', { name: 'web-slide', isDir: true });
		assert.equal(store.placeActive.path, '');
		assert.match(store.notice.text, /folder alone/);
		assert.equal(store.canChange(LINK_DRIVE_ID), false);
		assert.match(store.changeWhy(LINK_DRIVE_ID), /only reads/);
		await store.viewerOpen(LINK_DRIVE_ID, 'todo.txt', { name: 'todo.txt', isDir: false, size: 10 });
		assert.match(store.viewer.text, /landlord/);
		assert.equal(store.at, made.data.link.key);
		store.stop();
		// a deep one enters
		const deep = await owner.linkCreate('drive-data', 'project', { permissionList: ['read', 'deep'], expire: 'none' });
		const second = await opened({ isLink: true, linkKey: deep.data.link.key });
		second.store.placeHeadSet(deep.data.link.key);
		second.store.entryOpen(LINK_DRIVE_ID, 'web-slide', { name: 'web-slide', isDir: true });
		await until(() => second.store.folderActive?.status === 'ready' && second.store.placeActive.path === 'web-slide', 'entered');
		assert.equal(second.store.at, `${deep.data.link.key}/web-slide`);
		second.store.stop();
	} finally {
		make.world = null;
	}
});

test('direct mode: a drive whose share answers is opened with the sealed access, and falls back when it stops', async () => {
	const world = worldSample({ stepMs: 4 });
	make.world = world;
	try {
		world.directSeal = (drive, publicKey) => ({ key: publicKey, iv: '', data: JSON.stringify({ host: drive.direct.host, share: drive.direct.share, user: 'me', password: 'secret' }) });
		const openedList = [];
		let isNear = true;
		let isBroken = false;
		const cloud = sourceCloudBuild(fileApiBuild(transportMemoryBuild(world)));
		const direct = {
			...cloud, kind: 'direct',
			dirList: async (...argList) => (isBroken ? { code: -9, message: 'the share is gone', data: null } : cloud.dirList(...argList)),
		};
		const changeFnList = [];
		const directHost = {
			probe: async () => isNear,
			open: async (driveId, access) => { openedList.push({ driveId, access }); return { code: 0, message: '', data: null }; },
			close: () => {},
			source: direct,
			changeListen: (fn) => { changeFnList.push(fn); return () => {}; },
		};
		const made = make({ host: { kind: 'device', directHost } });
		const store = new FileStore({ jobPollMs: 5, api: made.api, host: made.store.host, sealKeyMake: async () => ({ publicKey: 'PUB', open: async (sealed) => JSON.parse(sealed.data) }) });
		await store.load();
		store.start();
		await until(() => store.directStateOf('drive-data') === DIRECT_ON && store.directStateOf('drive-media') === DIRECT_ON, 'direct on');
		assert.equal(store.directStateOf('drive-multi'), 'off');
		assert.equal(openedList[0].access.password, 'secret');
		assert.equal(store.sourceOf('drive-data').kind, 'direct');
		assert.equal(store.sourceOfAll(['drive-data', 'drive-multi']).kind, 'cloud');
		// the share stops answering in the middle: asked again the cloud way, no error
		isBroken = true;
		store.go(placeOf('drive-data'));
		await until(() => store.folderActive?.status === 'ready', 'read the cloud way');
		assert.equal(store.directStateOf('drive-data'), 'off');
		// the network changed and the disk is near again
		isBroken = false;
		changeFnList[0]();
		await until(() => store.directStateOf('drive-data') === DIRECT_ON, 'direct again');
		// turned off for one drive on this device
		store.directToggle('drive-data');
		assert.equal(store.directStateOf('drive-data'), 'off');
		assert.equal(made.keep.get('direct').offByDrive['drive-data'], true);
		isNear = false;
		changeFnList[0]();
		await until(() => store.directStateOf('drive-media') === 'off', 'away from home');
		store.stop();
	} finally {
		make.world = null;
	}
});

test('a copy that found a name taken behind its back is asked again: kept beside, or written over', async () => {
	const { store, world, api } = await opened();
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	store.editingSet(true);
	store.selectToggle('readme.txt');
	store.clipboardSet('copy', store.selectedItemList);
	store.go(placeOf('drive-data', 'empty'));
	await until(() => store.folderActive?.status === 'ready', 'empty read');
	// another device puts a file of that name there after the folder was read
	await api.textWrite('drive-data', 'empty/readme.txt', 'theirs\n', { isNew: true });
	store.paste();
	await until(() => store.jobList[0]?.state === 'failed' || store.jobList[0]?.result?.failList?.length, 'refused by the name');
	const job = store.jobList[0];
	assert.equal(store.jobClashListOf(job).length, 1);
	await store.jobAgain(job.jobId, 'rename');
	await until(() => world.nodeAt('drive-data', 'empty/readme (2).txt') !== null, 'kept beside');
	assert.equal(world.nodeAt('drive-data', 'empty/readme.txt').data, 'theirs\n');
	store.stop();
});

// a cache whose bytes are "read" without a network: every address is kept under a made-up address of the page
function cacheMake() {
	const fetched = [];
	let seq = 0;
	const cache = cacheBuild({
		storage: null,
		fetchFn: async (url) => { fetched.push(url); return new Response(`bytes of ${url}`); },
		objectUrlMake: () => { seq += 1; return `blob:kept-${seq}`; }, objectUrlDrop: () => {},
	});
	return { cache, fetched };
}

test('a picture shown comes from what the device kept; the ones beside it are made ready ahead; ↻ reads it again', async () => {
	const world = worldSample({ stepMs: 4, mediaList: ['a.png', 'b.jpg', 'c.png', 'd.png'].map((name, index) => nodeFile(name, `picture ${name}`, { mtimeMs: 1000 + index, type: 'image/png' })) });
	make.world = world;
	try {
		const { cache, fetched } = cacheMake();
		const { store } = await opened({ cache });
		store.go(placeOf('drive-data', 'photo'));
		await until(() => store.folderActive?.status === 'ready', 'photo read');
		const entryOf = (name) => store.folderActive.entryList.find((entry) => entry.name === name);
		const media = (name) => store.mediaOf('drive-data', `photo/${name}`);
		const urlAskCount = () => world.askedList.filter((asked) => asked.api === 'fileUrlGet').length;
		await store.viewerOpen('drive-data', 'photo/b.jpg', entryOf('b.jpg'));
		await until(() => media('b.jpg')?.status === 'ready' && media('a.png')?.status === 'ready' && media('c.png')?.status === 'ready', 'the one shown and those beside it ready');
		assert.equal(media('b.jpg').isKept, true);
		assert.match(media('b.jpg').url, /^blob:kept-/);
		assert.deepEqual(store.viewerSiblingList.map((entry) => entry.name), ['a.png', 'b.jpg', 'c.png', 'd.png'], 'the pictures of the folder, the file that is none left out');
		assert.equal(store.viewerNear(1).name, 'c.png');
		assert.equal(urlAskCount(), 3);
		// a step: the one beside is shown at once, from what was made ready; the next one is made ready
		assert.equal(store.viewerStep(1), true);
		assert.equal(store.viewer.name, 'c.png');
		assert.equal(media('c.png').status, 'ready');
		await until(() => media('d.png')?.status === 'ready', 'the next one ready');
		assert.equal(urlAskCount(), 4);
		// back, and again later (the viewer closed and opened): nothing is asked of the drive
		store.viewerStep(-1);
		store.viewerClose();
		store.mediaByKey.clear();
		await store.viewerOpen('drive-data', 'photo/b.jpg', entryOf('b.jpg'));
		await until(() => media('b.jpg')?.status === 'ready', 'shown again');
		assert.equal(urlAskCount(), 4, 'what the device kept is not asked again');
		assert.equal(fetched.length, 4);
		// past either end there is no step
		store.viewerStep(-1);
		assert.equal(store.viewerStep(-1), false);
		// ↻: dropped and asked anew
		store.viewerReload();
		await until(() => urlAskCount() === 5 && media('a.png')?.status === 'ready', 'read again from the disk');
		assert.equal(world.askedList.filter((asked) => asked.api === 'fileUrlGet').pop().params.isRefreshed, true);
		store.stop();
	} finally {
		make.world = null;
	}
});

test('a text read is kept, and not asked again until the file changes or it is read again', async () => {
	const { cache } = cacheMake();
	const { store, world, api } = await opened({ cache });
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read');
	const textAskCount = () => world.askedList.filter((asked) => asked.api === 'textGet').length;
	const entry = () => store.folderActive.entryList.find((one) => one.name === 'readme.txt');
	await store.viewerOpen('drive-data', 'readme.txt', entry());
	await until(() => store.viewer?.status === 'ready', 'shown');
	await new Promise((resolve) => setTimeout(resolve, 5));
	store.viewerClose();
	await store.viewerOpen('drive-data', 'readme.txt', entry());
	assert.equal(store.viewer.status, 'ready');
	assert.equal(textAskCount(), 1, 'the second time from what was kept');
	store.viewerClose();
	// changed on the disk: the folder lists another state of it, which is asked
	await api.textWrite('drive-data', 'readme.txt', 'another text\n', {});
	await store.folderLoad('drive-data', '');
	await store.viewerOpen('drive-data', 'readme.txt', entry());
	await until(() => store.viewer?.status === 'ready', 'shown anew');
	assert.equal(store.viewer.text, 'another text\n');
	assert.equal(textAskCount(), 2);
	store.stop();
});

test('the storage of the device is a drive: listed, allowed once, and things are carried to and from the drives of the account', async () => {
	const world = worldSample({ stepMs: 3 });
	make.world = world;
	try {
		const device = deviceMemoryBuild({ cloudWorld: world, stepMs: 3, pollMs: 3, isGranted: false, root: nodeDir('', [nodeDir('Download', []), nodeDir('DCIM', [nodeFile('shot.jpg', 'jpeg bytes')])]) });
		const { store } = await opened({ host: { kind: 'device', deviceHost: device.deviceHost } });
		assert.equal(store.driveList[store.driveList.length - 1].driveId, 'device');
		assert.equal(store.driveGet('device').isDevice, true);
		await until(() => store.deviceAccess === 'needed', 'said that the app is not let in yet');
		store.go(placeOf('device'));
		await until(() => store.folderActive?.status === 'error', 'refused');
		assert.equal(store.folderActive.refusal.reason, 'accessNeeded');
		await store.deviceAccessAsk();
		assert.equal(store.deviceAccess, 'granted');
		await until(() => store.folderActive?.status === 'ready', 'listed once allowed');
		assert.deepEqual(store.folderActive.entryList.map((entry) => entry.name), ['DCIM', 'Download']);
		assert.equal(store.directWhyNot(store.driveGet('device')) !== '', true);
		// a file of a drive of the account is copied, and put into a folder of the device: carried by the page
		store.go(placeOf('drive-data'));
		await until(() => store.folderActive?.status === 'ready', 'Data read');
		store.selectToggle('readme.txt');
		store.selectToggle('project');
		store.clipboardAdd('copy', store.selectedItemList);
		store.go(placeOf('device', 'Download'));
		await until(() => store.folderActive?.status === 'ready', 'Download read');
		assert.equal(store.wayOf(['device', 'drive-data']), 'carry');
		assert.equal(store.pasteWhyOf(store.clipboardList[0]), '');
		store.paste(store.clipboardList[0].id);
		await until(() => store.jobList[0]?.state === 'done', 'carried down');
		assert.ok(device.world.nodeAt('device', 'Download/readme.txt'));
		assert.ok(device.world.nodeAt('device', 'Download/project/web-slide/README.md'));
		assert.match(store.notice.text, /Copied 2 items/);
		await until(() => store.folderActive.entryList.length === 2, 'the folder of the device read again');
		// a picture of the device is moved to a drive of the account
		store.go(placeOf('device', 'DCIM'));
		await until(() => store.folderActive?.status === 'ready', 'DCIM read');
		store.selectToggle('shot.jpg');
		store.clipboardAdd('move', store.selectedItemList);
		store.go(placeOf('drive-data', 'empty'));
		await until(() => store.folderActive?.status === 'ready', 'empty read');
		store.paste(store.clipboardList[0].id);
		await until(() => world.nodeAt('drive-data', 'empty/shot.jpg') !== null && device.world.nodeAt('device', 'DCIM/shot.jpg') === null, 'carried up, and gone from the device');
		// within the device: its own engine does it (one entryCopy)
		assert.equal(store.wayOf(['device']), 'native');
		store.stop();
	} finally {
		make.world = null;
	}
});

// ------------------------------------------------------------------ the drives themselves

test('a file access point is made from Home by the questionnaire: a connection chosen, its shares listed, a folder walked to, the tile listed as the service answered it', async () => {
	const { store, api } = await opened();
	assert.equal(store.driveAddWhy, '');
	store.driveAddOpen();
	assert.equal(store.dialog.kind, 'driveAdd');
	const add = store.driveAdd;
	// what it may lie on: the connections of the account, each said with its agent, then the machine of every agent
	assert.deepEqual(add.sourceList.map((one) => one.id), ['conn:conn-nas', 'conn:conn-scanner', 'conn:conn-dav', 'conn:conn-backup', 'local:agent1', 'local:agent2']);
	assert.equal(add.sourceList[0].state.label, 'Ready');
	assert.equal(add.sourceList[2].state.label, 'Password needed');
	assert.equal(add.newWhy, '');
	assert.match(add.folderWhy, /Choose what it lies on/);
	add.set({ sourceId: 'conn:conn-nas' });
	// the shares the account sees: its agent connects now
	await add.browse([]);
	assert.deepEqual(add.value.browse.entryList.map((entry) => entry.name), ['Data', 'media', 'Multimedia']);
	assert.match(add.folderWhy, /Choose a shared folder/);
	// a share the disk does not have, typed: said in a sentence, nothing is made of it
	await add.browse(['nowhere']);
	assert.equal(add.value.browse.state, 'error');
	assert.match(add.value.browse.message, /the folder named is not there/);
	await add.browse(['Data']);
	assert.deepEqual(add.value.browse.entryList.map((entry) => entry.name), ['empty', 'Note', 'photo', 'project']);
	assert.equal(add.folderWhy, '');
	assert.equal(add.value.name, 'Data');
	await add.browse(['Data', 'project']);
	assert.equal(add.value.name, 'project');
	assert.deepEqual(add.access, { kind: 'smb', connectionId: 'conn-nas', share: 'Data', path: 'project' });
	add.set({ name: 'Work', isNameTyped: true });
	const finishing = add.finish();
	// pending until the service answered
	assert.equal(add.isBusy, true);
	const result = await finishing;
	assert.equal(result.code, 0);
	assert.equal(add.isBusy, false);
	assert.equal(store.dialog, null);
	assert.equal(add.value, null);
	const made = store.driveList.find((drive) => drive.name === 'Work');
	assert.ok(made);
	assert.equal(made.isEditable, false);
	assert.deepEqual(made.setting, { isEditable: false, isDisabled: false });
	assert.match(store.notice.text, /file access point Work was made/);
	// the place is not left: Home still, the new one among the others
	assert.equal(store.at, '');
	assert.equal(store.driveList.length, 5);
	// and it is the folder it was made of: a second access point on the same connection, at a sub-folder
	store.go(placeOf(made.driveId));
	await until(() => store.folderActive?.status === 'ready', 'the new access point read');
	assert.deepEqual(store.folderActive.entryList.map((entry) => entry.name), ['rust-apps', 'web-slide', 'todo.txt']);
	assert.equal(store.connection.driveListOf(store.connection.connectionGet('conn-nas')).length, 4);
	// the space at the service holds it: another device reads it too
	assert.ok((await api.spaceGet()).data.driveList.some((drive) => drive.driveId === made.driveId));
	// given up: the questionnaire and its dialog go together, by the back button too
	store.go(placeOf(''));
	store.driveAddOpen();
	assert.equal(store.backPress(), true);
	assert.equal(store.dialog, null);
	assert.equal(add.value, null);
	store.stop();
});

test('an access point that the service refuses stays asked in the questionnaire, which says why', async () => {
	const { store, api } = await opened();
	store.driveAddOpen();
	const add = store.driveAdd;
	add.set({ sourceId: 'local:agent1' });
	await add.browse(['srv', 'files']);
	api.driveCreate = async () => ({ code: -10, message: 'the space holds as many drives as it may (20)', data: { limit: 'driveCountMax' } });
	const result = await add.finish();
	assert.equal(result.code, -10);
	assert.equal(store.dialog.kind, 'driveAdd');
	assert.match(add.refusal, /as many file access points as it may/);
	assert.equal(store.driveList.length, 4);
	store.stop();
});

test('the user\'s own case: an SMB disk added by typing its address, its account and its password, then choosing a share', async () => {
	const { store, world } = await opened();
	const countBefore = world.connectionList.length;
	store.driveAddOpen();
	const add = store.driveAdd;
	add.set({ sourceId: 'new' });
	const flow = add.connectionAdd;
	assert.equal(flow.value.agentId, 'agent1');
	// a kind the machine of the agent lacks what it needs for is greyed, with the reason its capability gives
	flow.set({ agentId: 'agent2' });
	const nfs = flow.kindOptionList.find((one) => one.kind === 'nfs');
	assert.equal(nfs.isDisabled, true);
	assert.match(nfs.why, /no NFS client/);
	flow.set({ agentId: 'agent1' });
	assert.equal(flow.kindOptionList.every((one) => !one.isDisabled), true);
	flow.set({ kind: 'smb' });
	assert.match(flow.why, /address of the machine/);
	flow.draftSet({ host: '192.168.1.10' });
	assert.match(flow.why, /account/);
	flow.draftSet({ user: 'me' });
	assert.equal(flow.why, '');
	assert.equal(flow.nameDefault, '192.168.1.10');
	// the same address as the same account is a connection already: said, before a second one is made
	assert.equal(flow.sameConnection.connectionId, 'conn-nas');
	flow.draftSet({ user: 'someone-else' });
	assert.equal(flow.sameConnection, null);
	flow.draftSet({ user: 'me' });
	assert.equal(add.source, null);
	// a wrong password: the connection is made, its agent connects at once, and what is wrong is said
	const wrong = await flow.connect({ password: 'not-it' });
	assert.equal(wrong.code, 0);
	assert.equal(flow.value.check.isReached, false);
	assert.equal(flow.value.check.detail, 'accountRefused');
	assert.match(flow.value.check.text, /account or the password was refused/);
	assert.equal(flow.isReached, false);
	assert.equal(add.source, null);
	const made = flow.value.made;
	assert.ok(made.connectionId);
	assert.equal(world.connectionList.length, countBefore + 1);
	// the password rode in the secret of the call: no parameter, no store, no row holds it
	assert.equal(JSON.stringify(world.askedList).includes('not-it'), false);
	assert.equal(JSON.stringify(flow.value).includes('not-it'), false);
	assert.equal(JSON.stringify(store.connection.connectionList).includes('not-it'), false);
	assert.equal(world.secretOf(made.connectionId), 'not-it');
	// typed again: the same connection is changed, not a second one made
	await flow.connect({ password: SAMPLE_PASSWORD });
	assert.equal(world.connectionList.length, countBefore + 1);
	assert.equal(flow.isReached, true);
	assert.match(flow.value.check.text, /It shares 3 folders: Data, media, Multimedia/);
	assert.equal(store.connection.connectionGet(made.connectionId).state.state, 'ready');
	// the address changed since: it is tried again before anything goes on
	flow.draftSet({ host: '192.168.1.44' });
	assert.equal(flow.isChanged, true);
	assert.equal(flow.isReached, false);
	await flow.connect({});
	assert.equal(flow.value.check.detail, 'hostUnreached');
	assert.match(flow.value.check.text, /Nothing answers at that address/);
	flow.draftSet({ host: '192.168.1.10' });
	await flow.connect({});
	assert.equal(flow.isReached, true);
	// then a share chosen among those listed, and the access point made
	assert.equal(add.source.connectionId, made.connectionId);
	await add.browse([]);
	assert.deepEqual(add.value.browse.entryList.map((entry) => entry.name), ['Data', 'media', 'Multimedia']);
	await add.browse(['media']);
	assert.equal(add.value.name, 'media');
	add.set({ isEditable: true });
	const result = await add.finish();
	assert.equal(result.code, 0);
	const drive = store.driveList.find((one) => one.access?.connectionId === made.connectionId);
	// (an smb drive as it is answered also says location: the name of its connection, what the version before read there)
	assert.deepEqual(drive.access, { kind: 'smb', connectionId: made.connectionId, location: '192.168.1.10', share: 'media', path: '' });
	assert.equal(drive.isEditable, true);
	// the connection stays, with its access point
	assert.equal(world.connectionList.length, countBefore + 1);
	assert.equal(store.connection.driveListOf(store.connection.connectionGet(made.connectionId)).length, 1);
	store.stop();
});

test('a new connection given up: one never reached is taken back, one reached is kept and said', async () => {
	const { store, world } = await opened();
	const countBefore = world.connectionList.length;
	store.driveAddOpen();
	const add = store.driveAdd;
	add.set({ sourceId: 'new' });
	add.connectionAdd.set({ kind: 'ftp' });
	add.connectionAdd.draftSet({ host: '192.168.1.9', user: 'scan' });
	await add.connectionAdd.connect({ password: 'wrong' });
	assert.equal(world.connectionList.length, countBefore + 1);
	store.dialogClose();
	await until(() => world.connectionList.length === countBefore, 'the connection taken back');
	assert.equal(store.connection.connectionList.length, countBefore);
	// reached, then given up before an access point was made: kept
	store.driveAddOpen();
	add.set({ sourceId: 'new' });
	add.connectionAdd.set({ kind: 'ftp' });
	add.connectionAdd.draftSet({ host: '192.168.1.9', user: 'scan', name: 'Scans' });
	await add.connectionAdd.connect({ password: SAMPLE_PASSWORD });
	assert.equal(add.connectionAdd.isReached, true);
	// an ftp connection has no share: its root is looked into, and may be the access point
	await add.browse([]);
	assert.deepEqual(add.value.browse.entryList.map((entry) => entry.name), ['archive', 'incoming']);
	assert.equal(add.folderWhy, '');
	assert.deepEqual(add.access.path, '');
	store.dialogClose();
	assert.equal(world.connectionList.length, countBefore + 1);
	assert.match(store.notice.text, /The connection Scans is kept/);
	store.stop();
});

test('no agent yet, or none that answers: Add a drive says so and what to do, in words that hold where it runs', async () => {
	const world = worldMemoryBuild({ stepMs: 4 });
	make.world = world;
	try {
		const { store } = await opened();
		assert.match(store.driveAddWhy, /has none yet/);
		// a browser page without a way to Manage, and the app, name the web page
		assert.match(store.driveAddWhy, /portal Manage of the web page/);
		store.driveAddOpen();
		assert.equal(store.dialog, null);
		assert.match(store.notice.text, /has none yet/);
		store.stop();
		const device = await opened({ host: { kind: 'device' } });
		assert.match(device.store.driveAddWhy, /on the web page \(the app shows the files alone\)/);
		device.store.stop();
		// a page that holds the portal Manage hands the way to it
		const openedList = [];
		const page = await opened({ host: { manageOpen: () => openedList.push('manage') } });
		assert.equal(page.store.canManageOpen, true);
		assert.match(page.store.driveAddWhy, /install it in Manage;/);
		page.store.manageOpen();
		assert.deepEqual(openedList, ['manage']);
		// an agent that is away looks into no folder
		world.agentAdd('a1', 'raspi');
		world.agentAwaySet('a1', true);
		await page.store.load();
		assert.match(page.store.driveAddWhy, /No agent at home answers now/);
		world.agentAwaySet('a1', false);
		await page.store.load();
		assert.equal(page.store.driveAddWhy, '');
		page.store.stop();
	} finally {
		make.world = null;
	}
});

test('a drive turned off: listed, entered by nothing, refused everywhere; its tabs go Home; turned on again', async () => {
	const { store, world, api } = await opened();
	const owner = api;
	const link = (await owner.linkCreate('drive-data', 'project', { permissionList: ['read', 'deep'], expire: 'none' })).data.link;
	const visitor = fileApiBuild(transportMemoryLinkBuild(world, link.key));
	store.bookmarkPlaceAdd('drive-data', 'Note');
	store.go(placeOf('drive-data', 'project'));
	await until(() => store.folderActive?.status === 'ready', 'project read');
	store.tabNew(placeOf('drive-media'));
	await until(() => store.folderActive?.status === 'ready', 'media read');
	store.tabActivate(store.tabList[0].id);
	const goneList = [];
	store.goSet((at) => goneList.push(at));
	// Edit has no say in it: a change of the space, not of a disk
	store.editingSet(false);

	const turning = store.driveDisabledSet('drive-data', true);
	assert.equal(store.isDrivePending('drive-data'), true);
	assert.equal((await turning).code, 0);
	assert.equal(store.isDrivePending('drive-data'), false);
	const drive = store.driveGet('drive-data');
	assert.equal(drive.setting.isDisabled, true);
	assert.equal(drive.state.state, 'disabled');
	assert.equal(drive.direct, null);
	assert.equal(store.isDriveOff('drive-data'), true);
	assert.match(store.notice.text, /Data is turned off/);
	// it stays listed; its tab went Home, the other tab stays where it was; the address followed
	assert.equal(store.driveList.length, 4);
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['', 'drive-media']);
	assert.equal(store.at, '');
	assert.equal(goneList.at(-1), '');
	assert.equal(store.folderGet('drive-data', 'project'), null);
	// a press on it opens nothing: it says why, and offers to turn it on
	store.go(placeOf('drive-data'));
	assert.equal(store.at, '');
	assert.equal(store.dialog.kind, 'driveOff');
	store.dialogClose();
	// its bookmark too
	store.bookmarkOpen(store.bookmarkList[0]);
	assert.equal(store.dialog.kind, 'driveOff');
	store.dialogClose();
	// an address of it opens nothing either
	store.placeApply('drive-data/project');
	assert.equal(store.at, '');
	assert.match(store.notice.text, /turned off/);
	// nothing of it is changed or made, whatever Edit says
	store.editingSet(true);
	assert.match(store.changeWhy('drive-data'), /turned off/);
	// the service refuses everything of it, to a page and to whoever holds a link
	for (const result of [
		await api.dirList('drive-data'), await api.entryGet('drive-data', 'readme.txt'), await api.dirCount('drive-data', '', ['project']), await api.fileUrlGet('drive-data', ['readme.txt']),
		await api.thumbGet('drive-data', ['readme.txt']), await api.textGet('drive-data', 'readme.txt'), await api.fileSearch('drive-data', '', 'todo'), await api.folderCreate('drive-data', 'x'),
		await api.textWrite('drive-data', 'x.txt', 'x'), await api.entryRename('drive-data', 'readme.txt', 'r.txt'), await api.entryDelete('drive-data', ['readme.txt']),
		await api.uploadBegin('drive-data', '', 'a.bin', 1), await api.entryCopy({ itemList: [{ driveId: 'drive-media', path: 'film' }], to: { driveId: 'drive-data', path: '' } }),
		await api.entryCopy({ itemList: [{ driveId: 'drive-data', path: 'readme.txt' }], to: { driveId: 'drive-media', path: '' } }), await api.driveCheck('drive-data'), await api.directAccessGet('drive-data', 'PUB'),
		await visitor.linkGet(), await visitor.dirList('', ''), await visitor.textGet('', 'todo.txt'),
	]) {
		assert.equal(result.code, -8);
		assert.equal(result.data.reason, 'driveDisabled');
	}
	// what whoever holds its link reads: the folder is not shared now
	make.world = world;
	const shared = make({ isLink: true, linkKey: link.key });
	make.world = null;
	await shared.store.load();
	assert.equal(shared.store.status, 'error');
	assert.equal(shared.store.refusal.reason, 'driveDisabled');
	assert.match(shared.store.refusal.text, /not shared now/);
	assert.equal(shared.store.refusal.isFinal, false);
	// the link itself is kept
	assert.equal((await owner.linkList({ driveId: 'drive-data' })).data.linkList.length, 1);
	// the other drives are as they were
	store.tabActivate(store.tabList[1].id);
	await until(() => store.folderActive?.status === 'ready', 'media still read');

	// turned on from the press on it: on, and entered
	store.go(placeOf('drive-data', 'project'));
	assert.equal(store.dialog.kind, 'driveOff');
	assert.equal((await store.driveTurnOnAndGo('drive-data', 'project')).code, 0);
	assert.equal(store.dialog, null);
	assert.equal(store.isDriveOff('drive-data'), false);
	assert.equal(store.at, 'drive-data/project');
	await until(() => store.folderActive?.status === 'ready', 'read again');
	assert.match(store.notice.text, /turned on/);
	assert.equal((await visitor.dirList('', '')).code, 0);
	await shared.store.load();
	assert.equal(shared.store.status, 'ready');
	shared.store.stop();
	store.stop();
});

test('a drive renamed, made read only and editable, removed: each pending, the list following the answer', async () => {
	const { store, api } = await opened();
	await api.linkCreate('drive-media', 'film', { permissionList: ['read'], expire: 'none' });
	store.bookmarkPlaceAdd('drive-media', 'film');
	assert.equal((await store.driveRename('drive-media', '  Films ')).code, 0);
	assert.equal(store.driveGet('drive-media').name, 'Films');
	assert.equal((await store.driveRename('drive-media', '   ')).code, -1);
	assert.equal((await store.driveEditableSet('drive-media', false)).code, 0);
	assert.equal(store.driveGet('drive-media').isEditable, false);
	assert.match(store.changeWhy('drive-media'), /read only/);
	assert.equal((await store.driveEditableSet('drive-media', true)).code, 0);
	assert.equal(store.canChange('drive-media'), true);
	// the storage of a device, were there one, and a drive that is none are no drive of the account
	assert.equal((await store.driveRename('nope', 'x')).code, -1);

	store.go(placeOf('drive-media', 'film'));
	await until(() => store.folderActive?.status === 'ready', 'film read');
	// asked first: its links counted, its bookmarks said
	await store.driveRemoveAsk('drive-media');
	assert.deepEqual({ kind: store.dialog.kind, name: store.dialog.name, linkCount: store.dialog.linkCount, bookmarkCount: store.dialog.bookmarkCount }, { kind: 'driveRemove', name: 'Films', linkCount: 1, bookmarkCount: 1 });
	const removing = store.driveRemove('drive-media');
	assert.equal(store.isDrivePending('drive-media'), true);
	assert.equal((await removing).code, 0);
	assert.equal(store.dialog, null);
	assert.equal(store.driveGet('drive-media'), null);
	assert.equal(store.driveList.length, 3);
	assert.equal(store.at, '');
	assert.match(store.notice.text, /Films was removed\. Nothing on its disk was touched/);
	// at the service: the drive and its links are gone; the bookmark stays, and leads nowhere
	assert.equal((await api.spaceGet()).data.driveList.some((drive) => drive.driveId === 'drive-media'), false);
	assert.equal((await api.linkList()).data.linkList.length, 0);
	store.bookmarkOpen(store.bookmarkList[0]);
	assert.match(store.notice.text, /no longer there/);
	// a refusal is said, and nothing changes
	api.driveSet = async () => ({ code: -9, message: 'offline', data: null });
	assert.equal((await store.driveDisabledSet('drive-data', true)).code, -9);
	assert.equal(store.isDriveOff('drive-data'), false);
	assert.match(store.notice.text, /not reached/);
	store.stop();
});

test('a drive turned off, renamed or removed on another device: this page follows when the space is read again', async () => {
	const { store, world } = await opened();
	const other = fileApiBuild(transportMemoryBuild(world));
	store.go(placeOf('drive-data', 'Note'));
	await until(() => store.folderActive?.status === 'ready', 'Note read');
	await store.viewerOpen('drive-data', 'Note/ideas.md', { name: 'ideas.md', isDir: false, size: 15, mtimeMs: 1 });
	store.tabNew(placeOf('drive-media'));
	await until(() => store.folderActive?.status === 'ready', 'media read');
	await other.driveSet('drive-data', { setting: { isDisabled: true }, name: 'Data of home' });
	// until then a read of it says why, in a sentence
	store.tabActivate(store.tabList[0].id);
	store.refresh();
	await until(() => /turned off/.test(store.notice?.text ?? ''), 'the refusal said');
	await store.load();
	assert.equal(store.driveGet('drive-data').name, 'Data of home');
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['', 'drive-media']);
	assert.equal(store.viewer, null);
	assert.equal(store.notice.text, 'Data of home was turned off: its tab went Home.');
	// removed elsewhere: the tab of it goes Home, and it is said by the name it had
	await other.driveRemove('drive-media');
	await store.load();
	assert.equal(store.driveGet('drive-media'), null);
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['', '']);
	assert.equal(store.notice.text, 'media is no longer there: its tab went Home.');
	// turned on elsewhere: in use again here
	await other.driveSet('drive-data', { setting: { isDisabled: false } });
	await store.load();
	assert.equal(store.isDriveOff('drive-data'), false);
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'ready', 'read again');
	store.stop();
});

test('direct mode leaves a drive that is turned off alone, and takes it up again when it is on', async () => {
	const world = worldSample({ stepMs: 4 });
	make.world = world;
	try {
		world.directSeal = (drive, publicKey) => ({ key: publicKey, iv: '', data: JSON.stringify({ host: drive.direct.host }) });
		const probedList = [];
		const cloud = sourceCloudBuild(fileApiBuild(transportMemoryBuild(world)), { pollMs: 5, put: world.uploadPut });
		const directHost = {
			probe: async (direct) => { probedList.push(direct.share); return true; },
			open: async () => ({ code: 0, message: '', data: null }), close: () => {}, source: { ...cloud, kind: 'direct' },
		};
		const made = make({ host: { kind: 'device', directHost } });
		made.store.sealKeyMake = async () => ({ publicKey: 'PUB', open: async (sealed) => JSON.parse(sealed.data) });
		await made.store.load();
		const { store } = made;
		await until(() => store.isDirect('drive-data') && store.isDirect('drive-media'), 'both shares direct');
		await store.driveDisabledSet('drive-data', true);
		assert.equal(store.isDirect('drive-data'), false);
		assert.match(store.directWhyNot(store.driveGet('drive-data')), /turned off/);
		probedList.length = 0;
		await store.directCheckAll();
		assert.deepEqual(probedList, ['media']);
		await store.driveDisabledSet('drive-data', false);
		await until(() => store.isDirect('drive-data'), 'direct again');
		store.stop();
	} finally {
		make.world = null;
	}
});

// ------------------------------------------------------- the desk before the space is read (open)

// a store over a world that answers late, on what a device kept
function early(world, keep, option = {}) {
	make.world = world;
	try {
		return make({ keep, ...option });
	} finally {
		make.world = null;
	}
}

test('the drives the device kept are drawn before the answer, and replaced by it', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	// the first start: nothing is kept, the drives are being read; the answer is kept for the next start
	const first = early(world, keep).store;
	first.open({ owner: 'u1' });
	assert.equal(first.isOpen, true);
	assert.equal(first.spaceState, 'reading');
	assert.equal(first.driveList.length, 0);
	assert.equal(first.tabList.length, 1, 'a tab at Home, before any answer');
	assert.match(first.driveAddWhy, /still being read/);
	await first.load();
	assert.equal(first.spaceState, 'ready');
	const kept = keep.get(KEEP_DRIVE);
	assert.equal(kept.owner, 'u1');
	assert.deepEqual(kept.driveList.map((drive) => drive.driveId), ['drive-data', 'drive-media', 'drive-multi', 'drive-office']);
	// only what a tile says: where the share is on its network and the account it is asked by are not kept
	assert.deepEqual(Object.keys(kept.driveList[0]).sort(), ['access', 'agentId', 'direct', 'driveId', 'isAgentOnline', 'isEditable', 'name', 'setting', 'state', 'timeCreatedMs']);
	assert.equal(kept.driveList[0].direct, null);
	assert.ok(!JSON.stringify(kept).includes('192.168.1.10'));
	assert.deepEqual(kept.agentList[0], { agentId: 'agent1', name: 'raspi 5', isOnline: true });

	// the next start, the service slow: the drives stand at once, marked as kept, and are entered
	world.latencyMs = 60;
	const { store } = early(world, keep);
	store.open({ owner: 'u1' });
	assert.equal(store.status, 'idle');
	assert.equal(store.spaceState, 'kept');
	assert.deepEqual(store.driveList.map((drive) => drive.name), ['Data', 'media', 'Multimedia', 'Office scans']);
	assert.equal(store.agentGet('agent1').name, 'raspi 5');
	assert.equal(store.driveGet('drive-data').direct, null);
	const loading = store.load();
	assert.equal(store.spaceState, 'kept');
	assert.equal(store.isSpaceReading, true);
	store.go(placeOf('drive-data', 'project'));
	assert.equal(store.placeActive.path, 'project', 'a drive kept is entered before the space answered');
	await loading;
	assert.equal(store.status, 'ready');
	assert.equal(store.driveKept, null);
	assert.equal(store.spaceState, 'ready');
	assert.equal(store.driveGet('drive-data').direct.host, '192.168.1.10', 'the answer is what is listed now');
	assert.equal(store.placeActive.path, 'project', 'the tab stays where it went');
	await until(() => store.folderActive?.status === 'ready', 'its folder read as usual');
	assert.equal(store.notice, null);
});

test('a drive removed or turned off elsewhere between two starts ends up so once the answer came', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	const before = early(world, keep).store;
	before.open({ owner: 'u1' });
	await before.load();
	before.go(placeOf('drive-media', 'film'));
	before.tabNew(placeOf('drive-multi'));
	// elsewhere: one removed, one turned off
	const other = fileApiBuild(transportMemoryBuild(world));
	await other.driveRemove('drive-media');
	await other.driveSet('drive-multi', { setting: { isDisabled: true } });
	world.latencyMs = 40;
	const { store } = early(world, keep);
	store.open({ owner: 'u1' });
	// as the device remembers them: both still listed and in use, the tabs where they were
	assert.equal(store.spaceState, 'kept');
	assert.ok(store.driveGet('drive-media'));
	assert.equal(store.isDriveOff('drive-multi'), false);
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['drive-media', 'drive-multi']);
	await store.load();
	assert.equal(store.driveGet('drive-media'), null, 'removed');
	assert.equal(store.isDriveOff('drive-multi'), true, 'off');
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['', ''], 'their tabs went Home');
	assert.match(store.notice.text, /no longer in use: their tabs went Home/);
	assert.deepEqual(keep.get(KEEP_DRIVE).driveList.map((drive) => [drive.driveId, drive.setting.isDisabled]), [['drive-data', false], ['drive-multi', true], ['drive-office', false]]);
});

test('what was kept is dropped for another account and when nobody is signed in', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	const before = early(world, keep).store;
	before.open({ owner: 'u1' });
	await before.load();
	before.bookmarkPlaceAdd('drive-data', 'project');
	await until(() => keep.get(KEEP_BOOKMARK)?.itemList.length === 1, 'the bookmark kept');
	before.go(placeOf('drive-data', 'project'));
	// another account on the same device: nothing of the first is drawn, and it is forgotten
	world.latencyMs = 40;
	const other = early(world, keep).store;
	other.open({ owner: 'u2' });
	assert.equal(other.spaceState, 'reading');
	assert.equal(other.driveList.length, 0);
	assert.equal(other.bookmarkList.length, 0);
	assert.equal(keep.get(KEEP_DRIVE), null);
	assert.equal(keep.get(KEEP_BOOKMARK), null);
	await other.load();
	assert.equal(keep.get(KEEP_DRIVE).owner, 'u2');
	// signed out: dropped by whoever signs the person out, and a store of nobody keeps nothing
	other.keptDrop();
	assert.equal(keep.get(KEEP_DRIVE), null);
	const nobody = early(world, keep, { host: { signIn: () => {} }, transportWrap: (transport) => ({ ...transport, call: async () => ({ code: -7, message: 'nobody is signed in', data: null }) }) }).store;
	nobody.open({ owner: '' });
	assert.deepEqual(nobody.tabList.map((tab) => tab.driveId), [''], 'a tab of a drive of the account went Home');
	await nobody.load();
	assert.equal(nobody.status, 'error');
	assert.equal(nobody.spaceState, 'signedOut');
	assert.equal(nobody.isSignInWanted, true);
	assert.match(nobody.driveAddWhy, /Nobody is signed in/);
	assert.equal(keep.get(KEEP_DRIVE), null, 'nothing is kept for nobody');
});

test('the first start: the storage of the device is used before the space answered, and a tab of a drive not known yet stays', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	// what an older start kept: a tab in a drive at home, no list of drives
	keep.set('tab', { tabList: [{ id: 'tab1', driveId: 'drive-data', path: 'project', backList: [], forwardList: [] }, { id: 'tab2', driveId: '', path: '', backList: [], forwardList: [] }], activeId: 'tab2' });
	world.latencyMs = 80;
	const device = deviceMemoryBuild({ cloudWorld: world, stepMs: 3, pollMs: 3, isGranted: true, root: nodeDir('', [nodeDir('Download', []), nodeDir('DCIM', [nodeFile('shot.jpg', 'jpeg bytes')])]) });
	const { store } = early(world, keep, { host: { kind: 'device', deviceHost: device.deviceHost } });
	store.open({ owner: 'u1' });
	const loading = store.load();
	assert.equal(store.spaceState, 'reading');
	assert.deepEqual(store.driveList.map((drive) => drive.driveId), ['device']);
	assert.deepEqual(store.tabList.map((tab) => tab.driveId), ['drive-data', ''], 'the tab waits for the drives');
	store.go(placeOf('device'));
	await until(() => store.folderActive?.status === 'ready', 'the storage of the device listed');
	assert.equal(store.status, 'loading', 'before the space answered');
	assert.deepEqual(store.folderActive.entryList.map((entry) => entry.name), ['DCIM', 'Download']);
	assert.equal(store.deviceAccess, 'granted');
	await loading;
	assert.deepEqual(store.driveList.map((drive) => drive.driveId), ['drive-data', 'drive-media', 'drive-multi', 'drive-office', 'device']);
	assert.deepEqual(store.tabList.map((tab) => `${tab.driveId}/${tab.path}`), ['drive-data/project', 'device/']);
	assert.equal(store.notice, null);
});

test('the space not read: said with the drives kept still listed, asked again, read', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	const before = early(world, keep).store;
	before.open({ owner: 'u1' });
	await before.load();
	let isDown = true;
	const transportWrap = (transport) => ({ ...transport, call: async (...argList) => { if (!isDown) return transport.call(...argList); await wait(20); return { code: -9, message: 'not reached', data: null }; } });
	const { store } = early(world, keep, { transportWrap });
	store.open({ owner: 'u1' });
	await store.load();
	assert.equal(store.status, 'error');
	assert.equal(store.spaceState, 'failed');
	assert.match(store.refusal.text, /was not reached/);
	assert.equal(store.driveList.length, 4, 'those kept stay listed');
	assert.ok(store.driveKept);
	// a drive pressed fails by itself, in its own place
	store.go(placeOf('drive-data'));
	await until(() => store.folderActive?.status === 'error', 'the folder says so');
	// asked again: the sentence stays while it is asked, then the answer
	const again = store.load();
	assert.equal(store.spaceState, 'failed');
	assert.equal(store.isSpaceReading, true);
	await again;
	assert.equal(store.spaceState, 'failed');
	isDown = false;
	await store.load();
	assert.equal(store.spaceState, 'ready');
	assert.equal(store.refusal.text, '');
	await until(() => store.folderActive?.status === 'ready', 'the folder that failed is read with it');
});

test('an address asked while the desk is open: a place the device knows at once, another once the drives are known', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	const before = early(world, keep).store;
	before.open({ owner: 'u1' });
	await before.load();
	await fileApiBuild(transportMemoryBuild(world)).driveCreate({ name: 'New', agentId: 'agent1', access: { kind: 'local', path: '/srv/scan' } });
	const driveNewId = world.driveList[world.driveList.length - 1].driveId;
	world.latencyMs = 40;
	const { store } = early(world, keep);
	const wentList = [];
	store.goSet((at, option) => wentList.push([at, option?.historyMode ?? '']));
	store.open({ owner: 'u1' });
	const loading = store.load();
	store.placeApply('drive-media/film');
	assert.equal(store.at, 'drive-media/film', 'a drive kept: gone to before the answer');
	store.placeApply(driveNewId);
	assert.equal(store.at, 'drive-media/film', 'a drive not known yet: waits');
	await loading;
	assert.equal(store.at, driveNewId);
	assert.deepEqual(wentList, [[driveNewId, 'replace']]);
});

test('the bookmarks kept are drawn before they are read, and a change made meanwhile is not read over', async () => {
	const world = worldSample({ stepMs: 4 });
	const keep = keepMake();
	const before = early(world, keep).store;
	before.open({ owner: 'u1' });
	await before.load();
	before.bookmarkPlaceAdd('drive-data', 'project');
	await until(() => keep.get(KEEP_BOOKMARK)?.itemList.length === 1, 'kept');
	world.latencyMs = 40;
	const { store } = early(world, keep);
	store.open({ owner: 'u1' });
	assert.deepEqual(store.bookmarkList.map((item) => item.name), ['project']);
	const loading = store.load();
	// both are asked at once, and a bookmark is added before either answered
	store.bookmarkPlaceAdd('drive-data', 'Note');
	await loading;
	await until(() => store.bookmark.status === 'ready', 'written');
	assert.deepEqual(store.bookmarkList.map((item) => item.name).sort(), ['Note', 'project']);
	assert.equal(keep.get(KEEP_BOOKMARK).itemList.length, 2);
	const read = await fileApiBuild(transportMemoryBuild(world)).bookmarkGet();
	assert.equal(read.data.itemList.length, 2);
});
