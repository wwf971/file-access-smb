// file-remote as the page asks it: one function per thing it does. THIS IS THE ONE PLACE the names of
// the apis of the service template "file-remote" are written in the package
// (@file-access-smb/doc/file-remote-data.md#the-apis-of-the-template-file-remote; the provider declares
// them: backend_aws/backend).
//
// Two ways to ask, one shape (a transport: { kind, call(api, params, option) -> { code, message, data } }):
//
//   the account   transportAccountBuild({ serviceStore, templateName })
//                 the one instance of the account signed in, through the service layer of the page (the
//                 backend service subsystem its .doc-page/service.yaml names). the instance is made the
//                 first time it is asked for (a space is one per account)
//   a link        transportLinkBuild({ publicCall, key })
//                 whoever holds a public link of a folder, without an account: the public api
//                 linkCall { token, api, params }, which answers the reading apis for the folder of the link
//
// Either asks a few things at a time, and asks a read again that the service had no room for (file-gate.js).
//
// Pure: it is handed what asks, so it is tested with a made-up one (file-api.test.js).

import { TEMPLATE_NAME, linkKeyRead } from './file-format.js';
import { callGateBuild } from './file-gate.js';

export const TRANSPORT_ACCOUNT = 'account';
export const TRANSPORT_LINK = 'link';

export const API = Object.freeze({
	spaceGet: 'spaceGet',
	agentCreate: 'agentCreate', agentSet: 'agentSet', agentJoinTokenGet: 'agentJoinTokenGet', agentRemove: 'agentRemove', agentCall: 'agentCall',
	connectionCreate: 'connectionCreate', connectionSet: 'connectionSet', connectionRemove: 'connectionRemove', connectionCheck: 'connectionCheck', connectionLook: 'connectionLook',
	connectionFolderSet: 'connectionFolderSet',
	driveCreate: 'driveCreate', driveSet: 'driveSet', driveRemove: 'driveRemove', driveCheck: 'driveCheck',
	dirList: 'dirList', entryGet: 'entryGet', dirCount: 'dirCount', fileUrlGet: 'fileUrlGet', thumbGet: 'thumbGet', textGet: 'textGet', fileSearch: 'fileSearch',
	folderCreate: 'folderCreate', textWrite: 'textWrite', entryRename: 'entryRename', entryCopy: 'entryCopy', entryDelete: 'entryDelete',
	uploadBegin: 'uploadBegin', uploadEnd: 'uploadEnd',
	jobGet: 'jobGet', jobList: 'jobList', jobCancel: 'jobCancel',
	bookmarkGet: 'bookmarkGet', bookmarkSet: 'bookmarkSet',
	directAccessGet: 'directAccessGet',
	linkList: 'linkList', linkCreate: 'linkCreate', linkSet: 'linkSet', linkRevoke: 'linkRevoke', linkRemove: 'linkRemove',
	linkCall: 'linkCall', linkGet: 'linkGet',
});

// what a page asks an agent directly (agentCall): the ops of its management. locationList, locationSet and
// locationRemove are of the version before (a network place kept at the agent under a name): asked only of a
// space that answers no connections yet
export const AGENT_OP = Object.freeze({
	agentInfo: 'agentInfo', settingSet: 'settingSet',
	locationList: 'locationList', locationSet: 'locationSet', locationRemove: 'locationRemove',
	lookList: 'lookList',
});

// the most one call names (the service refuses more): a page asks in parts
export const FILE_URL_COUNT_MAX = 20;
export const THUMB_COUNT_MAX = 24;
export const DIR_COUNT_NAME_MAX = 40;

const CODE_NOT_FOUND = -3;

const fail = (code, message, data = null) => ({ code, message, data });

function answerRead(result) {
	if (!result || typeof result.code !== 'number') return fail(-1, 'the service answered nothing that reads');
	return { code: result.code, message: String(result.message ?? ''), data: result.data ?? null };
}

// the account signed in. serviceStore: the service layer of the page (DocServiceStore):
// instanceOfTemplateEnsure(templateName), apiCall(target, api, params, dashboardServiceId, option).
// option.secret: what of a call is never logged (a password)
export function transportAccountBuild({ serviceStore, templateName = TEMPLATE_NAME }) {
	let instancePromise = null;
	const gate = callGateBuild();
	const instanceEnsure = () => {
		if (!instancePromise) {
			// it looks for the instance before it makes one, so it may be asked again as a read is
			instancePromise = gate(API.spaceGet, async () => answerRead(await serviceStore.instanceOfTemplateEnsure(templateName))).then((answer) => {
				// an answer that is none is asked again next time (signed out now, signed in later)
				if (answer.code !== 0) instancePromise = null;
				return answer;
			}, (error) => {
				instancePromise = null;
				return fail(-9, String(error?.message ?? error));
			});
		}
		return instancePromise;
	};
	const call = async (api, params, option) => {
		const instance = await instanceEnsure();
		if (instance.code !== 0) return instance;
		let result;
		try {
			// apiCall(target, api, params, dashboardServiceId, option): the service layer's own order
			result = await gate(api, async () => answerRead(await serviceStore.apiCall({ templateName }, api, params ?? {}, '', option ?? {})));
		} catch (error) {
			return fail(-9, String(error?.message ?? error));
		}
		// the instance went (removed elsewhere): the next call makes it again
		if (result.code === CODE_NOT_FOUND && result.data?.reason === 'instanceMissing') instancePromise = null;
		return result;
	};
	return {
		kind: TRANSPORT_ACCOUNT, call,
		// { serviceId } of the space of the account: what the key of a public link starts with
		instanceGet: async () => {
			const instance = await instanceEnsure();
			if (instance.code !== 0) return instance;
			const found = instance.data?.instance ?? instance.data ?? {};
			return { code: 0, message: '', data: { serviceId: String(found.serviceId ?? '') } };
		},
		forget: () => { instancePromise = null; },
	};
}

// whoever holds a public link. publicCall(serviceId, api, params): an api answered to anybody
export function transportLinkBuild({ publicCall, key }) {
	const read = linkKeyRead(key);
	const gate = callGateBuild();
	const call = async (api, params) => {
		if (!read) return fail(-8, 'the address holds no key of a link', { reason: 'noKey' });
		try {
			return await gate(api, async () => answerRead(await publicCall(read.serviceId, API.linkCall, { token: read.token, api, params: params ?? {} })));
		} catch (error) {
			return fail(-9, String(error?.message ?? error));
		}
	};
	return { kind: TRANSPORT_LINK, call, instanceGet: async () => (read ? { code: 0, message: '', data: { serviceId: read.serviceId } } : fail(-8, 'no key', { reason: 'noKey' })), forget: () => {} };
}

const pick = (source) => Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined && value !== null));

// every api as a function, over a transport. a link names no drive: its driveId is '' and left out
export function fileApiBuild(transport) {
	const isLink = transport.kind === TRANSPORT_LINK;
	const call = (api, params, option) => transport.call(api, params, option);
	const of = (driveId, params) => (isLink ? pick(params) : pick({ driveId, ...params }));
	const agentCall = (agentId, op, params, option) => call(API.agentCall, { agentId, op, params: params ?? {} }, option);
	return {
		transport,
		isLink,
		instanceGet: () => transport.instanceGet(),

		// ------------------------------------------------------------------ the space
		spaceGet: () => call(API.spaceGet),
		// a link: what it opens { link: { name, isDeep, timeExpireMs }, isAgentOnline }
		linkGet: () => call(API.linkGet),

		// --------------------------------------------------------------------- agents
		agentCreate: (name) => call(API.agentCreate, { name }),
		agentRename: (agentId, name) => call(API.agentSet, { agentId, name }),
		agentJoinTokenGet: (agentId) => call(API.agentJoinTokenGet, { agentId }),
		agentRemove: (agentId) => call(API.agentRemove, { agentId }),
		agentInfo: (agentId) => agentCall(agentId, AGENT_OP.agentInfo),
		agentSettingSet: (agentId, setting) => agentCall(agentId, AGENT_OP.settingSet, setting),
		locationList: (agentId) => agentCall(agentId, AGENT_OP.locationList),
		// { name, host, port?, user, password?, domain?, isDirectOffered? }: the password is given, never
		// answered, and never logged (it rides in the secret of the call)
		locationSet: (agentId, { password, ...location }) => agentCall(agentId, AGENT_OP.locationSet, location, password ? { secret: { password } } : undefined),
		locationRemove: (agentId, name) => agentCall(agentId, AGENT_OP.locationRemove, { name }),
		// the folders of a folder of the agent's own machine ({ kind: local, path }), before a drive is chosen:
		// { entryList: [{ name, isDir }], path }. (a share of a place of the version before is asked the same way)
		lookList: (agentId, access, path = '') => agentCall(agentId, AGENT_OP.lookList, { access, path }),

		// ---------------------------------------------------------------- connections
		// how an agent reaches a storage: { agentId, name, folder?, kind, …the fields of its kind, isDirectOffered? }.
		// THE PASSWORD IS NEVER A PARAMETER: it rides in the secret of the call (never logged, never answered),
		// and is kept at the agent alone
		connectionCreate: ({ password, ...connection }) => call(API.connectionCreate, pick(connection), password ? { secret: { password } } : undefined),
		// name, folder, the fields of its kind, isDirectOffered: what is given is changed; password: replaced
		connectionSet: (connectionId, { password, ...change } = {}) => call(API.connectionSet, { connectionId, ...pick(change) }, password ? { secret: { password } } : undefined),
		// refused while a drive names it (-8 connectionInUse, data.driveList) unless isDeep: its drives go with it
		connectionRemove: (connectionId, { isDeep = false } = {}) => call(API.connectionRemove, pick({ connectionId, isDeep: isDeep || undefined })),
		// its agent connects now -> { isReached, message, detail, shareList? }
		connectionCheck: (connectionId) => call(API.connectionCheck, { connectionId }),
		// the folders below a folder of it, before a drive is made -> { entryList: [{ name, isDir }], path }
		connectionLook: (connectionId, { share, path = '' } = {}) => call(API.connectionLook, pick({ connectionId, share: share || undefined, path })),
		// the virtual folders made by hand, whole -> { folderList }
		connectionFolderSet: (folderList) => call(API.connectionFolderSet, { folderList }),

		// --------------------------------------------------------------------- drives
		driveCreate: ({ name, agentId, access, setting }) => call(API.driveCreate, pick({ name, agentId, access, setting })),
		// name, setting (a patch), access, agentId: what is given is changed
		driveSet: (driveId, change) => call(API.driveSet, { driveId, ...pick(change ?? {}) }),
		driveRemove: (driveId) => call(API.driveRemove, { driveId }),
		driveCheck: (driveId) => call(API.driveCheck, { driveId }),

		// -------------------------------------------------------------------- reading
		dirList: (driveId, path = '', { cursor, limit, sort, isReverse, isHiddenShown } = {}) => call(API.dirList, of(driveId, { path, cursor, limit, sort, isReverse: isReverse || undefined, isHiddenShown: isHiddenShown || undefined })),
		entryGet: (driveId, path) => call(API.entryGet, of(driveId, { path })),
		dirCount: (driveId, path, nameList) => call(API.dirCount, of(driveId, { path, nameList })),
		fileUrlGet: (driveId, pathList, { isRefreshed = false } = {}) => call(API.fileUrlGet, of(driveId, { pathList, isRefreshed: isRefreshed || undefined })),
		thumbGet: (driveId, pathList, px) => call(API.thumbGet, of(driveId, { pathList, px })),
		textGet: (driveId, path) => call(API.textGet, of(driveId, { path })),
		fileSearch: (driveId, path, query, limit) => call(API.fileSearch, of(driveId, { path, query, limit })),

		// -------------------------------------------------- changing (a drive that is editable)
		folderCreate: (driveId, path) => call(API.folderCreate, { driveId, path }),
		textWrite: (driveId, path, text, { base, isForced, isNew } = {}) => call(API.textWrite, pick({ driveId, path, text, base, isForced: isForced || undefined, isNew: isNew || undefined })),
		entryRename: (driveId, path, nameNew) => call(API.entryRename, { driveId, path, nameNew }),
		// itemList: [{ driveId, path }], to: { driveId, path } (a folder) -> { jobId }
		entryCopy: ({ itemList, to, isMove = false, onExist }) => call(API.entryCopy, pick({ itemList, to, isMove, onExist })),
		entryDelete: (driveId, pathList) => call(API.entryDelete, { driveId, pathList }),
		uploadBegin: (driveId, path, name, size) => call(API.uploadBegin, { driveId, path, name, size }),
		uploadEnd: (driveId, uploadId, onExist) => call(API.uploadEnd, pick({ driveId, uploadId, onExist })),

		// ----------------------------------------------------------------------- jobs
		jobGet: (jobIdList) => call(API.jobGet, { jobIdList }),
		jobList: () => call(API.jobList),
		jobCancel: (jobId) => call(API.jobCancel, { jobId }),

		// ------------------------------------------------------------------ bookmarks
		bookmarkGet: () => call(API.bookmarkGet),
		bookmarkSet: (itemList, versionBase) => call(API.bookmarkSet, { itemList, versionBase }),

		// ---------------------------------------------------------------- direct mode
		// publicKey: the public half of a key the device made (base64 of its spki) -> { sealed, algorithm }
		directAccessGet: (driveId, publicKey) => call(API.directAccessGet, { driveId, publicKey }),

		// ----------------------------------------------- the public links of a folder
		linkList: ({ driveId, path } = {}) => call(API.linkList, pick({ driveId, path })),
		linkCreate: (driveId, path, { permissionList, expire, note = '' }) => call(API.linkCreate, pick({ driveId, path, permissionList, expire, note })),
		linkSet: (driveId, linkId, { permissionList, expire, note }) => call(API.linkSet, pick({ driveId, linkId, permissionList, expire, note })),
		linkRevoke: (driveId, linkId) => call(API.linkRevoke, { driveId, linkId }),
		linkRemove: (driveId, linkId) => call(API.linkRemove, { driveId, linkId }),
	};
}
