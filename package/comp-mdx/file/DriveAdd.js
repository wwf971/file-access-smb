import { makeAutoObservable, observable, runInAction } from 'mobx';
import { ConnectionAdd } from './ConnectionAdd.js';
import { checkSaysOf, connectionDetailTextOf, legacyConnectionListOf } from './file-connection.js';
import { SOURCE_NEW, accessOfSource, driveNameOf, driveSourceListOf, shareNameOf, sourceAnswerOfAccess, sourceHasShare, sourceIdOfConnection, sourceIdOfMachine } from './file-drive.js';
import { ACCESS_LOCAL } from './file-format.js';

// The questionnaire that makes a file access point (in the code: a drive), or says where one lies from now
// on: what it lies on (a connection of the account, a NEW connection made right there, a folder of the
// machine of an agent), the folder walked to, its name and whether it is changed. ONE of them serves the
// portal Files (Home: Add a file access point…) and the portal Manage: each store holds one, and
// FileDrive.jsx draws it (DriveAddDialog).
//
//   new DriveAdd({ api, agentListGet, driveGet, connectionListGet?, isConnectionServedGet?, connectionHook?, write?, onDone?, onClose?, refusalTextOf? })
//     api             fileApiBuild(…) of file-api.js: connectionCheck, connectionLook, lookList, driveCreate, driveSet,
//                     and what a new connection asks (ConnectionAdd.js)
//     agentListGet    () -> the agents of the space, as its holder read them
//     driveGet        (driveId) -> a drive of the space
//     connectionListGet      () -> the connections of the account, as its holder keeps them. Absent (and where the
//                     space is of the version before): the network places the agents say, standing for them
//     isConnectionServedGet  () -> whether the space keeps connections (false: none is made here, and a place of
//                     the version before is named by its name and looked into through its agent)
//     connectionHook  { onMade, onChanged, onRemoved, onChecked, onKept }: what the holder is told of a connection
//                     made here (ConnectionAdd.js), so its list follows
//     write           (run, { textDone }) -> the answer: how the holder asks a change (busy, what was
//                     said). Absent: run() alone
//     onDone          (answer) told when the drive was made or its place written, the questionnaire closed
//     onClose         () told when the questionnaire closed (done, or given up)
//
//   value: null (closed) | { driveId ('' a new drive; else the drive whose place is changed), sourceId ('' none
//     chosen | SOURCE_NEW | conn:{connectionId} | local:{agentId}), partList (the folder chosen: the names walked
//     from the root of the source; of an smb source the first is the share), browse { state: idle | loading |
//     ready | error, entryList, message, key (what it looked into) }, name, isNameTyped, isEditable,
//     isLookAuto (the folder is looked into without being asked: a drive whose place is changed),
//     stepStart (the step the questionnaire opens at: 'folder' where what it lies on was said by whoever opened it) }
//   connectionAdd: the questionnaire of a new connection (ConnectionAdd.js), open while the source is a new one
//
//   open({ driveId?, agentId?, connectionId?, isLocal? })   set(patch)   browse(partList)   finish() -> the answer   close()
//   finish answers { code, message, data } of driveCreate / driveSet, with data.isNew and data.said (what
//   was done, in a sentence). It is pending until the service answered (isBusy); refused, the questionnaire
//   stays and says why (refusal)

const BROWSE_IDLE = Object.freeze({ state: 'idle', entryList: [], message: '', key: '' });

const textOfRefusal = (result) => String(result?.message || 'The agent did not answer.');
const browseKeyOf = (sourceId, partList) => `${sourceId}\n${(partList ?? []).join('/')}`;

export class DriveAdd {
	value = null;
	isBusy = false;
	// why the last finish was refused, in a sentence ('' none): said in the dialog, which stays
	refusal = '';
	connectionAdd = null;
	// the agent a new connection starts with (the page of an agent asked)
	agentIdStart = '';

	constructor({ api, agentListGet, driveGet, connectionListGet = null, isConnectionServedGet = null, connectionHook = {}, write = null, onDone = null, onClose = null, refusalTextOf = textOfRefusal }) {
		this.api = api;
		this.agentListGet = agentListGet;
		this.driveGet = driveGet;
		this.given = { connectionListGet, isConnectionServedGet, write, onDone, onClose };
		this.refusalTextOf = refusalTextOf;
		this.browseSeq = 0;
		makeAutoObservable(this, {
			api: false, agentListGet: false, driveGet: false, given: false, refusalTextOf: false, browseSeq: false, connectionAdd: false, agentIdStart: false,
			value: observable.ref,
		}, { autoBind: true });
		this.connectionAdd = new ConnectionAdd({
			api, agentListGet, connectionListGet: () => this.connectionList, isServedGet: () => this.isConnectionServed, refusalTextOf,
			onMade: connectionHook.onMade, onChanged: connectionHook.onChanged, onRemoved: connectionHook.onRemoved, onChecked: connectionHook.onChecked, onKept: connectionHook.onKept,
		});
	}

	get isOpen() { return this.value !== null; }
	get agentList() { return this.agentListGet() ?? []; }
	agentGet(agentId) { return this.agentList.find((one) => one.agentId === agentId) ?? null; }

	// whether the space keeps connections; one of the version before keeps none: the places its agents know stand for them
	get isConnectionServed() { return this.given.isConnectionServedGet ? this.given.isConnectionServedGet() === true : false; }
	get connectionList() {
		if (this.isConnectionServed && this.given.connectionListGet) return this.given.connectionListGet() ?? [];
		return legacyConnectionListOf(this.agentList);
	}

	// what an access point may lie on: the connections there are, then the machine of every agent
	get sourceList() {
		const made = this.connectionAdd.value?.made;
		// a connection made here stands as the new one until the questionnaire is done: not listed twice
		return driveSourceListOf({ agentList: this.agentList, connectionList: this.connectionList.filter((one) => one.connectionId !== made?.connectionId) });
	}

	// why no connection is made here now ('' when one can)
	get newWhy() {
		if (!this.isConnectionServed) return 'The service of this account is of the version before: it keeps no connections yet, so none is made here. The ones its agents know are listed.';
		if (this.agentList.length === 0) return 'A connection is reached by a local agent, and your account has none yet.';
		if (!this.agentList.some((agent) => agent.isOnline)) return 'No agent at home answers now: a connection is made while its agent answers, so it is tried at once.';
		return '';
	}

	// the source the folder is walked in: the one chosen, or the new connection once its agent reached it
	get source() {
		const add = this.value;
		if (!add) return null;
		if (add.sourceId !== SOURCE_NEW) return this.sourceList.find((one) => one.id === add.sourceId) ?? null;
		const made = this.connectionAdd.value?.made;
		if (!made || !this.connectionAdd.isReached) return null;
		return driveSourceListOf({ agentList: this.agentList, connectionList: [made] })[0] ?? null;
	}

	// agentId: the agent a new connection starts with (the page of an agent). connectionId, isLocal with
	// agentId: the source it starts at (the page of a connection, of the folders of a machine)
	open({ driveId = '', agentId = '', connectionId = '', isLocal = false } = {}) {
		const drive = driveId ? this.driveGet(driveId) : null;
		const answer = drive ? sourceAnswerOfAccess(drive.access, drive.agentId, this.connectionList)
			: { sourceId: connectionId ? sourceIdOfConnection(connectionId) : isLocal && agentId ? sourceIdOfMachine(agentId) : '', partList: [] };
		this.agentIdStart = agentId || drive?.agentId || '';
		this.value = {
			driveId: drive?.driveId ?? '', ...answer, browse: BROWSE_IDLE,
			name: drive?.name ?? '', isNameTyped: Boolean(drive), isEditable: drive?.setting?.isEditable === true,
			// a drive whose place is changed starts at the folder it lies in: looked into at once
			isLookAuto: Boolean(drive),
			stepStart: answer.sourceId ? 'folder' : '',
		};
		this.refusal = '';
		this.browseSeq += 1;
	}

	set(patch) {
		const before = this.value;
		if (!before) return;
		const next = { ...before, ...patch };
		// another source: the folder is chosen again
		if (patch.sourceId !== undefined && patch.sourceId !== before.sourceId) {
			next.partList = [];
			next.browse = BROWSE_IDLE;
			next.isLookAuto = false;
			this.browseSeq += 1;
			if (patch.sourceId === SOURCE_NEW) this.connectionAdd.open({ agentId: this.agentIdStart });
			else if (before.sourceId === SOURCE_NEW) this.connectionAdd.close();
		}
		this.value = next;
		this.refusal = '';
	}

	// whether what the folder step shows is what was looked into last
	get isLooked() {
		const add = this.value;
		return Boolean(add) && add.browse.state === 'ready' && add.browse.key === browseKeyOf(this.source?.id ?? '', add.partList);
	}

	// a folder of the source looked into: its folders. At the root of an smb connection: the shares the
	// account sees (its agent connects now); of a place of the version before a share is typed (none is listed)
	async browse(partList) {
		const add = this.value;
		const source = this.source;
		if (!add || !source) return;
		const seq = ++this.browseSeq;
		const list = (partList ?? []).filter(Boolean);
		const key = browseKeyOf(source.id, list);
		this.value = { ...add, partList: list, browse: { ...add.browse, state: 'loading', message: '', key } };
		const isShareRoot = sourceHasShare(source) && list.length === 0;
		let result;
		let entryList = [];
		let message = '';
		if (isShareRoot && source.location) {
			result = { code: 0, message: '', data: null };
		} else if (isShareRoot) {
			result = await this.api.connectionCheck(source.connectionId);
			const says = checkSaysOf(result, { refusalText: this.refusalTextOf(result) });
			// (a host that does not list what it shares says so: the name of a share is then typed)
			if (says.isReached) { entryList = says.shareList.map((name) => ({ name, isDir: true })); message = says.shareList.length === 0 ? String(result.data?.message ?? '') : ''; }
			else result = { code: -4, message: says.text, data: { isSaid: true } };
		} else if (source.kind === ACCESS_LOCAL) {
			result = await this.api.lookList(source.agentId, { kind: ACCESS_LOCAL, path: '/' }, list.join('/'));
		} else if (source.location) {
			result = await this.api.lookList(source.agentId, { kind: source.kind, location: source.location, share: shareNameOf(list[0]), path: '' }, list.slice(1).join('/'));
		} else {
			result = await this.api.connectionLook(source.connectionId, sourceHasShare(source) ? { share: shareNameOf(list[0]), path: list.slice(1).join('/') } : { path: list.join('/') });
		}
		if (result.code === 0 && !isShareRoot) {
			entryList = (result.data?.entryList ?? []).filter((one) => one.isDir);
			message = result.data?.isMore ? 'Only the first folders are listed.' : '';
		}
		runInAction(() => {
			if (seq !== this.browseSeq || !this.value) return;
			const access = accessOfSource(source, list);
			this.value = {
				...this.value,
				name: this.value.isNameTyped ? this.value.name : driveNameOf(access, source.connectionId ? source.label : ''),
				browse: result.code === 0
					? { state: 'ready', key, entryList, message }
					// what is wrong with the connection, where its agent says which
					: { state: 'error', key, entryList: [], message: result.data?.isSaid ? result.message : connectionDetailTextOf(result.data?.detail) || this.refusalTextOf(result) },
			};
		});
	}

	// what the folder chosen still lacks ('' when it may be an access point)
	get folderWhy() {
		const add = this.value;
		const source = this.source;
		if (!add || !source) return 'Choose what it lies on first.';
		if (add.browse.state === 'error') return 'The folder was not read: see why above, then look again.';
		if (sourceHasShare(source) && add.partList.length === 0) return source.location ? 'Type the name of the share (Data, media), then look into it.' : 'Choose a shared folder: an access point lies in one.';
		if (source.kind === ACCESS_LOCAL && add.partList.length === 0) return 'Walk into a folder: the whole machine is no access point.';
		if (!this.isLooked) return 'Wait until the folder is read.';
		return '';
	}

	get access() {
		const add = this.value;
		const source = this.source;
		return add && source ? accessOfSource(source, add.partList) : null;
	}

	// the drive made (or, of a drive there is, where it lies written): pending until the service answered
	async finish() {
		const add = this.value;
		const access = this.access;
		const source = this.source;
		if (!add || !access || !source || this.folderWhy) return { code: -1, message: 'Not every question is answered.', data: null };
		if (this.isBusy) return { code: -1, message: 'It is being done.', data: null };
		const isNew = !add.driveId;
		const told = (done, text) => `${text}${done.data?.isAgentTold === false ? ` Its agent was away: it takes ${isNew ? 'it' : 'this'} up when it connects.` : ''}`;
		const run = isNew
			? () => this.api.driveCreate({ name: add.name.trim(), agentId: source.agentId, access, setting: { isEditable: add.isEditable } })
			: () => this.api.driveSet(add.driveId, { agentId: source.agentId, access });
		const textDone = (done) => told(done, isNew ? `The file access point ${add.name.trim()} was made.` : 'The file access point lies where you said from now on.');
		this.isBusy = true;
		this.refusal = '';
		let result;
		try {
			result = await (this.given.write ? this.given.write(run, { textDone }) : run());
		} catch (error) {
			result = { code: -9, message: String(error?.message ?? error), data: null };
		}
		runInAction(() => {
			this.isBusy = false;
			if (result.code !== 0) this.refusal = this.refusalTextOf(result);
		});
		if (result.code !== 0) return result;
		const answer = { ...result, data: { ...(result.data ?? {}), isNew, said: textDone(result) } };
		// a connection made on the way holds an access point now: it stays
		this.connectionAdd.close({ isKept: true });
		this.close();
		this.given.onDone?.(answer);
		return answer;
	}

	close() {
		if (!this.value) return;
		this.value = null;
		this.browseSeq += 1;
		// a new connection begun and given up: one never reached is taken back, one reached is kept and said
		this.connectionAdd.close();
		this.given.onClose?.();
	}
}
