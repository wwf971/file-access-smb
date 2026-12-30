// What the making of a file access point (in the code: a drive) works out that is no state: what an agent
// says of itself, what an access point may lie on (a connection of the account, a folder of the machine of
// an agent), the access a source and a folder make, where an access point lies in a line, whether one is
// turned off. The questionnaire of an access point (DriveAdd.js, FileDrive.jsx) reads them, in the portal
// Files and in the portal Manage alike (../manage/manage-format.js hands them on). A connection itself:
// file-connection.js. Pure: tested by ../manage/manage-format.test.js.

import { PORT_SMB, capabilityOfKind, connectionAccountOf, connectionAddressOf, connectionKindLabelOf, connectionKindOf, connectionOfAccess, connectionSaysOf } from './file-connection.js';
import { ACCESS_LOCAL, ACCESS_SMB, pathNormalize } from './file-format.js';

export { PORT_SMB };

// a drive its owner turned off (setting.isDisabled): kept and listed, and asked nothing until it is on again
export const driveIsOff = (drive) => drive?.setting?.isDisabled === true;

// how long ago a moment was, in a few words ("5 min ago"): a span, so it needs no zone
export function agoTextOf(timeMs, nowMs = Date.now()) {
	const time = Number(timeMs) || 0;
	if (!time) return 'never';
	const sec = Math.max(0, Math.round((nowMs - time) / 1000));
	if (sec < 10) return 'just now';
	if (sec < 60) return `${sec} s ago`;
	if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
	if (sec < 86400) return `${Math.round(sec / 3600)} h ago`;
	return `${Math.round(sec / 86400)} d ago`;
}

// --------------------------------------------------------------------- an agent

// how an agent is, in a few words: { label, tone, says }
export function agentSaysOf(agent, nowMs = Date.now()) {
	if (!agent?.timeSeenMs) return { label: 'Never connected', tone: 'warning', says: 'It was made here but has not been installed on a machine yet, or never reached the service.' };
	if (agent.isOnline) return { label: 'Online', tone: 'success', says: 'It answers: its file access points are listed, read and changed.' };
	return { label: 'Away', tone: 'warning', says: `It was last heard ${agoTextOf(agent.timeSeenMs, nowMs)}. Its file access points wait until it is back: nothing of them is kept here.` };
}

// what an agent said of itself last (its state row, or what agentInfo answered), read safely
export function agentStateRead(state) {
	const value = state && typeof state === 'object' ? state : {};
	const capability = value.capability && typeof value.capability === 'object' ? value.capability : {};
	return {
		version: String(value.version ?? ''),
		label: String(value.label ?? ''),
		hostName: String(value.host?.name ?? ''),
		platform: String(value.host?.platform ?? ''),
		runMode: String(value.runMode ?? ''),
		hostMode: String(value.hostMode ?? ''),
		heartbeatSec: Number(value.heartbeatSec) || 0,
		capabilitySmb: { isSupported: capability.smb?.isSupported === true, why: String(capability.smb?.why ?? '') },
		capabilityLocal: { isSupported: capability.local?.isSupported === true, isWritable: capability.local?.isWritable === true, why: String(capability.local?.why ?? '') },
		capabilityThumb: { isSupported: capability.thumb?.isSupported === true, why: String(capability.thumb?.why ?? '') },
		locationList: Array.isArray(value.locationList) ? value.locationList : [],
		driveList: Array.isArray(value.driveList) ? value.driveList : [],
		jobRunning: Number(value.jobCount?.running) || 0,
		jobWaiting: Number(value.jobCount?.waiting) || 0,
	};
}

// ------------------------------------- a network place (the version before)

export const locationAddressOf = (location) => `${location?.host ?? ''}${Number(location?.port) && Number(location.port) !== PORT_SMB ? `:${location.port}` : ''}`;

// ------------------------------------------ what an access point may lie on
//
// the sources the questionnaire offers, the connections first (each with the agent that reaches it), then
// the machine of every agent:
//   { id, kind: smb | ftp | webdav | nfs | local, agentId, agentName, connectionId ('' a machine), location (a
//     place of the version before, by its name), label, says, state: { label, tone, says }, isDisabled, why }

export const SOURCE_NEW = 'new';
export const sourceIdOfConnection = (connectionId) => `conn:${connectionId}`;
export const sourceIdOfMachine = (agentId) => `local:${agentId}`;

export function driveSourceListOf({ agentList = [], connectionList = [] } = {}) {
	const agentOf = (agentId) => agentList.find((one) => one.agentId === agentId) ?? null;
	const sourceList = [];
	for (const connection of connectionList) {
		const agent = agentOf(connection.agentId);
		const capability = capabilityOfKind(agent?.state, connection.kind);
		const why = !agent ? 'Its agent is no longer in your account.' : !agent.isOnline ? 'Its agent is away: it cannot look into its folders now.' : capability.isSupported ? '' : capability.why;
		sourceList.push({
			id: sourceIdOfConnection(connection.connectionId), kind: connection.kind, agentId: connection.agentId, agentName: agent?.name ?? '', connectionId: connection.connectionId,
			location: connection.isLegacy ? connection.location : '', label: connection.name, says: `${connectionKindLabelOf(connection.kind)} · ${connectionAddressOf(connection)} · ${connectionAccountOf(connection)}`,
			state: connectionSaysOf(connection, { isAgentOnline: agent?.isOnline === true }), isDisabled: Boolean(why), why,
		});
	}
	for (const agent of agentList) {
		const read = agentStateRead(agent.state);
		const local = read.capabilityLocal;
		const why = !agent.isOnline ? 'It is away: it cannot look into its folders now.' : local.isSupported ? '' : local.why || 'This agent was installed without its machine: it reaches connections only.';
		sourceList.push({
			id: sourceIdOfMachine(agent.agentId), kind: ACCESS_LOCAL, agentId: agent.agentId, agentName: agent.name, connectionId: '', location: '', label: `A folder of ${agent.name}'s machine`,
			says: local.isSupported ? `A path of the machine the agent runs on (/srv/files), a disk of its own or one mounted by its system${local.isWritable ? '' : '; this agent reads its machine and does not write it'}. It needs no connection.` : 'A path of the machine the agent runs on.',
			state: null, isDisabled: Boolean(why), why,
		});
	}
	return sourceList;
}

// the name of a share as it is typed: no slash at either end
export const shareNameOf = (text) => String(text ?? '').trim().replace(/^[/\\]+|[/\\]+$/g, '');

// whether one step lies between a source and its folders: a share (smb)
export const sourceHasShare = (source) => connectionKindOf(source?.kind)?.hasShare === true;

// the access of a drive: its source, and the folder chosen in it (the names walked from its root; of an smb
// source the first is the share)
export function accessOfSource(source, partList = []) {
	const list = (partList ?? []).filter(Boolean);
	if (source.kind === ACCESS_LOCAL) return { kind: ACCESS_LOCAL, path: `/${list.join('/')}` };
	const where = sourceHasShare(source) ? { share: shareNameOf(list[0]), path: list.slice(1).join('/') } : { path: list.join('/') };
	// a place of the version before is named by its name
	return source.location ? { kind: source.kind, location: source.location, ...where } : { kind: source.kind, connectionId: source.connectionId, ...where };
}

// the source and the folder an access was made of (a drive bound again starts there):
//   { sourceId, partList }
export function sourceAnswerOfAccess(access, agentId, connectionList = []) {
	const partList = pathNormalize(access?.path).split('/').filter(Boolean);
	if (access?.kind === ACCESS_LOCAL) return { sourceId: sourceIdOfMachine(agentId), partList };
	const connection = connectionOfAccess(access, agentId, connectionList);
	if (!connection) return { sourceId: '', partList: [] };
	return { sourceId: sourceIdOfConnection(connection.connectionId), partList: connectionKindOf(connection.kind)?.hasShare ? [String(access.share ?? ''), ...partList].filter(Boolean) : partList };
}

// where a drive lies, in a line a person reads: //host/share/path of an smb disk, the address and the
// folder of any other connection (looked up among those of the account: by its id, or the name of a place
// of the version before), the folder for a machine
export function accessLineOf(access, connectionList = []) {
	if (!access || typeof access !== 'object') return '';
	if (access.kind === ACCESS_LOCAL) return `${access.path || '/'} on the machine`;
	const connection = connectionOfAccess(access, '', connectionList);
	const path = pathNormalize(access.path);
	const rest = access.kind === ACCESS_SMB ? `/${access.share ?? ''}${path ? `/${path}` : ''}` : path ? `/${path}` : '';
	if (!connection) return `${access.location ? `the connection ${access.location}` : 'a connection that is no longer there'}${rest}`;
	// (a place of the version before says no kind of its own: it is of the kind of the access)
	return `${connectionAddressOf({ kind: access.kind, ...connection })}${rest}`;
}

// the name a drive starts with: its folder, else its share, else what it lies on
export function driveNameOf(access, sourceName = '') {
	const path = pathNormalize(access?.path);
	const last = path.slice(path.lastIndexOf('/') + 1);
	return last || String(access?.share ?? '') || sourceName || 'Access point';
}

// ---------------------------------------------------------------------- a drive

// what removing a drive takes with it and what stays, in the words the dialog asks with.
// linkCount: how many public links it has (null: not counted); bookmarkCount: bookmarks of its folders
export function driveRemoveSaysOf({ linkCount = null, bookmarkCount = null } = {}) {
	const links = linkCount === null ? ', with its public links' : linkCount === 0 ? '' : `, with its ${linkCount === 1 ? 'public link' : `${linkCount} public links`}`;
	const bookmarks = bookmarkCount === null ? 'bookmarks of its folders lead nowhere' : bookmarkCount === 0 ? '' : `${bookmarkCount === 1 ? 'the bookmark of a folder of it leads' : `the ${bookmarkCount} bookmarks of its folders lead`} nowhere`;
	return `The file access point is removed from your account${links}: every device stops listing it${bookmarks ? `; ${bookmarks}` : ''}. Its connection stays. Nothing on the disk is touched: its files stay as they are.`;
}
