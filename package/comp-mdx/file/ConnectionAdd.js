import { makeAutoObservable, observable, runInAction } from 'mobx';
import {
	CONNECTION_KIND_LIST, agentIsOutdated, capabilityOfKind, checkSaysOf, connectionDraftKindSet, connectionDraftOf, connectionFieldsOf, connectionKindOf, connectionNameDefaultOf, connectionParamsOf, connectionPatchOf,
	connectionWhyOf, folderNormalize,
} from './file-connection.js';
import { ACCESS_SMB } from './file-format.js';

// The questionnaire that makes a connection: what kind it is, which agent reaches it, its address and its
// account, and CONNECT NOW, which makes it and has its agent connect at once, so what is wrong (the
// account refused, nothing at the address) is said before anything is built on it. ONE of them serves the
// view of the connections (New connection…) and, as the first steps of the questionnaire of a file access
// point, Home and Manage (DriveAdd.js holds one). FileConnection.jsx draws its steps.
//
//   new ConnectionAdd({ api, agentListGet, connectionListGet, isServedGet?, refusalTextOf?, onMade?, onChanged?, onRemoved?, onChecked?, onDone?, onKept?, onClose? })
//     api               fileApiBuild(…): connectionCreate, connectionSet, connectionCheck, connectionRemove
//     agentListGet      () -> the agents of the space, each with what it says of itself (state.capability)
//     connectionListGet () -> the connections there are (a new one is named apart from them)
//     onMade, onChanged (connection) the connection as the service answered it: made, changed by a second try
//     onRemoved         (connectionId) one made here and given up before it was ever reached is removed again
//     onChecked         (connectionId, says) what its agent said when it connected (checkSaysOf)
//     onDone            (connection) the questionnaire finished alone (finish): the connection is made
//     onKept            (connection) closed before it was finished, the connection made and reached: it is kept
//
//   value: null (closed) | { agentId, kind ('' until one is chosen), draft (connectionDraftOf: every field but
//     the password), folder (the virtual folder it is made in), isMore (the fields few need are shown),
//     made (the connection as the service answered it, null until Connect now), check { state: idle | loading |
//     ready, isReached, text, detail, shareList, key (the fields it was asked with) } }
//
//   open({ agentId?, folder?, kind? })   set(patch)   draftSet(patch)   connect({ password })   finish()   close()
//   sameConnection   a connection there is already to the same address as the same account (said before a second is made)
//
// THE PASSWORD IS NEVER KEPT HERE: whoever draws the field holds what is typed, hands it to connect(), and
// forgets it. It rides in the secret of the call, and the agent alone keeps it.

const CHECK_IDLE = Object.freeze({ state: 'idle', isReached: false, text: '', detail: '', shareList: [], key: '' });
const textOfRefusal = (result) => String(result?.message || 'The service did not answer.');
const byName = (one, other) => String(one.name ?? '').localeCompare(String(other.name ?? ''), undefined, { sensitivity: 'base', numeric: true });

export class ConnectionAdd {
	value = null;
	isBusy = false;

	constructor({ api, agentListGet, connectionListGet = () => [], isServedGet = () => true, refusalTextOf = textOfRefusal, onMade = null, onChanged = null, onRemoved = null, onChecked = null, onDone = null, onKept = null, onClose = null }) {
		this.api = api;
		this.agentListGet = agentListGet;
		this.connectionListGet = connectionListGet;
		this.isServedGet = isServedGet;
		this.refusalTextOf = refusalTextOf;
		this.given = { onMade, onChanged, onRemoved, onChecked, onDone, onKept, onClose };
		makeAutoObservable(this, { api: false, agentListGet: false, connectionListGet: false, isServedGet: false, refusalTextOf: false, given: false, value: observable.ref }, { autoBind: true });
	}

	get isOpen() { return this.value !== null; }
	get agentList() { return [...(this.agentListGet() ?? [])].sort(byName); }
	agentGet(agentId) { return this.agentList.find((one) => one.agentId === agentId) ?? null; }
	get agent() { return this.value ? this.agentGet(this.value.agentId) : null; }

	// the kinds, for the agent chosen: one its machine lacks what it needs for is greyed, saying why
	get kindOptionList() {
		const agent = this.agent;
		return CONNECTION_KIND_LIST.map((kind) => {
			const about = connectionKindOf(kind);
			const capability = capabilityOfKind(agent?.state, kind);
			const why = !agent ? 'Choose the agent first.' : !agent.isOnline ? `${agent.name} is away: it cannot connect now.`
				: agentIsOutdated(agent.state) ? `${agent.name} is of a version that keeps no connections yet: update the agent on its machine first.` : capability.isSupported ? '' : capability.why;
			return { kind, label: about.title, says: about.says, isDisabled: Boolean(why), why };
		});
	}

	open({ agentId = '', folder = '', kind = '' } = {}) {
		// the agent asked for, else the one that answers and reaches most of the connections there are, else the first
		const countOf = (one) => (this.connectionListGet() ?? []).filter((connection) => connection.agentId === one.agentId).length;
		const agent = (agentId ? this.agentGet(agentId) : null) ?? [...this.agentList].filter((one) => one.isOnline).sort((one, other) => countOf(other) - countOf(one))[0] ?? this.agentList[0] ?? null;
		this.value = { agentId: agent?.agentId ?? '', kind, draft: connectionDraftOf(kind || ACCESS_SMB), folder: folderNormalize(folder), isMore: false, made: null, check: CHECK_IDLE };
		this.isBusy = false;
	}

	// agentId, kind, isMore. another agent or another kind: a connection made here for the first is given up
	// (the kind and the agent of a connection are not changed), and made anew by the next Connect now
	set(patch) {
		const before = this.value;
		if (!before) return;
		const next = { ...before, ...patch };
		const isKindNew = patch.kind !== undefined && patch.kind !== before.kind;
		const isAgentNew = patch.agentId !== undefined && patch.agentId !== before.agentId;
		if (isKindNew) next.draft = connectionDraftKindSet(before.draft, patch.kind);
		if ((isKindNew || isAgentNew) && before.made) {
			this.madeDrop(before.made);
			next.made = null;
			next.check = CHECK_IDLE;
		}
		// a kind the machine of the new agent lacks is chosen again
		if (isAgentNew && next.kind && !capabilityOfKind(this.agentGet(patch.agentId)?.state, next.kind).isSupported) next.kind = '';
		this.value = next;
	}

	draftSet(patch) {
		if (!this.value) return;
		this.value = { ...this.value, draft: { ...this.value.draft, ...patch } };
	}

	// the name it gets where none is typed: where it leads, apart from every name there is in its folder
	get nameDefault() {
		const add = this.value;
		if (!add) return '';
		const word = connectionNameDefaultOf(add.draft) || connectionKindOf(add.kind)?.label || 'Connection';
		const taken = new Set((this.connectionListGet() ?? []).filter((one) => folderNormalize(one.folder) === add.folder && one.connectionId !== add.made?.connectionId).map((one) => String(one.name).toLowerCase()));
		if (!taken.has(word.toLowerCase())) return word;
		for (let count = 2; ; count += 1) if (!taken.has(`${word} ${count}`.toLowerCase())) return `${word} ${count}`;
	}

	// what the fields still lack, in a sentence ('' when it may connect)
	get why() {
		const add = this.value;
		if (!add) return '';
		if (!this.isServedGet()) return 'The service of this account is of the version before: it keeps no connections yet.';
		if (!add.agentId) return 'Choose the agent that reaches it.';
		if (!add.kind) return 'Choose what kind of connection it is.';
		return connectionWhyOf(add.draft, { isNameNeeded: false });
	}

	// a connection there is already that leads to the same address as the same account, by the same agent: said
	// before a second one is made (an access point of another folder lies on the first)
	get sameConnection() {
		const add = this.value;
		if (!add || !add.kind || add.made || this.why) return null;
		const fields = JSON.stringify(connectionFieldsOf(add.draft));
		return (this.connectionListGet() ?? []).find((one) => !one.isLegacy && one.agentId === add.agentId && one.kind === add.kind && JSON.stringify(connectionFieldsOf(connectionDraftOf(one.kind, one))) === fields) ?? null;
	}

	// the fields as they would be asked now: what a check is of
	get fieldKey() {
		const add = this.value;
		return add ? JSON.stringify([add.agentId, add.kind, connectionFieldsOf(add.draft), add.draft.name.trim(), add.draft.isDirectOffered]) : '';
	}

	// what was typed since its agent last connected: it is asked again before anything goes on
	get isChanged() { return Boolean(this.value?.made) && this.value.check.key !== this.fieldKey; }
	// made, and reached by its agent with the fields as they stand
	get isReached() { return Boolean(this.value?.made) && this.value.check.state === 'ready' && this.value.check.isReached && !this.isChanged; }

	// the connection made (or, made already, changed to what is typed now), then its agent connects.
	// password: what was typed ('' none typed now: the one the agent keeps stays)
	async connect({ password = '' } = {}) {
		const add = this.value;
		if (!add || this.isBusy) return { code: -1, message: 'It is being done.', data: null };
		if (this.why) return { code: -1, message: this.why, data: null };
		const key = this.fieldKey;
		const said = (check) => runInAction(() => { this.isBusy = false; if (this.value) this.value = { ...this.value, check: { ...CHECK_IDLE, state: 'ready', key, ...check } }; });
		this.isBusy = true;
		this.value = { ...add, check: { ...add.check, state: 'loading' } };
		let connection = add.made;
		let written;
		try {
			if (!connection) {
				written = await this.api.connectionCreate({ ...connectionParamsOf(add.draft, { agentId: add.agentId, folder: add.folder, nameDefault: this.nameDefault }), password: password || undefined });
			} else {
				const patch = connectionPatchOf({ ...add.draft, name: add.draft.name.trim() || connection.name }, connection);
				written = Object.keys(patch).length > 0 || password ? await this.api.connectionSet(connection.connectionId, { ...patch, password: password || undefined }) : null;
			}
		} catch (error) {
			written = { code: -9, message: String(error?.message ?? error), data: null };
		}
		if (written && written.code !== 0) {
			said({ isReached: false, text: this.refusalTextOf(written) });
			return written;
		}
		if (written?.data?.connection) {
			const isNew = !connection;
			connection = written.data.connection;
			runInAction(() => { if (this.value) this.value = { ...this.value, made: connection }; });
			(isNew ? this.given.onMade : this.given.onChanged)?.(connection);
		}
		// an agent that was away took nothing: neither the connection nor its password
		if (written?.data?.isAgentTold === false) {
			said({ isReached: false, text: `Its agent was away, so it was not tried, and its password was not taken: set it when the agent is back.` });
			return { code: -4, message: 'the agent was away', data: { reason: 'agentAway' } };
		}
		let checked;
		try {
			checked = await this.api.connectionCheck(connection.connectionId);
		} catch (error) {
			checked = { code: -9, message: String(error?.message ?? error), data: null };
		}
		const says = checkSaysOf(checked, { refusalText: this.refusalTextOf(checked) });
		said(says);
		this.given.onChecked?.(connection.connectionId, says);
		return checked;
	}

	// a connection made here and never reached is taken back: nothing half made is left behind
	madeDrop(connection) {
		void Promise.resolve(this.api.connectionRemove(connection.connectionId)).then((result) => { if (result?.code === 0 || result?.data?.reason === 'connectionMissing') this.given.onRemoved?.(connection.connectionId); }, () => {});
	}

	// the questionnaire finished alone: the connection is made (reached or not: one that is not says so in
	// the list). -> the connection
	finish() {
		const made = this.value?.made ?? null;
		if (!made) return null;
		this.close({ isKept: true });
		this.given.onDone?.(made);
		return made;
	}

	// isKept: what was made stays whatever its agent said (finished; an access point was made on it). Given
	// up: one that was never reached is taken back, one that was reached is kept, and said
	close({ isKept = false } = {}) {
		const add = this.value;
		if (!add) return;
		this.value = null;
		this.isBusy = false;
		if (add.made && !isKept) {
			if (add.check.state === 'ready' && add.check.isReached) this.given.onKept?.(add.made);
			else this.madeDrop(add.made);
		}
		this.given.onClose?.();
	}
}
