// What the portal Manage works out that is no state (../../doc/README.md#the-portal-manage): where the
// reader is, the tree of agents and their file access points (in the code: drives), the next free name,
// what an agent says of itself, how a drive is said, the public links of a drive gathered by their
// folders, the words of a refusal; and, for a space of the version before alone, a network place as it is
// typed. A connection, and what an access point may lie on: ../file/file-connection.js,
// ../file/file-drive.js. Pure: tested by manage-format.test.js.

import { PORT_SMB, driveIsOff } from '../file/file-drive.js';
import { ACCESS_LOCAL, ACCESS_SMB, LINK_PERMISSION_DEEP, pathNormalize } from '../file/file-format.js';

// what the questionnaire of a drive works out lies with it, where the portal Files reads it too
export {
	PORT_SMB, SOURCE_NEW, accessLineOf, accessOfSource, agentSaysOf, agentStateRead, agoTextOf, driveIsOff, driveNameOf, driveSourceListOf, locationAddressOf, shareNameOf, sourceAnswerOfAccess,
	sourceIdOfConnection, sourceIdOfMachine,
} from '../file/file-drive.js';

// ------------------------------------------------------------------------- the place
//
//   ''                  the overview: every agent, every file access point, every public link
//   agent/{agentId}     one agent: its machine, its connections, the file access points it reaches
//   drive/{driveId}     one file access point: where it lies, whether it is in use and changed, direct mode, its public links
//   connection          the connections of the account, as a tree of files (../file/FileConnection.jsx)
//   connection/{id}     the same with one thing of the tree shown: connection:{connectionId} | machine:{agentId}

export const PLACE_AGENT = 'agent';
export const PLACE_DRIVE = 'drive';
export const PLACE_CONNECTION = 'connection';

export function managePlaceRead(at) {
	const text = String(at ?? '').replace(/^\/+|\/+$/g, '');
	if (text === PLACE_CONNECTION) return { kind: PLACE_CONNECTION, id: '' };
	const index = text.indexOf('/');
	if (index < 0) return { kind: '', id: '' };
	const kind = text.slice(0, index);
	const id = text.slice(index + 1);
	return kind === PLACE_AGENT || kind === PLACE_DRIVE || kind === PLACE_CONNECTION ? { kind, id } : { kind: '', id: '' };
}

export const managePlaceBuild = (kind = '', id = '') => (kind === PLACE_CONNECTION ? (id ? `${kind}/${id}` : kind) : kind && id ? `${kind}/${id}` : '');

// ---------------------------------------------------------------------- the tree
//
// the side of the portal: each agent a folder holding the drives it reaches, each thing once, in the
// order the overview lists them (agents by name, the drives of one agent by name). A drive whose
// agent is not in the space (it was removed elsewhere) stands at the top level.
//   -> [{ id, parentId, name, isFolder, kind: agent | drive, thing }]

const byName = (one, other) => String(one.name ?? '').localeCompare(String(other.name ?? ''), undefined, { sensitivity: 'base', numeric: true });

export function manageTreeBuild(agentList, driveList) {
	const itemList = [];
	const agentIdSet = new Set((agentList ?? []).map((agent) => agent.agentId));
	for (const agent of [...(agentList ?? [])].sort(byName)) {
		itemList.push({ id: `${PLACE_AGENT}/${agent.agentId}`, parentId: null, name: agent.name || 'Agent', isFolder: true, kind: PLACE_AGENT, thing: agent });
		for (const drive of (driveList ?? []).filter((one) => one.agentId === agent.agentId).sort(byName)) {
			itemList.push({ id: `${PLACE_DRIVE}/${drive.driveId}`, parentId: `${PLACE_AGENT}/${agent.agentId}`, name: drive.name || 'Drive', isFolder: false, kind: PLACE_DRIVE, thing: drive });
		}
	}
	for (const drive of (driveList ?? []).filter((one) => !agentIdSet.has(one.agentId)).sort(byName)) {
		itemList.push({ id: `${PLACE_DRIVE}/${drive.driveId}`, parentId: null, name: drive.name || 'Drive', isFolder: false, kind: PLACE_DRIVE, thing: drive });
	}
	return itemList;
}

// the name a new thing gets: its word, then its word with the first number no other name has
export function nameNextOf(word, nameList) {
	const taken = new Set((nameList ?? []).map((one) => String(one).toLowerCase()));
	if (!taken.has(word.toLowerCase())) return word;
	for (let count = 2; ; count++) if (!taken.has(`${word} ${count}`.toLowerCase())) return `${word} ${count}`;
}

export const countTextOf = (count) => (Number(count) || 0).toLocaleString('en-US');

// --------------------------------------------------------------------- an agent

const RUN_MODE_TEXT = { container: 'a container (docker)', service: 'a service of the machine', process: 'a process' };
export const runModeTextOf = (runMode) => RUN_MODE_TEXT[runMode] ?? (runMode || 'not said');

// what the agent may do with the folders of its own machine (how it was installed: --host-mode)
//   -> { main, sub, isOn }
export function hostModeSaysOf(read) {
	if (!read.capabilityLocal.isSupported) return { main: 'No', sub: read.capabilityLocal.why || (read.hostMode === 'none' ? 'installed without its machine' : 'not on this machine'), isOn: false };
	if (read.capabilityLocal.isWritable) return { main: 'Read and write', sub: 'its folders may be access points, changed where an access point is editable', isOn: true };
	return { main: 'Read only', sub: read.capabilityLocal.why || 'its folders may be access points that are read; installed to write them (--host-mode rw), they are changed too', isOn: true };
}

// ------------------------------------- a network place (the version before)
//
// what a space that keeps no connections yet has in their place, changed at its agent (locationSet). What a
// person reads calls it a connection all the same. A host with an account, as an agent knows it: { name, host, port, user, domain, isDirectOffered,
// hasPassword }. the password is typed, handed to the agent, and never read again

export function locationDraftOf(location) {
	return {
		name: String(location?.name ?? ''), host: String(location?.host ?? ''), port: Number(location?.port) || PORT_SMB,
		user: String(location?.user ?? ''), domain: String(location?.domain ?? ''), password: '',
		// direct mode is offered unless its owner turns it off (@file-access-smb/doc/file-remote-direct.md)
		isDirectOffered: location ? location.isDirectOffered !== false : true,
	};
}

// a network place as it is typed: what is missing, '' when it may be kept
export function locationWhyOf(location, { isNew, nameList, hasPassword = false }) {
	const name = String(location.name ?? '').trim();
	if (!name) return 'Give the connection a name.';
	if (name.length > 60) return 'The name is at most 60 characters.';
	if (isNew && (nameList ?? []).includes(name)) return 'The agent knows a connection of this name already.';
	if (!String(location.host ?? '').trim()) return 'Say the address of the machine that shares (192.168.1.10, nas.local).';
	const port = Number(location.port);
	if (!Number.isInteger(port) || port < 1 || port > 65535) return 'The port is a number from 1 to 65535 (445 unless the machine says otherwise).';
	if (!String(location.user ?? '').trim()) return 'Say the account the agent reaches it as.';
	if (!hasPassword && !String(location.password ?? '')) return 'Type the password of the account (it stays at the agent).';
	return '';
}

// what locationSet is handed: a password only when one was typed (left out, the agent keeps its own)
export function locationParamsOf(location) {
	const params = {
		name: String(location.name ?? '').trim(), host: String(location.host ?? '').trim(), port: Number(location.port) || PORT_SMB,
		user: String(location.user ?? '').trim(), domain: String(location.domain ?? '').trim(), isDirectOffered: location.isDirectOffered !== false,
	};
	if (location.password) params.password = location.password;
	return params;
}

// ---------------------------------------------------------------------- a drive

// how a drive is, in a word: { label, tone, says }
export function driveSaysOf(drive) {
	const state = String(drive?.state?.state ?? '');
	const message = String(drive?.state?.message ?? '');
	if (driveIsOff(drive)) return { label: 'Off', tone: 'default', says: 'It is turned off: nothing reads it, on any device, and its public links open nothing, until it is turned on again.' };
	if (!drive?.isAgentOnline) return { label: 'Agent away', tone: 'warning', says: 'Its agent does not answer: the access point waits until it is back.' };
	if (state === 'ready') return { label: 'Ready', tone: 'success', says: 'Its agent reaches its folder.' };
	if (state === 'unreached') return { label: 'Not reached', tone: 'error', says: message || 'Its agent answers, but the folder of the access point does not.' };
	return { label: 'Not looked at yet', tone: 'default', says: message || 'Its agent has not said yet whether it reaches the folder: Check now asks it.' };
}

export const driveModeTextOf = (drive) => (drive?.setting?.isEditable === true ? 'Editable' : 'Read only');

// direct mode of a drive, as its owner reads it: { main, sub, isOn }
export function driveDirectSaysOf(drive) {
	const direct = drive?.direct;
	if (drive?.access?.kind === ACCESS_LOCAL) return { main: 'Not for this access point', sub: 'it lies on the machine of its agent, which a phone has no way to ask', isOn: false };
	if (drive?.access?.kind !== ACCESS_SMB) return { main: 'Not for this access point', sub: 'a phone asks an SMB disk itself; this one lies on another kind of connection', isOn: false };
	if (driveIsOff(drive)) return { main: 'Not while it is off', sub: 'an access point turned off is asked by nothing, a phone included', isOn: false };
	if (!direct) return { main: 'Not known yet', sub: 'its agent has not said where the share is', isOn: false };
	if (direct.isOffered === false) return { main: 'Not offered', sub: 'its connection keeps its account at the agent: direct mode is offered on the page of the connection', isOn: false };
	return { main: 'Offered', sub: `a phone on the network of ${direct.host} asks the share itself; the agent hands it the account, sealed`, isOn: true };
}

// what of the draft differs from the setting of the drive: the patch driveSet takes
export const settingDraftOf = (setting) => ({ isEditable: setting?.isEditable === true, isDisabled: setting?.isDisabled === true });
export function settingPatchOf(draft, setting) {
	const before = settingDraftOf(setting);
	return Object.fromEntries(Object.keys(before).filter((key) => Boolean(draft[key]) !== before[key]).map((key) => [key, Boolean(draft[key])]));
}

// what a setting written says, in a sentence or two
export function settingSaidOf(patch) {
	const partList = [];
	if (patch.isDisabled === true) partList.push('The access point is turned off: nothing reads it, on any device, and its public links open nothing until it is turned on.');
	if (patch.isDisabled === false) partList.push('The access point is in use again, on every device.');
	if (patch.isEditable === true) partList.push('It is editable: its files may be changed from a page.');
	if (patch.isEditable === false) partList.push('It is read only: nothing of it is changed from a page.');
	return partList.join(' ');
}

// ------------------------------------------------------------------ public links
//
// a link opens ONE folder of a drive: the folder alone (read), or the folders below it too (deep)

export const linkGivesTextOf = (link) => ((link?.permissionList ?? []).includes(LINK_PERMISSION_DEEP) ? 'Its subfolders too' : 'This folder');

export const folderTextOf = (path) => (pathNormalize(path) ? `/${pathNormalize(path)}` : '/ (the whole access point)');

// the links of a drive gathered by their folders, the folders by their paths:
//   -> [{ path, linkList, countActive }]     stateOf(link) -> active | expired | revoked
export function linkFolderListOf(linkList, stateOf = (link) => link?.state) {
	const byPath = new Map();
	for (const link of linkList ?? []) {
		const path = pathNormalize(link?.target?.path);
		if (!byPath.has(path)) byPath.set(path, []);
		byPath.get(path).push(link);
	}
	return [...byPath.entries()]
		.sort(([one], [other]) => one.localeCompare(other, undefined, { sensitivity: 'base', numeric: true }))
		.map(([path, list]) => ({ path, linkList: list, countActive: list.filter((link) => stateOf(link) === 'active').length }));
}

// ---------------------------------------------------------------- installing

// what is run to install an agent, given its join token: [{ title, says, code }]
export function installStepListOf(joinToken, agentName) {
	const token = String(joinToken ?? '');
	const name = String(agentName ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'home';
	return [
		{
			title: 'From the computer holding file-remote',
			says: `Name the machine in agent/config.0.yaml (agent_by_name.${name}: its ssh address, the folder the agent lies in, container or process, whether it reads or writes the folders of its machine), then send the agent there. Everything it keeps lies beside it, in that folder.`,
			code: `python3 agent/agent_send.py ${name} install --token-stdin <<< '${token}'`,
		},
		{
			title: 'Or on the machine itself',
			says: 'With the folders agent/ and protocol/ of file-remote copied there and the agent running (agent/script-host/agent-host.sh, or agent_main.py run), give it its token.',
			code: `python3 agent/agent_main.py join ${token}`,
		},
	];
}

// ------------------------------------------------------------------- refusals

const REFUSAL_TEXT_BY_REASON = {
	agentAway: 'The local agent is away: what only it answers waits until it is back.',
	agentTimeout: 'The local agent did not answer in time. Try again in a moment.',
	agentOutdated: 'The local agent is of a version that keeps no connections yet: update it on its machine first.',
	driveUnreached: '',
	driveDisabled: 'The access point is turned off: turn it on first.',
	driveReadOnly: 'The access point is read only: make it editable first.',
	accessReadOnly: 'The agent may not write where the access point lies.',
	connectionInUse: 'File access points are reached through this connection: remove them first, or with it.',
	connectionMissing: 'This connection is no longer there.',
	driveCountMax: 'Your account holds as many file access points as it may: remove one first.',
	connectionCountMax: 'Your account holds as many connections as it may: remove one first.',
};

// what an answer that is no success means: { reason, text, code } (text '' for a success)
export function refusalOf(result) {
	if (!result || result.code === 0) return { reason: '', text: '', code: 0 };
	const reason = String(result.data?.reason ?? '');
	const code = Number(result.code);
	let text = REFUSAL_TEXT_BY_REASON[reason] ?? REFUSAL_TEXT_BY_REASON[String(result.data?.limit ?? '')] ?? '';
	if (!text && code === -7) text = 'Nobody is signed in. Sign in to manage your agents, connections and file access points.';
	if (!text && code === -9) text = 'The service was not reached. Check the connection and try again.';
	if (!text) text = String(result.message || 'The service refused, without saying why.');
	return { reason, text, code };
}

// what the requirement of the page says of the account: null when it may be asked
export function accessOf(require, what = 'manage your agents and access points') {
	const status = require?.state?.status ?? 'backendMissing';
	const message = require?.state?.message ?? '';
	if (status === 'met' || status === 'noInstance') return null;
	if (status === 'loading') return { title: 'Reaching the service…', says: '', isWaiting: true };
	if (status === 'signedOut') return { title: `Sign in to ${what}`, says: 'Your agents and access points are kept for your account alone. Sign in at the top right.' };
	if (status === 'refused' || status === 'notAllowed') return { title: 'This account is not served here', says: message || 'The account signed in may not use this service.', isError: true };
	if (status === 'templateMissing') return { title: 'The service is not offered to this account', says: message, isError: true };
	if (status === 'down') return { title: 'The service was not reached', says: message || 'Check the connection, then try again.', isError: true };
	return { title: 'This page names no service', says: message || 'The doc page does not say which service keeps the access points (.doc-page/service.yaml).', isError: true };
}
