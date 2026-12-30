import { makeAutoObservable, observable, runInAction } from 'mobx';
import { plainFileList } from '@wwf971/react-comp-misc/mui/pack-plain-data.js';
import { ConnectionAdd } from './ConnectionAdd.js';
import {
	TREE_CONNECTION, TREE_FOLDER, TREE_MACHINE, checkSaysOf, connectionDraftOf, connectionKindOf, connectionPatchOf, connectionTreeBuild, connectionWhyOf, driveListOfConnection, driveListOfMachine,
	folderAddOf, folderAllListOf, folderJoin, folderMoveOf, folderNameNextOf, folderNameOf, folderNormalize, folderParentOf, folderRemoveOf, legacyConnectionListOf, treeIdOf, treeIdRead,
	treeLeafListUnder,
} from './file-connection.js';
import {
	CONNECTION_FILE_EXTENSION, STATE_DIFFERS, STATE_NEW, STATE_SAME, connectionFileOf, connectionFileRead, connectionFileStemOf, connectionFileTextOf, importAgentIdOf, importNameOf, importRowOf,
} from './file-connection-file.js';
import { ACCESS_LOCAL, ACCESS_SMB } from './file-format.js';
import { textPickByInput, textSaveByPage } from './file-host.js';

// The connections of an account, as a tree of files a person keeps (../../doc/files.md#connections): its
// virtual folders, the connections in them, an item per agent for the folders of its machine; the one
// shown, its fields as a draft, what a check said; and what is done to them: made (ConnectionAdd.js),
// renamed, put into folders, their password set, checked, removed, written as files and taken in from
// files. ONE of them serves the portal Files (its side has a row Connections: the app has no Manage) and
// the portal Manage: each store holds one and hands it what it reads, and FileConnection.jsx draws it.
//
//   new ConnectionStore({ api, agentListGet, driveListGet, hostGet?, noticeSet?, refusalTextOf?, onSpaceChange?, drive? })
//     api             fileApiBuild(…) of file-api.js
//     agentListGet, driveListGet   () -> the agents and the drives of the space, as the holder read them
//     hostGet         () -> { textSave?, textPick? } of the place it runs in (file-host.js): how a text is saved
//                     as a file and files are chosen. Absent, or without them: the page's own download and chooser
//     noticeSet       (tone: info | success | error, text) what was done, said where the holder says things
//     refusalTextOf   (result, fallback) a refusal of the service as a sentence
//     onSpaceChange   () the drives changed with a connection (removed with it, made by an import): the holder
//                     reads its space again
//     onSelect        (id) given: the thing of the tree chosen is told to the holder, which shows it by selectApply
//                     (the portal Manage: the thing shown is the place of the portal, so its address is a link)
//     drive           what the holder does with a file access point, asked from the page of a connection:
//                     { open(driveId)?, addOpen({ connectionId?, agentId?, isLocal? }), disabledSet(driveId, isDisabled),
//                       editableSet(driveId, isEditable), removeAsk(driveId), isPending(driveId) }
//
//   spaceApply(data)   what spaceGet answered: connectionList, connectionFolderList. A space of the version
//                      before answers neither: isServed false, the network places its agents know stand for
//                      the connections, and what makes or changes one is greyed, saying why (changeWhy)
//
// A change is pending until the service answered (isPending(key)), and the list follows the answer. A
// PASSWORD IS NEVER KEPT HERE: it is handed in by whoever draws its field, to the call, and forgotten.

const textOfRefusal = (result, fallback = 'It did not work.') => String(result?.message || fallback);
const sleepNone = () => {};

export const DIALOG_ADD = 'add';
export const DIALOG_SECRET = 'secret';
export const DIALOG_REMOVE = 'remove';
export const DIALOG_FOLDER_REMOVE = 'folderRemove';
export const DIALOG_MOVE = 'move';
export const DIALOG_EXPORT = 'export';
export const DIALOG_IMPORT = 'import';

export const IMPORT_PICK = 'pick';        // each file said against what is there, the agent chosen
export const IMPORT_MAKING = 'making';    // being made, one by one
export const IMPORT_SECRET = 'secret';    // the passwords, one by one
export const IMPORT_DONE = 'done';

export const CONFLICT_COPY = 'copy';      // taken in beside the one here, under a name with a number
export const CONFLICT_CHANGE = 'change';  // the one here made as the file says

export class ConnectionStore {
	// whether the space keeps connections (it answered a list of them); read: it answered at all
	isServed = false;
	isRead = false;
	connectionList = [];
	folderList = [];
	// the view is shown (the portal Files draws it over its desk; the portal Manage as a place)
	isOpen = false;
	// the thing of the tree shown: connection:{connectionId} | machine:{agentId} | '' (none: the tree alone)
	selectedId = '';
	foldedIdList = [];
	// the thing of the tree whose name is typed now (one just made)
	renameAskId = null;
	// the fields of the connection shown, as typed: { connectionId, base (the connection as it was said last),
	// value } (a draft, written by Save)
	draft = null;
	// what Check now said: connectionId -> { state: loading | ready, isReached, text, detail, shareList, timeMs }
	checkById = {};
	pendingByKey = {};
	// one dialog at a time: { kind: add | secret | remove | folderRemove | move | export | import, … }
	dialog = null;
	// the connection whose password was asked for by itself when it was opened: once a visit
	secretAskedId = '';
	add = null;

	constructor({ api, agentListGet, driveListGet, hostGet = () => null, noticeSet = sleepNone, refusalTextOf = textOfRefusal, onSpaceChange = sleepNone, onSelect = null, drive = {}, now = () => Date.now() }) {
		this.api = api;
		this.agentListGet = agentListGet;
		this.driveListGet = driveListGet;
		this.given = { hostGet, noticeSet, refusalTextOf, onSpaceChange, onSelect, drive };
		this.now = now;
		makeAutoObservable(this, {
			api: false, agentListGet: false, driveListGet: false, given: false, now: false, add: false,
			connectionList: observable.ref, folderList: observable.ref, foldedIdList: observable.ref, draft: observable.ref, checkById: observable.ref, pendingByKey: observable.ref, dialog: observable.ref,
		}, { autoBind: true });
		this.add = new ConnectionAdd({ api, agentListGet, connectionListGet: () => this.connectionList, isServedGet: () => this.isServed, refusalTextOf, ...this.hook, onDone: this.addDone, onClose: this.addClosed });
	}

	// what a questionnaire that makes a connection tells this list (ConnectionAdd.js; DriveAdd.js holds one too)
	get hook() {
		return { onMade: this.connectionApply, onChanged: this.connectionApply, onRemoved: this.connectionDrop, onChecked: this.checkApply, onKept: this.addKept };
	}

	// ---------------------------------------------------------------- what is read

	get agentList() { return this.agentListGet() ?? []; }
	get driveList() { return (this.driveListGet() ?? []).filter((drive) => !drive.isDevice && !drive.isLink); }
	agentGet(agentId) { return this.agentList.find((one) => one.agentId === agentId) ?? null; }
	refusalTextOf(result, fallback) { return this.given.refusalTextOf(result, fallback); }
	noticeSet(tone, text) { this.given.noticeSet(tone, text); }

	// what spaceGet answered
	spaceApply(data) {
		const isServed = Array.isArray(data?.connectionList);
		this.isRead = true;
		this.isServed = isServed;
		this.connectionList = isServed ? data.connectionList : [];
		this.folderList = isServed && Array.isArray(data.connectionFolderList) ? data.connectionFolderList.map(folderNormalize).filter(Boolean) : [];
		this.draftEnsure();
		// the one shown went (removed elsewhere): the tree alone
		if (this.selectedId && !this.selected) this.select('');
	}

	// nothing of an account is known any more (signed out)
	clear() {
		this.isRead = false;
		this.isServed = false;
		this.connectionList = [];
		this.folderList = [];
		this.selectedId = '';
		this.draft = null;
		this.dialog = null;
	}

	// the connections as they are shown: those the space keeps, or (the version before) the places its agents know
	get shownList() { return this.isServed ? this.connectionList : legacyConnectionListOf(this.agentList); }
	connectionGet(connectionId) { return this.shownList.find((one) => one.connectionId === connectionId) ?? null; }

	// why nothing of a connection is made or changed here ('' when it is): a space of the version before
	get changeWhy() {
		if (!this.isRead) return 'Your connections are still being read.';
		if (!this.isServed) return 'The service of this account is of the version before: it keeps no connections yet. The network disks its agents know are listed as they are; they are changed once the service is updated.';
		return '';
	}

	// why no connection is made now ('' when one can)
	get addWhy() {
		if (this.changeWhy) return this.changeWhy;
		if (this.agentList.length === 0) return 'A connection is reached by a local agent, a small program on a machine at home, and your account has none yet.';
		if (!this.agentList.some((agent) => agent.isOnline)) return 'No agent at home answers now: a connection is made while its agent answers, so it is tried at once.';
		return '';
	}

	get folderAllList() { return folderAllListOf(this.folderList, this.shownList); }
	get treeItemList() { return connectionTreeBuild({ connectionList: this.shownList, folderList: this.folderList, agentList: this.agentList, driveList: this.driveList }); }
	treeItemGet(id) { return this.treeItemList.find((item) => item.id === id) ?? null; }

	// the thing shown: { kind: connection | machine, connection?, agent, driveList } | null
	get selected() {
		const { kind, key } = treeIdRead(this.selectedId);
		if (kind === TREE_CONNECTION) {
			const connection = this.connectionGet(key);
			return connection ? { kind, connection, agent: this.agentGet(connection.agentId), driveList: driveListOfConnection(connection, this.driveList) } : null;
		}
		if (kind === TREE_MACHINE) {
			const agent = this.agentGet(key);
			return agent ? { kind, connection: null, agent, driveList: driveListOfMachine(agent.agentId, this.driveList) } : null;
		}
		return null;
	}

	driveListOf(connection) { return driveListOfConnection(connection, this.driveList); }

	// ------------------------------------------------------------ shown, chosen, folded

	open(selectedId = '') {
		this.isOpen = true;
		if (selectedId) this.select(selectedId);
	}

	close() {
		this.isOpen = false;
		this.dialog = null;
		this.add.close();
	}

	// the back button: the dialog, then the page of a thing (back to the tree), then the view -> whether it used the press
	backPress() {
		if (this.dialog) { this.dialogClose(); return true; }
		if (!this.isOpen) return false;
		if (this.selectedId) { this.select(''); return true; }
		this.close();
		return true;
	}

	// a thing of the tree chosen ('' none: the tree alone)
	select(id) {
		if (this.given.onSelect) this.given.onSelect(id ?? '');
		else this.selectApply(id);
	}

	selectApply(id) {
		if ((id ?? '') === this.selectedId && this.draft) return;
		this.selectedId = id ?? '';
		this.draftEnsure({ isReset: true });
		const connection = this.selected?.connection;
		// a connection whose agent keeps no password for it asks for it at once, once a visit
		if (connection && !connection.isLegacy && connection.state?.state === 'secretNeeded' && this.secretAskedId !== connection.connectionId && !this.dialog) {
			this.secretAskedId = connection.connectionId;
			this.dialog = { kind: DIALOG_SECRET, connectionId: connection.connectionId, said: '' };
		}
	}

	treeOpen(item) {
		if (item?.kind === TREE_CONNECTION || item?.kind === TREE_MACHINE) this.select(item.id);
	}

	foldedSet(idList) { this.foldedIdList = idList; }
	renameAskEnd() { this.renameAskId = null; }

	// ----------------------------------------------------------------- a change asked

	isPending(key) { return this.pendingByKey[key] === true; }
	get isAnyPending() { return Object.keys(this.pendingByKey).length > 0; }

	// one change: pending until the service answered; a refusal is said -> the answer
	async run(key, ask, { failText = 'It was not done.', isQuiet = false } = {}) {
		if (this.isPending(key)) return { code: -1, message: 'It is being done.', data: null };
		this.pendingByKey = { ...this.pendingByKey, [key]: true };
		let result;
		try {
			result = await ask();
		} catch (error) {
			result = { code: -9, message: String(error?.message ?? error), data: null };
		}
		runInAction(() => {
			const { [key]: unused, ...rest } = this.pendingByKey;
			this.pendingByKey = rest;
			if (result.code !== 0 && !isQuiet) this.noticeSet('error', this.refusalTextOf(result, failText));
		});
		return result;
	}

	keyOf(connectionId) { return `connection:${connectionId}`; }

	// a connection as the service answered it, put into the list: in its place, or added
	connectionApply(connection) {
		if (!connection?.connectionId) return;
		const has = this.connectionList.some((one) => one.connectionId === connection.connectionId);
		this.connectionList = has ? this.connectionList.map((one) => (one.connectionId === connection.connectionId ? { ...one, ...connection } : one)) : [...this.connectionList, connection];
		this.draftEnsure();
	}

	connectionDrop(connectionId) {
		this.connectionList = this.connectionList.filter((one) => one.connectionId !== connectionId);
		if (this.selectedId === treeIdOf(TREE_CONNECTION, connectionId)) this.select('');
		this.draftEnsure();
	}

	// what its agent said when it connected: the state of the connection follows it at once
	checkApply(connectionId, says) {
		this.checkById = { ...this.checkById, [connectionId]: { state: 'ready', ...says, timeMs: this.now() } };
		const state = says.isReached ? 'ready' : says.detail === 'secretNeeded' || says.detail === 'notSupported' ? says.detail : says.detail || !says.isAway ? 'unreached' : null;
		if (state) this.connectionList = this.connectionList.map((one) => (one.connectionId === connectionId ? { ...one, state: { state, message: says.isReached ? '' : says.text, timeMs: this.now() } } : one));
	}

	// ------------------------------------------------------------- a connection made

	addOpen({ folder = '', agentId = '' } = {}) {
		if (this.addWhy) { this.noticeSet('info', this.addWhy); return; }
		this.add.open({ folder, agentId });
		this.dialog = { kind: DIALOG_ADD };
	}

	// made: it stays in the list, chosen
	addDone(connection) {
		const check = this.checkById[connection.connectionId];
		this.folderShow(connection.folder);
		this.select(treeIdOf(TREE_CONNECTION, connection.connectionId));
		this.noticeSet(check && !check.isReached ? 'info' : 'success', check && !check.isReached ? `The connection ${connection.name} is kept, though its agent did not reach it.` : `The connection ${connection.name} was made.`);
	}

	addClosed() { if (this.dialog?.kind === DIALOG_ADD) this.dialog = null; }

	// a questionnaire given up after its connection was made and reached: it is kept, and said
	addKept(connection) {
		this.noticeSet('info', `The connection ${connection.name} is kept: it has no file access point yet. Add one, or remove it, in Connections.`);
	}

	// the folders above a thing are open, so it is seen
	folderShow(folder) {
		const openSet = new Set();
		let path = folderNormalize(folder);
		while (path) { openSet.add(treeIdOf(TREE_FOLDER, path)); path = folderParentOf(path); }
		if (openSet.size > 0) this.foldedIdList = this.foldedIdList.filter((id) => !openSet.has(id));
	}

	// ------------------------------------------------------------------ the folders

	// the folders made by hand, written whole
	async folderListWrite(folderList, { failText }) {
		const result = await this.run('folder', () => this.api.connectionFolderSet(folderList), { failText });
		if (result.code === 0) runInAction(() => { this.folderList = (result.data?.folderList ?? folderList).map(folderNormalize).filter(Boolean); });
		return result;
	}

	// a folder made at once under the next free name, its name typed where it stands
	async folderAdd(parent = '') {
		if (this.changeWhy) { this.noticeSet('info', this.changeWhy); return null; }
		const path = folderJoin(parent, folderNameNextOf(parent, this.folderAllList));
		const made = folderAddOf({ folderList: this.folderList, connectionList: this.connectionList }, path);
		if (made.why) { this.noticeSet('error', made.why); return null; }
		const result = await this.folderListWrite(made.folderList, { failText: 'The folder was not made.' });
		if (result.code !== 0) return null;
		runInAction(() => {
			this.folderShow(folderParentOf(path));
			this.renameAskId = treeIdOf(TREE_FOLDER, path);
		});
		return path;
	}

	// a folder under another path (another name, another folder): the connections in it follow, one by one
	async folderMove(pathOld, pathNew) {
		const moved = folderMoveOf({ folderList: this.folderList, connectionList: this.connectionList }, pathOld, pathNew);
		if (moved.why) { this.noticeSet('error', moved.why); return { code: -1, message: moved.why, data: null }; }
		if (folderNormalize(pathOld) === folderNormalize(pathNew)) return { code: 0, message: '', data: null };
		for (const change of moved.changeList) {
			const result = await this.run(this.keyOf(change.connectionId), () => this.api.connectionSet(change.connectionId, { folder: change.folder }), { failText: 'The folder was not moved.' });
			if (result.code !== 0) return result;
			runInAction(() => this.connectionApply(result.data?.connection ?? { connectionId: change.connectionId, folder: change.folder }));
		}
		const result = await this.folderListWrite(moved.folderList, { failText: 'The folder was not moved.' });
		if (result.code === 0) {
			runInAction(() => {
				// what was folded under the old path is folded under the new
				const from = treeIdOf(TREE_FOLDER, folderNormalize(pathOld));
				this.foldedIdList = this.foldedIdList.map((id) => (id === from || id.startsWith(`${from}/`) ? `${treeIdOf(TREE_FOLDER, folderNormalize(pathNew))}${id.slice(from.length)}` : id));
			});
		}
		return result;
	}

	folderRemoveAsk(path) {
		const leafList = treeLeafListUnder(this.treeItemList, treeIdOf(TREE_FOLDER, folderNormalize(path)));
		const folderCount = this.folderAllList.filter((one) => one.startsWith(`${folderNormalize(path)}/`)).length;
		// a folder that holds nothing goes at once
		if (leafList.length === 0 && folderCount === 0) { void this.folderRemove(path); return; }
		this.dialog = { kind: DIALOG_FOLDER_REMOVE, path: folderNormalize(path), connectionCount: leafList.length, folderCount };
	}

	// the folder goes; what it holds stands in the folder above it
	async folderRemove(path) {
		const removed = folderRemoveOf({ folderList: this.folderList, connectionList: this.connectionList }, path);
		for (const change of removed.changeList) {
			const result = await this.run(this.keyOf(change.connectionId), () => this.api.connectionSet(change.connectionId, { folder: change.folder }), { failText: 'The folder was not removed.' });
			if (result.code !== 0) return result;
			runInAction(() => this.connectionApply(result.data?.connection ?? { connectionId: change.connectionId, folder: change.folder }));
		}
		const result = await this.folderListWrite(removed.folderList, { failText: 'The folder was not removed.' });
		if (result.code === 0) runInAction(() => { if (this.dialog?.kind === DIALOG_FOLDER_REMOVE) this.dialog = null; });
		return result;
	}

	// ----------------------------------------------- renamed, put into a folder (the tree)

	canChange(item) { return !this.changeWhy && (item?.kind === TREE_FOLDER || (item?.kind === TREE_CONNECTION && !item.thing?.isLegacy)); }

	// a name typed where the thing stands
	async rename(item, name) {
		const text = String(name ?? '').trim();
		if (!this.canChange(item) || !text || text === item.name) return;
		if (item.kind === TREE_FOLDER) { await this.folderMove(item.path, folderJoin(folderParentOf(item.path), text)); return; }
		const connectionId = item.thing.connectionId;
		const result = await this.run(this.keyOf(connectionId), () => this.api.connectionSet(connectionId, { name: text }), { failText: 'The connection was not renamed.' });
		if (result.code === 0) runInAction(() => this.connectionApply(result.data?.connection ?? { connectionId, name: text }));
	}

	// a thing let go on a folder, or on the top of the tree (parentId null)
	async move(item, { parentId = null } = {}) {
		if (!this.canChange(item)) return;
		const parent = parentId ? treeIdRead(parentId).key : '';
		if (item.kind === TREE_FOLDER) { await this.folderMove(item.path, folderJoin(parent, folderNameOf(item.path))); return; }
		if (folderNormalize(item.thing.folder) === parent) return;
		const connectionId = item.thing.connectionId;
		const result = await this.run(this.keyOf(connectionId), () => this.api.connectionSet(connectionId, { folder: parent }), { failText: 'The connection was not moved.' });
		if (result.code === 0) runInAction(() => { this.connectionApply(result.data?.connection ?? { connectionId, folder: parent }); this.folderShow(parent); });
	}

	// a thing of the tree put into another folder by its menu (a phone drags nothing): asked in a dialog
	moveAsk(id) { this.dialog = { kind: DIALOG_MOVE, id }; }

	// ------------------------------------- the connection shown: its fields, a draft

	draftEnsure({ isReset = false } = {}) {
		const connection = this.selected?.connection ?? null;
		if (!connection) { this.draft = null; return; }
		const fresh = connectionDraftOf(connection.kind, connection);
		// a draft being typed is kept while the connection is said again (the space read again, its name typed in
		// the tree): what the person typed stays, what was not touched follows the connection
		if (!isReset && this.draft?.connectionId === connection.connectionId) {
			const { base, value } = this.draft;
			this.draft = { connectionId: connection.connectionId, base: fresh, value: Object.fromEntries(Object.keys(fresh).map((key) => [key, value[key] === base[key] ? fresh[key] : value[key]])) };
			return;
		}
		this.draft = { connectionId: connection.connectionId, base: fresh, value: fresh };
	}

	draftSet(patch) {
		if (!this.draft) return;
		this.draft = { ...this.draft, value: { ...this.draft.value, ...patch } };
	}

	draftCancel() { this.draftEnsure({ isReset: true }); }

	get draftPatch() {
		const connection = this.selected?.connection;
		return connection && this.draft?.connectionId === connection.connectionId ? connectionPatchOf(this.draft.value, connection) : {};
	}

	get isDraftDirty() { return Object.keys(this.draftPatch).length > 0; }
	// why the draft cannot be saved as it is typed ('' when it can)
	get draftWhy() { return this.draft ? this.changeWhy || connectionWhyOf(this.draft.value) : ''; }

	// the fields written once; then its agent connects, so what is wrong with them is said at once
	async draftSave() {
		const connection = this.selected?.connection;
		const patch = this.draftPatch;
		if (!connection || Object.keys(patch).length === 0 || this.draftWhy) return null;
		const result = await this.run(this.keyOf(connection.connectionId), () => this.api.connectionSet(connection.connectionId, patch), { failText: 'The connection was not changed.' });
		if (result.code !== 0) return result;
		runInAction(() => {
			this.connectionApply(result.data?.connection ?? { connectionId: connection.connectionId, ...patch });
			this.draftEnsure({ isReset: true });
			this.noticeSet('success', `${result.data?.connection?.name ?? connection.name} was changed.${result.data?.isAgentTold === false ? ' Its agent was away: it takes this up when it connects.' : ''}`);
		});
		// only where it leads was changed is it tried again
		if (Object.keys(patch).some((key) => key !== 'name' && key !== 'isDirectOffered') && result.data?.isAgentTold !== false) void this.check(connection.connectionId, { isQuiet: true });
		return result;
	}

	// direct mode of an smb connection: a state written at once
	async directSet(connectionId, isDirectOffered) {
		const result = await this.run(this.keyOf(connectionId), () => this.api.connectionSet(connectionId, { isDirectOffered: Boolean(isDirectOffered) }), { failText: 'Direct mode was not changed.' });
		if (result.code !== 0) return result;
		runInAction(() => {
			this.connectionApply(result.data?.connection ?? { connectionId, isDirectOffered: Boolean(isDirectOffered) });
			this.noticeSet('success', isDirectOffered ? 'Direct mode is offered: a phone at home may ask this disk itself.' : 'Direct mode is not offered: its account stays at the agent.');
		});
		this.given.onSpaceChange();
		return result;
	}

	// ------------------------------------------------------------ checked, its password

	// its agent connects now -> what it said (checkSaysOf)
	async check(connectionId, { isQuiet = false } = {}) {
		const before = this.checkById[connectionId];
		this.checkById = { ...this.checkById, [connectionId]: { ...(before ?? { isReached: false, text: '', detail: '', shareList: [], timeMs: 0 }), state: 'loading' } };
		let result;
		try {
			result = await this.api.connectionCheck(connectionId);
		} catch (error) {
			result = { code: -9, message: String(error?.message ?? error), data: null };
		}
		const isAway = result.code !== 0;
		const says = { ...checkSaysOf(result, { refusalText: this.refusalTextOf(result, 'It was not asked.') }), isAway };
		runInAction(() => {
			this.checkApply(connectionId, says);
			if (!isQuiet && isAway) this.noticeSet('error', says.text);
		});
		// the access points on it are reached, or not, as it is
		this.given.onSpaceChange();
		return says;
	}

	secretOpen(connectionId) { this.dialog = { kind: DIALOG_SECRET, connectionId, said: '' }; }

	// the password handed to its agent, which connects with it at once -> what it said. password is the
	// caller's own (a field): it is handed on and never kept here
	async secretSet(connectionId, password) {
		const connection = this.connectionGet(connectionId);
		if (!connection || !password) return { isReached: false, text: 'Type the password.' };
		const result = await this.run(this.keyOf(connectionId), () => this.api.connectionSet(connectionId, { password }), { failText: 'The password was not set.', isQuiet: true });
		if (result.code !== 0) return { isReached: false, text: this.refusalTextOf(result, 'The password was not set.') };
		if (result.data?.isAgentTold === false) return { isReached: false, text: 'Its agent is away, so the password was not taken: it is kept nowhere else. Set it when the agent is back.' };
		if (result.data?.connection) runInAction(() => this.connectionApply(result.data.connection));
		const says = await this.check(connectionId, { isQuiet: true });
		// reached now: its access points are said reached by its agent when it next looks at them (its heartbeat),
		// so the space is read once more a moment later
		if (says.isReached) this.spaceChangeLater();
		return says;
	}

	// the space read again a moment later, once (what an agent says of its drives follows a change by a few seconds)
	spaceChangeLater(ms = 8000) {
		const timer = setTimeout(() => this.given.onSpaceChange(), ms);
		timer.unref?.();
	}

	// ---------------------------------------------------------------------- removed

	removeAsk(connectionId) {
		const connection = this.connectionGet(connectionId);
		if (!connection || connection.isLegacy) return;
		this.dialog = { kind: DIALOG_REMOVE, connectionId, isDeep: false, said: '' };
	}

	// isDeep: its file access points (and their public links) go with it; without it the service refuses one
	// that an access point names
	async remove(connectionId, { isDeep = false } = {}) {
		const connection = this.connectionGet(connectionId);
		if (!connection) return { code: -3, message: '', data: null };
		const heldCount = this.driveListOf(connection).length;
		const result = await this.run(this.keyOf(connectionId), () => this.api.connectionRemove(connectionId, { isDeep }), { failText: 'The connection was not removed.', isQuiet: true });
		if (result.code !== 0 && result.data?.reason !== 'connectionMissing') {
			const text = result.data?.reason === 'connectionInUse'
				? `${(result.data?.driveList ?? []).map((one) => one.name).join(', ') || 'A file access point'} ${(result.data?.driveList ?? []).length > 1 ? 'are' : 'is'} reached through it: tick that ${(result.data?.driveList ?? []).length > 1 ? 'they go' : 'it goes'} with it, or remove ${(result.data?.driveList ?? []).length > 1 ? 'them' : 'it'} first.`
				: this.refusalTextOf(result, 'The connection was not removed.');
			runInAction(() => { if (this.dialog?.kind === DIALOG_REMOVE) this.dialog = { ...this.dialog, said: text }; else this.noticeSet('error', text); });
			return result;
		}
		runInAction(() => {
			this.connectionDrop(connectionId);
			if (this.dialog?.kind === DIALOG_REMOVE) this.dialog = null;
			this.noticeSet('success', `The connection ${connection.name} was removed${isDeep && heldCount ? `, with its ${heldCount === 1 ? 'file access point' : `${heldCount} file access points`}` : ''}. Nothing on the disk was touched.`);
		});
		if (heldCount) this.given.onSpaceChange();
		return { code: 0, message: '', data: null };
	}

	// ---------------------------------------------------------------- written as files
	//
	// dialog { kind: export, tickedIdList (things of the tree: connections, machines), fileNameBy (a name typed
	// for a file: tree id -> text), said }

	// idList: what is ticked to start with (the thing of the page that asked, the things of a folder)
	exportOpen(idList = []) {
		const tickedIdList = [];
		for (const id of idList) {
			const item = this.treeItemGet(id);
			if (!item) continue;
			for (const one of item.kind === TREE_FOLDER ? treeLeafListUnder(this.treeItemList, id) : [item]) if (!tickedIdList.includes(one.id)) tickedIdList.push(one.id);
		}
		this.dialog = { kind: DIALOG_EXPORT, tickedIdList, fileNameBy: {}, said: '' };
	}

	// whether a thing of the tree is ticked: true | false | 'some' (a folder holding both) | null (a folder holding nothing)
	exportTickOf(item) {
		const ticked = new Set(this.dialog?.tickedIdList ?? []);
		if (item.kind !== TREE_FOLDER) return ticked.has(item.id);
		const leafList = treeLeafListUnder(this.treeItemList, item.id);
		if (leafList.length === 0) return null;
		const count = leafList.filter((one) => ticked.has(one.id)).length;
		return count === 0 ? false : count === leafList.length ? true : 'some';
	}

	exportTick(item, isTicked) {
		if (this.dialog?.kind !== DIALOG_EXPORT) return;
		const idList = (item.kind === TREE_FOLDER ? treeLeafListUnder(this.treeItemList, item.id) : [item]).map((one) => one.id);
		const before = this.dialog.tickedIdList;
		this.dialog = { ...this.dialog, said: '', tickedIdList: isTicked ? [...before, ...idList.filter((id) => !before.includes(id))] : before.filter((id) => !idList.includes(id)) };
	}

	exportNameSet(id, text) {
		if (this.dialog?.kind !== DIALOG_EXPORT) return;
		this.dialog = { ...this.dialog, said: '', fileNameBy: { ...this.dialog.fileNameBy, [id]: text } };
	}

	// the files that would be written, one a thing ticked: [{ id, name, fileName, text, isTyped, problem }]
	get exportFileList() {
		if (this.dialog?.kind !== DIALOG_EXPORT) return [];
		const itemById = new Map(this.treeItemList.map((item) => [item.id, item]));
		const chosenList = this.dialog.tickedIdList.filter((id) => itemById.has(id)).map((id) => ({ id }));
		return plainFileList(chosenList, itemById, { extension: CONNECTION_FILE_EXTENSION, fileNameOf: (name) => connectionFileStemOf(name), fileNameProblem: (fileName) => (/[/\\:*?"<>|]/.test(fileName) ? 'A file name holds none of / \\ : * ? " < > |' : '') }, this.dialog.fileNameBy);
	}

	// the text of the file of a thing of the tree (no password is in it: none is on the page)
	exportTextOf(id) {
		const item = this.treeItemGet(id);
		if (!item || item.kind === TREE_FOLDER) return '';
		const file = item.kind === TREE_MACHINE
			? connectionFileOf({ connection: null, agent: item.thing, driveList: this.driveList })
			: connectionFileOf({ connection: item.thing, agent: this.agentGet(item.thing.agentId), driveList: this.driveList });
		return connectionFileTextOf(file);
	}

	// the files written through the host: one file alone, or several as a folder of files
	async exportRun() {
		const fileList = this.exportFileList;
		if (fileList.length === 0 || fileList.some((one) => one.problem)) return null;
		const host = this.given.hostGet() ?? {};
		const save = typeof host.textSave === 'function' ? host.textSave : textSaveByPage;
		const day = new Date(this.now()).toISOString().slice(0, 10);
		const result = await this.run('export', () => save({ fileList: fileList.map((one) => ({ name: one.fileName, text: this.exportTextOf(one.id) })), folderName: `connections ${day}` }), { failText: 'The files were not written.', isQuiet: true });
		runInAction(() => {
			if (result.code !== 0) { if (this.dialog?.kind === DIALOG_EXPORT) this.dialog = { ...this.dialog, said: this.refusalTextOf(result, 'The files were not written.') }; return; }
			if (this.dialog?.kind === DIALOG_EXPORT) this.dialog = null;
			this.noticeSet('success', result.data?.says || `${fileList.length === 1 ? fileList[0].fileName : `${fileList.length} files`} written. No password is in ${fileList.length === 1 ? 'it' : 'them'}.`);
		});
		return result;
	}

	// ------------------------------------------------------------ taken in from files
	//
	// dialog { kind: import, phase: pick | making | secret | done, conflict: copy | change (what becomes of a
	//   connection here that a file names and differs from),
	//   rowList: [{ id, fileName, why (not read: a sentence) | file, agentId, isTicked, result: null | { state: made |
	//     changed | failed, text, connectionId } }],
	//   secretList: [connectionId] (those made whose password is to be typed), secretAt, secretSaid }

	// files chosen through the host, then each said against what is there
	async importPick() {
		if (this.changeWhy) { this.noticeSet('info', this.changeWhy); return; }
		const host = this.given.hostGet() ?? {};
		const pick = typeof host.textPick === 'function' ? host.textPick : textPickByInput;
		let pickedList;
		try {
			pickedList = await pick({ isMany: true, accept: '.yaml,.yml' });
		} catch (error) {
			this.noticeSet('error', `The files were not read (${String(error?.message ?? error)}).`);
			return;
		}
		if (!Array.isArray(pickedList) || pickedList.length === 0) return;
		this.importOpen(pickedList);
	}

	// fileList: [{ name, text }]
	importOpen(fileList) {
		const rowList = fileList.map((one, index) => {
			const read = connectionFileRead(one.text);
			if (read.why) return { id: `file-${index}`, fileName: one.name, why: read.why, file: null, agentId: '', isTicked: false, result: null };
			const agentId = importAgentIdOf(read.file, { agentList: this.agentList, there: importRowOf(read.file, { connectionList: this.connectionList, driveList: this.driveList }).there });
			const said = importRowOf(read.file, { connectionList: this.connectionList, driveList: this.driveList, agentId });
			return { id: `file-${index}`, fileName: one.name, why: '', file: read.file, agentId, isTicked: said.state !== STATE_SAME, result: null };
		});
		this.dialog = { kind: DIALOG_IMPORT, phase: IMPORT_PICK, conflict: CONFLICT_COPY, rowList, secretList: [], secretAt: 0, secretSaid: '' };
	}

	// a file of the import against what is there now, for the agent chosen for it
	importSaidOf(row) {
		if (!row.file) return { state: '', there: null, canChange: false, pointList: [], says: row.why };
		return importRowOf(row.file, { connectionList: this.connectionList, driveList: this.driveList, agentId: row.agentId });
	}

	importRowSet(id, patch) {
		if (this.dialog?.kind !== DIALOG_IMPORT || this.dialog.phase !== IMPORT_PICK) return;
		this.dialog = { ...this.dialog, rowList: this.dialog.rowList.map((row) => (row.id === id ? { ...row, ...patch } : row)) };
	}

	importConflictSet(conflict) { if (this.dialog?.kind === DIALOG_IMPORT) this.dialog = { ...this.dialog, conflict }; }

	// why the import cannot begin ('' when it can)
	get importWhy() {
		const dialog = this.dialog;
		if (dialog?.kind !== DIALOG_IMPORT) return '';
		const tickedList = dialog.rowList.filter((row) => row.isTicked && row.file);
		if (dialog.rowList.every((row) => !row.file)) return 'None of the files holds a connection that reads.';
		if (tickedList.length === 0) return dialog.rowList.every((row) => !row.file || this.importSaidOf(row).state === STATE_SAME) ? 'Everything in the files is here already.' : 'Tick what to take in.';
		const away = tickedList.find((row) => !row.agentId);
		if (away) return `Choose the agent that takes ${away.file.name}.`;
		return '';
	}

	// each file ticked is made: its connection, then its access points; then the passwords are asked, one by one
	async importRun() {
		const dialog = this.dialog;
		if (dialog?.kind !== DIALOG_IMPORT || dialog.phase !== IMPORT_PICK || this.importWhy) return;
		this.dialog = { ...dialog, phase: IMPORT_MAKING };
		const secretList = [];
		const rowSaid = (id, result) => runInAction(() => { if (this.dialog?.kind === DIALOG_IMPORT) this.dialog = { ...this.dialog, rowList: this.dialog.rowList.map((row) => (row.id === id ? { ...row, result } : row)) }; });
		let isDriveChanged = false;
		for (const row of dialog.rowList) {
			if (!row.isTicked || !row.file) continue;
			rowSaid(row.id, { state: 'making', text: '', connectionId: '' });
			const said = this.importSaidOf(row);
			const made = await this.importOne(row, said, dialog.conflict);
			isDriveChanged = isDriveChanged || made.pointCount > 0;
			if (made.isSecretWanted) secretList.push(made.connectionId);
			rowSaid(row.id, made);
		}
		if (isDriveChanged) this.given.onSpaceChange();
		runInAction(() => {
			if (this.dialog?.kind !== DIALOG_IMPORT) return;
			this.dialog = { ...this.dialog, phase: secretList.length > 0 ? IMPORT_SECRET : IMPORT_DONE, secretList, secretAt: 0, secretSaid: '' };
		});
	}

	// one file taken in -> { state: made | changed | failed, text, connectionId, pointCount, isSecretWanted }
	async importOne(row, said, conflict) {
		const { file, agentId } = row;
		const failed = (result, fallback) => ({ state: 'failed', text: this.refusalTextOf(result, fallback), connectionId: '', pointCount: 0, isSecretWanted: false });
		let connection = null;
		let state = 'made';
		let pointList = said.pointList;
		if (file.connection.kind !== ACCESS_LOCAL) {
			const { kind, ...fields } = file.connection;
			if (said.there && said.state === STATE_DIFFERS && conflict === CONFLICT_CHANGE && said.canChange) {
				// the one here made as the file says: its fields, then the access points it lacks
				const patch = connectionPatchOf({ ...connectionDraftOf(kind, { ...fields }), name: said.there.name }, said.there);
				if (Object.keys(patch).length > 0) {
					const result = await this.api.connectionSet(said.there.connectionId, patch);
					if (result.code !== 0) return failed(result, 'The connection was not changed.');
					runInAction(() => this.connectionApply(result.data?.connection));
				}
				connection = this.connectionGet(said.there.connectionId) ?? said.there;
				state = 'changed';
			} else {
				const name = said.there ? importNameOf(file.name, file.folder, this.connectionList) : file.name;
				const result = await this.api.connectionCreate({ agentId, name, folder: file.folder, kind, ...fields });
				if (result.code !== 0) return failed(result, 'The connection was not made.');
				connection = result.data?.connection;
				runInAction(() => { this.connectionApply(connection); this.folderShow(connection.folder); });
				// beside the one here: every access point of the file is made on the new one
				pointList = file.accessPointList.map((point) => ({ ...point, state: STATE_NEW, driveId: '' }));
			}
		}
		let pointCount = 0;
		const failList = [];
		for (const point of pointList) {
			if (point.state === STATE_SAME) continue;
			const setting = { isEditable: point.isEditable, isDisabled: point.isDisabled };
			const access = file.connection.kind === ACCESS_LOCAL ? { kind: ACCESS_LOCAL, path: point.path }
				: { kind: file.connection.kind, connectionId: connection.connectionId, ...(file.connection.kind === ACCESS_SMB ? { share: point.share } : {}), path: point.path };
			const result = point.state === STATE_NEW
				? await this.api.driveCreate({ name: point.name, agentId: connection?.agentId ?? agentId, access, setting })
				: await this.api.driveSet(point.driveId, { name: point.name, setting });
			if (result.code === 0) pointCount += 1;
			else failList.push(`${point.name}: ${this.refusalTextOf(result, 'not made')}`);
		}
		const hasSecret = connection ? connectionKindOf(connection.kind)?.hasSecret === true && Boolean(connection.user) && state === 'made' : false;
		const what = file.connection.kind === ACCESS_LOCAL ? `${pointCount} ${pointCount === 1 ? 'folder' : 'folders'} added` : `${state === 'changed' ? 'Changed' : `Made${connection.name !== file.name ? ` as ${connection.name}` : ''}`}${pointCount ? `, with ${pointCount === 1 ? 'an access point' : `${pointCount} access points`}` : ''}`;
		return { state: failList.length > 0 && pointCount === 0 && !connection ? 'failed' : state, text: `${what}.${failList.length ? ` Not made: ${failList.join('; ')}` : ''}`, connectionId: connection?.connectionId ?? '', pointCount, isSecretWanted: hasSecret };
	}

	get importSecretConnection() {
		const dialog = this.dialog;
		return dialog?.kind === DIALOG_IMPORT && dialog.phase === IMPORT_SECRET ? this.connectionGet(dialog.secretList[dialog.secretAt]) : null;
	}

	// the password of the connection asked now: set, and its agent connects. reached: the next one
	async importSecretSet(password) {
		const connection = this.importSecretConnection;
		if (!connection) return;
		const says = await this.secretSet(connection.connectionId, password);
		runInAction(() => {
			if (this.dialog?.kind !== DIALOG_IMPORT) return;
			if (says.isReached) this.importSecretNext();
			else this.dialog = { ...this.dialog, secretSaid: says.text };
		});
	}

	// left out: the connection says "Password needed" until it is set
	importSecretSkip() { this.importSecretNext(); }

	importSecretNext() {
		const dialog = this.dialog;
		if (dialog?.kind !== DIALOG_IMPORT) return;
		const secretAt = dialog.secretAt + 1;
		this.dialog = secretAt < dialog.secretList.length ? { ...dialog, secretAt, secretSaid: '' } : { ...dialog, phase: IMPORT_DONE, secretSaid: '' };
		if (secretAt >= dialog.secretList.length) this.given.onSpaceChange();
	}

	// ---------------------------------------------------------------------- dialogs

	dialogSet(patch) { if (this.dialog) this.dialog = { ...this.dialog, ...patch }; }

	dialogClose() {
		const was = this.dialog;
		this.dialog = null;
		if (was?.kind === DIALOG_ADD) this.add.close();
	}
}

export { STATE_DIFFERS, STATE_NEW, STATE_SAME };
