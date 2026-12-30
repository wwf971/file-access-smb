import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FileStore } from '@file-remote/comp-mdx/file/FileStore.js';
import { OWNER_ANYONE } from '@file-remote/comp-mdx/file/file-keep.js';
import { REASON_ACCOUNT_NOT_ALLOWED, accountApiBuild, ownerOf } from '../device-start.js';

// The order the app starts in (../device-start.js; it lies here because the tests of this folder are the
// ones `npm test` runs): the desk is there before anything is asked, the space of the account is looked
// for once by the first request, and what the phone kept of the drives is drawn meanwhile. The auth store
// and the backend are made up; the store, the api and spaceEnsure are the real ones.

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const ok = (data = {}) => ({ code: 0, message: '', data });

function keepMake() {
	const byKey = new Map();
	return { byKey, get: (key) => byKey.get(key) ?? undefined, set: (key, value) => { if (value === undefined) byKey.delete(key); else byKey.set(key, JSON.parse(JSON.stringify(value))); } };
}

const drive = (driveId, name) => ({
	driveId, name, agentId: 'a1', access: { kind: 'smb', location: 'nas', share: name, path: '' }, setting: { isEditable: true, isDisabled: false }, timeCreatedMs: 0,
	isAgentOnline: true, isEditable: true, state: { state: 'ready', message: '' }, direct: { kind: 'smb', host: '192.168.1.10', port: 445, share: name, path: '', user: 'me', domain: '', isOffered: true },
});

// the backend service subsystem, made up: what was asked in which order, each answer late
function backendMake({ delayMs = 15 } = {}) {
	const backend = {
		log: [], delayMs, driveList: [drive('d1', 'Data'), drive('d2', 'media')], instanceAnswerList: [],
		async instanceOfTemplateEnsure() {
			backend.log.push('space');
			await wait(backend.delayMs);
			return backend.instanceAnswerList.shift() ?? ok({ serviceId: 'svc1' });
		},
		async apiCall(_target, api) {
			backend.log.push(api);
			await wait(backend.delayMs);
			if (api === 'spaceGet') return ok({ agentList: [{ agentId: 'a1', name: 'raspi 5', isOnline: true }], driveList: backend.driveList, timeMs: Date.now() });
			if (api === 'bookmarkGet') return ok({ itemList: [], version: 1 });
			if (api === 'jobList') return ok({ jobList: [] });
			return { code: -1, message: `not made up: ${api}`, data: null };
		},
		jobGet: async () => ok({}),
	};
	return backend;
}

function authMake({ subject = 'u1', isSignedIn = true } = {}) {
	const auth = {
		isSignedIn, name: 'Tester', identity: isSignedIn ? { subject } : null, log: [],
		credentialGet: async (_ref, option) => { auth.log.push(option?.isFresh ? 'tokenFresh' : 'token'); return ok({ token: 't' }); },
		policyTake: async (policy) => { auth.log.push(`policy ${policy}`); return ok({}); },
	};
	return auth;
}

function deskMake({ auth, backend, keep, account = { isAsked: true }, host = {} }) {
	const api = accountApiBuild({ authStore: auth, serviceStore: backend, account, policy: 'file-remote', appName: 'File Remote', where: 'file-remote.example' });
	const deviceHost = { drive: { driveId: 'device', name: 'This phone' }, source: { kind: 'direct', dirList: async () => ok({ entryList: [{ name: 'Download', isDir: true, size: 0, mtimeMs: 1 }], cursor: null, total: 1 }) }, accessGet: async () => ok({ isGranted: true }) };
	const store = new FileStore({ api, host: { kind: 'device', directHost: null, deviceHost, keep, fileSave: async () => ok(), linkUrlBuild: () => '', backListen: () => () => {}, account: auth.isSignedIn ? { name: auth.name, signOut: () => {} } : null, ...host } });
	store.open({ owner: ownerOf(auth, account) });
	return store;
}

test('whose drives the phone keeps', () => {
	assert.equal(ownerOf(authMake({ subject: 'u9' }), { isAsked: true }), 'u9');
	assert.equal(ownerOf(authMake({ isSignedIn: false }), { isAsked: true }), '');
	assert.equal(ownerOf(authMake({ isSignedIn: false }), { isAsked: null }), '', 'not known yet: nobody');
	assert.equal(ownerOf(authMake({ isSignedIn: false }), { isAsked: false }), OWNER_ANYONE);
	assert.equal(ownerOf(null, { isAsked: false }), OWNER_ANYONE, 'the made-up backend');
});

test('the desk is there before anything is asked; the space is looked for once, by the first request', async () => {
	const keep = keepMake();
	const backend = backendMake();
	const store = deskMake({ auth: authMake(), backend, keep });
	// the first start ever: nothing kept, nothing asked, and the phone itself is listed and entered
	assert.equal(store.isOpen, true);
	assert.deepEqual(backend.log, [], 'no request to draw the desk');
	assert.deepEqual(store.driveList.map((one) => one.driveId), ['device']);
	assert.equal(store.spaceState, 'reading');
	const loading = store.load();
	store.start();
	store.go({ driveId: 'device', path: '' });
	while (store.folderActive?.status !== 'ready') await wait(1);
	assert.equal(store.status, 'loading', 'This phone is entered while the space is still looked for');
	assert.deepEqual(backend.log, ['space'], 'one lookup, whatever waits for it (the space, the bookmarks, the jobs)');
	await loading;
	await wait(40);
	assert.equal(backend.log.filter((one) => one === 'space').length, 1);
	assert.deepEqual([...backend.log].sort(), ['bookmarkGet', 'jobList', 'space', 'spaceGet']);
	assert.deepEqual(store.driveList.map((one) => one.driveId), ['d1', 'd2', 'device']);
	store.stop();

	// the next start: the drives stand at once, before the space is even looked for, then the answer
	backend.log.length = 0;
	backend.driveList = [drive('d1', 'Data')];
	const next = deskMake({ auth: authMake(), backend, keep });
	assert.deepEqual(backend.log, []);
	assert.deepEqual(next.driveList.map((one) => one.name), ['Data', 'media', 'This phone']);
	assert.equal(next.spaceState, 'kept');
	await next.load();
	assert.deepEqual(next.driveList.map((one) => one.name), ['Data', 'This phone'], 'the one removed elsewhere is gone');
	assert.equal(next.spaceState, 'ready');
});

test('nobody signed in: the desk without an account, the backend not asked; another account: nothing of the first', async () => {
	const keep = keepMake();
	const backend = backendMake();
	const first = deskMake({ auth: authMake({ subject: 'u1' }), backend, keep });
	await first.load();
	assert.equal(keep.get('drive').owner, 'u1');
	backend.log.length = 0;
	const signedOut = deskMake({ auth: authMake({ isSignedIn: false }), backend, keep, account: { isAsked: null }, host: { signIn: () => {} } });
	assert.equal(keep.get('drive'), undefined, 'what was kept of the account is dropped');
	assert.deepEqual(signedOut.driveList.map((one) => one.driveId), ['device']);
	await signedOut.load();
	assert.deepEqual(backend.log, [], 'nothing is asked of the backend');
	assert.equal(signedOut.spaceState, 'signedOut');
	signedOut.go({ driveId: 'device', path: '' });
	while (signedOut.folderActive?.status !== 'ready') await wait(1);
	// a backend that signs nobody in is asked without an account
	const open = deskMake({ auth: authMake({ isSignedIn: false }), backend, keep, account: { isAsked: false }, host: { signIn: undefined } });
	await open.load();
	assert.equal(open.spaceState, 'ready');
	assert.equal(keep.get('drive').owner, OWNER_ANYONE);
	// another account signs in on the phone
	const other = deskMake({ auth: authMake({ subject: 'u2' }), backend, keep });
	assert.deepEqual(other.driveList.map((one) => one.driveId), ['device']);
	assert.equal(other.spaceState, 'reading');
});

test('an account refused a space takes the policy of the product once; still refused, the place of the drives says so', async () => {
	const backend = backendMake();
	const auth = authMake();
	const refused = { code: -8, message: 'the account holds no role of the product', data: null };
	backend.instanceAnswerList = [refused, refused, refused];
	const store = deskMake({ auth, backend, keep: keepMake() });
	await store.load();
	assert.deepEqual(auth.log, ['tokenFresh', 'policy file-remote']);
	assert.equal(store.spaceState, 'failed');
	assert.equal(store.refusal.reason, REASON_ACCOUNT_NOT_ALLOWED);
	assert.equal(store.refusal.text, 'The account Tester may not use File Remote: the account holds no role of the product. An account is given it by registering at file-remote.example, or by whoever runs it.');
	// the role given meanwhile: Try again finds the space
	await store.load();
	assert.equal(store.spaceState, 'ready');
});
