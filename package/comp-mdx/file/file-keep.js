// What a device keeps of the space of an account between two starts, so that Home is drawn at once and read
// again behind it (FileStore: open, load): the drives as the service listed them last, and the bookmarks.
// Pure: tested by file-keep.test.js.
//
//   the drives kept      { owner, timeMs, driveList: [what a tile says of a drive], agentList: [{ agentId, name, isOnline }] }
//   the bookmarks kept   { owner, itemList, version }
//
// owner: whose space it is, as whoever makes the store says it (who is signed in). What was kept for
// another owner reads as nothing, and is dropped by whoever read it.
//
// ONLY WHAT A TILE SAYS IS KEPT of a drive: its id, its name, its agent, where it lies (the id of its
// connection, the share and the folder: never the address or the account of the connection), whether it is
// changed, turned off, reached. Never `direct` (where the share is on its network and
// the account it is asked by), and nothing of a session: no token, no password is in what is given here, and
// a field this file does not name is not kept.

import { bookmarkListRead } from './file-bookmark.js';
import { ACCESS_SMB } from './file-format.js';

// the names the things are kept under (host.keep)
export const KEEP_DRIVE = 'drive';
export const KEEP_BOOKMARK = 'bookmark';
// the owner where the place the portal runs in signs nobody in: what is kept is of whoever uses the device
export const OWNER_ANYONE = '-';

const textOf = (value) => (typeof value === 'string' ? value : '');

// a drive as it is kept: what its tile says, and nothing else
function driveCut(drive) {
	if (!drive || typeof drive.driveId !== 'string' || !drive.driveId || drive.isDevice || drive.isLink) return null;
	const access = drive.access && typeof drive.access === 'object' ? drive.access : {};
	const kind = textOf(access.kind);
	return {
		driveId: drive.driveId, name: textOf(drive.name), agentId: textOf(drive.agentId),
		// its connection by its id (a drive of the version before: its place by its name), the share (smb), the folder
		access: {
			kind, ...(typeof access.connectionId === 'string' ? { connectionId: access.connectionId } : {}), ...(typeof access.location === 'string' ? { location: access.location } : {}),
			...(kind === ACCESS_SMB ? { share: textOf(access.share) } : {}), path: textOf(access.path),
		},
		setting: { isEditable: drive.setting?.isEditable === true, isDisabled: drive.setting?.isDisabled === true },
		timeCreatedMs: Number(drive.timeCreatedMs) || 0,
		isAgentOnline: drive.isAgentOnline !== false, isEditable: drive.isEditable === true,
		state: { state: textOf(drive.state?.state) || 'unknown', message: textOf(drive.state?.message) },
		// where the share is on its own network is asked of the service every time: direct mode waits for its answer
		direct: null,
	};
}

function agentCut(agent) {
	if (!agent || typeof agent.agentId !== 'string' || !agent.agentId) return null;
	return { agentId: agent.agentId, name: textOf(agent.name), isOnline: agent.isOnline === true };
}

// -> what is kept, or null where nobody owns it (nothing is kept then)
export function driveKeptMake({ owner, driveList, agentList, timeMs }) {
	if (!owner) return null;
	return {
		owner: String(owner), timeMs: Number(timeMs) || 0,
		driveList: (Array.isArray(driveList) ? driveList : []).map(driveCut).filter(Boolean),
		agentList: (Array.isArray(agentList) ? agentList : []).map(agentCut).filter(Boolean),
	};
}

// what was kept, read for an owner -> { driveList, agentList, timeMs } | null (nothing kept, or another's)
export function driveKeptRead(kept, owner) {
	if (!owner || !kept || typeof kept !== 'object' || kept.owner !== owner || !Array.isArray(kept.driveList)) return null;
	const seen = new Set();
	const driveList = kept.driveList.map(driveCut).filter((drive) => {
		if (!drive || seen.has(drive.driveId)) return false;
		seen.add(drive.driveId);
		return true;
	});
	return { driveList, agentList: (Array.isArray(kept.agentList) ? kept.agentList : []).map(agentCut).filter(Boolean), timeMs: Number(kept.timeMs) || 0 };
}

export function bookmarkKeptMake({ owner, itemList, version }) {
	if (!owner) return null;
	return { owner: String(owner), itemList: bookmarkListRead(itemList), version: Number(version) || 0 };
}

// -> { itemList, version } | null
export function bookmarkKeptRead(kept, owner) {
	if (!owner || !kept || typeof kept !== 'object' || kept.owner !== owner || !Array.isArray(kept.itemList)) return null;
	return { itemList: bookmarkListRead(kept.itemList), version: Number(kept.version) || 0 };
}
