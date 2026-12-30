import { makeAutoObservable, observable, runInAction } from 'mobx';
import { lineDiffHunkList } from '@wwf971/react-comp-misc/mui/text-diff-lines.js';
import {
	BOOKMARK_FOLDER, bookmarkAdd, bookmarkFolderMake, bookmarkListRead, bookmarkMove, bookmarkOfPlace, bookmarkPlaceMake, bookmarkRemove, bookmarkRename, idMake,
} from './file-bookmark.js';
import { cacheBuild } from './file-cache.js';
import { ConnectionStore } from './ConnectionStore.js';
import { DriveAdd } from './DriveAdd.js';
import { sealKeyMake as sealKeyMakeDefault } from './file-direct-seal.js';
import { driveIsOff } from './file-drive.js';
import {
	ACCESS_LOCAL, ACCESS_SMB, DEVICE_DRIVE_ID, JOB_BRING, JOB_COPY, JOB_DELETE, JOB_MOVE, JOB_TAKE, SHOW_AUDIO, SHOW_IMAGE, SHOW_OTHER, SHOW_PDF, SHOW_TEXT, SHOW_VIDEO, isThumbOffered, jobIsEnded, nameWhy, pathIsWithin,
	pathJoin, pathName, pathNormalize, pathParent, showKindOf,
} from './file-format.js';
import { DIR_COUNT_NAME_MAX, THUMB_COUNT_MAX } from './file-api.js';
import { hostPageBuild } from './file-host.js';
import { KEEP_BOOKMARK, KEEP_DRIVE, bookmarkKeptMake, bookmarkKeptRead, driveKeptMake, driveKeptRead } from './file-keep.js';
import { LOOK_GRID, ON_EXIST_BY_CHOICE, VIEW_DEFAULT, clashListOf, entryListFilter, entryListSort, selectionRangeOf, viewRead } from './file-list.js';
import { SOURCE_CLOUD, SOURCE_DIRECT, jobSourceKindOf, sourceCloudBuild } from './file-source.js';
import { transferRun } from './file-transfer.js';
import { placeAtBuild, placeAtRead, placeIsHome, placeIsSame, placeKeyOf, placeOf, tabBack, tabCanBack, tabCanForward, tabDriveDrop, tabForward, tabGo, tabListRead, tabMake } from './file-tab.js';
import { countText, refusalNone, refusalOf } from './file-words.js';

// The store of the portal Files (../../doc/files.md): the drives of an account (or the one folder of a
// public link), the tabs open and where each has been, what was read of every folder, what is chosen,
// the clipboard, the jobs, the file shown, the bookmarks, the links. FileDesk draws it; the portals
// (and the app on a phone) make it with who is asked (api: file-api.js) and where it runs (host:
// file-host.js).
//
// START READING HERE: open() draws the desk before the space is read (what the device kept of the drives,
// and what needs no answer); load() reads the space; go() moves a tab; folderLoad() reads a folder through
// sourceOf(driveId): the cloud source, or the direct one for a drive the device reaches itself now
// (file-source.js; @file-access-smb/doc/file-remote-direct.md). Everything that changes a drive asks
// changeWhy(driveId) first: a drive is changed only when it is editable AND Edit is on.
//
// The drives themselves are made, renamed, turned off and removed here too (driveAddOpen, driveRename,
// driveDisabledSet, driveEditableSet, driveRemove): changes of the space of the account, not of a disk, so
// Edit has no say in them. A drive turned off stays listed and is entered by nothing (driveIsOff).
//
// What a person reads calls a drive a FILE ACCESS POINT (the code and the contract keep drive): a folder
// reached through a CONNECTION of the account (an address and an account an agent reaches a storage by),
// or a folder of the machine of an agent. The connections themselves (the tree of them, each with its
// access points, made, changed, written as files) are the model this store holds as `connection`
// (ConnectionStore.js), shown over the desk from the side (connectionOpen).
//
// Nothing here draws, and nothing here names a page or a device: what differs between them is the host.

// the one drive of a public link: the folder the link opens
export const LINK_DRIVE_ID = 'link';

export const DIRECT_OFF = 'off';           // asked the cloud way
export const DIRECT_PROBING = 'probing';   // being looked for on this network
export const DIRECT_ON = 'on';             // asked by the device itself

const JOB_POLL_MS = 700;
const SPACE_REFRESH_MS = 60000;
const RECENT_MAX = 12;
const VIEW_KEEP_MAX = 300;
const PAGE_LIMIT = 500;
const TEXT_EDIT_SIZE_MAX = 2 * 1024 * 1024;

const KEEP_TAB = 'tab';
const KEEP_VIEW = 'view';
const KEEP_HIDDEN = 'hidden';
const KEEP_DIRECT = 'direct';
const KEEP_RECENT = 'recent';
const KEEP_SIDE = 'side';
const KEEP_EDIT = 'edit';

// what is stepped through from a file shown: the pictures, films, sounds and documents of its folder
const MEDIA_KIND_LIST = [SHOW_IMAGE, SHOW_VIDEO, SHOW_AUDIO, SHOW_PDF];
// the bytes of these kinds are kept on the device (file-cache.js); of a film or a sound, its address alone
const MEDIA_KEPT_KIND_LIST = [SHOW_IMAGE, SHOW_PDF];
// how long an address the cloud answered is used again (it is signed for longer)
const ADDRESS_LIFE_MS = 80 * 60 * 1000;
const MOVE = 'move';
const COPY = 'copy';

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const isUnreached = (result) => result?.code === -9 || result?.code === -4;
// what a tab holds that is not kept: read where no tab state was made yet
const TAB_STATE_NONE = Object.freeze({ filterText: '', selectedNameList: Object.freeze([]), anchorName: '', isSelecting: false, search: null });

export class FileStore {
	// ---- who is asked, where it runs
	api;
	host;
	sourceCloud;

	// ---- the space
	status = 'idle';            // the space as the service says it: idle | loading | ready | error
	refusal = refusalNone;      // why it was not read (kept while it is asked again, until it is read)
	// the desk is drawn before the space is read (open()): what needs no answer is used at once
	isOpen = false;
	// the drives of the account listed are what this device kept of the last answer (file-keep.js), not said
	// again by the service yet: drawn at once, marked as being read again. null: they are as the service said
	driveKept = null;           // null | { timeMs }
	agentList = [];
	driveList = [];
	link = null;                // a link: { name, isDeep, timeExpireMs }
	placeHead = '';             // a link: its key, the head of the place of the portal

	// ---- direct mode
	directStateByDrive = observable.map();   // driveId -> { state, message }
	isDirectWanted = true;
	directOffByDrive = {};                    // driveId -> true: turned off for this drive on this device

	// ---- the tabs
	tabList = [];
	tabActiveId = '';
	tabStateById = observable.map();          // tabId -> { filterText, selectedNameList, anchorName, isSelecting, search }

	// ---- what was read of the folders
	folderByKey = observable.map();           // placeKey -> Folder
	viewByKey = {};
	viewLast = VIEW_DEFAULT;
	isHiddenShown = false;

	// ---- changing
	isEditing = true;           // on unless the person switched it off: a drive is changed where it is editable AND this is on
	// what waits to be put somewhere, a group a time things were copied or taken to move:
	// [{ id, mode: copy | move, itemList: [{ driveId, path, name, isDir, entry }], fromDriveId, fromPath, timeMs }]
	clipboardList = [];
	pendingByKey = observable.map();          // what is being done now: a key -> true

	// ---- jobs
	jobList = [];               // the newest first; each a Job of the service with { label, touchList, isLocal }

	// ---- the file shown
	viewer = null;
	// the bytes of files as they are shown: `${driveId}\n${path}` -> { status: loading | bringing | ready | error, url, downloadUrl, progress, refusal, isKept }
	mediaByKey = observable.map();

	// ---- the storage of the device itself, as a drive (host.deviceHost)
	deviceAccess = 'unknown';   // unknown | granted | needed

	// ---- bookmarks, links
	bookmark = { status: 'idle', itemList: [], version: 0 };
	bookmarkFoldedIdList = [];
	linkPanel = null;           // { driveId, path, name, status, linkList, describe, refusal } | { isAll: true, ... }
	serviceId = '';             // the id of the space: what the key of a link starts with

	// ---- recent, the side, what was said, the dialog open
	recent = { placeList: [], fileList: [] };
	isSideOpen = false;         // narrow: the drawer
	isJobPanelOpen = false;
	notice = null;              // { tone: info | success | error, text, timeMs }
	dialog = null;              // { kind, ... }: one dialog at a time

	// ---- a drive made: the questionnaire (DriveAdd.js), the one the portal Manage makes a drive with
	driveAdd = null;
	// ---- the connections of the account (ConnectionStore.js), the one the portal Manage shows too
	connection = null;

	constructor({ api, host = hostPageBuild(), sealKeyMake = sealKeyMakeDefault, sourceCloud = null, now = () => Date.now(), jobPollMs = JOB_POLL_MS, cache = null }) {
		this.jobPollMs = jobPollMs;
		this.api = api;
		this.host = host;
		this.now = now;
		this.sealKeyMake = sealKeyMake;
		this.sourceCloud = sourceCloud ?? sourceCloudBuild(api);
		this.cache = cache ?? cacheBuild({ keep: host.keep, now });
		this.mediaAbortByKey = new Map();
		this.goFn = null;
		this.placeAsked = null;
		this.localAbortById = new Map();
		this.sealKey = null;
		this.timerList = [];
		this.stopList = [];
		this.jobTimer = null;
		this.folderSeq = 0;
		this.isStarted = false;
		// whose space it is, as whoever made the store said it (open): what is kept of it is kept for them
		this.owner = '';
		// counts the changes of the bookmarks: a read begun before one is not put over it
		this.bookmarkSeq = 0;
		this.keepRead();
		// the storage of the device is a drive whoever is signed in, and before the space is read
		if (this.deviceDrive) this.driveList = [this.deviceDrive];
		makeAutoObservable(this, {
			api: false, host: false, now: false, jobPollMs: false, sealKeyMake: false, sourceCloud: false, goFn: false, placeAsked: false, localAbortById: false, sealKey: false, timerList: false, stopList: false,
			jobTimer: false, folderSeq: false, isStarted: false, owner: false, bookmarkSeq: false, viewer: observable.ref, dialog: observable.ref, linkPanel: observable.ref, cache: false, mediaAbortByKey: false, driveAdd: false, connection: false,
		}, { autoBind: true });
		this.connection = new ConnectionStore({
			api, agentListGet: () => this.agentList, driveListGet: () => this.driveList, hostGet: () => this.host, now,
			noticeSet: this.noticeSet, refusalTextOf: (result, fallback) => this.refusalOf(result, fallback).text,
			// an access point went with its connection, or was made by an import: the space is read again
			onSpaceChange: () => { void this.load(); },
			drive: {
				open: (driveId) => { this.connection.close(); this.go(placeOf(driveId)); },
				addOpen: (asked) => this.driveAddOpen(asked), disabledSet: this.driveDisabledSet, editableSet: this.driveEditableSet, removeAsk: this.driveRemoveAsk, isPending: this.isDrivePending,
			},
		});
		this.driveAdd = new DriveAdd({
			api, agentListGet: () => this.agentList, driveGet: this.driveGet, connectionListGet: () => this.connection.connectionList, isConnectionServedGet: () => this.connection.isServed,
			connectionHook: this.connection.hook, onDone: this.driveAddDone, onClose: this.driveAddClosed, refusalTextOf: (result) => this.refusalOf(result, 'The file access point was not made.').text,
		});
	}

	// a refusal of the service as a sentence, said to whoever reads here: the owner, or the holder of a link
	refusalOf(result, fallback) { return refusalOf(result, fallback, { isLink: this.isLink }); }

	// =============================================================================== what the device kept

	keepRead() {
		const keep = this.host.keep;
		const tabKept = tabListRead(keep.get(KEEP_TAB));
		this.tabList = tabKept.tabList;
		this.tabActiveId = tabKept.activeId;
		const viewKept = keep.get(KEEP_VIEW);
		this.viewByKey = viewKept?.byKey && typeof viewKept.byKey === 'object' ? Object.fromEntries(Object.entries(viewKept.byKey).map(([key, view]) => [key, viewRead(view)])) : {};
		this.viewLast = viewRead(viewKept?.last);
		this.isHiddenShown = keep.get(KEEP_HIDDEN) === true;
		const directKept = keep.get(KEEP_DIRECT);
		this.isDirectWanted = directKept?.isWanted !== false;
		this.directOffByDrive = directKept?.offByDrive && typeof directKept.offByDrive === 'object' ? { ...directKept.offByDrive } : {};
		const recentKept = keep.get(KEEP_RECENT);
		this.recent = {
			placeList: (Array.isArray(recentKept?.placeList) ? recentKept.placeList : []).filter((one) => one?.driveId).slice(0, RECENT_MAX),
			fileList: (Array.isArray(recentKept?.fileList) ? recentKept.fileList : []).filter((one) => one?.driveId && one?.path).slice(0, RECENT_MAX),
		};
		this.bookmarkFoldedIdList = Array.isArray(keep.get(KEEP_SIDE)?.foldedIdList) ? keep.get(KEEP_SIDE).foldedIdList : [];
		// Edit is on unless it was switched off on this device
		this.isEditing = keep.get(KEEP_EDIT) !== false;
	}

	tabKeep() {
		if (this.isLink) return;
		this.host.keep.set(KEEP_TAB, { tabList: this.tabList.map(({ id, driveId, path, backList, forwardList }) => ({ id, driveId, path, backList, forwardList })), activeId: this.tabActiveId });
	}

	// =================================================================================== who and what

	get isLink() { return Boolean(this.api.isLink); }
	get isDevice() { return this.host.kind === 'device'; }
	get directHost() { return this.host.directHost ?? null; }
	get deviceHost() { return this.isLink ? null : this.host.deviceHost ?? null; }
	// the source of the engine that runs on the device: the drives that are direct now, and its own storage
	get nativeSource() { return this.directHost?.source ?? this.deviceHost?.source ?? null; }
	// the storage of the device as a drive of the list
	get deviceDrive() {
		const deviceHost = this.deviceHost;
		if (!deviceHost) return null;
		return {
			driveId: DEVICE_DRIVE_ID, name: deviceHost.drive?.name || 'This device', agentId: '', access: { kind: 'device' }, setting: { isEditable: true }, timeCreatedMs: 0,
			isAgentOnline: true, isEditable: true, state: { state: 'ready', message: '' }, direct: null, isDevice: true,
		};
	}
	isDeviceDrive(driveId) { return driveId === DEVICE_DRIVE_ID && Boolean(this.deviceHost); }

	driveGet(driveId) { return this.driveList.find((drive) => drive.driveId === driveId) ?? null; }
	agentGet(agentId) { return this.agentList.find((agent) => agent.agentId === agentId) ?? null; }
	// a drive its owner turned off: listed, and entered by nothing until it is turned on
	isDriveOff(driveId) { return driveIsOff(this.driveGet(driveId)); }
	// a drive that is there and in use: what a tab, a folder read, a file shown is of
	driveIsUsed(driveId) { const drive = this.driveGet(driveId); return Boolean(drive) && !driveIsOff(drive); }

	get tabActive() { return this.tabList.find((tab) => tab.id === this.tabActiveId) ?? this.tabList[0] ?? null; }
	get placeActive() { const tab = this.tabActive; return tab ? placeOf(tab.driveId, tab.path) : placeOf(''); }
	get driveActive() { return this.driveGet(this.placeActive.driveId); }
	get folderActive() { const place = this.placeActive; return placeIsHome(place) ? null : this.folderByKey.get(placeKeyOf(place.driveId, place.path)) ?? null; }

	// what a tab holds beside its place, read (never made while something is drawn)
	tabStateOf(tabId) { return this.tabStateById.get(tabId) ?? TAB_STATE_NONE; }
	get tabStateActive() { return this.tabActive ? this.tabStateOf(this.tabActive.id) : null; }
	// the same, to be changed: made the first time
	tabStateMut(tabId = this.tabActiveId) {
		if (!this.tabStateById.has(tabId)) this.tabStateById.set(tabId, { filterText: '', selectedNameList: [], anchorName: '', isSelecting: false, search: null });
		return this.tabStateById.get(tabId);
	}

	// what a tab is called: the folder it shows
	tabLabelOf(tab) {
		if (placeIsHome(tab)) return 'Home';
		const drive = this.driveGet(tab.driveId);
		return pathName(tab.path) || drive?.name || 'An access point';
	}

	// =================================================================================== the space read

	// The desk before the space is read. What this device kept of the drives and the bookmarks of the account
	// is taken: drawn at once, and marked as being read again until the service answered (load()). The tabs
	// are settled against it, and what needs no answer (the storage of the device, what the host shows itself)
	// is used at once; whatever asks the service waits for its own answer, as ever.
	//   owner   who is signed in, as whoever makes the store says it (file-keep.js: OWNER_ANYONE where nobody
	//           signs in). '': nobody is, so nothing of an account is kept or shown; what was kept for another
	//           owner is dropped
	open({ owner = '' } = {}) {
		if (this.isLink) return;
		const wasOpen = this.isOpen;
		const isSame = wasOpen && String(owner ?? '') === this.owner;
		this.owner = String(owner ?? '');
		this.isOpen = true;
		if (isSame) return;
		// read already: another account signed in on a store that stayed is read again
		if (this.status === 'ready') { if (wasOpen) void this.load(); return; }
		const keep = this.host.keep;
		const driveKept = driveKeptRead(keep.get(KEEP_DRIVE), this.owner);
		const bookmarkKept = bookmarkKeptRead(keep.get(KEEP_BOOKMARK), this.owner);
		if (!driveKept) keep.set(KEEP_DRIVE, undefined);
		if (!bookmarkKept) keep.set(KEEP_BOOKMARK, undefined);
		this.agentList = driveKept?.agentList ?? [];
		this.driveList = [...(driveKept?.driveList ?? []), ...(this.deviceDrive ? [this.deviceDrive] : [])];
		this.driveKept = driveKept ? { timeMs: driveKept.timeMs } : null;
		this.bookmark = { status: 'idle', itemList: bookmarkKept?.itemList ?? [], version: bookmarkKept?.version ?? 0 };
		// the drives are known where they were kept, and where nobody is signed in (there are none): a tab of
		// another drive goes Home. not known yet (the first start): a tab stays where it is until the answer
		this.tabsSettle({ isListKnown: Boolean(driveKept) || !this.owner });
		void this.deviceAccessCheck();
		const place = this.placeActive;
		if (!placeIsHome(place) && !this.folderActive) void this.folderLoad(place.driveId, place.path);
	}

	// nobody is signed in any more: what the device kept of the account is dropped
	keptDrop() {
		if (this.isLink) return;
		this.host.keep.set(KEEP_DRIVE, undefined);
		this.host.keep.set(KEEP_BOOKMARK, undefined);
	}

	// the drives as the service said them, kept for the next start (never a list that is only remembered)
	driveKeep() {
		if (this.isLink || !this.owner || this.status !== 'ready') return;
		this.host.keep.set(KEEP_DRIVE, driveKeptMake({ owner: this.owner, driveList: this.driveList, agentList: this.agentList, timeMs: this.now() }));
	}

	bookmarkKeep() {
		if (this.isLink || !this.owner || this.bookmark.status !== 'ready') return;
		this.host.keep.set(KEEP_BOOKMARK, bookmarkKeptMake({ owner: this.owner, itemList: this.bookmark.itemList, version: this.bookmark.version }));
	}

	// whether the host signs a person in itself and nobody is signed in: the drives of an account are not
	// asked for, the host's way in is offered in their place
	get isSignInWanted() { return !this.isLink && this.status !== 'ready' && typeof this.host.signIn === 'function' && !this.host.account; }

	// how the drives of the account stand, for whoever draws them:
	//   ready       as the service said them
	//   signedOut   nobody is signed in (isSignInWanted): none are shown
	//   failed      not read (refusal says why), also while they are asked again; those kept stay listed
	//   kept        as this device kept them (driveKept), being read again
	//   reading     nothing is known yet (the first start)
	get spaceState() {
		if (this.status === 'ready') return 'ready';
		if (this.isSignInWanted) return 'signedOut';
		if (this.refusal.text) return 'failed';
		return this.driveKept ? 'kept' : 'reading';
	}

	// the space is being asked for now
	get isSpaceReading() { return this.status === 'loading'; }

	async load() {
		if (this.status === 'loading') return;
		runInAction(() => { this.status = this.status === 'ready' ? 'ready' : 'loading'; });
		// the desk is drawn already: the bookmarks are asked beside the space, not after it
		if (this.isOpen && !this.isLink && this.bookmark.status === 'idle') void this.bookmarkLoad();
		const result = this.isLink ? await this.api.linkGet() : await this.api.spaceGet();
		if (result.code !== 0) {
			runInAction(() => {
				this.refusal = this.refusalOf(result, this.isLink ? 'The folder was not opened.' : 'Your file access points were not read.');
				if (this.status !== 'ready') this.status = 'error';
			});
			return;
		}
		runInAction(() => {
			const driveBeforeList = this.driveList;
			if (this.isLink) {
				const link = result.data?.link ?? {};
				this.link = { name: String(link.name ?? ''), isDeep: Boolean(link.isDeep), timeExpireMs: Number(link.timeExpireMs) || 0 };
				this.agentList = [];
				this.driveList = [{ driveId: LINK_DRIVE_ID, name: this.link.name || 'Shared folder', agentId: '', access: null, setting: {}, isAgentOnline: result.data?.isAgentOnline !== false, isEditable: false, state: null, direct: null, isLink: true }];
			} else {
				this.agentList = result.data?.agentList ?? [];
				this.driveList = [...(result.data?.driveList ?? []), ...(this.deviceDrive ? [this.deviceDrive] : [])];
				// the connections of the account, where the space keeps them (one of the version before answers none)
				this.connection.spaceApply(result.data);
			}
			this.refusal = refusalNone;
			// a desk drawn before this answer is settled as by any later one: the address follows a tab that moved
			const isFirst = this.status !== 'ready' && !this.isOpen;
			this.status = 'ready';
			this.driveKept = null;
			this.driveKeep();
			// a drive turned off or removed elsewhere (another device, the portal Manage): what was open of it
			// is let go, and said
			const goneList = this.drivesSettle(isFirst, driveBeforeList);
			if (goneList.length > 0) this.noticeSet('info', this.driveGoneSaid(goneList));
		});
		if (!this.isLink) {
			if (this.bookmark.status === 'idle' || this.bookmark.status === 'error') void this.bookmarkLoad();
			void this.directCheckAll();
			void this.deviceAccessCheck();
		}
		const folder = this.folderActive;
		const place = this.placeActive;
		if (!placeIsHome(place) && (!folder || folder.status === 'idle' || folder.status === 'error')) void this.folderLoad(place.driveId, place.path);
	}

	// the tabs against the drives there are: a tab of a drive that went, or that is turned off, goes Home;
	// no tab: one is made. isListKnown false (the drives of the account are not known yet): a tab of a drive
	// that is not listed stays where it is, and an address asked for one waits for the answer
	tabsSettle({ isListKnown = true } = {}) {
		const isUsed = (driveId) => this.driveIsUsed(driveId);
		const isKnown = isListKnown ? isUsed : (driveId) => !this.driveGet(driveId) || isUsed(driveId);
		let tabList = this.tabList.map((tab) => tabDriveDrop(tab, isKnown));
		if (this.isLink) tabList = tabList.filter((tab) => tab.driveId === LINK_DRIVE_ID).slice(0, 1);
		if (tabList.length === 0) tabList = [tabMake(idMake(8), this.isLink ? placeOf(LINK_DRIVE_ID) : placeOf(''))];
		this.tabList = tabList;
		if (!tabList.some((tab) => tab.id === this.tabActiveId)) this.tabActiveId = tabList[0].id;
		// where the address said to be, asked before the drives were known
		const asked = this.placeAsked;
		if (asked && (placeIsHome(asked) || isUsed(asked.driveId))) {
			this.placeAsked = null;
			this.tabList = this.tabList.map((tab) => (tab.id === this.tabActiveId ? tabGo(tab, asked) : tab));
		} else if (asked && isListKnown && this.status === 'ready') {
			this.placeAsked = null;
			if (this.isDriveOff(asked.driveId)) this.noticeSet('info', this.driveOffSaid(asked.driveId));
		}
		this.tabKeep();
	}

	// the drives as they are now, against what is open of them: the tabs of a drive that went, or that is
	// turned off, go Home; its folders read are forgotten; a file of it shown is closed; it is no longer
	// asked directly -> the drives a tab left [{ driveId, name, isOff }]
	drivesSettle(isFirst, driveBeforeList = this.driveList) {
		const atBefore = this.status === 'ready' ? this.at : null;
		const leftIdList = [...new Set(this.tabList.filter((tab) => !placeIsHome(tab) && !this.driveIsUsed(tab.driveId)).map((tab) => tab.driveId))];
		this.tabsSettle();
		for (const key of [...this.folderByKey.keys()]) if (!this.driveIsUsed(this.folderByKey.get(key).driveId)) this.folderByKey.delete(key);
		if (this.viewer && !this.driveIsUsed(this.viewer.driveId)) this.viewerClose({ isForced: true });
		for (const driveId of [...this.directStateByDrive.keys()]) if (!this.driveIsUsed(driveId)) this.directDrop(driveId);
		// the address follows the active tab where it left a drive
		if (!isFirst && atBefore !== null && this.at !== atBefore) this.goFn?.(this.at, { historyMode: 'replace' });
		const nameOf = (driveId) => (this.driveGet(driveId) ?? driveBeforeList.find((drive) => drive.driveId === driveId))?.name ?? '';
		return leftIdList.map((driveId) => ({ driveId, name: nameOf(driveId), isOff: Boolean(this.driveGet(driveId)) }));
	}

	// what is said of the drives a tab left because of a change made elsewhere
	driveGoneSaid(leftList) {
		if (leftList.length === 1) {
			const { name, isOff } = leftList[0];
			return isOff ? `${name} was turned off: its tab went Home.` : `${name || 'A drive that was open'} is no longer there: its tab went Home.`;
		}
		return `${leftList.map((one) => one.name || 'a drive').join(', ')} are no longer in use: their tabs went Home.`;
	}

	driveOffSaid(driveId) { return `${this.driveGet(driveId)?.name ?? 'This drive'} is turned off: nothing reads it until it is turned on (its ⋯ on Home).`; }

	start() {
		if (this.isStarted) return;
		this.isStarted = true;
		// read again every minute while it is seen; a desk drawn before the space was read asks again by itself
		// for one that was not read (never where nobody is signed in: that waits for the person)
		const isAgainWanted = () => this.status === 'ready' || (this.isOpen && this.status === 'error' && !this.isSignInWanted);
		const timer = setInterval(() => { if (isAgainWanted() && typeof document !== 'undefined' && !document.hidden) void this.load(); }, SPACE_REFRESH_MS);
		timer?.unref?.();
		this.timerList.push(timer);
		if (this.directHost?.changeListen) this.stopList.push(this.directHost.changeListen(() => { void this.directCheckAll({ isAgain: true }); }));
		// the app let into the storage of the device, or shut out of it, in the settings of the device
		if (this.deviceHost?.accessListen) {
			this.stopList.push(this.deviceHost.accessListen(({ isGranted } = {}) => {
				const was = this.deviceAccess;
				runInAction(() => { this.deviceAccess = isGranted ? 'granted' : 'needed'; });
				if (isGranted && was !== 'granted') for (const tab of this.tabList) if (tab.driveId === DEVICE_DRIVE_ID) void this.folderLoad(DEVICE_DRIVE_ID, tab.path);
			}));
		}
		this.stopList.push(this.host.backListen?.(() => this.backPress()) ?? (() => {}));
		if (!this.isLink) void this.jobListLoad();
		this.jobPollEnsure();
	}

	stop() {
		this.isStarted = false;
		for (const timer of this.timerList) clearInterval(timer);
		this.timerList = [];
		for (const stopOne of this.stopList) stopOne?.();
		this.stopList = [];
		if (this.jobTimer) clearTimeout(this.jobTimer);
		this.jobTimer = null;
	}

	// ============================================================================ the place, the tabs

	goSet(fn) { this.goFn = fn; }
	placeHeadSet(head) { this.placeHead = String(head ?? ''); }

	// the place of the active tab as the address of the portal keeps it
	get at() {
		const place = this.placeActive;
		if (this.isLink) return place.path ? `${this.placeHead}/${place.path}` : this.placeHead;
		return placeAtBuild(place);
	}

	// the address changed (opened, Back, Forward): the active tab goes there
	placeApply(at) {
		let place;
		if (this.isLink) {
			const text = String(at ?? '');
			const rest = text.startsWith(this.placeHead) ? text.slice(this.placeHead.length).replace(/^\/+/, '') : '';
			place = placeOf(LINK_DRIVE_ID, rest);
		} else {
			place = placeAtRead(at);
		}
		// not read yet: the place waits for the drives, unless the desk is drawn already and knows it (Home, a
		// drive this device kept)
		if (this.status !== 'ready' && !(this.isOpen && (placeIsHome(place) || this.driveIsUsed(place.driveId)))) { this.placeAsked = place; return; }
		this.placeAsked = null;
		if (placeIsSame(place, this.placeActive)) return;
		if (!placeIsHome(place) && !this.driveGet(place.driveId)) return;
		// an address of a drive that is turned off opens nothing: said, and the address put back
		if (!placeIsHome(place) && this.isDriveOff(place.driveId)) {
			this.noticeSet('info', this.driveOffSaid(place.driveId));
			this.goFn?.(this.at, { historyMode: 'replace' });
			return;
		}
		this.go(place, { isFromAddress: true });
	}

	// a tab goes somewhere. isNewTab: in a tab of its own, shown
	go(place, { tabId, isNewTab = false, isFromAddress = false } = {}) {
		const to = placeOf(place.driveId, place.path);
		if (this.isLink && placeIsHome(to)) return;
		// a drive turned off is entered by nothing: a press says why, and offers to turn it on
		if (!placeIsHome(to) && this.isDriveOff(to.driveId)) {
			this.isSideOpen = false;
			this.dialogOpen({ kind: 'driveOff', driveId: to.driveId, path: to.path, isNewTab });
			return;
		}
		if (isNewTab) {
			const tab = tabMake(idMake(8), to);
			this.tabList = [...this.tabList, tab];
			this.tabActiveId = tab.id;
		} else {
			const id = tabId ?? this.tabActiveId;
			this.tabList = this.tabList.map((tab) => (tab.id === id ? tabGo(tab, to) : tab));
			this.tabTransientClear(id);
		}
		this.placeAfter({ isFromAddress });
	}

	// after the active tab's place changed: the folder read, the address told, the place remembered
	placeAfter({ isFromAddress = false } = {}) {
		this.tabKeep();
		const place = this.placeActive;
		this.isSideOpen = false;
		if (!placeIsHome(place)) {
			const folder = this.folderByKey.get(placeKeyOf(place.driveId, place.path));
			if (!folder || folder.status !== 'ready') void this.folderLoad(place.driveId, place.path);
			else void this.folderLoad(place.driveId, place.path, { isQuiet: true });
			this.recentPlaceAdd(place);
		}
		if (!isFromAddress) this.goFn?.(this.at, {});
	}

	tabTransientClear(tabId) {
		if (!this.tabStateById.has(tabId)) return;
		const state = this.tabStateMut(tabId);
		state.filterText = '';
		state.selectedNameList = [];
		state.anchorName = '';
		state.isSelecting = false;
		state.search = null;
	}

	entryOpen(driveId, path, entry, { isNewTab = false } = {}) {
		if (entry.isDir) {
			const why = this.enterWhy(driveId, path);
			if (why) { this.noticeSet('info', why); return; }
			this.go(placeOf(driveId, path), { isNewTab });
			return;
		}
		void this.viewerOpen(driveId, path, entry);
	}

	// why a folder cannot be entered ('' when it can): a link that shares its folder alone
	enterWhy(driveId, path) {
		if (this.isLink && this.link && !this.link.isDeep && pathNormalize(path) !== '') return 'This link shares the folder alone: the folders in it are not opened.';
		return '';
	}

	up() {
		const place = this.placeActive;
		if (placeIsHome(place)) return;
		if (place.path === '') { if (!this.isLink) this.go(placeOf('')); return; }
		this.go(placeOf(place.driveId, pathParent(place.path)));
	}

	get canBack() { return this.tabActive ? tabCanBack(this.tabActive) : false; }
	get canForward() { return this.tabActive ? tabCanForward(this.tabActive) : false; }

	back() {
		if (!this.canBack) return false;
		this.tabList = this.tabList.map((tab) => (tab.id === this.tabActiveId ? tabBack(tab) : tab));
		this.tabTransientClear(this.tabActiveId);
		this.placeAfter();
		return true;
	}

	forward() {
		if (!this.canForward) return;
		this.tabList = this.tabList.map((tab) => (tab.id === this.tabActiveId ? tabForward(tab) : tab));
		this.tabTransientClear(this.tabActiveId);
		this.placeAfter();
	}

	tabNew(place = placeOf('')) { this.go(place, { isNewTab: true }); }

	tabDuplicate(tabId = this.tabActiveId) {
		const tab = this.tabList.find((one) => one.id === tabId);
		if (!tab) return;
		const copy = { ...tab, id: idMake(8), backList: [...tab.backList], forwardList: [...tab.forwardList] };
		const index = this.tabList.indexOf(tab);
		this.tabList = [...this.tabList.slice(0, index + 1), copy, ...this.tabList.slice(index + 1)];
		this.tabActiveId = copy.id;
		this.placeAfter();
	}

	tabActivate(tabId) {
		if (tabId === this.tabActiveId || !this.tabList.some((tab) => tab.id === tabId)) return;
		this.tabActiveId = tabId;
		this.placeAfter();
	}

	tabClose(tabId = this.tabActiveId) {
		const index = this.tabList.findIndex((tab) => tab.id === tabId);
		if (index < 0) return;
		const rest = this.tabList.filter((tab) => tab.id !== tabId);
		this.tabStateById.delete(tabId);
		// the last tab closed leaves a tab at Home: there is always one
		this.tabList = rest.length ? rest : [tabMake(idMake(8), this.isLink ? placeOf(LINK_DRIVE_ID) : placeOf(''))];
		if (this.tabActiveId === tabId) this.tabActiveId = this.tabList[Math.min(index, this.tabList.length - 1)].id;
		this.placeAfter();
	}

	tabCloseOthers(tabId) {
		this.tabList = this.tabList.filter((tab) => tab.id === tabId);
		this.tabActiveId = tabId;
		this.placeAfter();
	}

	tabMove(tabId, index) {
		const tab = this.tabList.find((one) => one.id === tabId);
		if (!tab) return;
		const rest = this.tabList.filter((one) => one.id !== tabId);
		rest.splice(Math.max(0, Math.min(index, rest.length)), 0, tab);
		this.tabList = rest;
		this.tabKeep();
	}

	// the back button of a device: what is nearest goes first. false: nothing here used it
	backPress() {
		if (this.dialog) { this.dialogClose(); return true; }
		// the connections shown over the desk: their dialog, the page of one, then the view itself
		if (this.connection.backPress()) return true;
		if (this.viewer) { this.viewerClose(); return true; }
		if (this.linkPanel) { this.linkPanelClose(); return true; }
		if (this.isJobPanelOpen) { this.isJobPanelOpen = false; return true; }
		if (this.isSideOpen) { this.isSideOpen = false; return true; }
		const state = this.tabStateActive;
		if (state?.isSelecting || state?.selectedNameList.length) { this.selectionClear(); return true; }
		if (state?.search) { this.searchClose(); return true; }
		if (state?.filterText) { this.filterSet(''); return true; }
		if (this.back()) return true;
		if (!placeIsHome(this.placeActive) && !this.isLink) { this.go(placeOf('')); return true; }
		return false;
	}

	// ================================================================================== direct mode

	directStateOf(driveId) { return this.directStateByDrive.get(driveId)?.state ?? DIRECT_OFF; }
	isDirect(driveId) { return this.directStateOf(driveId) === DIRECT_ON; }

	// whether direct mode could be used for a drive at all, and why not
	directWhyNot(drive) {
		if (drive?.isDevice) return 'This is the storage of the device itself: it is read where it lies.';
		if (driveIsOff(drive)) return 'This access point is turned off: nothing asks it, this device included.';
		if (!this.directHost) return 'Direct mode is of the app on a phone: a browser sends no request to a disk.';
		if (drive?.access?.kind === ACCESS_LOCAL) return 'This access point lies on the machine of its agent, which a phone has no way to ask.';
		if (drive?.access?.kind !== ACCESS_SMB) return 'A phone asks an SMB disk itself; this access point lies on another kind of connection, so it is asked through the cloud.';
		if (!drive.direct) return 'Its agent has not said yet where the disk is: it is asked through the cloud.';
		if (!drive.direct.isOffered) return 'The connection of this access point does not offer direct mode (its owner turns it on in Connections).';
		return '';
	}

	// the source a drive is asked through now
	sourceOf(driveId) {
		if (this.isDeviceDrive(driveId)) return this.deviceHost.source;
		return this.isDirect(driveId) && this.directHost?.source ? this.directHost.source : this.sourceCloud;
	}

	// whether a drive is asked by the engine of the device now (its own storage, a drive that is direct)
	isNative(driveId) { return this.isDeviceDrive(driveId) || (this.isDirect(driveId) && Boolean(this.directHost?.source)); }

	// an ask of one drive: a direct one that finds the share gone turns the drive back to the cloud way
	// and asks again, once
	async ask(driveId, fn) {
		const source = this.sourceOf(driveId);
		const result = await fn(source);
		if (this.isDeviceDrive(driveId)) {
			if (result?.data?.reason === 'accessNeeded') runInAction(() => { this.deviceAccess = 'needed'; });
			return result;
		}
		if (source.kind !== SOURCE_DIRECT || !isUnreached(result)) return result;
		this.directDrop(driveId, 'The disk no longer answers on this network.');
		return fn(this.sourceCloud);
	}

	// an ask naming several drives: direct only when every one of them is
	// (the device's own storage and the drives that are direct are one engine in the app; where they are
	// not, each is asked by its own, and what passes between two engines is carried: wayOf)
	sourceOfAll(driveIdList) {
		const sourceList = driveIdList.map((driveId) => this.sourceOf(driveId));
		return sourceList.every((source) => source === sourceList[0]) ? sourceList[0] : this.sourceCloud;
	}

	// ---- the storage of the device: whether the app may read and write it
	async deviceAccessCheck() {
		const deviceHost = this.deviceHost;
		if (!deviceHost?.accessGet) { if (deviceHost) runInAction(() => { this.deviceAccess = 'granted'; }); return; }
		const result = await deviceHost.accessGet();
		runInAction(() => { this.deviceAccess = result?.code === 0 && result.data?.isGranted ? 'granted' : 'needed'; });
	}

	// the person is shown the screen of the device that allows it; allowed, what was refused is read again
	async deviceAccessAsk() {
		const deviceHost = this.deviceHost;
		if (!deviceHost) return;
		const result = await (deviceHost.accessAsk ? deviceHost.accessAsk() : deviceHost.accessGet?.());
		const isGranted = result?.code === 0 && result.data?.isGranted;
		runInAction(() => { this.deviceAccess = isGranted ? 'granted' : 'needed'; });
		if (!isGranted) { this.noticeSet('info', 'The storage of this device was not opened to the app.'); return; }
		for (const tab of this.tabList) if (tab.driveId === DEVICE_DRIVE_ID) void this.folderLoad(DEVICE_DRIVE_ID, tab.path);
	}

	directDrop(driveId, message = '') {
		if (this.directStateOf(driveId) === DIRECT_OFF && !message) return;
		this.directStateByDrive.set(driveId, { state: DIRECT_OFF, message });
		try { this.directHost?.close?.(driveId); } catch { /* a session that is gone needs no closing */ }
	}

	async directCheckAll({ isAgain = false } = {}) {
		if (!this.directHost || this.isLink) return;
		await Promise.all(this.driveList.map((drive) => this.directCheck(drive, { isAgain })));
	}

	// one drive: probed, and opened directly when its share answers here
	async directCheck(drive, { isAgain = false } = {}) {
		if (drive?.isDevice) return;
		const driveId = drive.driveId;
		const isWanted = this.isDirectWanted && !this.directOffByDrive[driveId] && !this.directWhyNot(drive);
		if (!isWanted) { this.directDrop(driveId); return; }
		if (this.directStateOf(driveId) === DIRECT_PROBING) return;
		const wasOn = this.isDirect(driveId);
		if (!wasOn) this.directStateByDrive.set(driveId, { state: DIRECT_PROBING, message: '' });
		let isNear = false;
		try {
			isNear = Boolean(await this.directHost.probe(drive.direct));
		} catch {
			isNear = false;
		}
		if (!isNear) { runInAction(() => this.directDrop(driveId, wasOn ? 'The disk no longer answers on this network.' : '')); return; }
		if (wasOn && isAgain) return;
		const opened = await this.directOpen(drive);
		runInAction(() => {
			if (opened.code === 0) {
				this.directStateByDrive.set(driveId, { state: DIRECT_ON, message: '' });
				if (!isAgain || !wasOn) this.folderRefreshOfDrive(driveId);
			} else {
				this.directStateByDrive.set(driveId, { state: DIRECT_OFF, message: this.refusalOf(opened, 'The disk was not opened directly.').text });
			}
		});
	}

	// the access of the share, sealed by the agent for a key of this device, opened, and handed to the device
	async directOpen(drive) {
		try {
			if (!this.sealKey) this.sealKey = this.sealKeyMake();
			const sealKey = await this.sealKey;
			const asked = await this.api.directAccessGet(drive.driveId, sealKey.publicKey);
			if (asked.code !== 0) return asked;
			const access = await sealKey.open(asked.data?.sealed);
			const opened = await this.directHost.open(drive.driveId, access);
			if (opened.code !== 0) return opened;
			// the folder of the drive looked at once: an account that may not read it is no direct drive
			const looked = await this.directHost.source.dirList(drive.driveId, '', { limit: 1 });
			if (looked.code !== 0) { this.directHost.close?.(drive.driveId); return looked; }
			return { code: 0, message: '', data: null };
		} catch (error) {
			this.sealKey = null;
			return { code: -1, message: String(error?.message ?? error), data: null };
		}
	}

	directKeep() { this.host.keep.set(KEEP_DIRECT, { isWanted: this.isDirectWanted, offByDrive: this.directOffByDrive }); }

	// the switch of the device: direct mode whenever a disk is near
	directWantedSet(isWanted) {
		this.isDirectWanted = Boolean(isWanted);
		this.directKeep();
		void this.directCheckAll();
	}

	// the chip of a drive pressed: the other way
	directToggle(driveId) {
		const drive = this.driveGet(driveId);
		if (!drive) return;
		const why = this.directWhyNot(drive);
		if (why) { this.noticeSet('info', why); return; }
		const isOn = this.directStateOf(driveId) !== DIRECT_OFF;
		if (isOn) {
			this.directOffByDrive = { ...this.directOffByDrive, [driveId]: true };
			this.directDrop(driveId);
			this.noticeSet('info', `${drive.name} is asked through the cloud.`);
		} else {
			const { [driveId]: unused, ...rest } = this.directOffByDrive;
			this.directOffByDrive = rest;
			if (!this.isDirectWanted) this.isDirectWanted = true;
			void this.directCheck(drive).then(() => {
				if (!this.isDirect(driveId)) this.noticeSet('info', this.directStateByDrive.get(driveId)?.message || `${drive.name} does not answer on this network: it stays asked through the cloud.`);
				else this.noticeSet('success', `${drive.name} is asked directly.`);
			});
		}
		this.directKeep();
	}

	// ============================================================================ a folder read

	viewOf(driveId, path) { return this.viewByKey[placeKeyOf(driveId, path)] ?? this.viewLast; }
	get viewActive() { const place = this.placeActive; return this.viewOf(place.driveId, place.path); }

	viewSet(change) {
		const place = this.placeActive;
		if (placeIsHome(place)) return;
		const key = placeKeyOf(place.driveId, place.path);
		const before = this.viewOf(place.driveId, place.path);
		const view = viewRead({ ...before, ...change });
		const entryList = Object.entries({ ...this.viewByKey, [key]: view });
		this.viewByKey = Object.fromEntries(entryList.slice(-VIEW_KEEP_MAX));
		this.viewLast = view;
		this.host.keep.set(KEEP_VIEW, { byKey: this.viewByKey, last: this.viewLast });
		if (before.sort !== view.sort || before.isReverse !== view.isReverse) void this.folderLoad(place.driveId, place.path);
	}

	hiddenShownSet(isShown) {
		this.isHiddenShown = Boolean(isShown);
		this.host.keep.set(KEEP_HIDDEN, this.isHiddenShown);
		const place = this.placeActive;
		if (!placeIsHome(place)) void this.folderLoad(place.driveId, place.path);
	}

	folderGet(driveId, path) { return this.folderByKey.get(placeKeyOf(driveId, path)) ?? null; }

	// a folder read from its start. isQuiet: what is shown stays while it is read again
	async folderLoad(driveId, path, { isQuiet = false } = {}) {
		const key = placeKeyOf(driveId, path);
		const seq = ++this.folderSeq;
		const view = this.viewOf(driveId, path);
		const before = this.folderByKey.get(key);
		runInAction(() => {
			if (!before) {
				this.folderByKey.set(key, { key, driveId, path: pathNormalize(path), status: 'loading', entryList: [], cursor: null, total: 0, refusal: refusalNone, countByName: {}, thumbByName: {}, isMoreLoading: false, isRefreshing: false, seq, timeLoadedMs: 0 });
			} else {
				before.seq = seq;
				if (isQuiet && before.status === 'ready') before.isRefreshing = true;
				else before.status = 'loading';
			}
		});
		const result = await this.ask(driveId, (source) => source.dirList(driveId, path, { limit: PAGE_LIMIT, sort: view.sort, isReverse: view.isReverse, isHiddenShown: this.isHiddenShown }));
		runInAction(() => {
			const folder = this.folderByKey.get(key);
			if (!folder || folder.seq !== seq) return;
			folder.isRefreshing = false;
			if (result.code !== 0) {
				// a quiet read that failed leaves what is shown, and says so once
				if (isQuiet && folder.status === 'ready') { if (!this.refusalOf(result).isAway) this.noticeSet('error', this.refusalOf(result).text); return; }
				folder.status = 'error';
				folder.refusal = this.refusalOf(result, 'This folder was not read.');
				return;
			}
			folder.status = 'ready';
			folder.refusal = refusalNone;
			const beforeByName = new Map(folder.entryList.map((entry) => [entry.name, entry]));
			folder.entryList = result.data?.entryList ?? [];
			// the small picture of a file that changed on the disk is made again
			for (const entry of folder.entryList) {
				const was = beforeByName.get(entry.name);
				if (was && (was.mtimeMs !== entry.mtimeMs || was.size !== entry.size)) delete folder.thumbByName[entry.name];
			}
			folder.cursor = result.data?.cursor ?? null;
			folder.total = Number(result.data?.total ?? folder.entryList.length);
			folder.timeLoadedMs = this.now();
			// what was counted and drawn small stays for the names still there
			const nameSet = new Set(folder.entryList.map((entry) => entry.name));
			folder.countByName = Object.fromEntries(Object.entries(folder.countByName).filter(([name]) => nameSet.has(name)));
			this.selectionSettle(driveId, path);
		});
	}

	async folderMore(driveId, path) {
		const folder = this.folderGet(driveId, path);
		if (!folder || folder.status !== 'ready' || !folder.cursor || folder.isMoreLoading) return;
		const view = this.viewOf(driveId, path);
		const seq = folder.seq;
		runInAction(() => { folder.isMoreLoading = true; });
		const result = await this.ask(driveId, (source) => source.dirList(driveId, path, { cursor: folder.cursor, limit: PAGE_LIMIT, sort: view.sort, isReverse: view.isReverse, isHiddenShown: this.isHiddenShown }));
		runInAction(() => {
			folder.isMoreLoading = false;
			if (folder.seq !== seq) return;
			if (result.code !== 0) { this.noticeSet('error', this.refusalOf(result, 'The rest of this folder was not read.').text); return; }
			const known = new Set(folder.entryList.map((entry) => entry.name));
			folder.entryList = [...folder.entryList, ...(result.data?.entryList ?? []).filter((entry) => !known.has(entry.name))];
			folder.cursor = result.data?.cursor ?? null;
			folder.total = Number(result.data?.total ?? folder.total);
		});
	}

	refresh() {
		const place = this.placeActive;
		if (placeIsHome(place)) { void this.load(); return; }
		void this.folderLoad(place.driveId, place.path, { isQuiet: true });
	}

	// every folder of a drive that was read is read again (the way it is asked changed)
	folderRefreshOfDrive(driveId) {
		for (const tab of this.tabList) if (tab.driveId === driveId) void this.folderLoad(driveId, tab.path, { isQuiet: true });
	}

	// the folders named were changed: those read already are read again
	folderTouch(touchList) {
		const seen = new Set();
		for (const touch of touchList ?? []) {
			const key = placeKeyOf(touch.driveId, touch.path);
			if (seen.has(key) || !this.folderByKey.has(key)) continue;
			seen.add(key);
			const isShown = this.tabList.some((tab) => tab.driveId === touch.driveId && pathNormalize(tab.path) === pathNormalize(touch.path));
			if (isShown) void this.folderLoad(touch.driveId, touch.path, { isQuiet: true });
			else this.folderByKey.delete(key);
		}
	}

	// the entries of the active tab as they are listed: found by what is typed
	get entryShownList() {
		const folder = this.folderActive;
		if (!folder) return [];
		return entryListFilter(folder.entryList, this.tabStateActive?.filterText ?? '');
	}

	filterSet(text) { if (this.tabActive) this.tabStateMut().filterText = String(text ?? ''); }

	// how many things the folders in sight hold: asked for the names not counted yet, in parts
	async countNeed(driveId, path, nameList) {
		const folder = this.folderGet(driveId, path);
		if (!folder) return;
		// a link that shares its folder alone is told nothing of the folders in it
		if (this.isLink && !this.link?.isDeep) return;
		const needList = nameList.filter((name) => folder.countByName[name] === undefined);
		if (needList.length === 0) return;
		runInAction(() => { for (const name of needList) folder.countByName[name] = null; });
		for (let index = 0; index < needList.length; index += DIR_COUNT_NAME_MAX) {
			const part = needList.slice(index, index + DIR_COUNT_NAME_MAX);
			const result = await this.ask(driveId, (source) => source.dirCount(driveId, path, part));
			runInAction(() => {
				for (const name of part) folder.countByName[name] = result.code === 0 ? (result.data?.countByName?.[name] ?? -1) : -1;
			});
		}
	}

	// the small pictures of the pictures in sight: from what the device kept, else asked (in parts) and kept
	async thumbNeed(driveId, path, nameList) {
		const folder = this.folderGet(driveId, path);
		if (!folder) return;
		const needList = nameList.filter((name) => isThumbOffered(name) && folder.thumbByName[name] === undefined);
		if (needList.length === 0) return;
		runInAction(() => { for (const name of needList) folder.thumbByName[name] = null; });
		const isKept = !this.isDeviceDrive(driveId);
		const entryByName = new Map(folder.entryList.map((entry) => [entry.name, entry]));
		const keyOf = (name) => (isKept ? this.cache.keyOf(driveId, pathJoin(path, name), entryByName.get(name), 'thumb') : '');
		const askList = [];
		await Promise.all(needList.map(async (name) => {
			const kept = await this.cache.bytesGet(keyOf(name));
			if (kept) runInAction(() => { folder.thumbByName[name] = kept.url; });
			else askList.push(name);
		}));
		for (let index = 0; index < askList.length; index += THUMB_COUNT_MAX) {
			const part = askList.slice(index, index + THUMB_COUNT_MAX);
			const result = await this.ask(driveId, (source) => source.thumbGet(driveId, part.map((name) => pathJoin(path, name))));
			await Promise.all(part.map(async (name) => {
				const found = result.code === 0 ? result.data?.byPath?.[pathJoin(path, name)] : null;
				let url = found?.url ? found.url : '';
				if (url && keyOf(name)) url = (await this.cache.bytesTake(keyOf(name), url, { type: 'image/jpeg' })).url;
				runInAction(() => { folder.thumbByName[name] = url; });
			}));
		}
	}

	// ------------------------------------------------------------------- a search below the folder

	async searchRun(query) {
		const tab = this.tabActive;
		if (!tab || placeIsHome(tab)) return;
		const state = this.tabStateMut(tab.id);
		const text = String(query ?? '').trim();
		if (!text) { state.search = null; return; }
		if (this.isLink && !this.link?.isDeep) { this.noticeSet('info', 'This link shares the folder alone: a search below it is not answered.'); return; }
		state.search = { query: text, status: 'loading', hitList: [], isMore: false, isPartial: false, refusal: refusalNone, driveId: tab.driveId, path: tab.path };
		const result = await this.ask(tab.driveId, (source) => source.search(tab.driveId, tab.path, text, 200));
		runInAction(() => {
			const now = this.tabStateMut(tab.id);
			if (now.search?.query !== text) return;
			if (result.code !== 0) { now.search = { ...now.search, status: 'error', refusal: this.refusalOf(result, 'The search was not answered.') }; return; }
			now.search = { ...now.search, status: 'ready', hitList: result.data?.hitList ?? [], isMore: Boolean(result.data?.isMore), isPartial: Boolean(result.data?.isPartial) };
		});
	}

	searchClose() { if (this.tabActive && this.tabStateById.has(this.tabActiveId)) this.tabStateMut().search = null; }

	// ================================================================================== what is chosen

	get selectedNameList() { return this.tabStateActive?.selectedNameList ?? []; }
	get isSelecting() { const state = this.tabStateActive; return Boolean(state && (state.isSelecting || state.selectedNameList.length > 0)); }

	// the things chosen in the active tab: [{ driveId, path, name, isDir, entry }]
	get selectedItemList() {
		const place = this.placeActive;
		const folder = this.folderActive;
		if (!folder) return [];
		const chosen = new Set(this.selectedNameList);
		return folder.entryList.filter((entry) => chosen.has(entry.name)).map((entry) => this.itemOf(place.driveId, pathJoin(place.path, entry.name), entry));
	}

	itemOf(driveId, path, entry) { return { driveId, path: pathNormalize(path), name: entry.name, isDir: Boolean(entry.isDir), entry }; }

	selectToggle(name) {
		if (!this.tabActive) return;
		const state = this.tabStateMut();
		state.selectedNameList = state.selectedNameList.includes(name) ? state.selectedNameList.filter((one) => one !== name) : [...state.selectedNameList, name];
		state.anchorName = name;
		state.isSelecting = state.selectedNameList.length > 0;
	}

	selectRange(name) {
		if (!this.tabActive) return;
		const state = this.tabStateMut();
		const range = selectionRangeOf(this.entryShownList.map((entry) => entry.name), state.anchorName, name);
		state.selectedNameList = [...new Set([...state.selectedNameList, ...range])];
		state.isSelecting = true;
	}

	selectOnly(name) {
		if (!this.tabActive) return;
		const state = this.tabStateMut();
		state.selectedNameList = [name];
		state.anchorName = name;
		state.isSelecting = true;
	}

	selectAll() {
		if (!this.tabActive) return;
		const state = this.tabStateMut();
		state.selectedNameList = this.entryShownList.map((entry) => entry.name);
		state.isSelecting = true;
	}

	selectionClear() {
		if (!this.tabActive || !this.tabStateById.has(this.tabActiveId)) return;
		const state = this.tabStateMut();
		state.selectedNameList = [];
		state.anchorName = '';
		state.isSelecting = false;
	}

	// a folder read again: what is chosen and no longer there is no longer chosen
	selectionSettle(driveId, path) {
		const folder = this.folderGet(driveId, path);
		if (!folder) return;
		const nameSet = new Set(folder.entryList.map((entry) => entry.name));
		for (const tab of this.tabList) {
			if (tab.driveId !== driveId || pathNormalize(tab.path) !== pathNormalize(path)) continue;
			if (!this.tabStateById.has(tab.id)) continue;
			const state = this.tabStateMut(tab.id);
			if (state.selectedNameList.some((name) => !nameSet.has(name))) state.selectedNameList = state.selectedNameList.filter((name) => nameSet.has(name));
		}
	}

	// ================================================================================ edit mode, changes

	// why Edit cannot be switched on for the drive shown ('' when it can)
	editWhyOf(driveId) {
		if (this.isLink) return 'A public link only reads: nothing is changed through it.';
		const drive = this.driveGet(driveId);
		if (!drive) return 'Open an access point first: an access point is what is changed.';
		if (driveIsOff(drive)) return `${drive.name} is turned off: turn it on (its ⋯ on Home) to use it.`;
		if (!drive.isEditable) return `${drive.name} is read only: Make editable, in its ⋯ on Home, lets it be changed.`;
		return '';
	}

	get editWhy() { return this.editWhyOf(this.viewer?.driveId ?? this.placeActive.driveId); }

	editingSet(isEditing) {
		if (isEditing && this.editWhy) { this.noticeSet('info', this.editWhy); return; }
		if (!isEditing && this.viewer?.draft !== null && this.viewer?.draft !== undefined && this.viewer.draft !== this.viewer.text) {
			this.dialogOpen({ kind: 'discard', after: 'editOff' });
			return;
		}
		this.isEditing = Boolean(isEditing);
		this.host.keep.set(KEEP_EDIT, this.isEditing);
		if (!this.isEditing && this.viewer) this.viewer = { ...this.viewer, draft: null };
	}

	// why a drive is not changed now ('' when it is): the drive read only, or Edit off
	changeWhy(driveId) {
		const why = this.editWhyOf(driveId);
		if (why) return why;
		if (!this.isEditing) return 'Edit is off: switch it on (the pencil at the top) to change things.';
		return '';
	}

	canChange(driveId) { return this.changeWhy(driveId) === ''; }
	get canChangeHere() { return !placeIsHome(this.placeActive) && this.canChange(this.placeActive.driveId); }

	isPending(key) { return this.pendingByKey.get(key) === true; }

	// one change asked and waited for: pending until it is answered; refused, said. -> the result
	async change(key, run, { failText = 'It did not work.' } = {}) {
		if (this.isPending(key)) return { code: -1, message: 'already being done', data: null };
		this.pendingByKey.set(key, true);
		let result;
		try {
			result = await run();
		} catch (error) {
			result = { code: -1, message: String(error?.message ?? error), data: null };
		}
		runInAction(() => {
			this.pendingByKey.delete(key);
			if (result.code !== 0) this.noticeSet('error', this.refusalOf(result, failText).text);
		});
		return result;
	}

	async folderCreate(driveId, path, name) {
		const why = this.changeWhy(driveId) || nameWhy(name);
		if (why) return { code: -1, message: why, data: null };
		const result = await this.change('make', () => this.ask(driveId, (source) => source.folderCreate(driveId, pathJoin(path, name))), { failText: 'The folder was not made.' });
		if (result.code === 0) {
			this.noticeSet('success', `The folder ${name} was made.`);
			await this.folderLoad(driveId, path, { isQuiet: true });
		}
		return result;
	}

	async textFileCreate(driveId, path, name) {
		const why = this.changeWhy(driveId) || nameWhy(name);
		if (why) return { code: -1, message: why, data: null };
		const full = pathJoin(path, name);
		const result = await this.change('make', () => this.ask(driveId, (source) => source.textWrite(driveId, full, '', { isNew: true })), { failText: 'The file was not made.' });
		if (result.code === 0) {
			await this.folderLoad(driveId, path, { isQuiet: true });
			await this.viewerOpen(driveId, full, result.data?.entry ?? { name, isDir: false, size: 0, mtimeMs: 0 });
		}
		return result;
	}

	async rename(driveId, path, nameNew) {
		const why = this.changeWhy(driveId) || nameWhy(nameNew);
		if (why) return { code: -1, message: why, data: null };
		if (nameNew === pathName(path)) return { code: 0, message: '', data: null };
		const result = await this.change('rename', () => this.ask(driveId, (source) => source.entryRename(driveId, path, nameNew)), { failText: 'It was not renamed.' });
		if (result.code === 0) {
			this.selectionClear();
			this.noticeSet('success', `Renamed to ${nameNew}.`);
			this.placeRenamed(driveId, path, pathJoin(pathParent(path), nameNew));
			await this.folderLoad(driveId, pathParent(path), { isQuiet: true });
		}
		return result;
	}

	// a folder was renamed or moved: the tabs showing it or something below it follow
	placeRenamed(driveId, pathOld, pathNew) {
		const move = (place) => (place.driveId === driveId && pathIsWithin(place.path, pathOld) && pathOld !== ''
			? placeOf(driveId, pathJoin(pathNew, place.path.slice(pathOld.length))) : place);
		this.tabList = this.tabList.map((tab) => ({ ...tab, ...move(tab), backList: tab.backList.map(move), forwardList: tab.forwardList.map(move) }));
		this.tabKeep();
	}

	// ----------------------------------------------------------------------------- delete

	deleteAsk(itemList) {
		if (itemList.length === 0) return;
		const why = this.changeWhy(itemList[0].driveId);
		if (why) { this.noticeSet('info', why); return; }
		this.dialogOpen({ kind: 'delete', itemList });
	}

	async deleteRun(itemList) {
		const driveId = itemList[0]?.driveId;
		const why = this.changeWhy(driveId);
		if (why) return { code: -1, message: why, data: null };
		const result = await this.change('delete', () => this.ask(driveId, (source) => source.entryDelete(driveId, itemList.map((item) => item.path))), { failText: 'Nothing was deleted.' });
		if (result.code === 0) {
			this.selectionClear();
			this.dialogClose();
			if (this.viewer && itemList.some((item) => item.driveId === this.viewer.driveId && pathIsWithin(this.viewer.path, item.path))) this.viewer = null;
			this.jobTrack(result.data?.jobId, {
				kind: JOB_DELETE, driveId, label: { count: itemList.length, name: itemList.length === 1 ? itemList[0].name : '' },
				touchList: itemList.map((item) => ({ driveId, path: pathParent(item.path) })),
			});
		}
		return result;
	}

	// ----------------------------------------------------------------------------- copy, move, paste
	//
	// what was copied, or taken to move, waits in groups (clipboardList): one group a time the person
	// pressed Copy or Move. each is put where the person then says ("Paste here" / "Move here" in the
	// folder shown), in any order, and is gone once it was put (or forgotten).

	clipboardGet(groupId) { return this.clipboardList.find((group) => group.id === groupId) ?? null; }

	// the things of a group that waits to be moved are shown fainter where they still lie
	isWaitingToMove(driveId, path) {
		const at = pathNormalize(path);
		return this.clipboardList.some((group) => group.mode === MOVE && group.itemList.some((item) => item.driveId === driveId && item.path === at));
	}

	// why the things given are not taken to move ('' when they are): where they lie is not changed now
	moveWhy(itemList) {
		if (itemList.length === 0) return 'Choose something first.';
		return this.changeWhy(itemList[0].driveId);
	}

	// mode: copy | move (cut: the older word for move)
	clipboardAdd(mode, itemList) {
		if (itemList.length === 0) return;
		const kind = mode === 'cut' || mode === MOVE ? MOVE : COPY;
		if (kind === MOVE) {
			const why = this.moveWhy(itemList);
			if (why) { this.noticeSet('info', why); return; }
		}
		const itemKept = itemList.map(({ driveId, path, name, isDir, entry }) => ({ driveId, path: pathNormalize(path), name, isDir, entry }));
		const keySet = new Set(itemKept.map((item) => `${item.driveId}\n${item.path}`));
		// a thing waits in one group: taken again, it leaves the group it was in
		const restList = this.clipboardList.map((group) => ({ ...group, itemList: group.itemList.filter((item) => !keySet.has(`${item.driveId}\n${item.path}`)) })).filter((group) => group.itemList.length > 0);
		const group = { id: idMake(8), mode: kind, itemList: itemKept, fromDriveId: itemKept[0].driveId, fromPath: pathParent(itemKept[0].path), timeMs: this.now() };
		this.clipboardList = [...restList, group];
		this.selectionClear();
		this.noticeSet('info', `${countText(itemList.length, 'item')} ${kind === MOVE ? 'to move' : 'copied'}: open the folder they go to, then press ${kind === MOVE ? 'Move here' : 'Paste here'}.`);
	}

	clipboardSet(mode, itemList) { this.clipboardAdd(mode, itemList); }
	clipboardDrop(groupId) { this.clipboardList = this.clipboardList.filter((group) => group.id !== groupId); }
	clipboardClear() { this.clipboardList = []; }

	// where a group came from, in words: "docs in Samba"
	clipboardFromText(group) {
		const drive = this.driveGet(group.fromDriveId);
		const folder = pathName(group.fromPath);
		return folder ? `${folder} in ${drive?.name ?? 'an access point that is gone'}` : drive?.name ?? 'an access point that is gone';
	}

	// how the things of a group get into a drive: by the engine of the device, by the agent, or carried
	// by the page file by file (the device and a drive asked the cloud way) -> native | cloud | carry | ''
	wayOf(driveIdList) {
		const sourceList = driveIdList.map((driveId) => this.sourceOf(driveId));
		if (sourceList.every((source) => source === sourceList[0])) return sourceList[0] === this.sourceCloud ? 'cloud' : 'native';
		return driveIdList.some((driveId) => this.isDeviceDrive(driveId)) ? 'carry' : 'cloud';
	}

	// why a group cannot be put into the folder shown ('' when it can)
	pasteWhyOf(group) {
		const place = this.placeActive;
		if (!group) return 'Nothing was copied.';
		if (placeIsHome(place)) return 'Open the folder they go to.';
		const why = this.changeWhy(place.driveId);
		if (why) return why;
		const drive = this.driveGet(place.driveId);
		if (this.deviceAccess === 'needed' && (drive?.isDevice || group.itemList.some((item) => this.isDeviceDrive(item.driveId)))) return 'The storage of this device is not opened to the app yet: allow it first (Home, This phone).';
		for (const item of group.itemList) {
			const from = this.driveGet(item.driveId);
			if (!from) return 'The access point they lie on is no longer there.';
			if (driveIsOff(from)) return `${from.name} is turned off: nothing is taken out of it until it is turned on.`;
			if (group.mode === MOVE && !from.isEditable) return `${from.name} is read only: nothing is moved out of it. Copy instead.`;
			const isDeviceInvolved = from.isDevice || drive?.isDevice;
			if (!isDeviceInvolved && from.agentId !== drive?.agentId) return 'These access points are reached by different agents: nothing is copied between them here.';
			if (item.isDir && item.driveId === place.driveId && pathIsWithin(place.path, item.path)) return `${item.name} is not put into itself.`;
			if (group.mode === MOVE && item.driveId === place.driveId && pathParent(item.path) === pathNormalize(place.path)) return 'They are in this folder already.';
		}
		return '';
	}

	// a group put into the folder shown: asked what to do where names clash
	paste(groupId) {
		const group = this.clipboardGet(groupId ?? this.clipboardList[this.clipboardList.length - 1]?.id);
		const why = this.pasteWhyOf(group);
		if (why) { this.noticeSet('info', why); return; }
		const place = this.placeActive;
		const isSameFolderCopy = (item) => group.mode === COPY && item.driveId === place.driveId && pathParent(item.path) === pathNormalize(place.path);
		const comingList = group.itemList.filter((item) => !isSameFolderCopy(item)).map((item) => ({ name: item.name, size: item.isDir ? undefined : item.entry?.size, timeMs: item.entry?.mtimeMs }));
		const clashList = clashListOf(this.folderActive?.entryList ?? [], comingList);
		if (clashList.length > 0) {
			this.dialogOpen({ kind: 'clash', what: 'paste', groupId: group.id, pairList: clashList, choiceByName: Object.fromEntries(clashList.map((pair) => [pair.id, 'skip'])) });
			return;
		}
		void this.pasteRun(group.id, {});
	}

	// choiceByName: { name: replace | both | skip } for the names that clash
	async pasteRun(groupId, choiceByName = {}) {
		const place = this.placeActive;
		const group = this.clipboardGet(groupId);
		if (!group) return;
		const isMove = group.mode === MOVE;
		// a copy into the folder a thing lies in keeps both; the rest go as the person chose for their names
		const groupByOnExist = {};
		for (const item of group.itemList) {
			const choice = choiceByName[item.name];
			if (choice === 'skip') continue;
			const isBeside = !isMove && item.driveId === place.driveId && pathParent(item.path) === pathNormalize(place.path);
			const onExist = isBeside ? 'rename' : choice ? ON_EXIST_BY_CHOICE[choice] : 'refuse';
			(groupByOnExist[onExist] ??= []).push(item);
		}
		this.dialogClose();
		const folderName = pathName(place.path) || this.driveGet(place.driveId)?.name || '';
		const touchList = [{ driveId: place.driveId, path: place.path }, ...(isMove ? group.itemList.map((item) => ({ driveId: item.driveId, path: pathParent(item.path) })) : [])];
		const driveIdAll = [...new Set([place.driveId, ...group.itemList.map((item) => item.driveId)])];
		let isAnyAsked = false;
		if (this.wayOf(driveIdAll) === 'carry') {
			// the device and a drive asked the cloud way: carried by the page, a job of its own
			const itemList = Object.values(groupByOnExist).flat();
			if (itemList.length > 0) {
				const onExistByKey = new Map(Object.entries(groupByOnExist).flatMap(([onExist, list]) => list.map((item) => [`${item.driveId}\n${item.path}`, onExist])));
				void this.carryRun({ itemList, target: { driveId: place.driveId, path: place.path }, isMove, onExistOf: (item) => onExistByKey.get(`${item.driveId}\n${item.path}`) ?? 'refuse', folderName, touchList });
				isAnyAsked = true;
			}
		} else {
			for (const [onExist, itemList] of Object.entries(groupByOnExist)) {
				const params = { itemList: itemList.map(({ driveId, path }) => ({ driveId, path })), to: { driveId: place.driveId, path: place.path }, isMove, onExist };
				const driveIdList = [...new Set([place.driveId, ...itemList.map((item) => item.driveId)])];
				const result = await this.change(`paste:${group.id}`, async () => {
					const source = this.sourceOfAll(driveIdList);
					const first = await source.entryCopy(params);
					if (source.kind === SOURCE_DIRECT && isUnreached(first) && !driveIdList.some((driveId) => this.isDeviceDrive(driveId))) {
						for (const driveId of driveIdList) this.directDrop(driveId, 'The disk no longer answers on this network.');
						return this.sourceCloud.entryCopy(params);
					}
					return first;
				}, { failText: isMove ? 'Nothing was moved.' : 'Nothing was copied.' });
				if (result.code !== 0) continue;
				isAnyAsked = true;
				this.jobTrack(result.data?.jobId, {
					kind: isMove ? JOB_MOVE : JOB_COPY, driveId: place.driveId,
					label: { count: itemList.length, name: itemList.length === 1 ? itemList[0].name : '', to: folderName },
					touchList, asked: params,
				});
			}
		}
		// a group that was put is done: it leaves the things that wait
		if (isAnyAsked || Object.keys(groupByOnExist).length === 0) runInAction(() => { this.clipboardDrop(group.id); });
	}

	// things carried between the device and a drive asked the cloud way (file-transfer.js): shown among the jobs
	async carryRun({ itemList, target, isMove, onExistOf, folderName, touchList }) {
		const local = this.jobLocalAdd({
			kind: isMove ? JOB_MOVE : JOB_COPY, driveId: target.driveId, itemTotal: itemList.length, current: itemList[0]?.path ?? '',
			label: { count: itemList.length, name: itemList.length === 1 ? itemList[0].name : '', to: folderName },
		});
		this.jobLocalSet(local.jobId, { state: 'running', touchList });
		let ended;
		try {
			ended = await transferRun({
				from: this.sourceOf(itemList[0].driveId), to: this.sourceOf(target.driveId), itemList, target, isMove, onExistOf, signal: local.signal,
				onChange: (change) => this.jobLocalSet(local.jobId, change),
			});
		} catch (error) {
			ended = { state: 'failed', message: String(error?.message ?? error), result: { pathList: [], failList: [] } };
		}
		this.jobLocalSet(local.jobId, { state: ended.state, message: ended.message, result: ended.result, current: '' });
		runInAction(() => { const job = this.jobGet(local.jobId); if (job) this.jobEnded(job); });
	}

	// ----------------------------------------------------------------------------- upload

	// files chosen on the device, into the folder shown
	upload(fileList) {
		const place = this.placeActive;
		const list = [...(fileList ?? [])];
		if (list.length === 0 || placeIsHome(place)) return;
		const why = this.changeWhy(place.driveId);
		if (why) { this.noticeSet('info', why); return; }
		const clashList = clashListOf(this.folderActive?.entryList ?? [], list.map((file) => ({ name: file.name, size: file.size, timeMs: file.lastModified })));
		if (clashList.length > 0) {
			this.dialogOpen({ kind: 'clash', what: 'upload', pairList: clashList, fileList: list, choiceByName: Object.fromEntries(clashList.map((pair) => [pair.id, 'skip'])) });
			return;
		}
		void this.uploadRun(list, {});
	}

	async uploadRun(fileList, choiceByName) {
		const place = this.placeActive;
		this.dialogClose();
		const folderName = pathName(place.path) || this.driveGet(place.driveId)?.name || '';
		const taskList = fileList.filter((file) => choiceByName[file.name] !== 'skip').map((file) => {
			const local = this.jobLocalAdd({ kind: JOB_TAKE, driveId: place.driveId, byteTotal: file.size, itemTotal: 1, current: pathJoin(place.path, file.name), label: { name: file.name, to: folderName } });
			return { file, local, onExist: choiceByName[file.name] ? ON_EXIST_BY_CHOICE[choiceByName[file.name]] : 'refuse' };
		});
		// two at a time: a phone on a slow line sends what it can
		const queue = [...taskList];
		const worker = async () => {
			for (;;) {
				const task = queue.shift();
				if (!task) return;
				if (task.local.signal.aborted) continue;
				const result = await this.ask(place.driveId, (source) => source.upload(place.driveId, place.path, task.file, {
					onExist: task.onExist, signal: task.local.signal,
					onProgress: ({ byteDone, byteTotal }) => this.jobLocalSet(task.local.jobId, { state: 'running', byteDone, byteTotal }),
				}));
				if (result.code !== 0) {
					this.jobLocalSet(task.local.jobId, result.code === -6 ? { state: 'cancelled' } : { state: 'failed', message: this.refusalOf(result, 'The file was not uploaded.').text });
					continue;
				}
				// the bytes left the page: the job of the agent takes its place in the list
				this.jobLocalRemove(task.local.jobId);
				this.jobTrack(result.data?.jobId, { kind: JOB_TAKE, driveId: place.driveId, byteTotal: task.file.size, label: { name: task.file.name, to: folderName }, touchList: [{ driveId: place.driveId, path: place.path }] });
			}
		};
		await Promise.all([worker(), worker()]);
	}

	// ----------------------------------------------------------------------------- download

	// why something is not downloaded ('' when it is)
	downloadWhy(itemList) {
		if (itemList.length === 0) return 'Choose a file first.';
		if (itemList.some((item) => item.isDir)) return 'A folder is not downloaded whole: open it and choose its files.';
		return '';
	}

	async download(itemList) {
		const why = this.downloadWhy(itemList);
		if (why) { this.noticeSet('info', why); return; }
		for (const item of itemList) {
			const local = this.jobLocalAdd({ kind: JOB_BRING, driveId: item.driveId, byteTotal: item.entry?.size ?? 0, itemTotal: 1, current: item.path, label: { name: item.name }, isDownload: true });
			const found = await this.ask(item.driveId, (source) => source.urlGet(item.driveId, item.path, {
				signal: local.signal, onProgress: ({ byteDone, byteTotal }) => this.jobLocalSet(local.jobId, { state: 'running', byteDone, byteTotal }),
			}));
			if (found.code !== 0) {
				this.jobLocalSet(local.jobId, found.code === -6 ? { state: 'cancelled' } : { state: 'failed', message: this.refusalOf(found, 'The file was not brought.').text });
				if (found.code !== -6) this.noticeSet('error', this.refusalOf(found, `${item.name} was not brought.`).text);
				continue;
			}
			const saved = await this.host.fileSave({ url: found.data.downloadUrl ?? found.data.url, name: item.name, size: found.data.size });
			if (saved?.code !== 0) {
				this.jobLocalSet(local.jobId, { state: 'failed', message: saved?.message || 'The file was not saved.' });
				this.noticeSet('error', saved?.message || `${item.name} was not saved.`);
			} else {
				this.jobLocalSet(local.jobId, { state: 'done', byteDone: found.data.size, byteTotal: found.data.size });
			}
		}
	}

	// ======================================================================================== jobs

	get jobRunningList() { return this.jobList.filter((job) => !jobIsEnded(job)); }

	jobGet(jobId) { return this.jobList.find((job) => job.jobId === jobId) ?? null; }

	// a job the service (or the device) began for this page: watched until it ends
	jobTrack(jobId, { kind, driveId, label, touchList = [], byteTotal = 0, asked = null } = {}) {
		if (!jobId) return;
		const before = this.jobGet(jobId);
		const job = { jobId, kind, state: 'waiting', message: '', driveId, itemTotal: label?.count ?? 1, itemDone: 0, byteTotal, byteDone: 0, current: '', timeStartMs: this.now(), timeEndMs: 0, result: null, ...before, label, touchList, asked, isOwn: true };
		this.jobList = [job, ...this.jobList.filter((one) => one.jobId !== jobId)];
		this.jobPollEnsure();
	}

	// what the page itself does and shows among the jobs: bytes being put (an upload), a file brought to be saved
	jobLocalAdd({ kind, driveId, byteTotal = 0, itemTotal = 1, current = '', label, isDownload = false }) {
		const abort = new AbortController();
		const job = { jobId: `local.${idMake(10)}`, kind, state: 'waiting', message: '', driveId, itemTotal, itemDone: 0, byteTotal, byteDone: 0, current, timeStartMs: this.now(), timeEndMs: 0, result: null, label, touchList: [], isLocal: true, isOwn: true, isDownload };
		this.jobList = [job, ...this.jobList];
		this.localAbortById.set(job.jobId, abort);
		return { jobId: job.jobId, signal: abort.signal, abort };
	}

	jobLocalSet(jobId, change) {
		runInAction(() => {
			this.jobList = this.jobList.map((job) => (job.jobId === jobId ? { ...job, ...change, ...(jobIsEnded({ state: change.state }) ? { timeEndMs: this.now() } : {}) } : job));
		});
	}

	jobLocalRemove(jobId) { runInAction(() => { this.jobList = this.jobList.filter((job) => job.jobId !== jobId); }); }

	// the jobs of the last day, of every device of the account: those still running are watched
	async jobListLoad() {
		const result = await this.api.jobList();
		if (result.code !== 0) return;
		runInAction(() => {
			const known = new Set(this.jobList.map((job) => job.jobId));
			const foreign = (result.data?.jobList ?? []).filter((job) => !known.has(job.jobId) && !jobIsEnded(job)).map((job) => ({ ...job, label: null, touchList: [], isOwn: false }));
			if (foreign.length) this.jobList = [...this.jobList, ...foreign];
		});
		this.jobPollEnsure();
	}

	jobPollEnsure() {
		if (this.jobTimer || !this.isStarted) return;
		const watchList = this.jobList.filter((job) => !job.isLocal && !jobIsEnded(job));
		if (watchList.length === 0) return;
		this.jobTimer = setTimeout(async () => {
			await this.jobPoll();
			this.jobTimer = null;
			this.jobPollEnsure();
		}, this.jobPollMs);
		this.jobTimer?.unref?.();
	}

	async jobPoll() {
		const watchList = this.jobList.filter((job) => !job.isLocal && !jobIsEnded(job));
		const idListBySource = { [SOURCE_CLOUD]: [], [SOURCE_DIRECT]: [] };
		for (const job of watchList) idListBySource[jobSourceKindOf(job.jobId)].push(job.jobId);
		const readList = [];
		if (idListBySource[SOURCE_CLOUD].length) readList.push(this.sourceCloud.jobGet(idListBySource[SOURCE_CLOUD]).then((result) => ({ result, idList: idListBySource[SOURCE_CLOUD] })));
		if (idListBySource[SOURCE_DIRECT].length) {
			const source = this.nativeSource;
			readList.push(source ? source.jobGet(idListBySource[SOURCE_DIRECT]).then((result) => ({ result, idList: idListBySource[SOURCE_DIRECT] })) : Promise.resolve({ result: { code: 0, data: { jobList: [] } }, idList: idListBySource[SOURCE_DIRECT] }));
		}
		const answerList = await Promise.all(readList);
		runInAction(() => {
			for (const { result, idList } of answerList) {
				if (result.code !== 0) continue;
				const byId = new Map((result.data?.jobList ?? []).map((job) => [job.jobId, job]));
				for (const jobId of idList) {
					const before = this.jobGet(jobId);
					if (!before) continue;
					const now = byId.get(jobId);
					// a job nobody knows any more (its row ended, the app that ran it stopped): it is over
					const next = now ? { ...before, ...now, label: before.label, touchList: before.touchList, asked: before.asked, isOwn: before.isOwn } : { ...before, state: 'failed', message: 'The job is no longer known.', timeEndMs: this.now() };
					this.jobList = this.jobList.map((job) => (job.jobId === jobId ? next : job));
					if (jobIsEnded(next) && !jobIsEnded(before)) this.jobEnded(next);
				}
			}
		});
	}

	// a job ended: the folders it touched are read again, and it is said
	jobEnded(job) {
		this.folderTouch(job.touchList);
		if (!job.isOwn) return;
		const failCount = job.result?.failList?.length ?? 0;
		const what = { [JOB_COPY]: 'Copied', [JOB_MOVE]: 'Moved', [JOB_DELETE]: 'Deleted', [JOB_TAKE]: 'Uploaded', [JOB_BRING]: 'Brought' }[job.kind] ?? 'Done';
		const name = job.label?.name || countText(job.label?.count ?? job.itemTotal ?? 1, 'item');
		if (job.state === 'failed') this.noticeSet('error', `${name}: ${job.message || 'it failed.'}`);
		else if (job.state === 'done' && failCount > 0) { this.noticeSet('error', `${what} ${name}, but ${countText(failCount, 'thing')} could not be done: ${job.result.failList[0].message}`); this.isJobPanelOpen = true; }
		else if (job.state === 'done') this.noticeSet('success', `${what} ${name}.`);
	}

	// the things of a copy or a move that were not put there because their name was taken (a folder
	// longer than what was read of it, a name that appeared meanwhile): [{ driveId, path }]
	jobClashListOf(job) {
		if (!job?.asked || (job.kind !== JOB_COPY && job.kind !== JOB_MOVE) || !jobIsEnded(job)) return [];
		const failList = job.result?.failList ?? [];
		const pathSet = new Set(failList.filter((fail) => fail.reason === 'targetExists').map((fail) => pathNormalize(fail.path)));
		if (pathSet.size > 0) return job.asked.itemList.filter((item) => pathSet.has(pathNormalize(item.path)));
		// one thing alone: the job itself failed, saying why
		return job.state === 'failed' && (job.reason === 'targetExists' || job.result?.reason === 'targetExists') ? job.asked.itemList : [];
	}

	// asked again for those things alone: their names kept beside (rename) or what is there written over (replace)
	async jobAgain(jobId, onExist) {
		const job = this.jobGet(jobId);
		const itemList = this.jobClashListOf(job);
		if (itemList.length === 0) return;
		const why = this.changeWhy(job.asked.to.driveId);
		if (why) { this.noticeSet('info', why); return; }
		const params = { ...job.asked, itemList, onExist };
		const driveIdList = [...new Set([params.to.driveId, ...itemList.map((item) => item.driveId)])];
		const result = await this.change(`job:${jobId}`, () => this.sourceOfAll(driveIdList).entryCopy(params), { failText: 'It was not asked again.' });
		if (result.code !== 0) return;
		this.jobDismiss(jobId);
		this.jobTrack(result.data?.jobId, { kind: job.kind, driveId: job.driveId, label: { ...job.label, count: itemList.length, name: itemList.length === 1 ? pathName(itemList[0].path) : '' }, touchList: job.touchList, asked: params });
	}

	async jobCancel(jobId) {
		const job = this.jobGet(jobId);
		if (!job || jobIsEnded(job)) return;
		if (job.isLocal) { this.localAbortById.get(jobId)?.abort(); this.jobLocalSet(jobId, { state: 'cancelled' }); return; }
		const source = jobSourceKindOf(jobId) === SOURCE_DIRECT ? this.nativeSource : this.sourceCloud;
		const result = await this.change(`job:${jobId}`, () => source?.jobCancel(jobId) ?? Promise.resolve({ code: -1, message: 'nothing runs this job any more', data: null }), { failText: 'The job was not cancelled.' });
		if (result.code === 0) void this.jobPoll();
	}

	jobDismiss(jobId) { this.jobList = this.jobList.filter((job) => job.jobId !== jobId); }
	jobDismissEnded() { this.jobList = this.jobList.filter((job) => !jobIsEnded(job)); }
	jobPanelSet(isOpen) { this.isJobPanelOpen = Boolean(isOpen); }

	// ================================================================================= the file shown
	//
	// a file is shown from what the device kept of it (file-cache.js) and asked of its drive only when
	// nothing is kept; the ↻ of the viewer reads it again from the disk. the bytes of what is shown, and of
	// the pictures beside it, are in mediaByKey, so a step to the one before or after shows it at once.

	mediaKeyOf(driveId, path) { return `${driveId}\n${pathNormalize(path)}`; }
	mediaOf(driveId, path) { return this.mediaByKey.get(this.mediaKeyOf(driveId, path)) ?? null; }

	// the bytes of a file made ready to be shown. isRefreshed: read again from the disk, whatever is kept.
	// isQuiet: made ready ahead (the picture beside the one shown): a large one is not brought for it
	async mediaNeed(driveId, path, entry, { isRefreshed = false, isQuiet = false } = {}) {
		const key = this.mediaKeyOf(driveId, path);
		const cacheKey = this.cache.keyOf(driveId, pathNormalize(path), entry);
		const before = this.mediaByKey.get(key);
		if (!isRefreshed && before && before.cacheKey === cacheKey && before.status !== 'error') return;
		this.mediaAbortByKey.get(key)?.abort();
		const abort = new AbortController();
		this.mediaAbortByKey.set(key, abort);
		const isCurrent = () => this.mediaAbortByKey.get(key) === abort;
		const set = (change) => runInAction(() => { if (isCurrent()) this.mediaByKey.set(key, { status: 'loading', url: '', downloadUrl: '', progress: null, refusal: refusalNone, isKept: false, cacheKey, ...change }); });
		set({});
		const kind = showKindOf(entry.name);
		const isDevice = this.isDeviceDrive(driveId);
		if (isRefreshed) await this.cache.dropOf(cacheKey);
		else {
			const kept = await this.cache.bytesGet(cacheKey);
			if (kept) { set({ status: 'ready', url: kept.url, downloadUrl: kept.url, isKept: true }); return; }
			const address = this.cache.addressGet(cacheKey);
			if (address) { set({ status: 'ready', url: address.url, downloadUrl: address.downloadUrl ?? address.url }); return; }
		}
		const result = await this.ask(driveId, (source) => source.urlGet(driveId, path, {
			isRefreshed, signal: abort.signal,
			onProgress: (progress) => { if (!isQuiet) set({ status: 'bringing', progress }); },
		}));
		if (!isCurrent()) return;
		if (result.code !== 0) { set({ status: 'error', refusal: this.refusalOf(result, 'The file was not brought.') }); return; }
		const { url, downloadUrl } = result.data;
		// a picture or a document: its bytes are read once and kept; a film or a sound: its address, for a while
		if (!isDevice && cacheKey && MEDIA_KEPT_KIND_LIST.includes(kind)) {
			const taken = await this.cache.bytesTake(cacheKey, url, { signal: abort.signal });
			if (!isCurrent()) return;
			set({ status: 'ready', url: taken.url, downloadUrl: taken.isKept ? taken.url : downloadUrl ?? url, isKept: taken.isKept });
			return;
		}
		this.cache.addressPut(cacheKey, { url, downloadUrl: downloadUrl ?? url }, this.sourceOf(driveId).kind === SOURCE_CLOUD ? ADDRESS_LIFE_MS : 0);
		set({ status: 'ready', url, downloadUrl: downloadUrl ?? url });
		// what was made ready and is no longer near is let go
		if (this.mediaByKey.size > 60) runInAction(() => { for (const old of [...this.mediaByKey.keys()].slice(0, this.mediaByKey.size - 40)) { this.mediaByKey.delete(old); this.mediaAbortByKey.delete(old); } });
	}

	mediaCancel(driveId, path) {
		const key = this.mediaKeyOf(driveId, path);
		this.mediaAbortByKey.get(key)?.abort();
		this.mediaAbortByKey.delete(key);
		this.mediaByKey.delete(key);
	}

	// what is stepped through from the file shown: the pictures, films, sounds and documents of its folder,
	// in the order they are listed
	get viewerSiblingList() {
		const viewer = this.viewer;
		if (!viewer || !MEDIA_KIND_LIST.includes(viewer.kind)) return [];
		const folder = this.folderGet(viewer.driveId, pathParent(viewer.path));
		const list = (folder?.entryList ?? []).filter((entry) => !entry.isDir && MEDIA_KIND_LIST.includes(showKindOf(entry.name)));
		return list.some((entry) => entry.name === viewer.name) ? list : [];
	}

	get viewerIndex() { const viewer = this.viewer; return viewer ? this.viewerSiblingList.findIndex((entry) => entry.name === viewer.name) : -1; }

	// the one `delta` steps from the file shown -> { driveId, path, entry, kind } | null
	viewerNear(delta) {
		const viewer = this.viewer;
		const list = this.viewerSiblingList;
		const entry = viewer && list.length > 1 ? list[this.viewerIndex + delta] : null;
		if (!entry) return null;
		return { driveId: viewer.driveId, path: pathJoin(pathParent(viewer.path), entry.name), name: entry.name, entry, kind: showKindOf(entry.name) };
	}

	// the small picture a folder holds of a picture: what stands in its place while its bytes come
	thumbOf(driveId, path) { return this.folderGet(driveId, pathParent(path))?.thumbByName?.[pathName(path)] || ''; }

	async viewerOpen(driveId, path, entry, { isRefreshed = false } = {}) {
		const before = this.viewer;
		before?.abort?.abort();
		const kind = showKindOf(entry.name);
		const abort = new AbortController();
		const isMedia = MEDIA_KIND_LIST.includes(kind);
		const viewer = {
			driveId, path: pathNormalize(path), name: entry.name, entry, kind, status: kind === SHOW_TEXT ? 'loading' : 'ready', refusal: refusalNone,
			text: '', textBase: null, draft: null, isSaving: false, abort,
		};
		runInAction(() => { this.viewer = viewer; this.recentFileAdd(driveId, viewer.path, entry); });
		if (isMedia) {
			void this.mediaNeed(driveId, path, entry, { isRefreshed });
			this.viewerWarm();
			return;
		}
		if (kind === SHOW_OTHER) return;
		const isCurrent = () => this.viewer?.abort === abort;
		if ((entry.size ?? 0) > TEXT_EDIT_SIZE_MAX) {
			runInAction(() => { if (isCurrent()) this.viewer = { ...this.viewer, status: 'error', refusal: { ...refusalNone, text: 'This text is too long to be shown here.', reason: 'textSizeMax', code: -10 } }; });
			return;
		}
		const textKey = this.isDeviceDrive(driveId) ? '' : this.cache.keyOf(driveId, viewer.path, entry, 'text');
		const shown = (data) => {
			const read = data?.entry ?? entry;
			this.viewer = { ...this.viewer, status: 'ready', text: String(data?.text ?? ''), entry: { ...entry, ...read }, textBase: { mtimeMs: read.mtimeMs, size: read.size } };
		};
		if (isRefreshed) await this.cache.dropOf(this.cache.keyOf(driveId, viewer.path, entry));
		else {
			const kept = await this.cache.jsonGet(textKey);
			if (kept) { runInAction(() => { if (isCurrent()) shown(kept); }); return; }
		}
		const result = await this.ask(driveId, (source) => source.textGet(driveId, path));
		runInAction(() => {
			if (!isCurrent()) return;
			if (result.code !== 0) { this.viewer = { ...this.viewer, status: 'error', refusal: this.refusalOf(result, 'The text was not read.') }; return; }
			shown(result.data);
		});
		// kept under the state of the file the folder listed: what is opened next time
		if (result.code === 0 && textKey) void this.cache.jsonPut(textKey, { text: String(result.data?.text ?? ''), entry: result.data?.entry ?? entry });
	}

	// the pictures beside the one shown are made ready ahead, so that a step shows them at once
	viewerWarm() {
		for (const delta of [1, -1]) {
			const near = this.viewerNear(delta);
			if (near && near.kind === SHOW_IMAGE) void this.mediaNeed(near.driveId, near.path, near.entry, { isQuiet: true });
		}
	}

	// read again from the disk, whatever the device kept of it
	viewerReload() { const viewer = this.viewer; if (viewer) void this.viewerOpen(viewer.driveId, viewer.path, viewer.entry, { isRefreshed: true }); }

	get viewerIsDirty() { const viewer = this.viewer; return Boolean(viewer && viewer.draft !== null && viewer.draft !== viewer.text); }

	// closed; what was typed and not saved is asked about first
	viewerClose({ isForced = false } = {}) {
		const viewer = this.viewer;
		if (!viewer) return;
		if (!isForced && this.viewerIsDirty) { this.dialogOpen({ kind: 'discard', after: 'close' }); return; }
		viewer.abort?.abort();
		// a large file still on its way is not waited for any longer
		if (this.mediaOf(viewer.driveId, viewer.path)?.status === 'bringing') this.mediaCancel(viewer.driveId, viewer.path);
		this.viewer = null;
	}

	// the one before or after the file shown (none past either end) -> whether there was one
	viewerStep(delta) {
		const near = this.viewerNear(delta);
		if (!near) return false;
		void this.viewerOpen(near.driveId, near.path, near.entry);
		return true;
	}

	viewerTextSet(text) { if (this.viewer) this.viewer = { ...this.viewer, draft: text }; }

	viewerDiscard() {
		if (!this.viewer) return;
		this.viewer = { ...this.viewer, draft: null };
	}

	// what was typed written to the file. a file changed elsewhere meanwhile is not written over: both are shown
	async viewerSave({ isForced = false } = {}) {
		const viewer = this.viewer;
		if (!viewer || viewer.draft === null || viewer.isSaving) return;
		const why = this.changeWhy(viewer.driveId);
		if (why) { this.noticeSet('info', why); return; }
		const text = viewer.draft;
		runInAction(() => { this.viewer = { ...this.viewer, isSaving: true }; });
		const result = await this.ask(viewer.driveId, (source) => source.textWrite(viewer.driveId, viewer.path, text, { base: viewer.textBase ?? undefined, isForced }));
		if (result.code === -2) {
			const theirs = await this.ask(viewer.driveId, (source) => source.textGet(viewer.driveId, viewer.path));
			runInAction(() => {
				if (this.viewer?.abort !== viewer.abort) return;
				this.viewer = { ...this.viewer, isSaving: false };
				const textTheirs = theirs.code === 0 ? String(theirs.data?.text ?? '') : '';
				this.dialogOpen({ kind: 'conflict', textTheirs, textMine: text, entryTheirs: theirs.data?.entry ?? result.data?.entry ?? null, hunkList: lineDiffHunkList(textTheirs, text), isTheirsRead: theirs.code === 0 });
			});
			return;
		}
		runInAction(() => {
			if (this.viewer?.abort !== viewer.abort) return;
			if (result.code !== 0) {
				this.viewer = { ...this.viewer, isSaving: false };
				this.noticeSet('error', `Not saved: ${this.refusalOf(result, 'the file was not written.').text} What you typed is kept here.`);
				return;
			}
			const entry = result.data?.entry ?? viewer.entry;
			// what was typed while it was being saved stays typed
			const draftNow = this.viewer.draft;
			this.viewer = { ...this.viewer, isSaving: false, text, entry: { ...viewer.entry, ...entry }, textBase: { mtimeMs: entry.mtimeMs, size: entry.size }, draft: draftNow === text ? null : draftNow };
			this.dialogClose();
			this.noticeSet('success', `${viewer.name} was saved.`);
			this.folderTouch([{ driveId: viewer.driveId, path: pathParent(viewer.path) }]);
		});
	}

	// the file on the disk taken in the place of what was typed
	viewerTakeTheirs() {
		const dialog = this.dialog;
		if (!this.viewer || dialog?.kind !== 'conflict') return;
		const entry = dialog.entryTheirs ?? this.viewer.entry;
		this.viewer = { ...this.viewer, text: dialog.textTheirs, draft: null, entry: { ...this.viewer.entry, ...entry }, textBase: { mtimeMs: entry.mtimeMs, size: entry.size } };
		this.dialogClose();
		if (!dialog.isTheirsRead) this.viewerReload();
	}

	// what the dialog "not saved" was asked before, done after the person said to give it up
	discardConfirm() {
		const after = this.dialog?.after;
		this.dialogClose();
		if (this.viewer) this.viewer = { ...this.viewer, draft: null };
		if (after === 'close') this.viewerClose({ isForced: true });
		if (after === 'editOff') this.isEditing = false;
	}

	// ============================================================================ the drives themselves
	//
	// made, renamed, turned off and on, made read only or editable, removed: changes of the space of the
	// account (driveCreate, driveSet, driveRemove), so every device and the web page see them, and Edit has
	// no say in them. Each is pending until the service answered (isPending(driveKeyOf(driveId))), and the
	// list follows the answer.

	driveKeyOf(driveId) { return `drive:${driveId}`; }
	isDrivePending(driveId) { return this.isPending(this.driveKeyOf(driveId)); }

	// whether the place the portal runs in hands a way to the portal Manage (a doc page; the app has none)
	get canManageOpen() { return typeof this.host.manageOpen === 'function'; }
	manageOpen() { this.host.manageOpen?.(); }
	// where agents are added and installed, in words that hold wherever this runs
	get manageWhere() {
		if (this.canManageOpen) return 'in Manage';
		return this.isDevice ? 'in Manage, on the web page (the app shows the files alone)' : 'in the portal Manage of the web page';
	}

	// why a drive cannot be made now ('' when it can): it is reached by an agent, which looks into its folders
	get driveAddWhy() {
		if (this.isLink) return 'A public link makes no file access point.';
		// a desk drawn before the space was read knows no agent yet
		if (this.status !== 'ready' && this.agentList.length === 0) {
			if (this.isSignInWanted) return 'Nobody is signed in: a file access point is made for an account.';
			return this.status === 'error' ? 'Your file access points were not read, so none is made now. Try again, above them on Home.' : 'Your file access points are still being read.';
		}
		if (this.agentList.length === 0) return `A file access point is reached by a local agent, a small program on a machine at home, and your account has none yet. Add an agent and install it ${this.manageWhere}; then the access point is made here.`;
		if (!this.agentList.some((agent) => agent.isOnline)) return `No agent at home answers now: the machine it runs on may be off, or off the network. A file access point is made while its agent answers: it connects, and lists the folders to choose from. Agents are looked after ${this.manageWhere}.`;
		return '';
	}

	// asked: where the questionnaire starts ({ connectionId } the page of a connection, { agentId, isLocal } the
	// folders of a machine); nothing: at its first question
	driveAddOpen(asked = null) {
		const why = this.driveAddWhy;
		if (why) { this.noticeSet('info', why); return; }
		this.isSideOpen = false;
		const { connectionId = '', agentId = '', isLocal = false } = asked && typeof asked === 'object' && !asked.nativeEvent ? asked : {};
		this.driveAdd.open({ connectionId, agentId, isLocal });
		this.dialogOpen({ kind: 'driveAdd' });
	}

	// ---- the connections of the account, shown over the desk (the side: Connections)
	connectionOpen(selectedId = '') {
		if (this.isLink) return;
		this.isSideOpen = false;
		this.connection.open(selectedId);
	}

	// the questionnaire closed (made, or given up): its dialog goes
	driveAddClosed() { if (this.dialog?.kind === 'driveAdd') this.dialog = null; }

	// the drive was made: it is listed at once as the service answered it, and the space is read again
	driveAddDone(answer) {
		if (answer.data?.drive) this.driveApply(answer.data.drive);
		this.noticeSet('success', answer.data?.said || 'The file access point was made.');
		void this.load();
	}

	// a drive as the service answered it, put into the list: in its place, or after the drives of the account
	driveApply(drive) {
		if (this.driveGet(drive.driveId)) this.driveList = this.driveList.map((one) => (one.driveId === drive.driveId ? { ...one, ...drive } : one));
		else this.driveList = [...this.driveList.filter((one) => !one.isDevice), drive, ...this.driveList.filter((one) => one.isDevice)];
		this.driveKeep();
	}

	// one change of a drive itself (driveSet): pending until answered, then the list follows the answer
	async driveChange(driveId, change, { failText, saidOf }) {
		const drive = this.driveGet(driveId);
		if (this.isLink || !drive || drive.isDevice) return { code: -1, message: 'This is no access point of the account.', data: null };
		const result = await this.change(this.driveKeyOf(driveId), () => this.api.driveSet(driveId, change), { failText });
		if (result.code !== 0) {
			// removed elsewhere meanwhile: the list is read again
			if (result.data?.reason === 'driveMissing') void this.load();
			return result;
		}
		runInAction(() => {
			if (result.data?.drive) this.driveApply(result.data.drive);
			this.drivesSettle(false);
			this.noticeSet('success', `${saidOf(this.driveGet(driveId) ?? drive)}${result.data?.isAgentTold === false ? ' Its agent was away: it takes this up when it is back.' : ''}`);
		});
		return result;
	}

	driveRename(driveId, name) {
		const text = String(name ?? '').trim();
		if (!text) return Promise.resolve({ code: -1, message: 'Give it a name.', data: null });
		return this.driveChange(driveId, { name: text }, { failText: 'The access point was not renamed.', saidOf: () => `Renamed to ${text}.` });
	}

	// turned off: kept and listed, read by nothing, on any device; its public links open nothing. on: as before
	async driveDisabledSet(driveId, isDisabled) {
		const result = await this.driveChange(driveId, { setting: { isDisabled: Boolean(isDisabled) } }, {
			failText: isDisabled ? 'The access point was not turned off.' : 'The access point was not turned on.',
			saidOf: (drive) => (isDisabled ? `${drive.name} is turned off: nothing reads it, on any device, and its public links open nothing until it is turned on.` : `${drive.name} is turned on: it is read again, on every device.`),
		});
		// turned on: a share that is near is asked directly again
		if (result.code === 0 && !isDisabled && this.driveGet(driveId)) void this.directCheck(this.driveGet(driveId));
		return result;
	}

	driveEditableSet(driveId, isEditable) {
		return this.driveChange(driveId, { setting: { isEditable: Boolean(isEditable) } }, {
			failText: 'The access point was not changed.',
			saidOf: (drive) => (isEditable ? `${drive.name} is editable: its files may be made, uploaded, renamed, moved and deleted.` : `${drive.name} is read only: nothing of it is changed.`),
		});
	}

	// the drive pressed is turned off: turned on, then entered
	async driveTurnOnAndGo(driveId, path = '', { isNewTab = false } = {}) {
		const result = await this.driveDisabledSet(driveId, false);
		if (result.code !== 0) return result;
		runInAction(() => {
			if (this.dialog?.kind === 'driveOff') this.dialogClose();
			this.go(placeOf(driveId, path), { isNewTab });
		});
		return result;
	}

	// asked first: what goes with it (its public links, counted) and what stays (the disk, bookmarks that lead nowhere)
	async driveRemoveAsk(driveId) {
		const drive = this.driveGet(driveId);
		if (!drive || drive.isDevice) return;
		const bookmarkCount = this.bookmarkList.filter((item) => item.driveId === driveId).length;
		this.dialogOpen({ kind: 'driveRemove', driveId, name: drive.name, linkCount: null, bookmarkCount });
		const result = await this.api.linkList({ driveId });
		runInAction(() => {
			if (this.dialog?.kind === 'driveRemove' && this.dialog.driveId === driveId && result.code === 0) this.dialogSet({ linkCount: (result.data?.linkList ?? []).length });
		});
	}

	async driveRemove(driveId) {
		const drive = this.driveGet(driveId);
		if (this.isLink || !drive || drive.isDevice) return { code: -1, message: 'This is no access point of the account.', data: null };
		const result = await this.change(this.driveKeyOf(driveId), () => this.api.driveRemove(driveId), { failText: 'The access point was not removed.' });
		// removed elsewhere already: it is gone all the same
		if (result.code !== 0 && result.data?.reason !== 'driveMissing') return result;
		runInAction(() => {
			this.driveList = this.driveList.filter((one) => one.driveId !== driveId);
			this.driveKeep();
			this.drivesSettle(false, [drive]);
			if (this.dialog?.kind === 'driveRemove') this.dialogClose();
			if (this.linkPanel) void this.linkPanelLoad();
			this.noticeSet('success', `${drive.name} was removed. Nothing on its disk was touched.`);
		});
		return { code: 0, message: '', data: null };
	}

	// ===================================================================================== bookmarks

	async bookmarkLoad() {
		if (this.isLink) return;
		runInAction(() => { this.bookmark = { ...this.bookmark, status: this.bookmark.status === 'ready' ? 'ready' : 'loading' }; });
		const seq = this.bookmarkSeq;
		const result = await this.api.bookmarkGet();
		runInAction(() => {
			// changed here meanwhile (a list kept by the device, changed before it was read again): what was
			// written stands, and its answer says the list
			if (seq !== this.bookmarkSeq) return;
			if (result.code !== 0) { this.bookmark = { ...this.bookmark, status: this.bookmark.status === 'ready' ? 'ready' : 'error', refusal: this.refusalOf(result, 'The bookmarks were not read.') }; return; }
			this.bookmark = { status: 'ready', itemList: bookmarkListRead(result.data?.itemList), version: Number(result.data?.version) || 0 };
			this.bookmarkKeep();
		});
	}

	get bookmarkList() { return this.bookmark.itemList; }
	bookmarkOf(driveId, path) { return bookmarkOfPlace(this.bookmark.itemList, driveId, path); }

	// a change of the bookmarks: shown at once, written; another device's write met: made again on theirs
	async bookmarkChange(changeFn, said = '') {
		if (this.isLink) return { code: -8, message: 'a link keeps no bookmark', data: null };
		const before = this.bookmark;
		const next = changeFn(before.itemList);
		if (next === before.itemList) return { code: 0, message: '', data: null };
		this.bookmarkSeq += 1;
		runInAction(() => { this.bookmark = { ...before, itemList: next }; });
		let result = await this.api.bookmarkSet(next, before.version);
		if (result.code === -2 && result.data?.itemList) {
			const theirs = bookmarkListRead(result.data.itemList);
			const again = changeFn(theirs);
			runInAction(() => { this.bookmark = { status: 'ready', itemList: again, version: Number(result.data.version) || 0 }; });
			result = await this.api.bookmarkSet(again, Number(result.data.version) || 0);
		}
		runInAction(() => {
			if (result.code !== 0) {
				this.noticeSet('error', this.refusalOf(result, 'The bookmarks were not kept.').text);
				void this.bookmarkLoad();
				return;
			}
			// written: the list is as the service holds it now
			this.bookmark = { ...this.bookmark, status: 'ready', version: Number(result.data?.version) || this.bookmark.version + 1 };
			this.bookmarkKeep();
			if (said) this.noticeSet('success', said);
		});
		return result;
	}

	// the folder (or the root of a drive) marked; marked already: said
	bookmarkPlaceAdd(driveId, path, { parentId = '' } = {}) {
		if (this.bookmarkOf(driveId, path)) { this.noticeSet('info', 'This folder is bookmarked already.'); return; }
		const drive = this.driveGet(driveId);
		const name = pathName(path) || drive?.name || 'An access point';
		void this.bookmarkChange(bookmarkAdd(bookmarkPlaceMake({ name, driveId, path, parentId })), `${name} was bookmarked.`);
	}

	bookmarkPlaceToggle(driveId, path) {
		const found = this.bookmarkOf(driveId, path);
		if (found) void this.bookmarkChange(bookmarkRemove(found.id), `The bookmark ${found.name} was removed.`);
		else this.bookmarkPlaceAdd(driveId, path);
	}

	bookmarkFolderAdd(name, parentId = '') {
		const folder = bookmarkFolderMake({ name: String(name).trim(), parentId });
		void this.bookmarkChange(bookmarkAdd(folder));
		return folder.id;
	}

	bookmarkRename(id, name) { if (String(name).trim()) void this.bookmarkChange(bookmarkRename(id, String(name).trim())); }
	bookmarkRemove(id) { void this.bookmarkChange(bookmarkRemove(id)); }
	bookmarkMove(id, where) { void this.bookmarkChange(bookmarkMove(id, where)); }

	bookmarkOpen(item, option) {
		if (item.kind === BOOKMARK_FOLDER) return;
		if (!this.driveGet(item.driveId)) { this.noticeSet('error', `The access point of the bookmark ${item.name} is no longer there.`); return; }
		this.go(placeOf(item.driveId, item.path), option);
	}

	bookmarkFoldedSet(foldedIdList) {
		this.bookmarkFoldedIdList = foldedIdList;
		this.host.keep.set(KEEP_SIDE, { foldedIdList });
	}

	// ========================================================================================= links

	// the links of one folder (driveId given), or every link of the space
	async linkPanelOpen({ driveId = '', path = '' } = {}) {
		if (this.isLink) return;
		const isAll = !driveId;
		const name = isAll ? '' : pathName(path) || this.driveGet(driveId)?.name || '';
		this.linkPanel = { isAll, driveId, path: pathNormalize(path), name, status: 'loading', linkList: [], describe: null, refusal: refusalNone };
		await this.linkPanelLoad();
	}

	async linkPanelLoad() {
		const panel = this.linkPanel;
		if (!panel) return;
		const [result, instance] = await Promise.all([this.api.linkList(panel.isAll ? {} : { driveId: panel.driveId, path: panel.path }), this.serviceId ? null : this.api.instanceGet?.()]);
		runInAction(() => {
			if (instance?.code === 0) this.serviceId = String(instance.data?.serviceId ?? '');
			if (this.linkPanel?.driveId !== panel.driveId || this.linkPanel?.path !== panel.path) return;
			if (result.code !== 0) { this.linkPanel = { ...this.linkPanel, status: 'error', refusal: this.refusalOf(result, 'The links were not read.') }; return; }
			this.linkPanel = { ...this.linkPanel, status: 'ready', linkList: result.data?.linkList ?? [], describe: result.data?.describe ?? null, refusal: refusalNone };
		});
	}

	linkPanelClose() { this.linkPanel = null; }

	// a link as it is now: one whose time has passed IS expired, whatever was written
	linkStateOf(link) {
		if (link.state === 'revoked') return 'revoked';
		if (link.timeExpireMs && link.timeExpireMs <= this.now()) return 'expired';
		return 'active';
	}

	// the key of a link ({serviceId}.{token}): what its address carries. the service says it; one that
	// does not is given the id of the space, read when the links were
	linkKeyOf(link) { return link.key || (this.serviceId && link.token ? `${this.serviceId}.${link.token}` : ''); }
	linkUrlOf(link) { return this.host.linkUrlBuild?.(this.linkKeyOf(link)) ?? ''; }

	linkPut(link) {
		if (!this.linkPanel || !link) return;
		const has = this.linkPanel.linkList.some((one) => one.linkId === link.linkId);
		this.linkPanel = { ...this.linkPanel, linkList: has ? this.linkPanel.linkList.map((one) => (one.linkId === link.linkId ? link : one)) : [link, ...this.linkPanel.linkList] };
	}

	async linkCreate({ isDeep, expire, note }) {
		const panel = this.linkPanel;
		if (!panel || panel.isAll) return { code: -1, message: 'no folder', data: null };
		const result = await this.change('link', () => this.api.linkCreate(panel.driveId, panel.path, { permissionList: isDeep ? ['read', 'deep'] : ['read'], expire, note }), { failText: 'The link was not made.' });
		if (result.code === 0) runInAction(() => { this.linkPut(result.data?.link ?? result.data); this.noticeSet('success', 'The link was made.'); });
		return result;
	}

	async linkSet(link, { isDeep, expire, note }) {
		const result = await this.change('link', () => this.api.linkSet(link.target.driveId, link.linkId, { permissionList: isDeep === undefined ? undefined : isDeep ? ['read', 'deep'] : ['read'], expire, note }), { failText: 'The link was not changed.' });
		if (result.code === 0) runInAction(() => { this.linkPut(result.data?.link ?? result.data); this.noticeSet('success', 'The link was changed.'); });
		return result;
	}

	async linkRevoke(link) {
		const result = await this.change('link', () => this.api.linkRevoke(link.target.driveId, link.linkId), { failText: 'The link was not revoked.' });
		if (result.code === 0) runInAction(() => { this.linkPut(result.data?.link ?? { ...link, state: 'revoked' }); this.dialogClose(); this.noticeSet('success', 'The link was revoked: it opens nothing any more.'); });
		return result;
	}

	async linkRemove(link) {
		const result = await this.change('link', () => this.api.linkRemove(link.target.driveId, link.linkId), { failText: 'The link was not removed.' });
		if (result.code === 0) runInAction(() => {
			if (this.linkPanel) this.linkPanel = { ...this.linkPanel, linkList: this.linkPanel.linkList.filter((one) => one.linkId !== link.linkId) };
			this.dialogClose();
			this.noticeSet('success', 'The link was removed.');
		});
		return result;
	}

	// ============================================================================ recent, said, dialogs

	recentPlaceAdd(place) {
		if (this.isLink || placeIsHome(place)) return;
		const one = { driveId: place.driveId, path: pathNormalize(place.path), timeMs: this.now() };
		this.recent = { ...this.recent, placeList: [one, ...this.recent.placeList.filter((other) => !placeIsSame(other, one))].slice(0, RECENT_MAX) };
		this.host.keep.set(KEEP_RECENT, this.recent);
	}

	recentFileAdd(driveId, path, entry) {
		if (this.isLink) return;
		const one = { driveId, path: pathNormalize(path), name: entry.name, size: entry.size ?? 0, mtimeMs: entry.mtimeMs ?? 0, timeMs: this.now() };
		this.recent = { ...this.recent, fileList: [one, ...this.recent.fileList.filter((other) => !(other.driveId === driveId && other.path === one.path))].slice(0, RECENT_MAX) };
		this.host.keep.set(KEEP_RECENT, this.recent);
	}

	recentClear() {
		this.recent = { placeList: [], fileList: [] };
		this.host.keep.set(KEEP_RECENT, this.recent);
	}

	noticeSet(tone, text) { this.notice = text ? { tone, text, timeMs: this.now() } : null; }
	noticeClear() { this.notice = null; }

	dialogOpen(dialog) { this.dialog = dialog; }
	dialogSet(change) { if (this.dialog) this.dialog = { ...this.dialog, ...change }; }
	dialogClose() {
		const was = this.dialog;
		this.dialog = null;
		if (was?.kind === 'driveAdd') this.driveAdd.close();
	}

	sideSet(isOpen) { this.isSideOpen = Boolean(isOpen); }

	// the entries a list offers sorted here (a source that sorts nothing by itself)
	entryListSortedOf(entryList, view) { return entryListSort(entryList, view); }
	lookIsGrid(driveId, path) { return this.viewOf(driveId, path).look === LOOK_GRID; }
}

// a pause a test waits with
export const storeSleep = sleep;
