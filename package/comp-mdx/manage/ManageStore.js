import { makeAutoObservable, observable, runInAction } from 'mobx';
import { ConnectionStore } from '../file/ConnectionStore.js';
import { DriveAdd } from '../file/DriveAdd.js';
import { linkKeyBuild, pathNormalize } from '../file/file-format.js';
import {
	PLACE_AGENT, PLACE_CONNECTION, PLACE_DRIVE, agentStateRead, locationParamsOf, managePlaceBuild, managePlaceRead, manageTreeBuild, nameNextOf, refusalOf, settingDraftOf, settingPatchOf, settingSaidOf,
} from './manage-format.js';

// The state of the portal Manage (../../doc/README.md#the-portal-manage): the agents, the connections and
// the file access points (in the code: drives) of the space of the account, its public links, the place
// shown, what was read of one agent, the dialogs open and the questionnaire of a new access point. Nothing
// else of the portal talks to the service.
//
//   new ManageStore({ api, clipboardWrite? })
//     api   fileApiBuild(transportAccountBuild(…)) of ../file/file-api.js
//
//   the space        status (idle | loading | ready | error), refusal, agentList, driveList, treeItemList
//   its links        linkList (every public link of the space, each with its key), linkStatus
//   the place        place { kind: '' | agent | drive | connection, id }: the address of the portal (goSet, placeApply)
//   its connections  connection (../file/ConnectionStore.js: the tree of them, the one shown, what is done to
//                    them: the model the portal Files holds too). The place connection/{id} is the one it shows
//   an agent read    agentDetailById { agentId: { state: loading | ready | error, value, locationList, message } }:
//                    what agentInfo answered, newer than the state row the space lists (and, of a space of the
//                    version before, the network places locationList answered: placeSave, placeDirectSet, placeRemove)
//   a drive checked  checkById { driveId: { state: loading | ready | error, value, message, timeMs } }
//   a write          busy ('' or what runs), notice { text, isError }: what the last write was told
//   a dialog         dialog { kind, … }: one at a time (install, rename, place, remove, driveAdd, linkFolder)
//   a drive's draft  settingDraft of the drive shown (in use or off, read only or editable), written once by
//                    settingSave
//   a new drive      driveAddFlow (../file/DriveAdd.js: the questionnaire the portal Files makes a drive with
//                    too); driveAdd: its answers, and the folder being looked into
//
// The space is asked again every half minute, and only while the tab is seen.

const POLL_MS = 30000;
const POLL_TICK_MS = 5000;

export const DIALOG_INSTALL = 'install';
export const DIALOG_RENAME = 'rename';
export const DIALOG_PLACE = 'place';
export const DIALOG_REMOVE = 'remove';
export const DIALOG_DRIVE_ADD = 'driveAdd';
export const DIALOG_LINK_FOLDER = 'linkFolder';
export const SIDE_WIDTH_DEFAULT = 260;

export class ManageStore {
	status = 'idle';
	refusal = { reason: '', text: '', code: 0 };
	agentList = [];
	driveList = [];
	linkList = [];
	linkStatus = 'idle';
	place = { kind: '', id: '' };
	agentDetailById = {};
	checkById = {};
	busy = '';
	notice = { text: '', isError: false };
	dialog = null;
	settingDraft = null;
	settingDriveId = '';
	// the questionnaire of a drive (../file/DriveAdd.js), made once below
	driveAddFlow = null;
	// the connections of the account (../file/ConnectionStore.js), made once below
	connection = null;
	// the folder of a drive whose links are shown though it has none yet, and whose dialog of a new
	// link opens once (a folder just chosen for a link): { driveId, path, isIssueWanted }
	linkFolderNew = null;
	// the agents of the tree folded by the reader (an agent is a folder holding its drives)
	treeFoldedIdList = [];
	sideWidth = SIDE_WIDTH_DEFAULT;

	constructor({ api, clipboardWrite } = {}) {
		this.api = api;
		this.clipboardWrite = clipboardWrite ?? ((text) => globalThis.navigator?.clipboard?.writeText?.(text));
		this.go = null;
		this.pollTimer = null;
		this.pollTime = 0;
		this.isStarted = false;
		this.browseSeq = 0;
		this.serviceId = '';
		makeAutoObservable(this, {
			api: false, clipboardWrite: false, go: false, pollTimer: false, pollTime: false, isStarted: false, browseSeq: false, serviceId: false, driveAddFlow: false, connection: false,
			agentList: observable.ref, driveList: observable.ref, linkList: observable.ref, place: observable.ref, agentDetailById: observable.ref, checkById: observable.ref,
			notice: observable.ref, dialog: observable.ref, settingDraft: observable.ref, refusal: observable.ref, treeFoldedIdList: observable.ref,
			linkFolderNew: observable.ref,
		}, { autoBind: true });
		this.connection = new ConnectionStore({
			api, agentListGet: () => this.agentList, driveListGet: () => this.driveList,
			noticeSet: (tone, text) => this.noticeSet(text, tone === 'error'), refusalTextOf: (result, fallback) => refusalOf(result).text || fallback || '',
			onSpaceChange: () => { void this.load({ isQuiet: true }); },
			// the thing of the tree chosen is the place of the portal: its address is a link, Back and Forward walk it
			onSelect: (id) => this.placeGo(PLACE_CONNECTION, id),
			drive: {
				open: (driveId) => this.placeGo(PLACE_DRIVE, driveId), addOpen: (asked) => this.driveAddOpen(asked), disabledSet: this.driveDisabledSet, editableSet: this.driveEditableSet,
				removeAsk: (driveId) => this.dialogOpen({ kind: DIALOG_REMOVE, placeKind: PLACE_DRIVE, id: driveId, name: this.driveGet(driveId)?.name ?? '' }), isPending: () => Boolean(this.busy),
			},
		});
		this.driveAddFlow = new DriveAdd({
			api, agentListGet: () => this.agentList, driveGet: this.driveGet, connectionListGet: () => this.connection.connectionList, isConnectionServedGet: () => this.connection.isServed,
			connectionHook: this.connection.hook, write: (run, option) => this.write('driveAdd', run, option), onDone: this.driveAddDone, onClose: this.driveAddClosed, refusalTextOf: (result) => refusalOf(result).text,
		});
	}

	// ------------------------------------------------------------------ what is read

	get treeItemList() {
		return manageTreeBuild(this.agentList, this.driveList);
	}

	get agentShown() {
		return this.place.kind === PLACE_AGENT ? this.agentList.find((one) => one.agentId === this.place.id) ?? null : null;
	}

	get driveShown() {
		return this.place.kind === PLACE_DRIVE ? this.driveGet(this.place.id) : null;
	}

	agentGet(agentId) {
		return this.agentList.find((one) => one.agentId === agentId) ?? null;
	}

	driveGet(driveId) {
		return this.driveList.find((one) => one.driveId === driveId) ?? null;
	}

	driveListOfAgent(agentId) {
		return this.driveList.filter((one) => one.agentId === agentId);
	}

	linkListOfDrive(driveId) {
		return this.linkList.filter((one) => one.target?.driveId === driveId);
	}

	// what an agent said of itself last: what agentInfo answered, else its state row
	agentStateOf(agentId) {
		const detail = this.agentDetailById[agentId];
		if (detail?.state === 'ready' && detail.value) return detail.value;
		return this.agentGet(agentId)?.state ?? null;
	}

	// the network places an agent knows: what locationList answered (with hasPassword), else what its state says
	locationListOf(agentId) {
		const detail = this.agentDetailById[agentId];
		if (Array.isArray(detail?.locationList)) return detail.locationList;
		return agentStateRead(this.agentStateOf(agentId)).locationList;
	}

	get isSettingDirty() {
		const drive = this.driveShown;
		if (!drive || !this.settingDraft || this.settingDriveId !== drive.driveId) return false;
		return Object.keys(settingPatchOf(this.settingDraft, drive.setting)).length > 0;
	}

	// ----------------------------------------------------------------- start, stop

	goSet(go) {
		this.go = go;
	}

	start() {
		if (this.isStarted) return;
		this.isStarted = true;
		if (this.status === 'idle') void this.load();
		this.pollTimer = setInterval(() => {
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
			if (Date.now() - this.pollTime < POLL_MS || this.status === 'loading') return;
			void this.load({ isQuiet: true });
		}, POLL_TICK_MS);
	}

	stop() {
		this.isStarted = false;
		clearInterval(this.pollTimer);
		this.pollTimer = null;
	}

	// the agents and the drives of the space, then its links. isQuiet: asked again, what is shown
	// stays while it is asked
	async load({ isQuiet = false } = {}) {
		if (!isQuiet) this.status = 'loading';
		this.pollTime = Date.now();
		const result = await this.api.spaceGet();
		runInAction(() => {
			this.pollTime = Date.now();
			if (result.code !== 0) {
				this.refusal = refusalOf(result);
				if (!isQuiet || this.status !== 'ready') this.status = 'error';
				return;
			}
			this.refusal = refusalOf(null);
			this.agentList = result.data?.agentList ?? [];
			this.driveList = result.data?.driveList ?? [];
			// the connections of the account, where the space keeps them (one of the version before answers none)
			this.connection.spaceApply(result.data);
			this.status = 'ready';
			this.settingDraftEnsure();
		});
		if (result.code === 0) await this.linkLoad();
		return result;
	}

	// the id of the space: what the key of a public link begins with
	async serviceIdGet() {
		if (this.serviceId) return this.serviceId;
		const result = await this.api.instanceGet();
		if (result.code === 0) this.serviceId = String(result.data?.serviceId ?? '');
		return this.serviceId;
	}

	// a link with its key ({serviceId}.{token}): what the address of the portal Shared holds
	async linkKeyAdd(link) {
		if (!link || typeof link !== 'object' || link.key) return link;
		const serviceId = await this.serviceIdGet();
		const key = linkKeyBuild(serviceId, link.token);
		return key ? { ...link, key } : link;
	}

	// every public link of the space
	async linkLoad() {
		const result = await this.api.linkList();
		const linkList = result.code === 0 ? await Promise.all((result.data?.linkList ?? []).map((link) => this.linkKeyAdd(link))) : null;
		runInAction(() => {
			if (linkList) this.linkList = linkList;
			this.linkStatus = linkList ? 'ready' : 'error';
		});
		return result;
	}

	// --------------------------------------------------------------------- the place

	placeApply(at) {
		const place = managePlaceRead(at);
		if (place.kind === this.place.kind && place.id === this.place.id) return;
		this.place = place;
		this.linkFolderNew = null;
		this.settingDraftEnsure({ isReset: true });
		if (place.kind === PLACE_AGENT) void this.agentRead(place.id);
		// the thing of the tree of connections the address names is the one shown
		if (place.kind === PLACE_CONNECTION) this.connection.selectApply(place.id);
		// of a space of the version before, where a drive lies is said with the address of its place, which its agent knows
		if (place.kind === PLACE_DRIVE && !this.connection.isServed) {
			const agentId = this.driveGet(place.id)?.agentId;
			if (agentId && !this.agentDetailById[agentId]) void this.agentRead(agentId);
		}
	}

	placeGo(kind = '', id = '') {
		const at = managePlaceBuild(kind, id);
		// a store nobody gave an address to (a test, a page without one) is its own place
		if (this.go) this.go(at); else this.placeApply(at);
	}

	treeOpen(item) {
		if (item?.kind && item.thing) this.placeGo(item.kind, item.kind === PLACE_AGENT ? item.thing.agentId : item.thing.driveId);
	}

	sideWidthSet(width) {
		this.sideWidth = width;
	}

	treeFoldedSet(idList) {
		this.treeFoldedIdList = idList;
	}

	noticeSet(text, isError = false) {
		this.notice = { text: String(text ?? ''), isError };
	}

	// one write: the store is busy with it, its refusal said; then the space read again
	async write(busy, run, { textDone = '', isLoaded = true } = {}) {
		if (this.busy) return { code: -1, message: 'Another change is still running.' };
		this.busy = busy;
		this.noticeSet('');
		let result;
		try {
			result = await run();
		} catch (error) {
			result = { code: -9, message: String(error?.message ?? error) };
		}
		runInAction(() => {
			this.busy = '';
			if (result.code !== 0) this.noticeSet(refusalOf(result).text, true);
			else if (textDone) this.noticeSet(typeof textDone === 'function' ? textDone(result) : textDone);
		});
		if (result.code === 0 && isLoaded) await this.load({ isQuiet: true });
		return result;
	}

	copy(text, what) {
		void Promise.resolve(this.clipboardWrite(text)).then(() => this.noticeSet(`Copied ${what}.`), () => this.noticeSet(`${what} could not be copied.`, true));
	}

	// ------------------------------------------------------------------------ agents

	// what the agent says of itself now, and the places it knows, asked of it directly
	async agentRead(agentId) {
		const agent = this.agentGet(agentId);
		if (agent && !agent.isOnline) return;
		const before = this.agentDetailById[agentId];
		this.agentDetailById = { ...this.agentDetailById, [agentId]: { state: 'loading', value: before?.value ?? null, locationList: before?.locationList ?? null, message: '' } };
		// the network places an agent knows are asked of a space of the version before alone: one that keeps connections says them itself
		const [info, place] = await Promise.all([this.api.agentInfo(agentId), this.connection.isServed ? null : this.api.locationList(agentId)]);
		runInAction(() => {
			this.agentDetailById = {
				...this.agentDetailById,
				[agentId]: info.code === 0
					? { state: 'ready', value: info.data ?? null, locationList: place?.code === 0 && Array.isArray(place.data?.locationList) ? place.data.locationList : null, message: '' }
					: { state: 'error', value: before?.value ?? null, locationList: before?.locationList ?? null, message: refusalOf(info).text },
			};
		});
	}

	// made at once with the next free name, then the way to install it shown
	async agentAdd() {
		const name = nameNextOf('Agent', this.agentList.map((one) => one.name));
		const result = await this.write('agentAdd', () => this.api.agentCreate(name));
		if (result.code !== 0) return;
		const agent = result.data?.agent;
		runInAction(() => {
			this.dialog = { kind: DIALOG_INSTALL, agentId: agent?.agentId ?? '', joinToken: String(result.data?.joinToken ?? ''), isNew: true };
		});
		if (agent?.agentId) this.placeGo(PLACE_AGENT, agent.agentId);
	}

	async installOpen(agentId) {
		this.dialog = { kind: DIALOG_INSTALL, agentId, joinToken: '', isNew: false };
		const result = await this.api.agentJoinTokenGet(agentId);
		runInAction(() => {
			if (this.dialog?.kind !== DIALOG_INSTALL || this.dialog.agentId !== agentId) return;
			this.dialog = result.code === 0 ? { ...this.dialog, joinToken: String(result.data?.joinToken ?? '') } : { ...this.dialog, message: refusalOf(result).text };
		});
	}

	// a management op of an agent, then what it says of itself read again
	async agentOp(agentId, busy, run, textDone) {
		const result = await this.write(busy, run, { textDone, isLoaded: false });
		if (result.code === 0) await Promise.all([this.agentRead(agentId), this.load({ isQuiet: true })]);
		return result;
	}

	// a network place kept: a new one, or one changed (a password left empty keeps the one the agent has)
	placeSave(agentId, location, isNew) {
		const params = locationParamsOf(location);
		return this.agentOp(agentId, 'place', () => this.api.locationSet(agentId, params), isNew ? `The connection ${params.name} is known to the agent.` : `The connection ${params.name} was changed.`);
	}

	// direct mode of a place turned on or off, nothing else of it changed
	placeDirectSet(agentId, location, isDirectOffered) {
		const params = locationParamsOf({ ...location, password: '', isDirectOffered });
		return this.agentOp(agentId, 'place', () => this.api.locationSet(agentId, params),
			isDirectOffered ? `Direct mode is offered for ${params.name}: a phone at home may ask it itself.` : `Direct mode is not offered for ${params.name}: its account stays at the agent.`);
	}

	placeRemove(agentId, name) {
		return this.agentOp(agentId, 'place', () => this.api.locationRemove(agentId, name), `The connection ${name} was forgotten.`);
	}

	async rename(kind, id, name) {
		const text = String(name ?? '').trim();
		const result = await this.write('rename', () => (kind === PLACE_AGENT ? this.api.agentRename(id, text) : this.api.driveSet(id, { name: text })), { textDone: `Renamed to ${text}.` });
		if (result.code === 0) this.dialogClose();
		return result;
	}

	async remove(kind, id) {
		const thing = kind === PLACE_AGENT ? this.agentGet(id) : this.driveGet(id);
		const result = await this.write('remove', () => (kind === PLACE_AGENT ? this.api.agentRemove(id) : this.api.driveRemove(id)), { textDone: `${thing?.name ?? 'It'} was removed.` });
		if (result.code === 0) {
			this.dialogClose();
			if (this.place.kind === kind && this.place.id === id) this.placeGo(kind === PLACE_DRIVE && thing?.agentId ? PLACE_AGENT : '', kind === PLACE_DRIVE ? thing?.agentId ?? '' : '');
		}
		return result;
	}

	// ------------------------------------------------------------------------ drives

	// the root of a drive looked at by its agent now: reached? written?
	async driveCheck(driveId) {
		const before = this.checkById[driveId];
		this.checkById = { ...this.checkById, [driveId]: { state: 'loading', value: before?.value ?? null, message: '', timeMs: before?.timeMs ?? 0 } };
		const result = await this.api.driveCheck(driveId);
		runInAction(() => {
			this.checkById = {
				...this.checkById,
				[driveId]: result.code === 0 ? { state: 'ready', value: result.data ?? null, message: '', timeMs: Date.now() } : { state: 'error', value: null, message: refusalOf(result).text, timeMs: Date.now() },
			};
		});
		if (result.code === 0) void this.load({ isQuiet: true });
		return result;
	}

	settingDraftEnsure({ isReset = false } = {}) {
		const drive = this.driveShown;
		if (!drive) {
			this.settingDraft = null;
			this.settingDriveId = '';
			return;
		}
		// a draft being changed is kept while the space is asked again
		if (!isReset && this.settingDriveId === drive.driveId && this.settingDraft && this.isSettingDirty) return;
		this.settingDraft = settingDraftOf(drive.setting);
		this.settingDriveId = drive.driveId;
	}

	settingDraftSet(patch) {
		this.settingDraft = { ...(this.settingDraft ?? settingDraftOf(this.driveShown?.setting)), ...patch };
	}

	settingDraftCancel() {
		this.settingDraftEnsure({ isReset: true });
	}

	async settingSave() {
		const drive = this.driveShown;
		if (!drive || !this.settingDraft) return;
		const patch = settingPatchOf(this.settingDraft, drive.setting);
		if (Object.keys(patch).length === 0) return;
		const result = await this.write('setting', () => this.api.driveSet(drive.driveId, { setting: patch }), {
			textDone: (done) => `${settingSaidOf(patch)}${done.data?.isAgentTold === false ? ' Its agent was away: it takes this up when it connects.' : ''}`,
		});
		if (result.code === 0) runInAction(() => this.settingDraftEnsure({ isReset: true }));
	}

	// a drive turned off, or on again, at once (the menu of a drive in the tree, its row on the page of its
	// connection): the same setting
	async driveDisabledSet(driveId, isDisabled) {
		const patch = { isDisabled: Boolean(isDisabled) };
		const result = await this.write('setting', () => this.api.driveSet(driveId, { setting: patch }), { textDone: () => settingSaidOf(patch) });
		if (result.code === 0) runInAction(() => this.settingDraftEnsure({ isReset: true }));
		return result;
	}

	// made read only, or editable, at once (its row on the page of its connection)
	async driveEditableSet(driveId, isEditable) {
		const patch = { isEditable: Boolean(isEditable) };
		const result = await this.write('setting', () => this.api.driveSet(driveId, { setting: patch }), { textDone: () => settingSaidOf(patch) });
		if (result.code === 0) runInAction(() => this.settingDraftEnsure({ isReset: true }));
		return result;
	}

	// ---------------------------------------------------- a new drive, a drive that lies elsewhere
	//
	// the questionnaire is the one the portal Files makes a drive with (../file/DriveAdd.js): here it reads
	// the agents as this store keeps them, and its change is a write of this store

	get driveAdd() { return this.driveAddFlow.value; }
	get driveAddSourceList() { return this.driveAddFlow.sourceList; }
	get driveAddSource() { return this.driveAddFlow.source; }
	get driveAddAccess() { return this.driveAddFlow.access; }

	// asked: { driveId } (where a drive lies from now on), { agentId } (a new connection starts with that agent),
	// { connectionId } or { agentId, isLocal } (what it lies on is said: it opens at the folder); nothing: its first question
	driveAddOpen(asked = {}) {
		this.driveAddFlow.open(asked ?? {});
		this.dialog = { kind: DIALOG_DRIVE_ADD };
	}

	driveAddSet(patch) { this.driveAddFlow.set(patch); }
	browse(partList) { return this.driveAddFlow.browse(partList); }

	driveAddFinish() { return this.driveAddFlow.finish(); }

	// the drive made is the place shown; one whose place was changed stays where it is shown
	driveAddDone(answer) {
		const driveId = answer.data?.drive?.driveId;
		if (answer.data?.isNew && driveId) this.placeGo(PLACE_DRIVE, driveId);
	}

	// the questionnaire closed (made, or given up): its dialog goes
	driveAddClosed() {
		if (this.dialog?.kind === DIALOG_DRIVE_ADD) this.dialog = null;
	}

	// -------------------------------------------------- a folder of a drive chosen for a new link
	//
	// dialog { kind: linkFolder, driveId, partList, browse { state, entryList, message } }: the folders
	// of the drive itself, asked as a page reads them (dirList)

	linkFolderOpen(driveId) {
		this.dialog = { kind: DIALOG_LINK_FOLDER, driveId, partList: [], browse: { state: 'idle', entryList: [], message: '' } };
		void this.linkFolderBrowse([]);
	}

	async linkFolderBrowse(partList) {
		const dialog = this.dialog;
		if (dialog?.kind !== DIALOG_LINK_FOLDER) return;
		const seq = ++this.browseSeq;
		this.dialog = { ...dialog, partList, browse: { ...dialog.browse, state: 'loading', message: '' } };
		const result = await this.api.dirList(dialog.driveId, partList.join('/'), { limit: 1000 });
		runInAction(() => {
			if (seq !== this.browseSeq || this.dialog?.kind !== DIALOG_LINK_FOLDER) return;
			this.dialog = {
				...this.dialog,
				browse: result.code === 0
					? { state: 'ready', entryList: (result.data?.entryList ?? []).filter((one) => one.isDir), message: result.data?.cursor ? 'Only the first folders are listed.' : '' }
					: { state: 'error', entryList: [], message: refusalOf(result).text },
			};
		});
	}

	// the folder looked into is the one a link is issued for: its links are shown, and the dialog of a new one opens
	linkFolderChoose() {
		const dialog = this.dialog;
		if (dialog?.kind !== DIALOG_LINK_FOLDER) return;
		this.linkFolderNew = { driveId: dialog.driveId, path: pathNormalize(dialog.partList.join('/')), isIssueWanted: true };
		this.dialogClose();
	}

	// the dialog of a new link was opened for the folder chosen: not opened again
	linkFolderIssueDone() {
		if (this.linkFolderNew?.isIssueWanted) this.linkFolderNew = { ...this.linkFolderNew, isIssueWanted: false };
	}

	// ------------------------------------------------------------------------ dialogs

	dialogOpen(dialog) {
		this.dialog = dialog;
	}

	dialogClose() {
		this.dialog = null;
		this.driveAddFlow.close();
		this.browseSeq += 1;
	}

	// the connections of the account shown as the place of the portal (the thing of its tree: id)
	connectionGo(id = '') { this.placeGo(PLACE_CONNECTION, id); }
}
