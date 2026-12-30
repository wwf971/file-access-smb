// A copy or a move between the storage of the device and a drive asked the cloud way: no one engine
// reaches both, so the page carries it file by file. (Between the device and a drive that is direct now,
// and within the device, the engine of the device does it alone: one entryCopy. Between two drives of
// the cloud, the agent does: one entryCopy.)
//
//   down   a drive of the cloud -> the device     the cloud source answers an address of each file (a large
//                                                 one is brought to the bucket first: a job the cloud source
//                                                 waits for), the device takes the bytes from it (urlTake)
//   up     the device -> a drive of the cloud     the service answers an address to put the bytes at
//                                                 (uploadBegin), the device puts them (urlPut), the agent
//                                                 takes them to the drive (uploadEnd: a job)
//
//   transferRun({ from, to, itemList, target, isMove, onExistOf, signal, onChange, pollMs })
//       from, to     the two sources (file-source.js). the one of the device answers urlTake / urlPut
//       itemList     [{ driveId, path, name, isDir, entry }]: what goes
//       target       { driveId, path }: the folder it goes into
//       onExistOf    (item) -> refuse | rename | replace: what is done where the name of a thing is taken
//       onChange     ({ itemTotal, itemDone, byteTotal, byteDone, current }) as it goes
//     -> { state: done | failed | cancelled, message, result: { pathList, failList: [{ path, message, reason }] } }
//
// A folder goes with everything below it; one that is there already is gone into (replace), its files
// written over. A thing that cannot be carried is said in failList and the rest goes on. A move removes
// a thing from where it was only when all of it arrived.
//
// Pure of any page: handed its sources, it is tested with made-up ones (file-transfer.test.js).

import { extOf, jobIsEnded, pathJoin, pathName, pathParent } from './file-format.js';

const POLL_MS = 400;
const LIST_LIMIT = 1000;
const NUMBER_MAX = 1000;
const CODE_GIVEN_UP = -6;

const fail = (code, message, data = null) => ({ code, message, data });
const sleep = (ms, signal) => new Promise((resolve) => {
	const timer = setTimeout(resolve, ms);
	signal?.addEventListener?.('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

// "a.txt" -> "a (2).txt": the name a thing takes where its own is taken
export function nameNumbered(name, number) {
	const ext = extOf(name);
	const stem = ext ? name.slice(0, name.length - ext.length) : name;
	return `${stem} (${number})${ext}`;
}

// a job of a source watched until it ends -> { code, message, data: the job }
async function jobWait(source, jobId, { signal, onJob, pollMs }) {
	for (;;) {
		if (signal?.aborted) {
			void source.jobCancel?.(jobId);
			return fail(CODE_GIVEN_UP, 'given up');
		}
		const read = await source.jobGet([jobId]);
		if (read.code !== 0) return read;
		const job = (read.data?.jobList ?? [])[0];
		if (!job) return fail(-3, 'the job is no longer known', { reason: 'jobMissing' });
		onJob?.(job);
		if (jobIsEnded(job)) {
			if (job.state === 'done') return { code: 0, message: '', data: job };
			if (job.state === 'cancelled') return fail(CODE_GIVEN_UP, 'given up');
			const first = job.result?.failList?.[0];
			return fail(-1, job.message || first?.message || 'it failed', { reason: first?.reason ?? job.reason ?? '' });
		}
		await sleep(pollMs, signal);
	}
}

// every name of a folder, read a page at a time -> { code, message, data: [Entry] }
async function folderRead(source, driveId, path) {
	const entryList = [];
	let cursor;
	for (;;) {
		const read = await source.dirList(driveId, path, { cursor, limit: LIST_LIMIT, isHiddenShown: true });
		if (read.code !== 0) return read;
		entryList.push(...(read.data?.entryList ?? []));
		cursor = read.data?.cursor;
		if (!cursor) return { code: 0, message: '', data: entryList };
	}
}

export async function transferRun({ from, to, itemList, target, isMove = false, onExistOf = () => 'refuse', signal, onChange, pollMs = POLL_MS }) {
	const isDown = typeof to.urlTake === 'function';
	const isUp = !isDown && typeof from.urlPut === 'function' && typeof to.uploadBegin === 'function';
	if (!isDown && !isUp) return { state: 'failed', message: 'Nothing here carries files between these two access points.', result: { pathList: [], failList: [] } };
	const state = { itemTotal: 0, itemDone: 0, byteTotal: 0, byteDone: 0, current: '' };
	const failList = [];
	const pathList = [];
	const tell = (change) => { Object.assign(state, change); onChange?.({ ...state }); };
	const failAdd = (path, result) => failList.push({ path, message: String(result?.message || 'it was not carried'), reason: String(result?.data?.reason ?? '') });
	const isOver = () => Boolean(signal?.aborted);

	// ---- what lies in the folder they go into: the names that are taken
	const there = await folderRead(to, target.driveId, target.path);
	if (there.code !== 0) return { state: 'failed', message: there.message || 'The folder they go into was not read.', result: { pathList, failList } };
	const takenSet = new Set(there.data.map((entry) => entry.name.toLowerCase()));

	// ---- the plan: every folder to make and every file to carry, in the order they are done
	// a root: { item, name, opList: [{ kind: dir | file, fromPath, toPath, size }], failBefore }
	const rootList = [];
	for (const item of itemList) {
		if (isOver()) break;
		let name = item.name;
		const onExist = onExistOf(item);
		if (takenSet.has(name.toLowerCase())) {
			if (onExist === 'rename') {
				let number = 2;
				while (number < NUMBER_MAX && takenSet.has(nameNumbered(item.name, number).toLowerCase())) number += 1;
				name = nameNumbered(item.name, number);
			} else if (onExist !== 'replace') {
				failList.push({ path: item.path, message: `something named ${item.name} is there already`, reason: 'targetExists' });
				continue;
			}
		}
		takenSet.add(name.toLowerCase());
		const root = { item, name, opList: [] };
		const toRoot = pathJoin(target.path, name);
		if (!item.isDir) {
			root.opList.push({ kind: 'file', fromPath: item.path, toPath: toRoot, size: Number(item.entry?.size) || 0 });
		} else {
			root.opList.push({ kind: 'dir', fromPath: item.path, toPath: toRoot, size: 0 });
			const folderList = [{ fromPath: item.path, toPath: toRoot }];
			while (folderList.length > 0 && !isOver()) {
				const folder = folderList.shift();
				tell({ current: folder.fromPath });
				const read = await folderRead(from, item.driveId, folder.fromPath);
				if (read.code !== 0) { failAdd(folder.fromPath, read); root.isPartial = true; continue; }
				for (const entry of read.data) {
					const op = { kind: entry.isDir ? 'dir' : 'file', fromPath: pathJoin(folder.fromPath, entry.name), toPath: pathJoin(folder.toPath, entry.name), size: entry.isDir ? 0 : Number(entry.size) || 0 };
					root.opList.push(op);
					if (entry.isDir) folderList.push({ fromPath: op.fromPath, toPath: op.toPath });
				}
			}
		}
		rootList.push(root);
		tell({ itemTotal: state.itemTotal + root.opList.length, byteTotal: state.byteTotal + root.opList.reduce((sum, op) => sum + op.size, 0) });
	}

	// ---- one file carried -> { code, message, data }
	const fileCarry = async (item, op, onExist) => {
		const byteBase = state.byteDone;
		const onJob = (job) => tell({ byteDone: byteBase + Math.min(op.size, Number(job.byteDone) || 0) });
		if (isDown) {
			const found = await from.urlGet(item.driveId, op.fromPath, { signal });
			if (found.code !== 0) return found;
			const asked = await to.urlTake(target.driveId, pathParent(op.toPath), { name: pathName(op.toPath), url: found.data.downloadUrl ?? found.data.url, size: op.size, onExist });
			if (asked.code !== 0) return asked;
			return jobWait(to, asked.data?.jobId, { signal, onJob, pollMs });
		}
		const begun = await to.uploadBegin(target.driveId, pathParent(op.toPath), pathName(op.toPath), op.size);
		if (begun.code !== 0) return begun;
		const { uploadId, url, method, headerByName } = begun.data ?? {};
		const put = await from.urlPut(item.driveId, op.fromPath, { url, method, headerByName });
		if (put.code !== 0) return put;
		const sent = await jobWait(from, put.data?.jobId, { signal, onJob, pollMs });
		if (sent.code !== 0) return sent;
		const ended = await to.uploadEnd(target.driveId, uploadId, onExist);
		if (ended.code !== 0) return ended;
		return jobWait(to, ended.data?.jobId, { signal, pollMs });
	};

	// ---- done, root after root
	for (const root of rootList) {
		if (isOver()) break;
		let rootFailCount = root.isPartial ? 1 : 0;
		// inside a folder that goes: what is there is written over (the folder itself was asked about)
		const onExistRoot = root.item.isDir ? 'replace' : (root.name === root.item.name ? onExistOf(root.item) : 'refuse');
		const onExistLeaf = ['refuse', 'rename', 'replace'].includes(onExistRoot) ? onExistRoot : 'refuse';
		for (const op of root.opList) {
			if (isOver()) break;
			tell({ current: op.fromPath });
			let result;
			try {
				if (op.kind === 'dir') {
					result = await to.folderCreate(target.driveId, op.toPath);
					// a folder that is there already is gone into
					if (result.code !== 0 && result.data?.reason === 'targetExists') result = { code: 0, message: '', data: null };
				} else {
					const byteBase = state.byteDone;
					result = await fileCarry(root.item, op, onExistLeaf);
					tell({ byteDone: result.code === 0 ? byteBase + op.size : byteBase });
				}
			} catch (error) {
				result = fail(-1, String(error?.message ?? error));
			}
			if (result.code === CODE_GIVEN_UP) break;
			if (result.code !== 0) { rootFailCount += 1; failAdd(op.fromPath, result); }
			tell({ itemDone: state.itemDone + 1 });
		}
		if (isOver()) break;
		if (rootFailCount < root.opList.length || root.opList.length === 0) pathList.push(pathJoin(target.path, root.name));
		if (isMove) {
			if (rootFailCount > 0) {
				failList.push({ path: root.item.path, message: 'not everything of it arrived: it stays where it was', reason: 'movePartial' });
			} else {
				const asked = await from.entryDelete(root.item.driveId, [root.item.path]);
				const removed = asked.code === 0 ? await jobWait(from, asked.data?.jobId, { signal, pollMs }) : asked;
				if (removed.code !== 0 && removed.code !== CODE_GIVEN_UP) failAdd(root.item.path, { message: `it arrived, and was not removed from where it was: ${removed.message}`, data: removed.data });
			}
		}
	}
	tell({ current: '' });
	if (isOver()) return { state: 'cancelled', message: 'cancelled', result: { pathList, failList } };
	if (pathList.length === 0 && failList.length > 0) return { state: 'failed', message: failList[0].message, result: { pathList, failList, reason: failList[0].reason } };
	return { state: 'done', message: failList.length > 0 ? `${failList.length} thing(s) could not be done` : '', result: { pathList, failList } };
}
