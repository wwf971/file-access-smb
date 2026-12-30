// A source: how the files of drives are asked. The store of the portal Files (FileStore) asks every
// file through a source and never knows which one answers. Two of them answer THE SAME functions:
//
//   cloud    sourceCloudBuild(api)   through the service: the agent of the drive does it at home
//                                    (this file, over file-api.js)
//   direct   handed in by a device   the device itself asks the share, on the network of the disk, by smb
//                                    requests (@file-access-smb/mobile-capacitor/src/direct; a browser has none)
//
// THE FUNCTIONS OF A SOURCE. each answers a promise of { code, message, data } (0 done; refusals as
// @file-access-smb/doc/file-remote-data.md#refusals); `->` below is data. a path is of its drive
// ("/" between names, "" the root).
//
//   kind                                                  'cloud' | 'direct'
//   dirList(driveId, path, { cursor, limit, sort, isReverse, isHiddenShown })
//                                                         -> { entryList: [Entry], cursor, total, path }
//   entryGet(driveId, path)                               -> { entry }
//   dirCount(driveId, path, nameList)                     -> { countByName }
//   urlGet(driveId, path, { isRefreshed, onProgress, signal })
//                                                         -> { url, downloadUrl, size, mtimeMs }
//       url: an address the page reads the bytes at (an <img>, a <video>, fetch); downloadUrl: the same
//       bytes answered as a file to keep, under its name (what host.fileSave is handed: an anchor to
//       another origin saves nothing unless the address itself says so). answered when the bytes
//       are there: the cloud source watches the job of a large file itself and says how far it is
//       (onProgress({ byteDone, byteTotal })); signal: an AbortSignal that gives up (-6 given up)
//   thumbGet(driveId, pathList, px)                       -> { byPath: { path: { url } | { code, message } } }
//   textGet(driveId, path)                                -> { text, entry, encoding, isBomKept, lineEnding }
//   search(driveId, path, query, limit)                   -> { hitList: [{ path, entry }], isMore, isPartial }
//   folderCreate(driveId, path)                           -> { entry }
//   textWrite(driveId, path, text, { base, isForced, isNew })   -> { entry }
//   entryRename(driveId, path, nameNew)                   -> { entry, path }
//   entryCopy({ itemList: [{ driveId, path }], to: { driveId, path }, isMove, onExist })   -> { jobId }
//   entryDelete(driveId, pathList)                        -> { jobId }
//   upload(driveId, path, file, { onExist, onProgress, signal })   -> { jobId }
//       file: a File (or Blob with a name) of the browser; path: the folder. answered when the bytes left
//       the page; the job (take) says when the file lies on the drive. (direct: written at once, the job
//       is done when it is answered)
//   jobGet(jobIdList)                                     -> { jobList: [Job] }
//   jobCancel(jobId)                                      -> {}
//
// A SOURCE THAT RUNS ON THE DEVICE (the direct source, the source of the device's own storage) answers two
// more, for bytes that pass between a drive of it and an address (what a copy between the phone and a
// drive asked the cloud way is made of: file-transfer.js):
//
//   urlTake(driveId, path, { name, url, size, onExist })  -> { jobId }
//       the bytes at an address (https) taken into the folder `path` as the file `name`: a job (take), its
//       result { entry, path }. onExist as entryCopy takes it
//   urlPut(driveId, path, { url, method, headerByName })  -> { jobId }
//       the bytes of the file `path` put at an address with that method and those headers: a job (bring),
//       its result { size }
//
// the jobs of every source that runs on the device have ids that begin with "direct." (one engine).
//
// Entry  { name, isDir, size, mtimeMs }
// Job    { jobId, kind, state, message, driveId, itemTotal, itemDone, byteTotal, byteDone, current,
//          timeStartMs, timeEndMs, result }      (file-remote-data.md#a-job)
//
// A DIRECT HOST (what a device hands the store so that drives may be asked directly; null in a browser):
//
//   directHost = {
//     probe(direct) -> Promise<boolean>
//         whether the share answers from where the device is now. direct: Drive.direct
//         { kind: 'smb', host, port, share, path, user, domain, isOffered }
//     open(driveId, access) -> { code, message, data }
//         a session of the share for this drive. access: what directAccessGet unsealed
//         { host, port, share, path, user, password, domain }. refused: the account, the share, the folder
//     close(driveId) -> void
//     source                       a source (the functions above, kind 'direct') for the drives opened
//     changeListen(fn) -> stop     fn() when the network of the device changed: the store probes again
//   }
//
// A JOB ID SAYS ITS SOURCE: a job of a direct source has an id that begins with "direct."; the store
// asks jobGet / jobCancel of the source the id is of (jobSourceKindOf).

import { FILE_URL_COUNT_MAX } from './file-api.js';
import { jobIsEnded } from './file-format.js';

export const SOURCE_CLOUD = 'cloud';
export const SOURCE_DIRECT = 'direct';
export const JOB_ID_DIRECT_PREFIX = 'direct.';

export const jobSourceKindOf = (jobId) => (String(jobId ?? '').startsWith(JOB_ID_DIRECT_PREFIX) ? SOURCE_DIRECT : SOURCE_CLOUD);

const JOB_POLL_MS = 700;
const CODE_GIVEN_UP = -6;

const fail = (code, message, data = null) => ({ code, message, data });
const sleep = (ms, signal) => new Promise((resolve) => {
	const timer = setTimeout(resolve, ms);
	signal?.addEventListener?.('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

// the bytes of a file put at a signed address, with how far it is. XMLHttpRequest: fetch says nothing
// of what was sent. -> { code, message }
export function bytesPut(url, file, { method = 'PUT', headerByName = {}, onProgress, signal } = {}) {
	return new Promise((resolve) => {
		const request = new XMLHttpRequest();
		request.open(method, url);
		for (const [name, value] of Object.entries(headerByName ?? {})) request.setRequestHeader(name, value);
		request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress?.({ byteDone: event.loaded, byteTotal: event.total }); };
		request.onload = () => resolve(request.status >= 200 && request.status < 300 ? { code: 0, message: '', data: null } : fail(-9, `the bytes were not taken (${request.status})`));
		request.onerror = () => resolve(fail(-9, 'the bytes were not sent: the connection was lost'));
		request.onabort = () => resolve(fail(CODE_GIVEN_UP, 'given up'));
		signal?.addEventListener?.('abort', () => request.abort(), { once: true });
		request.send(file);
	});
}

// the cloud source: every function over the api of the service (file-api.js: fileApiBuild)
export function sourceCloudBuild(api, { pollMs = JOB_POLL_MS, put = bytesPut } = {}) {
	// a job watched until it ends -> the job, or a refusal
	const jobWait = async (jobId, { onProgress, signal } = {}) => {
		for (;;) {
			if (signal?.aborted) {
				void api.jobCancel(jobId);
				return fail(CODE_GIVEN_UP, 'given up');
			}
			const read = await api.jobGet([jobId]);
			if (read.code !== 0) return read;
			const job = (read.data?.jobList ?? [])[0];
			if (!job) return fail(-3, 'the job is no longer known', { reason: 'jobMissing' });
			onProgress?.({ byteDone: job.byteDone ?? 0, byteTotal: job.byteTotal ?? 0 });
			if (jobIsEnded(job)) return { code: 0, message: '', data: job };
			await sleep(pollMs, signal);
		}
	};
	return {
		kind: SOURCE_CLOUD,
		jobWait,
		dirList: (driveId, path, option) => api.dirList(driveId, path, option),
		entryGet: (driveId, path) => api.entryGet(driveId, path),
		dirCount: (driveId, path, nameList) => api.dirCount(driveId, path, nameList),
		urlGet: async (driveId, path, { isRefreshed = false, onProgress, signal } = {}) => {
			const asked = await api.fileUrlGet(driveId, [path], { isRefreshed });
			if (asked.code !== 0) return asked;
			const found = asked.data?.byPath?.[path];
			if (!found) return fail(-3, 'the service answered nothing of this file');
			if (found.url) return { code: 0, message: '', data: { url: found.url, downloadUrl: found.downloadUrl ?? found.url, size: found.size ?? 0, mtimeMs: found.mtimeMs ?? 0 } };
			if (!found.jobId) return fail(found.code ?? -1, found.message ?? 'the file was not brought', found.data ?? null);
			onProgress?.({ byteDone: 0, byteTotal: found.size ?? 0 });
			const waited = await jobWait(found.jobId, { onProgress, signal });
			if (waited.code !== 0) return waited;
			const job = waited.data;
			if (job.state !== 'done' || !job.result?.url) return fail(-1, job.message || 'the file was not brought', { reason: job.state });
			return { code: 0, message: '', data: { url: job.result.url, downloadUrl: job.result.downloadUrl ?? job.result.url, size: job.result.size ?? 0, mtimeMs: job.result.mtimeMs ?? 0 } };
		},
		// many files asked at once, in parts of what one call names -> { byPath } as fileUrlGet answers it
		// (a large file: { jobId, size }, for whoever wants to watch it)
		urlGetMany: async (driveId, pathList, option) => {
			const byPath = {};
			for (let index = 0; index < pathList.length; index += FILE_URL_COUNT_MAX) {
				const asked = await api.fileUrlGet(driveId, pathList.slice(index, index + FILE_URL_COUNT_MAX), option);
				if (asked.code !== 0) return asked;
				Object.assign(byPath, asked.data?.byPath ?? {});
			}
			return { code: 0, message: '', data: { byPath } };
		},
		thumbGet: (driveId, pathList, px) => api.thumbGet(driveId, pathList, px),
		textGet: (driveId, path) => api.textGet(driveId, path),
		search: (driveId, path, query, limit) => api.fileSearch(driveId, path, query, limit),
		folderCreate: (driveId, path) => api.folderCreate(driveId, path),
		textWrite: (driveId, path, text, option) => api.textWrite(driveId, path, text, option),
		entryRename: (driveId, path, nameNew) => api.entryRename(driveId, path, nameNew),
		entryCopy: (params) => api.entryCopy(params),
		entryDelete: (driveId, pathList) => api.entryDelete(driveId, pathList),
		upload: async (driveId, path, file, { onExist, onProgress, signal } = {}) => {
			const begun = await api.uploadBegin(driveId, path, file.name, file.size);
			if (begun.code !== 0) return begun;
			const { uploadId, url, method, headerByName } = begun.data ?? {};
			const sent = await put(url, file, { method, headerByName, onProgress, signal });
			if (sent.code !== 0) return sent;
			return api.uploadEnd(driveId, uploadId, onExist);
		},
		// the two halves of an upload, for whoever puts the bytes itself (the device: file-transfer.js)
		uploadBegin: (driveId, path, name, size) => api.uploadBegin(driveId, path, name, size),
		uploadEnd: (driveId, uploadId, onExist) => api.uploadEnd(driveId, uploadId, onExist),
		jobGet: (jobIdList) => api.jobGet(jobIdList),
		jobCancel: (jobId) => api.jobCancel(jobId),
	};
}
