// file-remote kept in the memory of the page: a world of agents, drives, files, jobs, bookmarks and links
// that answers every api of the service template as the contract says
// (@file-access-smb/doc/file-remote-data.md), with an agent that can be away and jobs that take time.
// What the bench of the package draws on, and what the tests of the store ask. Nothing here is the
// service: it is a stand-in of it with the same answers.
//
//   const world = worldMemoryBuild({ stepMs })           worldSeed(world) fills it with sample drives
//   fileApiBuild(transportMemoryBuild(world))            the account
//   fileApiBuild(transportMemoryLinkBuild(world, key))   a public link
//   sourceCloudBuild(api, { put: world.uploadPut })      uploads put into the world, not at an address
//
// world.agentAwaySet(agentId, isAway), world.latencyMs, world.inlineSizeMax (a larger file is a job)
//
// A drive is made, changed, turned off and removed as the service does it (driveCreate, driveSet,
// driveRemove). A CONNECTION is kept as the service keeps it (connectionCreate, connectionSet,
// connectionRemove, connectionCheck, connectionLook, connectionFolderSet): its row, and at its agent its
// password, which no answer holds. What a connection reaches is a MACHINE of the world's own network
// (world.machineAdd: an smb disk with its shares, an ftp server, a webdav folder, an nfs export, each with
// the accounts it lets in), so a wrong password is refused and an address nothing answers at is not
// reached. A folder of the machine of an agent is one of a small made-up machine, with the local drives of
// the world in it (agentCall lookList).
//
// world.isConnectionServed = false: the space answers as a provider of the version before did (no
// connectionList, the connection apis unknown, an access naming its place: location).

import { extOf, isThumbOffered, nameWhy, pathJoin, pathName, pathNormalize, pathParent, pathPartList } from './file-format.js';
import { entryListSort, nameBothOf, nameIsHidden } from './file-list.js';
import { TRANSPORT_ACCOUNT, TRANSPORT_LINK } from './file-api.js';
import { CONNECTION_KIND_LIST, FOLDER_DEPTH_MAX, NAME_LENGTH_MAX, PORT_FTP, PORT_SMB, connectionDraftOf, connectionFieldsOf, connectionKindOf, folderNormalize, folderPartList } from './file-connection.js';

const ok = (data = {}) => ({ code: 0, message: '', data });
const fail = (code, message, data = null) => ({ code, message, data });
const key = (name) => String(name ?? '').normalize('NFC').toLowerCase();

const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const idMake = (length = 12) => Array.from({ length }, () => ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]).join('');

const sizeOfData = (data) => {
	if (data === undefined || data === null) return 0;
	if (typeof data === 'string') return new TextEncoder().encode(data).length;
	return data.size ?? data.byteLength ?? data.length ?? 0;
};

export function nodeDir(name, childList = [], mtimeMs = 0) {
	return { name, isDir: true, mtimeMs, childByKey: new Map(childList.map((child) => [key(child.name), child])) };
}

// data: a text, bytes, or a Blob; size: said when the bytes are made up (a large file that holds nothing)
export function nodeFile(name, data = '', { mtimeMs = 0, type = '', size } = {}) {
	return { name, isDir: false, mtimeMs, data, type, size: size ?? sizeOfData(data) };
}

export function worldMemoryBuild({ now = () => Date.now(), stepMs = 300, serviceId = 'memory' } = {}) {
	const world = {
		serviceId,
		agentList: [],
		driveList: [],
		// the connections of the space (rows, never a password), the folders made by hand, and what is on the
		// network at home for them to reach
		connectionList: [],
		connectionFolderList: [],
		machineList: [],
		isConnectionServed: true,
		bookmark: { itemList: [], version: 0 },
		linkList: [],
		jobById: new Map(),
		uploadById: new Map(),
		latencyMs: 0,
		inlineSizeMax: 16 * 1024 * 1024,
		textSizeMax: 2 * 1024 * 1024,
		askedList: [],
	};
	const urlByNode = new WeakMap();
	let timeLast = 0;
	// a time that never stands still: two writes never share a moment
	const timeNext = () => { timeLast = Math.max(timeLast + 1, now()); return timeLast; };

	// ---------------------------------------------------------------------------------- the files
	const driveOf = (driveId) => world.driveList.find((drive) => drive.driveId === driveId) ?? null;
	const agentOf = (agentId) => world.agentList.find((agent) => agent.agentId === agentId) ?? null;
	const nodeAt = (drive, path) => {
		let node = drive.root;
		for (const part of pathPartList(path)) {
			if (!node?.isDir) return null;
			node = node.childByKey.get(key(part)) ?? null;
			if (!node) return null;
		}
		return node;
	};
	const entryOf = (node) => ({ name: node.name, isDir: node.isDir, size: node.isDir ? 0 : node.size, mtimeMs: node.mtimeMs });
	const nodeCopy = (node, name = node.name) => (node.isDir
		? nodeDir(name, [...node.childByKey.values()].map((child) => nodeCopy(child)), timeNext())
		: { ...node, name, mtimeMs: node.mtimeMs });
	const nodeCount = (node) => (node.isDir ? [...node.childByKey.values()].reduce((sum, child) => sum + nodeCount(child), 1) : 1);
	const nodeBytes = (node) => (node.isDir ? [...node.childByKey.values()].reduce((sum, child) => sum + nodeBytes(child), 0) : node.size);
	const urlOf = (node) => {
		if (urlByNode.has(node)) return urlByNode.get(node);
		let url = `memory:${encodeURIComponent(node.name)}`;
		if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
			const blob = node.data instanceof Blob ? node.data : new Blob([node.data ?? ''], { type: node.type || 'application/octet-stream' });
			url = URL.createObjectURL(blob);
		}
		urlByNode.set(node, url);
		return url;
	};

	// what stands between a call and a drive: the drive known, its agent answering, the drive editable
	const driveAsk = (driveId, { isChange = false } = {}) => {
		const drive = driveOf(driveId);
		if (!drive) return { refusal: fail(-3, 'no such drive', { reason: 'driveMissing' }) };
		// a drive turned off is asked nothing, before its agent is
		if (drive.setting.isDisabled) return { refusal: fail(-8, `the drive ${drive.name} is turned off: nothing of it is read or changed until it is turned on again`, { reason: 'driveDisabled', driveId }) };
		const agent = agentOf(drive.agentId);
		if (!agent || agent.isAway) return { refusal: fail(-4, 'the agent of the drive is away', { reason: 'agentAway' }) };
		if (drive.isUnreached) return { refusal: fail(-4, 'the share did not answer: STATUS_BAD_NETWORK_NAME', { reason: 'driveUnreached' }) };
		// a drive that lies on a connection is reached as its connection is now (a password set since, or lost)
		const unreached = driveReach(drive);
		if (unreached) return { refusal: unreached };
		if (isChange && !drive.setting.isEditable) return { refusal: fail(-8, 'the drive is read only', { reason: 'driveReadOnly' }) };
		return { drive };
	};

	// ----------------------------------------------------------------------------------- the jobs
	const timerSet = (fn, ms) => setTimeout(fn, ms);
	// a job that takes stepList.length steps of stepMs; each step is a function doing a part of it
	const jobStart = ({ kind, driveId, agentId, itemTotal = 0, byteTotal = 0, stepList, result = {}, linkId = '' }) => {
		const job = {
			jobId: `${agentId}.${idMake(10)}`, kind, state: 'waiting', message: '', driveId, itemTotal, itemDone: 0, byteTotal, byteDone: 0,
			current: '', timeStartMs: timeNext(), timeEndMs: 0, result: null, linkId,
		};
		world.jobById.set(job.jobId, job);
		const failList = [];
		let index = 0;
		const step = () => {
			if (job.state === 'cancelled') return;
			if (agentOf(agentId)?.isAway) { timerSet(step, stepMs); return; }
			job.state = 'running';
			if (index < stepList.length) {
				try {
					const said = stepList[index](job);
					if (said?.fail) failList.push(said.fail);
				} catch (error) {
					failList.push({ path: job.current, message: String(error?.message ?? error) });
				}
				index += 1;
				timerSet(step, stepMs);
				return;
			}
			const isNothingDone = failList.length > 0 && failList.length >= stepList.length;
			job.state = isNothingDone ? 'failed' : 'done';
			job.message = isNothingDone ? failList[0].message : '';
			job.timeEndMs = timeNext();
			job.result = { ...(typeof result === 'function' ? result() : result), ...(kind === 'bring' || kind === 'take' ? {} : { failList }) };
		};
		timerSet(step, stepMs);
		return job;
	};
	const jobPublic = (job) => {
		const { linkId, ...rest } = job;
		return JSON.parse(JSON.stringify(rest));
	};

	// ----------------------------------------------------------------------------- reading a drive
	const dirList = ({ driveId, path = '', cursor, limit = 1000, sort, isReverse, isHiddenShown }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const node = nodeAt(drive, path);
		if (!node) return fail(-3, 'no such folder', { reason: 'entryMissing' });
		if (!node.isDir) return fail(-1, 'it is a file, not a folder');
		const all = entryListSort([...node.childByKey.values()].filter((child) => isHiddenShown || !nameIsHidden(child.name)).map(entryOf), { sort, isReverse });
		const start = Number(cursor) || 0;
		const end = Math.min(all.length, start + Math.max(1, Math.min(5000, Number(limit) || 1000)));
		return ok({ entryList: all.slice(start, end), cursor: end < all.length ? String(end) : null, total: all.length, path: pathNormalize(path) });
	};
	const entryGet = ({ driveId, path }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const node = nodeAt(drive, path);
		return node ? ok({ entry: entryOf(node) }) : fail(-3, 'nothing is there', { reason: 'entryMissing' });
	};
	const dirCount = ({ driveId, path = '', nameList = [] }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const countByName = {};
		for (const name of nameList.slice(0, 40)) {
			const node = nodeAt(drive, pathJoin(path, name));
			countByName[name] = node?.isDir ? [...node.childByKey.values()].filter((child) => !nameIsHidden(child.name)).length : -1;
		}
		return ok({ countByName });
	};
	const fileUrlGet = ({ driveId, pathList = [] }, linkId = '') => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const byPath = {};
		for (const path of pathList.slice(0, 20)) {
			const node = nodeAt(drive, path);
			if (!node || node.isDir) { byPath[path] = fail(-3, 'no such file', { reason: 'entryMissing' }); continue; }
			const found = { url: urlOf(node), downloadUrl: urlOf(node), expireMs: now() + 3600000, size: node.size, mtimeMs: node.mtimeMs };
			if (node.size <= world.inlineSizeMax) { byPath[path] = found; continue; }
			const stepCount = 8;
			const job = jobStart({
				kind: 'bring', driveId, agentId: drive.agentId, itemTotal: 1, byteTotal: node.size, linkId,
				stepList: Array.from({ length: stepCount }, (unused, index) => (one) => { one.current = pathNormalize(path); one.byteDone = Math.round(node.size * (index + 1) / stepCount); one.itemDone = index + 1 === stepCount ? 1 : 0; }),
				result: { ...found, name: node.name },
			});
			byPath[path] = { jobId: job.jobId, size: node.size };
		}
		return ok({ byPath });
	};
	const thumbGet = ({ driveId, pathList = [] }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const byPath = {};
		for (const path of pathList.slice(0, 24)) {
			const node = nodeAt(drive, path);
			byPath[path] = node && !node.isDir && isThumbOffered(node.name) ? { url: urlOf(node), expireMs: now() + 3600000 } : fail(-1, 'no small picture is made of it');
		}
		return ok({ byPath });
	};
	const textGet = ({ driveId, path }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const node = nodeAt(drive, path);
		if (!node || node.isDir) return fail(-3, 'no such file', { reason: 'entryMissing' });
		if (typeof node.data !== 'string') return fail(-8, 'the file is no text', { reason: 'notText' });
		if (node.size > world.textSizeMax) return fail(-10, 'the text is too long', { limit: 'textSizeMax' });
		return ok({ text: node.data, entry: entryOf(node), encoding: 'utf-8', isBomKept: false, lineEnding: '\n' });
	};
	const fileSearch = ({ driveId, path = '', query = '', limit = 200 }) => {
		const { drive, refusal } = driveAsk(driveId);
		if (refusal) return refusal;
		const root = nodeAt(drive, path);
		if (!root?.isDir) return fail(-3, 'no such folder', { reason: 'entryMissing' });
		const word = key(query).trim();
		const hitList = [];
		let isMore = false;
		const walk = (node, at) => {
			for (const child of node.childByKey.values()) {
				if (nameIsHidden(child.name)) continue;
				const here = pathJoin(at, child.name);
				if (word && key(child.name).includes(word)) {
					if (hitList.length >= limit) { isMore = true; return; }
					hitList.push({ path: here, entry: entryOf(child) });
				}
				if (child.isDir) walk(child, here);
			}
		};
		walk(root, pathNormalize(path));
		return ok({ hitList, isMore, isPartial: false });
	};

	// ---------------------------------------------------------------------------- changing a drive
	const parentOf = (drive, path) => {
		const parent = nodeAt(drive, pathParent(path));
		return parent?.isDir ? parent : null;
	};
	const folderCreate = ({ driveId, path }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const why = nameWhy(pathName(path));
		if (why) return fail(-1, why, { reason: 'nameBad' });
		if (nodeAt(drive, path)) return fail(-8, 'something is there already', { reason: 'targetExists', path: pathNormalize(path) });
		let node = drive.root;
		for (const part of pathPartList(path)) {
			let child = node.childByKey.get(key(part));
			if (!child) {
				child = nodeDir(part, [], timeNext());
				node.childByKey.set(key(part), child);
			}
			node = child;
		}
		return ok({ entry: entryOf(node) });
	};
	const textWrite = ({ driveId, path, text = '', base, isForced, isNew }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const why = nameWhy(pathName(path));
		if (why) return fail(-1, why, { reason: 'nameBad' });
		const parent = parentOf(drive, path);
		if (!parent) return fail(-3, 'no such folder', { reason: 'entryMissing' });
		const there = nodeAt(drive, path);
		if (there?.isDir) return fail(-8, 'a folder is there', { reason: 'targetExists', path: pathNormalize(path) });
		if (there && isNew) return fail(-8, 'something is there already', { reason: 'targetExists', path: pathNormalize(path) });
		if (there && base && !isForced && (there.mtimeMs !== base.mtimeMs || there.size !== base.size)) return fail(-2, 'the file was changed elsewhere', { reason: 'fileChanged', entry: entryOf(there) });
		const node = nodeFile(there?.name ?? pathName(path), String(text), { mtimeMs: timeNext(), type: 'text/plain' });
		parent.childByKey.set(key(node.name), node);
		return ok({ entry: entryOf(node) });
	};
	const entryRename = ({ driveId, path, nameNew }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const why = nameWhy(nameNew);
		if (why) return fail(-1, why, { reason: 'nameBad' });
		const node = nodeAt(drive, path);
		const parent = parentOf(drive, path);
		if (!node || !parent) return fail(-3, 'nothing is there', { reason: 'entryMissing' });
		const taken = parent.childByKey.get(key(nameNew));
		if (taken && taken !== node) return fail(-8, 'something of that name is there', { reason: 'targetExists', path: pathJoin(pathParent(path), nameNew) });
		parent.childByKey.delete(key(node.name));
		node.name = nameNew;
		parent.childByKey.set(key(nameNew), node);
		return ok({ entry: entryOf(node), path: pathJoin(pathParent(path), nameNew) });
	};
	const entryCopy = ({ itemList = [], to, isMove = false, onExist = 'refuse' }) => {
		const { drive: driveTo, refusal } = driveAsk(to?.driveId, { isChange: true });
		if (refusal) return refusal;
		const folder = nodeAt(driveTo, to.path);
		if (!folder?.isDir) return fail(-3, 'no such folder', { reason: 'entryMissing' });
		const sourceList = [];
		for (const item of itemList) {
			const asked = driveAsk(item.driveId, { isChange: isMove });
			if (asked.refusal) return asked.refusal;
			if (asked.drive.agentId !== driveTo.agentId) return fail(-8, 'the drives are of different agents', { reason: 'agentDiffer' });
			sourceList.push({ drive: asked.drive, path: pathNormalize(item.path) });
		}
		const pathList = [];
		const byteTotal = sourceList.reduce((sum, { drive, path }) => sum + (nodeAt(drive, path) ? nodeBytes(nodeAt(drive, path)) : 0), 0);
		let byteDone = 0;
		const job = jobStart({
			kind: isMove ? 'move' : 'copy', driveId: to.driveId, agentId: driveTo.agentId, itemTotal: sourceList.length, byteTotal,
			stepList: sourceList.map(({ drive, path }) => (one) => {
				one.current = path;
				const node = nodeAt(drive, path);
				const parent = parentOf(drive, path);
				if (!node || !parent) return { fail: { path, message: 'it is no longer there' } };
				if (node.isDir && drive === driveTo && (pathNormalize(to.path) === path || pathNormalize(to.path).startsWith(`${path}/`))) return { fail: { path, message: 'a folder is not put into itself' } };
				let name = node.name;
				const there = folder.childByKey.get(key(name));
				if (there && there !== node) {
					if (onExist === 'rename') name = nameBothOf(name, (other) => folder.childByKey.has(key(other)));
					else if (onExist === 'replace' && !there.isDir && !node.isDir) folder.childByKey.delete(key(name));
					else return { fail: { path, message: 'something of that name is there already', reason: 'targetExists' } };
				} else if (there === node) {
					if (isMove) { pathList.push(path); one.itemDone += 1; return null; }
					name = nameBothOf(name, (other) => folder.childByKey.has(key(other)));
				}
				const put = isMove ? node : nodeCopy(node, name);
				if (isMove) parent.childByKey.delete(key(node.name));
				put.name = name;
				folder.childByKey.set(key(name), put);
				byteDone += nodeBytes(put);
				one.byteDone = byteDone;
				one.itemDone += 1;
				pathList.push(pathJoin(to.path, name));
				return null;
			}),
			result: () => ({ pathList }),
		});
		return ok({ jobId: job.jobId });
	};
	const entryDelete = ({ driveId, pathList = [] }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const job = jobStart({
			kind: 'delete', driveId, agentId: drive.agentId, itemTotal: pathList.length,
			stepList: pathList.map((path) => (one) => {
				one.current = pathNormalize(path);
				const node = nodeAt(drive, path);
				const parent = parentOf(drive, path);
				if (!node || !parent || node === drive.root) return { fail: { path: pathNormalize(path), message: 'it is no longer there' } };
				parent.childByKey.delete(key(node.name));
				one.itemDone += 1;
				return null;
			}),
		});
		return ok({ jobId: job.jobId });
	};
	const uploadBegin = ({ driveId, path = '', name, size = 0 }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const why = nameWhy(name);
		if (why) return fail(-1, why, { reason: 'nameBad' });
		if (!nodeAt(drive, path)?.isDir) return fail(-3, 'no such folder', { reason: 'entryMissing' });
		const uploadId = idMake();
		world.uploadById.set(uploadId, { driveId, path: pathNormalize(path), name, size, data: null });
		return ok({ uploadId, url: `memory-upload:${uploadId}`, method: 'PUT', headerByName: {} });
	};
	const uploadEnd = ({ driveId, uploadId, onExist = 'refuse' }) => {
		const { drive, refusal } = driveAsk(driveId, { isChange: true });
		if (refusal) return refusal;
		const upload = world.uploadById.get(uploadId);
		if (!upload || upload.driveId !== driveId) return fail(-3, 'no such upload', { reason: 'entryMissing' });
		const data = upload.data ?? '';
		const size = sizeOfData(data) || upload.size;
		let pathNew = pathJoin(upload.path, upload.name);
		const stepCount = 3;
		const job = jobStart({
			kind: 'take', driveId, agentId: drive.agentId, itemTotal: 1, byteTotal: size,
			stepList: Array.from({ length: stepCount }, (unused, index) => (one) => {
				one.current = pathNew;
				one.byteDone = Math.round(size * (index + 1) / stepCount);
				if (index + 1 < stepCount) return null;
				const folder = nodeAt(drive, upload.path);
				if (!folder?.isDir) return { fail: { path: pathNew, message: 'the folder is no longer there' } };
				let name = upload.name;
				const there = folder.childByKey.get(key(name));
				if (there) {
					if (onExist === 'rename') name = nameBothOf(name, (other) => folder.childByKey.has(key(other)));
					else if (onExist !== 'replace' || there.isDir) { one.message = 'something of that name is there already'; return { fail: { path: pathNew, message: one.message } }; }
				}
				pathNew = pathJoin(upload.path, name);
				const isText = typeof data === 'string';
				folder.childByKey.set(key(name), nodeFile(name, data, { mtimeMs: timeNext(), type: isText ? 'text/plain' : (data?.type ?? ''), size }));
				one.itemDone = 1;
				world.uploadById.delete(uploadId);
				return null;
			}),
			result: () => {
				const node = nodeAt(drive, pathNew);
				return { entry: node ? entryOf(node) : null, path: pathNew };
			},
		});
		return ok({ jobId: job.jobId });
	};
	// what the cloud source puts the bytes of an upload with (sourceCloudBuild option put)
	world.uploadPut = async (url, file, { onProgress, signal } = {}) => {
		const upload = world.uploadById.get(String(url).replace(/^memory-upload:/, ''));
		if (!upload) return fail(-9, 'the bytes were not taken (404)');
		const size = file?.size ?? sizeOfData(file);
		for (let part = 1; part <= 4; part += 1) {
			if (signal?.aborted) return fail(-6, 'given up');
			await new Promise((resolve) => { timerSet(resolve, stepMs / 2); });
			onProgress?.({ byteDone: Math.round(size * part / 4), byteTotal: size });
		}
		// a text stays a text (it is read and written as one); anything else is kept as it came
		const isTextual = /^text\//.test(file?.type ?? '') || ['.txt', '.md', '.json', '.yaml', '.csv', '.log'].includes(extOf(upload.name));
		upload.data = isTextual && typeof file?.text === 'function' ? await file.text() : file;
		return ok(null);
	};

	// ------------------------------------------------------------------------------------ the links
	const DESCRIBE = {
		permissionList: [
			{ id: 'read', label: 'This folder', says: 'the files of the folder, and the names of its folders' },
			{ id: 'deep', label: 'Its subfolders too', says: 'the folders below it, all the way down' },
		],
		durationSecOfferList: [3600, 86400, 604800, 2592000], durationSecMin: 60, durationSecMax: 366 * 86400, countMax: 50, noteLengthMax: 200,
	};
	const linkStateOf = (link) => {
		const last = link.stateHistory[link.stateHistory.length - 1]?.state ?? 'active';
		if (last === 'revoked') return 'revoked';
		return link.timeExpireMs && link.timeExpireMs <= now() ? 'expired' : 'active';
	};
	const linkPublic = (link) => ({ ...JSON.parse(JSON.stringify(link)), state: linkStateOf(link), key: `${world.serviceId}.${link.token}` });
	const expireRead = (expire) => {
		if (expire === undefined || expire === null) return undefined;
		const durationSec = expire === 'none' ? 0 : Number(expire?.durationSec ?? 0);
		return durationSec > 0 ? now() + durationSec * 1000 : 0;
	};
	const permissionRead = (permissionList) => ['read', ...((permissionList ?? []).includes('deep') ? ['deep'] : [])];
	const linkFind = (driveId, linkId) => world.linkList.find((link) => link.linkId === linkId && link.target.driveId === driveId) ?? null;
	const linkApi = {
		linkList: ({ driveId, path }) => ok({
			linkList: world.linkList.filter((link) => (!driveId || link.target.driveId === driveId) && (path === undefined || link.target.path === pathNormalize(path))).map(linkPublic),
			describe: DESCRIBE,
		}),
		linkCreate: ({ driveId, path = '', permissionList, expire, note = '' }) => {
			const drive = driveOf(driveId);
			if (!drive) return fail(-3, 'no such drive', { reason: 'driveMissing' });
			const link = {
				linkId: idMake(), token: idMake(24), target: { driveId, path: pathNormalize(path) }, permissionList: permissionRead(permissionList),
				timeExpireMs: expireRead(expire) ?? 0, note: String(note).slice(0, 200), stateHistory: [{ state: 'active', time: now(), why: 'issued' }],
			};
			world.linkList.push(link);
			return ok({ link: linkPublic(link) });
		},
		linkSet: ({ driveId, linkId, permissionList, expire, note }) => {
			const link = linkFind(driveId, linkId);
			if (!link) return fail(-3, 'no such link', { reason: 'linkMissing' });
			if (linkStateOf(link) === 'revoked') return fail(-8, 'a revoked link is not changed', { reason: 'linkRevoked' });
			if (permissionList) link.permissionList = permissionRead(permissionList);
			if (note !== undefined) link.note = String(note).slice(0, 200);
			const timeExpireMs = expireRead(expire);
			if (timeExpireMs !== undefined) {
				const wasExpired = linkStateOf(link) === 'expired';
				link.timeExpireMs = timeExpireMs;
				if (wasExpired) link.stateHistory.push({ state: 'expired', time: now(), why: 'timePassed' }, { state: 'active', time: now(), why: 'restored' });
			}
			return ok({ link: linkPublic(link) });
		},
		linkRevoke: ({ driveId, linkId }) => {
			const link = linkFind(driveId, linkId);
			if (!link) return fail(-3, 'no such link', { reason: 'linkMissing' });
			if (linkStateOf(link) !== 'revoked') link.stateHistory.push({ state: 'revoked', time: now(), why: 'revoked' });
			return ok({ link: linkPublic(link) });
		},
		linkRemove: ({ driveId, linkId }) => {
			world.linkList = world.linkList.filter((link) => !(link.linkId === linkId && link.target.driveId === driveId));
			return ok({});
		},
	};
	// an api asked by whoever holds a link: for its folder alone, reading alone
	const LINK_API_LIST = ['linkGet', 'dirList', 'entryGet', 'dirCount', 'fileUrlGet', 'thumbGet', 'textGet', 'jobGet', 'fileSearch'];
	const linkCall = (token, apiName, params = {}) => {
		const link = world.linkList.find((one) => one.token === token);
		if (!link) return fail(-8, 'no such link', { reason: 'linkUnknown' });
		const state = linkStateOf(link);
		if (state !== 'active') return fail(-8, `the link is ${state}`, { reason: state === 'revoked' ? 'linkRevoked' : 'linkExpired' });
		const drive = driveOf(link.target.driveId);
		// a drive turned off shares nothing: the link is kept, and opens its folder again when the drive is on
		if (drive?.setting.isDisabled) return fail(-8, 'this folder is not shared now: its owner turned the drive off', { reason: 'driveDisabled' });
		if (!LINK_API_LIST.includes(apiName)) return fail(-8, 'a link only reads', { reason: 'linkApiNotAllowed' });
		const isDeep = link.permissionList.includes('deep');
		if (apiName === 'linkGet') {
			const isAgentOnline = Boolean(drive) && !agentOf(drive.agentId)?.isAway;
			return ok({ link: { name: pathName(link.target.path) || drive?.name || '', isDeep, timeExpireMs: link.timeExpireMs, note: '' }, isAgentOnline });
		}
		if (apiName === 'jobGet') {
			return ok({ jobList: (params.jobIdList ?? []).map((jobId) => world.jobById.get(jobId)).filter((job) => job && job.linkId === link.linkId).map(jobPublic) });
		}
		if (apiName === 'fileSearch' && !isDeep) return fail(-8, 'the link shares the folder alone', { reason: 'linkNotDeep' });
		// a path of the link -> the path of the drive; a link that is not deep reaches its folder and the files in it
		const inner = (path) => pathNormalize(path);
		const depthMax = apiName === 'dirList' || apiName === 'dirCount' ? 0 : 1;
		const tooDeep = (path) => !isDeep && pathPartList(path).length > depthMax;
		const pathAllList = params.pathList ?? [params.path ?? ''];
		if (pathAllList.some(tooDeep)) return fail(-8, 'the link shares the folder alone', { reason: 'linkNotDeep' });
		const outer = (path) => pathJoin(link.target.path, inner(path));
		const mapped = { ...params, driveId: link.target.driveId, ...(params.path !== undefined || apiName === 'dirList' ? { path: outer(params.path ?? '') } : {}), ...(params.pathList ? { pathList: params.pathList.map(outer) } : {}) };
		const strip = (path) => pathNormalize(path).slice(pathNormalize(link.target.path).length).replace(/^\//, '');
		const result = apiName === 'fileUrlGet' ? fileUrlGet(mapped, link.linkId) : apiByName[apiName](mapped);
		if (result.code !== 0) return result;
		const data = { ...result.data };
		if (data.path !== undefined) data.path = strip(data.path);
		if (data.byPath) data.byPath = Object.fromEntries(Object.entries(data.byPath).map(([path, value]) => [strip(path), value]));
		if (data.hitList) data.hitList = data.hitList.map((hit) => ({ ...hit, path: strip(hit.path) }));
		return { ...result, data };
	};

	// --------------------------------------------------------------------------- the space, the rest
	// what an agent says of itself: it asks shares and reads and writes its machine
	const CAPABILITY = { smb: { isSupported: true, why: '' }, ftp: { isSupported: true, why: '' }, webdav: { isSupported: true, why: '' }, nfs: { isSupported: true, why: '' }, local: { isSupported: true, isWritable: true, why: '' }, thumb: { isSupported: true, why: '' } };
	const capabilityOf = (agent) => ({ ...CAPABILITY, ...(agent.capability ?? {}) });
	const connectionListOfAgent = (agentId) => world.connectionList.filter((connection) => connection.agentId === agentId);
	// a network place as an agent of the version before said it: an smb connection, by its name
	const locationOf = (agent, connection) => {
		const { host, port, user, domain } = connectionFieldsOf(connectionDraftOf(connection.kind, connection));
		return { name: connection.name, host, port, user, domain, isDirectOffered: connection.isDirectOffered !== false };
	};
	const agentStateOf = (agent) => ({
		version: '0.0.0-memory', host: { name: agent.hostName || agent.name, platform: 'memory' }, runMode: 'process', hostMode: 'rw',
		capability: capabilityOf(agent),
		locationList: connectionListOfAgent(agent.agentId).filter((connection) => connection.kind === 'smb').map((connection) => locationOf(agent, connection)),
		// the copy the agent keeps of its connections: never the password, only whether one is kept
		...(world.isConnectionServed ? { connectionList: connectionListOfAgent(agent.agentId).map((connection) => ({ ...connection, hasSecret: agent.secretById.has(connection.connectionId) })) } : {}),
	});
	const agentPublic = (agent) => ({ agentId: agent.agentId, name: agent.name, timeCreatedMs: 0, isOnline: !agent.isAway, timeSeenMs: now(), state: agentStateOf(agent) });
	// an access as it is answered: an smb drive of a connection also says location, the name of its connection
	// (what the version before read there); a provider of the version before said its place by its name alone
	const accessPublic = (drive) => {
		if (!drive.access?.connectionId) return drive.access;
		const { connectionId, ...rest } = drive.access;
		const location = connectionOf(connectionId)?.name ?? '';
		if (!world.isConnectionServed) return { kind: rest.kind, location, share: rest.share ?? '', path: rest.path ?? '' };
		return rest.kind === 'smb' ? { kind: 'smb', connectionId, location, share: rest.share ?? '', path: rest.path ?? '' } : drive.access;
	};
	const driveStateOf = (drive) => {
		if (drive.setting.isDisabled) return { state: 'disabled', message: '' };
		if (drive.isUnreached) return { state: 'unreached', message: 'STATUS_BAD_NETWORK_NAME' };
		if (agentOf(drive.agentId)?.isAway) return { state: 'unknown', message: '' };
		const unreached = driveReach(drive);
		return unreached ? { state: 'unreached', message: unreached.message } : { state: 'ready', message: '' };
	};
	const drivePublic = (drive) => ({
		driveId: drive.driveId, name: drive.name, agentId: drive.agentId, access: accessPublic(drive), setting: { ...drive.setting }, timeCreatedMs: drive.timeCreatedMs ?? 0,
		isAgentOnline: !agentOf(drive.agentId)?.isAway, isEditable: Boolean(drive.setting.isEditable),
		state: driveStateOf(drive),
		// a drive turned off says nothing of where its share is: no phone probes it
		direct: drive.setting.isDisabled ? null : directOf(drive),
	});

	// ----------------------------------------------------------------------------- the connections
	//
	// a machine of the network at home: { kind, host, port, url, export, accountList: [{ user, password }]
	// (none: anybody is let in), shareByKey (smb: name -> { name, root }), root (the others) }
	const connectionOf = (connectionId) => world.connectionList.find((connection) => connection.connectionId === connectionId) ?? null;
	const hostKey = (host) => String(host ?? '').trim().toLowerCase();
	const urlKey = (url) => String(url ?? '').trim().replace(/\/+$/, '').toLowerCase();
	const machineOf = (connection) => world.machineList.find((machine) => {
		if (machine.kind !== connection.kind) return false;
		if (connection.kind === 'webdav') return urlKey(connection.url) === urlKey(machine.url) || urlKey(connection.url).startsWith(`${urlKey(machine.url)}/`);
		if (hostKey(machine.host) !== hostKey(connection.host)) return false;
		if (connection.kind === 'nfs') return pathNormalize(machine.export) === pathNormalize(connection.export);
		return Number(machine.port) === Number(connection.port);
	}) ?? null;
	// whether its agent reaches a connection now: { machine } | { detail, message }
	const connectionReach = (connection) => {
		const agent = agentOf(connection.agentId);
		const capability = capabilityOf(agent)[connection.kind];
		if (!capability?.isSupported) return { detail: 'notSupported', message: capability?.why || `the machine of the agent lacks what ${connection.kind} needs` };
		const machine = machineOf(connection);
		if (!machine) return { detail: 'hostUnreached', message: `nothing answers at ${connection.url || connection.host}: the connection timed out` };
		if (connectionKindOf(connection.kind).hasSecret && connection.user) {
			const secret = agent.secretById.get(connection.connectionId);
			if (secret === undefined) return { detail: 'secretNeeded', message: `the agent keeps no password for ${connection.name}` };
			if (machine.accountList.length > 0 && !machine.accountList.some((account) => key(account.user) === key(connection.user) && account.password === secret)) {
				return { detail: 'accountRefused', message: 'the account was refused: STATUS_LOGON_FAILURE' };
			}
		}
		return { machine };
	};
	// the folder a connection, a share of it (smb) and a path below name -> { node } | { refusal }
	const connectionNodeOf = (connection, share, path) => {
		const reach = connectionReach(connection);
		if (reach.detail) return { refusal: fail(-4, reach.message, { reason: 'driveUnreached', detail: reach.detail }) };
		let root = reach.machine.root;
		if (connection.kind === 'smb') {
			if (!String(share ?? '').trim()) return { refusal: fail(-1, 'a share of the connection is named', { reason: 'shareNeeded' }) };
			root = reach.machine.shareByKey.get(key(share))?.root;
			if (!root) return { refusal: fail(-4, `${connection.host} shares no folder named ${share}: STATUS_BAD_NETWORK_NAME`, { reason: 'driveUnreached', detail: 'rootMissing' }) };
		}
		if (connection.kind === 'webdav') root = nodeAt({ root }, urlKey(connection.url).slice(urlKey(reach.machine.url).length));
		const node = root ? nodeAt({ root }, path ?? '') : null;
		return node?.isDir ? { node, machine: reach.machine } : { refusal: fail(-3, `no folder ${pathNormalize(path)} there`, { reason: 'entryMissing' }) };
	};
	// a drive on a connection as it is reached now: null, or the refusal. its root follows its connection
	function driveReach(drive) {
		const connection = drive.access?.connectionId ? connectionOf(drive.access.connectionId) : null;
		if (!connection) return drive.access?.connectionId ? fail(-4, 'the connection of the drive is no longer there', { reason: 'driveUnreached', detail: 'connectionMissing' }) : null;
		const reach = connectionReach(connection);
		if (reach.detail) return fail(-4, reach.message, { reason: 'driveUnreached', detail: reach.detail });
		if (drive.isRootGiven) return null;
		const found = connectionNodeOf(connection, drive.access.share, drive.access.path);
		if (found.refusal) return fail(-4, found.refusal.message, { reason: 'driveUnreached', detail: found.refusal.data?.detail ?? 'rootMissing' });
		drive.root = found.node;
		return null;
	}
	// where the share of a drive is on its own network: what a phone probes (smb alone)
	function directOf(drive) {
		if (drive.direct !== undefined) return drive.direct;
		const connection = drive.access?.kind === 'smb' && drive.access.connectionId ? connectionOf(drive.access.connectionId) : null;
		if (!connection) return null;
		return { kind: 'smb', host: connection.host, port: connection.port, share: drive.access.share, path: pathNormalize(drive.access.path), user: connection.user, domain: connection.domain ?? '', isOffered: connection.isDirectOffered !== false };
	}
	const connectionStateOf = (connection) => {
		const agent = agentOf(connection.agentId);
		if (!agent || agent.isAway) return { state: 'unknown', message: '', timeMs: 0 };
		const reach = connectionReach(connection);
		if (!reach.detail) return { state: 'ready', message: '', timeMs: now() };
		if (reach.detail === 'secretNeeded' || reach.detail === 'notSupported') return { state: reach.detail, message: reach.message, timeMs: now() };
		return { state: 'unreached', message: reach.message, timeMs: now() };
	};
	// hasSecret: whether its agent keeps a password of it (false while the agent is away: nothing is known then)
	const hasSecretOf = (connection) => { const agent = agentOf(connection.agentId); return Boolean(agent) && !agent.isAway && agent.secretById.has(connection.connectionId); };
	const connectionPublic = (connection) => ({ ...connection, state: connectionStateOf(connection), hasSecret: hasSecretOf(connection) });
	// right after it was made or changed: what its agent knows without asking the server (the look at the
	// server follows; connectionCheck asks now)
	const connectionPublicNew = (connection) => {
		const state = connectionStateOf(connection);
		return { ...connection, state: state.state === 'secretNeeded' || state.state === 'notSupported' ? state : { state: 'unknown', message: '', timeMs: 0 }, hasSecret: hasSecretOf(connection) };
	};
	const CONNECTION_COUNT_MAX = 100;
	const nameBad = (name) => (!String(name ?? '').trim() || String(name).trim().length > NAME_LENGTH_MAX ? fail(-1, `a name is a text of 1 to ${NAME_LENGTH_MAX} characters`, { reason: 'nameBad' }) : null);
	const folderBad = (folder) => (folderPartList(folder).length > FOLDER_DEPTH_MAX || folderPartList(folder).some((part) => part.length > NAME_LENGTH_MAX)
		? fail(-1, `a folder is at most ${FOLDER_DEPTH_MAX} names deep, each of 1 to ${NAME_LENGTH_MAX} characters`, { reason: 'folderBad' }) : null);
	// the password of a call, handed to the agent that keeps it: an agent that is away is handed nothing
	const secretKeep = (agent, connectionId, secret) => {
		if (secret?.password === undefined || secret.password === null) return;
		if (!agent.isAway) agent.secretById.set(connectionId, String(secret.password));
	};
	const told = (agent) => ({ isAgentTold: !agent.isAway, agentMessage: agent.isAway ? `the agent ${agent.name} is away` : '' });
	const connectionApi = {
		connectionCreate: ({ agentId, name, folder = '', kind, isDirectOffered, ...fields }, secret) => {
			// the password rides in the secret of the call: one among the parameters is refused
			if ('password' in fields) return fail(-1, 'a password goes in the secret of the call, never in its parameters');
			const agent = agentOf(agentId);
			if (!agent) return fail(-3, `no agent ${agentId}`, { reason: 'agentMissing' });
			if (!CONNECTION_KIND_LIST.includes(kind)) return fail(-1, `kind is one of ${CONNECTION_KIND_LIST.join(', ')}`);
			const bad = nameBad(name) ?? folderBad(folder);
			if (bad) return bad;
			if (world.connectionList.length >= CONNECTION_COUNT_MAX) return fail(-10, `the space holds as many connections as it may (${CONNECTION_COUNT_MAX})`, { limit: 'connectionCountMax' });
			const connection = {
				connectionId: idMake(), agentId, name: String(name).trim(), folder: folderNormalize(folder), kind, ...connectionFieldsOf(connectionDraftOf(kind, fields)),
				...(kind === 'smb' ? { isDirectOffered: isDirectOffered !== false } : {}), timeCreatedMs: timeNext(),
			};
			world.connectionList.push(connection);
			secretKeep(agent, connection.connectionId, secret);
			return ok({ connection: connectionPublicNew(connection), ...told(agent) });
		},
		connectionSet: ({ connectionId, name, folder, kind, agentId, isDirectOffered, ...fields }, secret) => {
			if ('password' in fields) return fail(-1, 'a password goes in the secret of the call, never in its parameters');
			const connection = connectionOf(connectionId);
			if (!connection) return fail(-3, 'no such connection', { reason: 'connectionMissing' });
			if ((kind !== undefined && kind !== connection.kind) || (agentId !== undefined && agentId !== connection.agentId)) return fail(-1, 'the kind and the agent of a connection are not changed: make another');
			const bad = (name !== undefined ? nameBad(name) : null) ?? (folder !== undefined ? folderBad(folder) : null);
			if (bad) return bad;
			if (name !== undefined) connection.name = String(name).trim();
			if (folder !== undefined) connection.folder = folderNormalize(folder);
			if (isDirectOffered !== undefined && connection.kind === 'smb') connection.isDirectOffered = isDirectOffered !== false;
			Object.assign(connection, connectionFieldsOf(connectionDraftOf(connection.kind, { ...connection, ...fields })));
			const agent = agentOf(connection.agentId);
			secretKeep(agent, connectionId, secret);
			return ok({ connection: connectionPublicNew(connection), ...told(agent) });
		},
		connectionRemove: ({ connectionId, isDeep = false }) => {
			const connection = connectionOf(connectionId);
			if (!connection) return fail(-3, 'no such connection', { reason: 'connectionMissing' });
			const heldList = world.driveList.filter((drive) => drive.access?.connectionId === connectionId);
			if (heldList.length > 0 && !isDeep) return fail(-8, `${heldList.length === 1 ? 'a drive names' : `${heldList.length} drives name`} this connection`, { reason: 'connectionInUse', driveList: heldList.map((drive) => ({ driveId: drive.driveId, name: drive.name })) });
			const heldIdSet = new Set(heldList.map((drive) => drive.driveId));
			world.driveList = world.driveList.filter((drive) => !heldIdSet.has(drive.driveId));
			world.linkList = world.linkList.filter((link) => !heldIdSet.has(link.target.driveId));
			world.connectionList = world.connectionList.filter((one) => one !== connection);
			agentOf(connection.agentId)?.secretById.delete(connectionId);
			return ok({});
		},
		connectionCheck: ({ connectionId }) => {
			const connection = connectionOf(connectionId);
			if (!connection) return fail(-3, 'no such connection', { reason: 'connectionMissing' });
			const agent = agentOf(connection.agentId);
			if (!agent || agent.isAway) return fail(-4, `the agent ${agent?.name ?? ''} is away`, { reason: 'agentAway', agentId: connection.agentId });
			const reach = connectionReach(connection);
			if (reach.detail) return ok({ isReached: false, message: reach.message, detail: reach.detail });
			return ok({ isReached: true, message: '', detail: '', ...(connection.kind === 'smb' ? { shareList: [...reach.machine.shareByKey.values()].map((share) => ({ name: share.name })).sort((a, b) => a.name.localeCompare(b.name)) } : {}) });
		},
		connectionLook: ({ connectionId, share, path = '' }) => {
			const connection = connectionOf(connectionId);
			if (!connection) return fail(-3, 'no such connection', { reason: 'connectionMissing' });
			const agent = agentOf(connection.agentId);
			if (!agent || agent.isAway) return fail(-4, `the agent ${agent?.name ?? ''} is away`, { reason: 'agentAway', agentId: connection.agentId });
			const { node, refusal } = connectionNodeOf(connection, share, path);
			if (refusal) return refusal;
			return ok({ entryList: lookEntryList(node), path: pathNormalize(path), isMore: false });
		},
		connectionFolderSet: ({ folderList = [] }) => {
			const bad = folderList.map(folderBad).find(Boolean);
			if (bad) return bad;
			world.connectionFolderList = [...new Set(folderList.map(folderNormalize).filter(Boolean))].sort();
			return ok({ folderList: [...world.connectionFolderList] });
		},
	};
	const lookEntryList = (node) => entryListSort([...node.childByKey.values()].filter((child) => !nameIsHidden(child.name)).map(entryOf), {}).map((entry) => ({ name: entry.name, isDir: entry.isDir }));

	// ------------------------------------------- a folder of an agent, before it is a drive
	// the machine of an agent: a few folders, and the folders of the drives of the world that lie on it
	const machineRootOf = (agent) => {
		const root = nodeDir('', [nodeDir('home', [nodeDir('me', [nodeDir('documents'), nodeDir('music'), nodeDir('pictures')])]), nodeDir('mnt', [nodeDir('disk')]), nodeDir('srv', [nodeDir('files')])]);
		for (const drive of world.driveList) {
			if (drive.agentId !== agent.agentId || drive.access?.kind !== 'local') continue;
			const partList = pathPartList(drive.access.path);
			if (partList.length === 0) continue;
			let node = root;
			for (const part of partList.slice(0, -1)) {
				if (!node.childByKey.get(key(part))?.isDir) node.childByKey.set(key(part), nodeDir(part));
				node = node.childByKey.get(key(part));
			}
			const name = partList[partList.length - 1];
			node.childByKey.set(key(name), { ...drive.root, name, childByKey: drive.root.childByKey });
		}
		return root;
	};
	// the connection an access names: by its id, or (the version before) by the name of its place
	const connectionOfAccess = (agent, access) => (access?.connectionId ? connectionOf(access.connectionId) : access?.location ? connectionListOfAgent(agent.agentId).find((one) => one.name === access.location) ?? null : null);
	// the folder an access names -> { node } | { refusal }
	const accessNodeOf = (agent, access) => {
		if (access?.kind === 'local') {
			const node = nodeAt({ root: machineRootOf(agent) }, access.path);
			return node?.isDir ? { node } : { refusal: fail(-3, `no folder ${access.path} on the machine`, { reason: 'entryMissing' }) };
		}
		if (!CONNECTION_KIND_LIST.includes(access?.kind)) return { refusal: fail(-1, 'access is { kind: smb | ftp | webdav | nfs, connectionId, share? (smb), path } or { kind: local, path }') };
		const connection = connectionOfAccess(agent, access);
		if (!connection) return { refusal: fail(-3, access.connectionId ? 'no such connection' : `the agent knows no network place named ${access.location}`, { reason: access.connectionId ? 'connectionMissing' : 'locationUnknown' }) };
		if (connection.kind !== access.kind || connection.agentId !== agent.agentId) return { refusal: fail(-1, 'the connection is of another kind, or of another agent') };
		return { ...connectionNodeOf(connection, access.share, access.path), connection };
	};
	// an access as the space keeps it: naming its connection by its id
	const accessKept = (access, connection) => {
		if (access.kind === 'local') return { kind: 'local', path: access.path };
		return { kind: access.kind, connectionId: connection.connectionId, ...(access.kind === 'smb' ? { share: String(access.share ?? '').trim() } : {}), path: pathNormalize(access.path) };
	};
	const agentCall = ({ agentId, op, params = {} }) => {
		const agent = agentOf(agentId);
		if (!agent) return fail(-3, `no agent ${agentId}`, { reason: 'agentMissing' });
		if (agent.isAway) return fail(-4, `the agent ${agent.name} is away`, { reason: 'agentAway', agentId });
		if (op === 'agentInfo') return ok({ agentId, ...agentStateOf(agent) });
		if (op === 'locationList') return ok({ locationList: connectionListOfAgent(agentId).filter((connection) => connection.kind === 'smb').map((connection) => ({ ...locationOf(agent, connection), hasPassword: agent.secretById.has(connection.connectionId) })) });
		if (op === 'lookList') {
			const { node, refusal } = accessNodeOf(agent, params.access);
			if (refusal) return refusal;
			const at = nodeAt({ root: node }, params.path ?? '');
			if (!at?.isDir) return fail(-3, 'no such folder', { reason: 'entryMissing' });
			return ok({ entryList: lookEntryList(at), path: pathNormalize(params.path ?? ''), isMore: false });
		}
		return fail(-8, 'the memory of the page asks an agent: agentInfo, locationList, lookList', { reason: 'opNotAllowed' });
	};

	const DRIVE_COUNT_MAX = 20;
	const settingRead = (setting) => {
		for (const [name, value] of Object.entries(setting ?? {})) {
			if (!['isEditable', 'isDisabled'].includes(name)) return fail(-1, `setting has no key ${name}: isEditable, isDisabled`);
			if (typeof value !== 'boolean') return fail(-1, `setting.${name} is of another type`);
		}
		return null;
	};
	const apiByName = {
		spaceGet: () => ok({
			agentList: world.agentList.map(agentPublic), driveList: world.driveList.map(drivePublic),
			...(world.isConnectionServed ? { connectionList: world.connectionList.map(connectionPublic), connectionFolderList: [...world.connectionFolderList] } : {}),
			limit: { driveCountMax: DRIVE_COUNT_MAX, ...(world.isConnectionServed ? { connectionCountMax: CONNECTION_COUNT_MAX } : {}) }, timeMs: now(),
		}),
		agentCall,
		...connectionApi,
		// a drive made: its folder is the one its access names (the same things as the drive it lies in)
		driveCreate: ({ name, agentId, access, setting }) => {
			const agent = agentOf(agentId);
			if (!agent) return fail(-3, `no agent ${agentId}`, { reason: 'agentMissing' });
			if (!String(name ?? '').trim()) return fail(-1, 'name is a text, not empty');
			const bad = settingRead(setting);
			if (bad) return bad;
			if (world.driveList.length >= DRIVE_COUNT_MAX) return fail(-10, `the space holds as many drives as it may (${DRIVE_COUNT_MAX})`, { limit: 'driveCountMax' });
			const found = accessNodeOf(agent, access);
			// an access that names nothing the space knows is refused; one that is not reached now is kept all the same
			if (found.refusal && (found.refusal.code === -1 || (access?.kind !== 'local' && !found.connection))) return found.refusal;
			const drive = {
				driveId: idMake(), name: String(name).trim(), agentId, access: accessKept(access, found.connection), setting: { isEditable: false, isDisabled: false, ...(setting ?? {}) },
				root: found.node ?? nodeDir(''), isUnreached: access.kind === 'local' && Boolean(found.refusal), timeCreatedMs: timeNext(),
			};
			world.driveList.push(drive);
			return ok({ drive: drivePublic(drive), isAgentTold: !agent.isAway, agentMessage: agent.isAway ? `the agent ${agent.name} is away` : '' });
		},
		driveSet: ({ driveId, name, setting, access, agentId }) => {
			const drive = driveOf(driveId);
			if (!drive) return fail(-3, 'no such drive', { reason: 'driveMissing' });
			const bad = settingRead(setting);
			if (bad) return bad;
			if (agentId !== undefined && !agentOf(agentId)) return fail(-3, `no agent ${agentId}`, { reason: 'agentMissing' });
			if (name !== undefined) drive.name = String(name);
			if (setting) Object.assign(drive.setting, setting);
			if (agentId !== undefined) drive.agentId = agentId;
			if (access) {
				const found = accessNodeOf(agentOf(drive.agentId), access);
				if (found.refusal && (found.refusal.code === -1 || (access.kind !== 'local' && !found.connection))) return found.refusal;
				drive.access = accessKept(access, found.connection);
				drive.root = found.node ?? nodeDir('');
				drive.isRootGiven = false;
				delete drive.direct;
				drive.isUnreached = access.kind === 'local' && Boolean(found.refusal);
			}
			const agent = agentOf(drive.agentId);
			return ok({ drive: drivePublic(drive), isAgentTold: Boolean(agent) && !agent.isAway, agentMessage: '' });
		},
		// its links too; nothing of the files is touched
		driveRemove: ({ driveId }) => {
			if (!driveOf(driveId)) return fail(-3, 'no such drive', { reason: 'driveMissing' });
			world.driveList = world.driveList.filter((drive) => drive.driveId !== driveId);
			world.linkList = world.linkList.filter((link) => link.target.driveId !== driveId);
			return ok({});
		},
		driveCheck: ({ driveId }) => {
			const { drive, refusal } = driveAsk(driveId);
			return refusal ?? ok({ isReached: true, message: '', isWritable: Boolean(drive.setting.isEditable) });
		},
		dirList, entryGet, dirCount, fileUrlGet, thumbGet, textGet, fileSearch,
		folderCreate, textWrite, entryRename, entryCopy, entryDelete, uploadBegin, uploadEnd,
		jobGet: ({ jobIdList = [] }) => ok({ jobList: jobIdList.map((jobId) => world.jobById.get(jobId)).filter(Boolean).map(jobPublic) }),
		jobList: () => ok({ jobList: [...world.jobById.values()].sort((a, b) => b.timeStartMs - a.timeStartMs).map(jobPublic) }),
		jobCancel: ({ jobId }) => {
			const job = world.jobById.get(jobId);
			if (!job) return fail(-3, 'no such job', { reason: 'jobMissing' });
			if (job.state === 'waiting' || job.state === 'running') { job.state = 'cancelled'; job.timeEndMs = timeNext(); }
			return ok({});
		},
		bookmarkGet: () => ok({ itemList: JSON.parse(JSON.stringify(world.bookmark.itemList)), version: world.bookmark.version }),
		bookmarkSet: ({ itemList = [], versionBase }) => {
			if (Number(versionBase) !== world.bookmark.version) return fail(-2, 'the bookmarks were changed elsewhere', { reason: 'bookmarkChanged', itemList: JSON.parse(JSON.stringify(world.bookmark.itemList)), version: world.bookmark.version });
			world.bookmark = { itemList: JSON.parse(JSON.stringify(itemList)), version: world.bookmark.version + 1 };
			return ok({ version: world.bookmark.version });
		},
		// the world seals nothing by itself: a test hands directSeal(drive, publicKey) -> sealed
		directAccessGet: ({ driveId, publicKey }) => {
			const { drive, refusal } = driveAsk(driveId);
			if (refusal) return refusal;
			const direct = directOf(drive);
			if (!direct?.isOffered || !world.directSeal) return fail(-8, 'the connection does not offer direct mode', { reason: 'directNotOffered' });
			return ok({ sealed: world.directSeal({ ...drive, direct }, publicKey), algorithm: 'RSA-OAEP-256+A256GCM' });
		},
		...linkApi,
		linkCall: ({ token, api: apiName, params }) => linkCall(token, apiName, params),
	};

	// option.secret: what of a call is never logged (a password): it is not kept in askedList either
	const answer = async (apiName, params, option) => {
		world.askedList.push({ api: apiName, params });
		if (world.latencyMs > 0) await new Promise((resolve) => { timerSet(resolve, world.latencyMs); });
		const run = apiByName[apiName];
		if (!run || (!world.isConnectionServed && apiName in connectionApi)) return fail(-1, `the memory of the page answers no ${apiName}`);
		try {
			return run(params ?? {}, option?.secret ?? null);
		} catch (error) {
			return fail(-1, String(error?.message ?? error));
		}
	};

	Object.assign(world, {
		answer,
		linkCall: async (token, apiName, params) => {
			world.askedList.push({ api: `link:${apiName}`, params });
			if (world.latencyMs > 0) await new Promise((resolve) => { timerSet(resolve, world.latencyMs); });
			return linkCall(token, apiName, params);
		},
		// capability: what its machine lacks ({ ftp: { isSupported: false, why } }).
		// locationList (the version before: [{ name, host, port, user, domain, isDirectOffered }]): each is made an
		// smb connection of the agent, its password kept, with a machine at its address that lets anybody in
		agentAdd: (agentId, name, { locationList = [], hostName = '', capability = null } = {}) => {
			world.agentList.push({ agentId, name, isAway: false, hostName, capability, secretById: new Map() });
			for (const location of locationList) {
				world.connectionAdd({ connectionId: `${agentId}-${location.name}`, agentId, name: location.name, kind: 'smb', ...location, password: 'kept' });
				if (!machineOf(connectionOf(`${agentId}-${location.name}`))) world.machineAdd({ kind: 'smb', host: location.host, port: location.port });
			}
		},
		agentAwaySet: (agentId, isAway) => { const agent = agentOf(agentId); if (agent) agent.isAway = Boolean(isAway); },
		// what is on the network at home. accountList: [{ user, password }] (none: anybody is let in);
		// shareList: [{ name, root }] (smb); root: what an ftp server, a webdav folder, an nfs export holds
		machineAdd: ({ kind, host = '', port, url = '', export: exported = '', accountList = [], shareList = [], root = null }) => {
			const machine = {
				kind, host, port: Number(port) || (kind === 'ftp' ? PORT_FTP : PORT_SMB), url, export: exported, accountList,
				shareByKey: new Map(shareList.map((share) => [key(share.name), { name: share.name, root: share.root ?? nodeDir('') }])), root: root ?? nodeDir(''),
			};
			world.machineList.push(machine);
			return machine;
		},
		// a connection as the space keeps it; password: what its agent keeps for it (left out: none)
		connectionAdd: ({ connectionId, agentId, name, folder = '', kind, password, isDirectOffered, ...fields }) => {
			world.connectionList.push({
				connectionId: connectionId ?? idMake(), agentId, name, folder: folderNormalize(folder), kind, ...connectionFieldsOf(connectionDraftOf(kind, fields)),
				...(kind === 'smb' ? { isDirectOffered: isDirectOffered !== false } : {}), timeCreatedMs: 0,
			});
			if (password !== undefined) agentOf(agentId)?.secretById.set(connectionId, password);
		},
		// the password its agent keeps for a connection (undefined: none)
		secretOf: (connectionId) => agentOf(connectionOf(connectionId)?.agentId)?.secretById.get(connectionId),
		// access: left out, a share named as the drive of the first smb connection of its agent (a root given
		// is then what that share holds). direct: what a phone probes of an smb drive (null: none; left out:
		// as its connection says)
		driveAdd: ({ driveId, name, agentId, root, isEditable = false, access, direct }) => {
			const agent = agentOf(agentId);
			const first = connectionListOfAgent(agentId).find((connection) => connection.kind === 'smb');
			const asked = access ?? (first ? { kind: 'smb', connectionId: first.connectionId, share: name, path: '' } : { kind: 'smb', location: 'nas', share: name, path: '' });
			const connection = agent ? connectionOfAccess(agent, asked) : null;
			const kept = connection ? accessKept(asked, connection) : asked;
			const drive = { driveId, name, agentId, access: kept, setting: { isEditable, isDisabled: false }, root: root ?? nodeDir(''), isRootGiven: Boolean(root) || !connection, ...(direct !== undefined ? { direct } : {}) };
			// a root given for a share is what the share holds, for every connection that reaches it
			if (root && connection?.kind === 'smb' && !kept.path) {
				const machine = machineOf(connection) ?? world.machineAdd({ kind: 'smb', host: connection.host, port: connection.port });
				machine.shareByKey.set(key(kept.share), { name: kept.share, root });
			}
			world.driveList.push(drive);
		},
		nodeAt: (driveId, path) => { const drive = driveOf(driveId); return drive ? nodeAt(drive, path) : null; },
		nodeCount,
	});
	return world;
}

export function transportMemoryBuild(world) {
	return {
		kind: TRANSPORT_ACCOUNT,
		call: (api, params, option) => world.answer(api, params, option),
		instanceGet: async () => ok({ serviceId: world.serviceId }),
		forget: () => {},
	};
}

// key: {serviceId}.{token}, as the address of a link carries it
export function transportMemoryLinkBuild(world, linkKey) {
	const token = String(linkKey ?? '').split('.').pop();
	return {
		kind: TRANSPORT_LINK,
		call: (api, params) => world.linkCall(token, api, params),
		instanceGet: async () => ok({ serviceId: world.serviceId }),
		forget: () => {},
	};
}
