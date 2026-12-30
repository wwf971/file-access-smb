// The storage of a device kept in the memory of the page: what stands in for the phone's own drive in the
// bench and the tests (file-host.js: deviceHost). A second memory world (file-api-memory.js) with one
// drive, asked through the functions of a source, with the two more a source on a device answers
// (file-source.js: urlTake, urlPut) and job ids that begin with "direct.", as the engine of a real
// device gives them.
//
//   deviceMemoryBuild({ root, cloudWorld, name, isGranted, stepMs }) -> { deviceHost, world }
//       root         the folders and files it starts with (nodeDir of file-api-memory.js)
//       cloudWorld   the memory world of the account: where urlPut puts the bytes of an upload begun there
//       isGranted    whether the app was let into the storage already (accessAsk lets it in)

import { fileApiBuild } from './file-api.js';
import { nodeDir, transportMemoryBuild, worldMemoryBuild } from './file-api-memory.js';
import { DEVICE_DRIVE_ID, pathName } from './file-format.js';
import { JOB_ID_DIRECT_PREFIX, SOURCE_DIRECT, sourceCloudBuild } from './file-source.js';

const fail = (code, message, data = null) => ({ code, message, data });

export function deviceMemoryBuild({ root = nodeDir('', []), cloudWorld = null, name = 'This phone', isGranted = true, stepMs = 300, pollMs } = {}) {
	const world = worldMemoryBuild({ stepMs, serviceId: 'device' });
	world.agentAdd('device', name);
	world.driveAdd({ driveId: DEVICE_DRIVE_ID, name, agentId: 'device', isEditable: true, access: { kind: 'device' }, root });
	const api = fileApiBuild(transportMemoryBuild(world));
	const inner = sourceCloudBuild(api, { put: world.uploadPut, ...(pollMs ? { pollMs } : {}) });
	const state = { isGranted };
	const putJobById = new Map();
	const idOut = (result) => (result.code === 0 && result.data?.jobId ? { ...result, data: { ...result.data, jobId: `${JOB_ID_DIRECT_PREFIX}${result.data.jobId}` } } : result);
	const idIn = (jobId) => String(jobId).slice(JOB_ID_DIRECT_PREFIX.length);
	const guard = (fn) => async (...args) => (state.isGranted ? fn(...args) : fail(-8, 'The storage of this device is not opened to the app yet.', { reason: 'accessNeeded' }));
	const source = {
		kind: SOURCE_DIRECT,
		dirList: guard(inner.dirList), entryGet: guard(inner.entryGet), dirCount: guard(inner.dirCount), urlGet: guard(inner.urlGet), thumbGet: guard(inner.thumbGet),
		textGet: guard(inner.textGet), search: guard(inner.search), folderCreate: guard(inner.folderCreate), textWrite: guard(inner.textWrite), entryRename: guard(inner.entryRename),
		entryCopy: guard(async (params) => idOut(await inner.entryCopy(params))),
		entryDelete: guard(async (driveId, pathList) => idOut(await inner.entryDelete(driveId, pathList))),
		upload: guard(async (...args) => idOut(await inner.upload(...args))),
		// the bytes at an address taken into a folder: here, as many made-up bytes as the file is said to have
		urlTake: guard(async (driveId, path, { name: fileName, size = 0, onExist } = {}) => {
			const begun = await api.uploadBegin(driveId, path, fileName, size);
			if (begun.code !== 0) return begun;
			const sent = await world.uploadPut(begun.data.url, { name: fileName, size, type: '' });
			if (sent.code !== 0) return sent;
			return idOut(await api.uploadEnd(driveId, begun.data.uploadId, onExist));
		}),
		// the bytes of a file put at an address: into the world of the account, where the upload was begun
		urlPut: guard(async (driveId, path, { url } = {}) => {
			const found = await api.entryGet(driveId, path);
			if (found.code !== 0) return found;
			const size = found.data?.entry?.size ?? 0;
			const jobId = `${JOB_ID_DIRECT_PREFIX}put${putJobById.size + 1}`;
			const job = { jobId, kind: 'bring', state: 'running', message: '', driveId, itemTotal: 1, itemDone: 0, byteTotal: size, byteDone: 0, current: path, timeStartMs: Date.now(), timeEndMs: 0, result: null };
			putJobById.set(jobId, job);
			void (async () => {
				const sent = cloudWorld ? await cloudWorld.uploadPut(url, { name: pathName(path), size, type: '' }, { onProgress: ({ byteDone }) => { job.byteDone = byteDone; } }) : fail(-9, 'nothing takes the bytes');
				Object.assign(job, sent.code === 0 ? { state: 'done', itemDone: 1, byteDone: size, result: { size } } : { state: 'failed', message: sent.message }, { timeEndMs: Date.now() });
			})();
			return { code: 0, message: '', data: { jobId } };
		}),
		jobGet: async (jobIdList) => {
			const putList = jobIdList.filter((jobId) => putJobById.has(jobId)).map((jobId) => ({ ...putJobById.get(jobId) }));
			const restList = jobIdList.filter((jobId) => !putJobById.has(jobId));
			const read = restList.length > 0 ? await inner.jobGet(restList.map(idIn)) : { code: 0, message: '', data: { jobList: [] } };
			if (read.code !== 0) return read;
			return { code: 0, message: '', data: { jobList: [...putList, ...(read.data?.jobList ?? []).map((job) => ({ ...job, jobId: `${JOB_ID_DIRECT_PREFIX}${job.jobId}` }))] } };
		},
		jobCancel: async (jobId) => (putJobById.has(jobId) ? { code: 0, message: '', data: null } : inner.jobCancel(idIn(jobId))),
	};
	const deviceHost = {
		drive: { driveId: DEVICE_DRIVE_ID, name },
		source,
		accessGet: async () => ({ code: 0, message: '', data: { isGranted: state.isGranted } }),
		accessAsk: async () => { state.isGranted = true; return { code: 0, message: '', data: { isGranted: true } }; },
	};
	return { deviceHost, world, state };
}
