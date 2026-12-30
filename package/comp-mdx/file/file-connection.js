// What a connection works out that is no state (@file-access-smb/doc/file-remote-data.md): how an agent
// reaches a storage (its kinds, the fields of each, a connection as it is typed), how one is said (its
// address, its state in a word, what a check answered, in a sentence), and the tree the account keeps its
// connections in (virtual folders, nothing of a disk). Pure: tested by file-connection.test.js.
//
// A CONNECTION is an address and an account an agent reaches a storage by; a FILE ACCESS POINT (in the
// code and the contract: a drive) is a folder reached through one, opened as a tile on Home. One
// connection has any number of access points. A folder of the agent's own machine needs no connection
// (access { kind: local }): the tree shows those of one agent as one item, "Folders of {agent}'s machine".

import { ACCESS_FTP, ACCESS_LOCAL, ACCESS_NFS, ACCESS_SMB, ACCESS_WEBDAV, pathNormalize } from './file-format.js';

export const PORT_SMB = 445;
export const PORT_FTP = 21;
export const NAME_LENGTH_MAX = 64;
export const FOLDER_DEPTH_MAX = 5;

const textOf = (value) => String(value ?? '').trim();
const byName = (one, other) => String(one.name ?? '').localeCompare(String(other.name ?? ''), undefined, { sensitivity: 'base', numeric: true });

// -------------------------------------------------------------------- the kinds
//
//   fieldList   the fields a connection of that kind has, in the contract's names
//   hasSecret   an account with a password (kept at the agent alone)
//   hasShare    one step lies between the connection and a folder: a share (smb)

export const CONNECTION_KIND_LIST = Object.freeze([ACCESS_SMB, ACCESS_FTP, ACCESS_WEBDAV, ACCESS_NFS]);

const KIND_BY_ID = Object.freeze({
	[ACCESS_SMB]: {
		kind: ACCESS_SMB, label: 'SMB', title: 'A network disk (SMB)', hasSecret: true, hasShare: true, fieldList: ['host', 'port', 'user', 'domain'],
		says: 'A NAS or a computer that shares folders, as Windows and macOS reach them. One account, then each shared folder of it may be an access point.',
	},
	[ACCESS_FTP]: {
		kind: ACCESS_FTP, label: 'FTP', title: 'An FTP server', hasSecret: true, hasShare: false, fieldList: ['host', 'port', 'user', 'security'],
		says: 'A machine that speaks FTP, plain or encrypted (TLS). An access point is a folder of what the account sees.',
	},
	[ACCESS_WEBDAV]: {
		kind: ACCESS_WEBDAV, label: 'WebDAV', title: 'A WebDAV folder', hasSecret: true, hasShare: false, fieldList: ['url', 'user'],
		says: 'A folder at a web address (a NAS, Nextcloud, a web server). An access point is that folder, or one below it.',
	},
	[ACCESS_NFS]: {
		kind: ACCESS_NFS, label: 'NFS', title: 'An NFS export', hasSecret: false, hasShare: false, fieldList: ['host', 'export', 'version'],
		says: 'A folder a server gives out by NFS, as Linux machines do. It has no account: the server decides by the machine that asks.',
	},
});

export const connectionKindOf = (kind) => KIND_BY_ID[kind] ?? null;
export const connectionKindLabelOf = (kind) => (kind === ACCESS_LOCAL ? 'This machine' : KIND_BY_ID[kind]?.label ?? String(kind ?? ''));

// whether the machine of an agent has what a kind needs: { isSupported, why }. state: what the agent says of
// itself (capability.{smb,ftp,webdav,nfs}); an agent that says nothing of a kind is one of the version before
export function capabilityOfKind(state, kind) {
	const said = state?.capability?.[kind];
	if (said && typeof said === 'object') return { isSupported: said.isSupported === true, why: said.isSupported === true ? '' : textOf(said.why) || `The machine of this agent lacks what ${connectionKindLabelOf(kind)} needs.` };
	if (!state) return { isSupported: false, why: 'This agent has not said yet what its machine can do.' };
	return { isSupported: false, why: `This agent is of a version before ${connectionKindLabelOf(kind)} connections: update it on its machine.` };
}

// -------------------------------------------------- a connection as it is typed
//
// a draft holds every field there is, so a kind chosen again finds what was typed; only the fields of its
// kind are handed on (connectionFieldsOf). THE PASSWORD IS NO FIELD OF A DRAFT: it is typed where it is
// asked, handed to the call, and kept nowhere on the page

export function connectionDraftOf(kind, connection = null) {
	const from = connection ?? {};
	return {
		kind: kind ?? from.kind ?? ACCESS_SMB,
		name: String(from.name ?? ''),
		host: String(from.host ?? ''),
		port: Number(from.port) || (kind === ACCESS_FTP ? PORT_FTP : PORT_SMB),
		user: String(from.user ?? ''),
		domain: String(from.domain ?? ''),
		security: from.security === 'tls' ? 'tls' : 'none',
		url: String(from.url ?? ''),
		export: String(from.export ?? ''),
		version: Number(from.version) === 4 ? 4 : 3,
		// direct mode is offered unless its owner turns it off (@file-access-smb/doc/file-remote-direct.md)
		isDirectOffered: connection ? from.isDirectOffered !== false : true,
	};
}

// another kind chosen: the port follows the kind unless one was typed
export function connectionDraftKindSet(draft, kind) {
	const portBefore = draft.kind === ACCESS_FTP ? PORT_FTP : PORT_SMB;
	const portNext = kind === ACCESS_FTP ? PORT_FTP : PORT_SMB;
	return { ...draft, kind, port: Number(draft.port) === portBefore ? portNext : draft.port };
}

// the fields of its kind, as the contract writes them
export function connectionFieldsOf(draft) {
	const kind = draft.kind;
	if (kind === ACCESS_SMB) return { host: textOf(draft.host), port: Number(draft.port) || PORT_SMB, user: textOf(draft.user), domain: textOf(draft.domain) };
	if (kind === ACCESS_FTP) return { host: textOf(draft.host), port: Number(draft.port) || PORT_FTP, user: textOf(draft.user), security: draft.security === 'tls' ? 'tls' : 'none' };
	if (kind === ACCESS_WEBDAV) return { url: textOf(draft.url).replace(/\/+$/, ''), user: textOf(draft.user) };
	if (kind === ACCESS_NFS) return { host: textOf(draft.host), export: exportNormalize(draft.export), version: Number(draft.version) === 4 ? 4 : 3 };
	return {};
}

// the folder a server exports, as it is written: one slash before it, none after
export const exportNormalize = (text) => { const path = pathNormalize(text); return path ? `/${path}` : ''; };

// the name a connection has until one is typed: where it leads
export function connectionNameDefaultOf(draft) {
	if (draft.kind === ACCESS_WEBDAV) {
		const found = /^https?:\/\/([^/:]+)/i.exec(textOf(draft.url));
		return found ? found[1] : '';
	}
	const host = textOf(draft.host);
	if (draft.kind === ACCESS_NFS && host && exportNormalize(draft.export)) return `${host} ${pathNormalize(draft.export).split('/').pop()}`;
	return host;
}

const portWhy = (port, usual) => (Number.isInteger(Number(port)) && Number(port) >= 1 && Number(port) <= 65535 ? '' : `The port is a number from 1 to 65535 (${usual} unless the machine says otherwise).`);

// what a name may not be, '' when it may
export function connectionNameWhy(name) {
	const text = textOf(name);
	if (!text) return 'Give it a name.';
	if (text.length > NAME_LENGTH_MAX) return `A name is at most ${NAME_LENGTH_MAX} characters.`;
	return '';
}

// a connection as it is typed: what is missing, in a sentence; '' when it may be kept.
// isNameNeeded: false where the name is given by itself when left empty (a new connection)
export function connectionWhyOf(draft, { isNameNeeded = true } = {}) {
	const kind = draft.kind;
	if (!KIND_BY_ID[kind]) return 'Choose what kind of connection it is.';
	if (kind === ACCESS_WEBDAV) {
		const url = textOf(draft.url);
		if (!url) return 'Type the web address of the folder (https://nas.example/dav/files).';
		if (!/^https?:\/\/[^/\s]+/i.test(url)) return 'The address begins with http:// or https://, then the name of the machine.';
	} else if (!textOf(draft.host)) {
		return 'Type the address of the machine (192.168.1.10, nas.local).';
	} else if (/[\s/\\]/.test(textOf(draft.host))) {
		return 'The address is the name or the number of the machine alone: no slash, no space.';
	}
	if (kind === ACCESS_SMB && portWhy(draft.port, PORT_SMB)) return portWhy(draft.port, PORT_SMB);
	if (kind === ACCESS_FTP && portWhy(draft.port, PORT_FTP)) return portWhy(draft.port, PORT_FTP);
	if (kind === ACCESS_NFS && !exportNormalize(draft.export)) return 'Type the folder the server gives out (/volume1/data).';
	if ((kind === ACCESS_SMB) && !textOf(draft.user)) return 'Type the account the agent reaches it as.';
	const name = textOf(draft.name);
	if (isNameNeeded && !name) return 'Give it a name.';
	if (name.length > NAME_LENGTH_MAX) return `A name is at most ${NAME_LENGTH_MAX} characters.`;
	return '';
}

// what connectionCreate is handed (without the password, which rides in the secret of the call)
export function connectionParamsOf(draft, { agentId, folder = '', nameDefault = '' } = {}) {
	return {
		agentId, name: textOf(draft.name) || nameDefault || connectionNameDefaultOf(draft) || 'Connection', folder: folderNormalize(folder), kind: draft.kind,
		...connectionFieldsOf(draft), ...(draft.kind === ACCESS_SMB ? { isDirectOffered: draft.isDirectOffered !== false } : {}),
	};
}

// what of the draft differs from the connection as the service said it: the patch connectionSet takes
export function connectionPatchOf(draft, connection) {
	const next = { name: textOf(draft.name), ...connectionFieldsOf(draft), ...(draft.kind === ACCESS_SMB ? { isDirectOffered: draft.isDirectOffered !== false } : {}) };
	const before = { name: textOf(connection?.name), ...connectionFieldsOf(connectionDraftOf(connection?.kind, connection)), ...(connection?.kind === ACCESS_SMB ? { isDirectOffered: connection.isDirectOffered !== false } : {}) };
	return Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== before[key]));
}

// ----------------------------------------------------- a connection as it is said

// where it leads, in a line a person reads
export function connectionAddressOf(connection) {
	const kind = connection?.kind;
	const host = textOf(connection?.host);
	if (kind === ACCESS_SMB) return `//${host}${Number(connection.port) && Number(connection.port) !== PORT_SMB ? `:${connection.port}` : ''}`;
	if (kind === ACCESS_FTP) return `${connection.security === 'tls' ? 'ftps' : 'ftp'}://${host}${Number(connection.port) && Number(connection.port) !== PORT_FTP ? `:${connection.port}` : ''}`;
	if (kind === ACCESS_WEBDAV) return textOf(connection.url).replace(/\/+$/, '');
	if (kind === ACCESS_NFS) return `${host}:${exportNormalize(connection.export) || '/'}`;
	return '';
}

// the account it is reached as, in a few words
export function connectionAccountOf(connection) {
	if (connection?.kind === ACCESS_NFS) return 'no account';
	const user = textOf(connection?.user);
	if (!user) return 'no account';
	return textOf(connection?.domain) ? `${connection.domain}\\${user}` : user;
}

// an agent that says of itself, and says no connections of its own, is of a version that keeps none: a
// connection asked of it is refused (-4 agentOutdated) until it is updated on its machine
export const agentIsOutdated = (state) => Boolean(state?.capability) && !Array.isArray(state.connectionList);

// whether a password is kept for it at its agent: true | false | null (not known, or it has no account). Its
// state says when one is missing; hasSecret says it too, but reads false while its agent is away (nothing is
// known then); an agent of the version before said hasPassword of a place
export function connectionHasSecret(connection) {
	if (!KIND_BY_ID[connection?.kind]?.hasSecret) return null;
	if (connection?.state?.state === 'secretNeeded') return false;
	if (connection?.hasSecret === true || connection?.hasPassword === true) return true;
	if (connection?.hasPassword === false) return false;
	if (!textOf(connection?.user)) return null;
	if (connection?.hasSecret === false && connection?.state?.state !== 'unknown') return false;
	return connection?.state?.state === 'ready' ? true : null;
}

// how a connection is, in a word: { label, tone, says, state }
export function connectionSaysOf(connection, { isAgentOnline = true } = {}) {
	const state = String(connection?.state?.state ?? 'unknown');
	const message = textOf(connection?.state?.message);
	if (state === 'secretNeeded') return { state, label: 'Password needed', tone: 'warning', says: 'Its agent keeps no password for it, so nothing of it is read: set the password (Set password…).' };
	if (state === 'notSupported') return { state, label: 'Not supported', tone: 'error', says: message || 'The machine of its agent lacks what this kind of connection needs.' };
	if (!isAgentOnline) return { state: 'away', label: 'Agent away', tone: 'warning', says: 'Its agent does not answer: the connection waits until it is back.' };
	if (state === 'ready') return { state, label: 'Ready', tone: 'success', says: 'Its agent reaches it.' };
	if (state === 'unreached') return { state, label: 'Not reached', tone: 'error', says: message || 'Its agent answers, but nothing answers at the address of the connection.' };
	return { state: 'unknown', label: 'Not tried yet', tone: 'default', says: message || 'Its agent has not said yet whether it reaches it: Check now asks it.' };
}

// (the details of the contract: @file-access-smb/doc/file-remote-data.md#a-connection. `failed` is anything
// else: what the server said stands for it)
const DETAIL_TEXT = {
	secretNeeded: 'The agent keeps no password for it. Type the password.',
	accountRefused: 'The account or the password was refused. Check the account, and type the password again.',
	hostUnreached: 'Nothing answers at that address. Check the address, and that the machine is on and on the network of the agent.',
	notSupported: 'The machine of the agent lacks what this kind of connection needs.',
	rootMissing: 'The machine answers, but the folder named is not there: the shared folder, the folder it gives out, or the folder of the address.',
	securityRefused: 'The machine answers, but does not take the encryption asked for.',
};

// what went wrong, as its detail says it: a sentence, '' for a detail this page does not know
export const connectionDetailTextOf = (detail) => DETAIL_TEXT[detail] ?? '';

// what connectionCheck answered, as a person reads it: { isReached, detail, text, shareList }.
// result: { code, message, data: { isReached, message, detail, shareList? } }, or a refusal (the agent away),
// whose words are the caller's (refusalText)
export function checkSaysOf(result, { refusalText = '' } = {}) {
	const data = result?.data ?? {};
	const detail = String(data.detail ?? '');
	const shareList = Array.isArray(data.shareList) ? data.shareList.map((one) => String(one?.name ?? one ?? '')).filter(Boolean) : [];
	if (result?.code === 0 && data.isReached === true) {
		// a host that does not list what it shares says so (message): the name of a share is then typed
		const said = textOf(data.message);
		return { isReached: true, detail: '', shareList, text: shareList.length ? `Reached. It shares ${shareList.length === 1 ? 'one folder' : `${shareList.length} folders`}: ${shareList.join(', ')}.` : `Reached.${said ? ` ${said.slice(0, 200)}` : ''}` };
	}
	const said = textOf(data.message ?? result?.message);
	const known = connectionDetailTextOf(detail);
	const text = known ? `${known}${said && (detail === 'hostUnreached' || detail === 'rootMissing') ? ` (${said.slice(0, 160)})` : ''}` : (result?.code === 0 ? said : refusalText || said) || 'It was not reached.';
	return { isReached: false, detail, shareList: [], text };
}

// ------------------------------------- the connections there are, and what lies on each

// a space of the version before keeps no connection: the network places its agents know stand for them
// (smb, named by their names; nothing of them is changed here). agentList: as the space lists them
export function legacyConnectionListOf(agentList) {
	const list = [];
	for (const agent of agentList ?? []) {
		for (const location of Array.isArray(agent?.state?.locationList) ? agent.state.locationList : []) {
			if (!location?.name) continue;
			list.push({
				connectionId: `place:${agent.agentId}:${location.name}`, isLegacy: true, location: String(location.name), agentId: agent.agentId, name: String(location.name), folder: '', kind: ACCESS_SMB,
				host: String(location.host ?? ''), port: Number(location.port) || PORT_SMB, user: String(location.user ?? ''), domain: String(location.domain ?? ''),
				isDirectOffered: location.isDirectOffered !== false, ...(typeof location.hasPassword === 'boolean' ? { hasPassword: location.hasPassword } : {}), timeCreatedMs: 0,
				state: { state: 'unknown', message: '', timeMs: 0 },
			});
		}
	}
	return list;
}

// the connection an access names: by its id, or (a drive of the version before) by the name of its place
export function connectionOfAccess(access, agentId, connectionList) {
	if (!access || access.kind === ACCESS_LOCAL) return null;
	const list = connectionList ?? [];
	if (access.connectionId) return list.find((one) => one.connectionId === access.connectionId) ?? null;
	if (access.location) return list.find((one) => one.name === access.location && (!agentId || !one.agentId || one.agentId === agentId)) ?? null;
	return null;
}

// the file access points reached through a connection
export const driveListOfConnection = (connection, driveList) => (driveList ?? []).filter((drive) => !drive.isDevice && !drive.isLink && connectionOfAccess(drive.access, drive.agentId, [connection]) !== null).sort(byName);
// the file access points that are folders of the machine of an agent
export const driveListOfMachine = (agentId, driveList) => (driveList ?? []).filter((drive) => drive.agentId === agentId && drive.access?.kind === ACCESS_LOCAL).sort(byName);

// the folder of an access point within its connection, as a person reads it
export function accessWhereOf(access) {
	const path = pathNormalize(access?.path);
	if (access?.kind === ACCESS_SMB) return `${access.share ?? ''}${path ? `/${path}` : ''}`;
	if (access?.kind === ACCESS_LOCAL) return access.path || '/';
	return path ? `/${path}` : 'its root';
}

// ------------------------------------------------------------ the virtual folders
//
// a folder is a path of names ('' the top, 'home/disks'): nothing of a disk. One exists while a connection
// lies in it, or while it is kept in the list of folders made by hand (so an empty one exists)

export const folderNormalize = (path) => String(path ?? '').split('/').map((part) => part.trim()).filter(Boolean).join('/');
export const folderPartList = (path) => folderNormalize(path).split('/').filter(Boolean);
export const folderParentOf = (path) => folderPartList(path).slice(0, -1).join('/');
export const folderNameOf = (path) => folderPartList(path).pop() ?? '';
export const folderJoin = (parent, name) => folderNormalize(`${parent ?? ''}/${name ?? ''}`);
const folderIsWithin = (inner, path) => inner === path || inner.startsWith(`${path}/`);

// what the name of a folder may not be, '' when it may
export function folderNameWhy(name) {
	const text = textOf(name);
	if (!text) return 'Give the folder a name.';
	if (text.length > NAME_LENGTH_MAX) return `A name is at most ${NAME_LENGTH_MAX} characters.`;
	if (text.includes('/')) return 'A name holds no slash.';
	return '';
}

// every folder there is: those made by hand, those a connection lies in, and the folders above each
export function folderAllListOf(folderList, connectionList) {
	const set = new Set();
	const add = (path) => {
		const partList = folderPartList(path);
		for (let count = 1; count <= partList.length; count += 1) set.add(partList.slice(0, count).join('/'));
	};
	for (const path of folderList ?? []) add(path);
	for (const connection of connectionList ?? []) add(connection.folder);
	return [...set].sort((one, other) => one.localeCompare(other, undefined, { sensitivity: 'base', numeric: true }));
}

// the name a new folder gets in a folder: Folder, then Folder 2…
export function folderNameNextOf(parent, folderAllList, word = 'Folder') {
	const taken = new Set((folderAllList ?? []).filter((path) => folderParentOf(path) === folderNormalize(parent)).map((path) => folderNameOf(path).toLowerCase()));
	if (!taken.has(word.toLowerCase())) return word;
	for (let count = 2; ; count += 1) if (!taken.has(`${word} ${count}`.toLowerCase())) return `${word} ${count}`;
}

// a folder made by hand: -> { folderList } | { why }
export function folderAddOf({ folderList, connectionList }, path) {
	const next = folderNormalize(path);
	const why = folderNameWhy(folderNameOf(next)) || (folderPartList(next).length > FOLDER_DEPTH_MAX ? `Folders nest ${FOLDER_DEPTH_MAX} deep at most.` : '')
		|| (folderAllListOf(folderList, connectionList).some((one) => one.toLowerCase() === next.toLowerCase()) ? 'A folder of that name is there already.' : '');
	if (why) return { why };
	return { folderList: [...new Set([...(folderList ?? []).map(folderNormalize), next])].sort() };
}

// a folder under another path (renamed, or put into another folder): what is in it goes with it.
//   -> { folderList, changeList: [{ connectionId, folder }] } | { why }
export function folderMoveOf({ folderList, connectionList }, pathOld, pathNew) {
	const from = folderNormalize(pathOld);
	const to = folderNormalize(pathNew);
	if (!from || from === to) return { folderList: (folderList ?? []).map(folderNormalize), changeList: [] };
	const nameWhy = folderNameWhy(folderNameOf(to));
	if (nameWhy) return { why: nameWhy };
	if (folderIsWithin(to, from)) return { why: 'A folder is not put into itself.' };
	const all = folderAllListOf(folderList, connectionList);
	if (all.some((one) => one.toLowerCase() === to.toLowerCase() && one.toLowerCase() !== from.toLowerCase())) return { why: 'A folder of that name is there already.' };
	const moved = (path) => (folderIsWithin(path, from) ? `${to}${path.slice(from.length)}` : path);
	const deepest = Math.max(0, ...all.filter((one) => folderIsWithin(one, from)).map((one) => folderPartList(moved(one)).length));
	if (deepest > FOLDER_DEPTH_MAX) return { why: `Folders nest ${FOLDER_DEPTH_MAX} deep at most.` };
	// every folder that was there is kept by hand under its new path: one that held nothing else stays
	const kept = new Set((folderList ?? []).map(folderNormalize).map(moved));
	for (const one of all) if (folderIsWithin(one, from)) kept.add(moved(one));
	return {
		folderList: [...kept].sort(),
		changeList: (connectionList ?? []).filter((one) => folderIsWithin(folderNormalize(one.folder), from)).map((one) => ({ connectionId: one.connectionId, folder: moved(folderNormalize(one.folder)) })),
	};
}

// a folder removed: what it holds stands in the folder above it from then on (nothing is lost)
export function folderRemoveOf({ folderList, connectionList }, path) {
	const from = folderNormalize(path);
	const parent = folderParentOf(from);
	const moved = (one) => (one === from ? parent : folderIsWithin(one, from) ? folderNormalize(`${parent}/${one.slice(from.length + 1)}`) : one);
	const all = folderAllListOf(folderList, connectionList);
	const kept = new Set((folderList ?? []).map(folderNormalize).filter((one) => one !== from).map(moved));
	for (const one of all) if (one !== from && folderIsWithin(one, from)) kept.add(moved(one));
	kept.delete('');
	return {
		folderList: [...kept].sort(),
		changeList: (connectionList ?? []).filter((one) => folderIsWithin(folderNormalize(one.folder), from)).map((one) => ({ connectionId: one.connectionId, folder: moved(folderNormalize(one.folder)) })),
	};
}

// ----------------------------------------------------------------------- the tree
//
// the connections of the account as a file tree (the kit's TreeView): its virtual folders, the connections
// in them named by their names, then an item per agent whose machine holds access points or may ("Folders
// of {agent}'s machine": kind local needs no connection). Folders first, each level by name.
//   -> [{ id, parentId, name, isFolder (a folder that holds something), isTaking (one that holds nothing), kind: folder |
//        connection | machine, path (a folder), thing }]

export const TREE_FOLDER = 'folder';
export const TREE_CONNECTION = 'connection';
export const TREE_MACHINE = 'machine';
export const treeIdOf = (kind, key) => `${kind}:${key}`;
export const treeIdRead = (id) => { const text = String(id ?? ''); const index = text.indexOf(':'); return index < 0 ? { kind: '', key: '' } : { kind: text.slice(0, index), key: text.slice(index + 1) }; };
export const machineNameOf = (agent) => `Folders of ${agent?.name || 'the agent'}'s machine`;

export function connectionTreeBuild({ connectionList = [], folderList = [], agentList = [], driveList = [] } = {}) {
	const itemList = [];
	const folderIdOf = (path) => (path ? treeIdOf(TREE_FOLDER, path) : null);
	const folderAllList = folderAllListOf(folderList, connectionList);
	// a folder that holds nothing is drawn without an arrow, and takes what is let go on it (the tree's isTaking)
	const heldSet = new Set([...folderAllList.map(folderParentOf), ...connectionList.map((connection) => folderNormalize(connection.folder))]);
	for (const path of folderAllList) {
		const isHolding = heldSet.has(path);
		itemList.push({ id: treeIdOf(TREE_FOLDER, path), parentId: folderIdOf(folderParentOf(path)), name: folderNameOf(path), isFolder: isHolding, isTaking: !isHolding, kind: TREE_FOLDER, path, thing: null });
	}
	for (const connection of [...connectionList].sort(byName)) {
		itemList.push({ id: treeIdOf(TREE_CONNECTION, connection.connectionId), parentId: folderIdOf(folderNormalize(connection.folder)), name: connection.name || 'Connection', isFolder: false, kind: TREE_CONNECTION, path: folderNormalize(connection.folder), thing: connection });
	}
	for (const agent of [...agentList].sort(byName)) {
		const isLocalOffered = agent?.state?.capability?.local?.isSupported === true;
		if (!isLocalOffered && driveListOfMachine(agent.agentId, driveList).length === 0) continue;
		itemList.push({ id: treeIdOf(TREE_MACHINE, agent.agentId), parentId: null, name: machineNameOf(agent), isFolder: false, kind: TREE_MACHINE, path: '', thing: agent });
	}
	return itemList;
}

// the things of the tree a folder holds, all the way down (what Export of a folder writes)
export function treeLeafListUnder(itemList, folderId) {
	const childListOf = (id) => itemList.filter((item) => item.parentId === id);
	const leafList = [];
	const walk = (id) => { for (const item of childListOf(id)) { if (item.kind === TREE_FOLDER) walk(item.id); else leafList.push(item); } };
	walk(folderId);
	return leafList;
}
