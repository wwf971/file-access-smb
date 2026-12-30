import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CONNECTION_KIND_LIST, TREE_CONNECTION, TREE_FOLDER, TREE_MACHINE, accessWhereOf, capabilityOfKind, checkSaysOf, connectionAccountOf, connectionAddressOf, connectionDraftKindSet, connectionDraftOf, connectionFieldsOf,
	connectionHasSecret, connectionKindOf, connectionNameDefaultOf, connectionOfAccess, connectionParamsOf, connectionPatchOf, connectionSaysOf, connectionTreeBuild, connectionWhyOf, driveListOfConnection,
	driveListOfMachine, folderAddOf, folderAllListOf, folderMoveOf, folderNameNextOf, folderNameWhy, folderNormalize, folderRemoveOf, legacyConnectionListOf, treeIdOf, treeIdRead, treeLeafListUnder,
} from './file-connection.js';

const NAS = { connectionId: 'c1', agentId: 'a1', name: 'NAS', folder: 'home', kind: 'smb', host: '192.168.1.10', port: 445, user: 'me', domain: '', isDirectOffered: true, state: { state: 'ready', message: '' } };
const FTP = { connectionId: 'c2', agentId: 'a1', name: 'Scanner', folder: 'office/old', kind: 'ftp', host: '192.168.1.9', port: 2121, user: 'scan', security: 'tls', state: { state: 'secretNeeded', message: '' } };
const DAV = { connectionId: 'c3', agentId: 'a2', name: 'Docs', folder: '', kind: 'webdav', url: 'https://dav.example/files/', user: 'me', state: { state: 'unreached', message: 'timed out' } };
const NFS = { connectionId: 'c4', agentId: 'a1', name: 'Backup', folder: '', kind: 'nfs', host: 'nas.local', export: '/volume1/backup', version: 4, state: { state: 'unknown' } };

test('the kinds: the fields of each, whether it has an account, whether a share lies between it and a folder', () => {
	assert.deepEqual(CONNECTION_KIND_LIST, ['smb', 'ftp', 'webdav', 'nfs']);
	assert.deepEqual(connectionKindOf('smb').fieldList, ['host', 'port', 'user', 'domain']);
	assert.equal(connectionKindOf('smb').hasShare, true);
	assert.equal(connectionKindOf('ftp').hasShare, false);
	assert.equal(connectionKindOf('nfs').hasSecret, false);
	assert.equal(connectionKindOf('local'), null);
	// what the machine of an agent can do: said by its capability; an agent that says nothing of a kind is of the version before
	const state = { capability: { smb: { isSupported: true, why: '' }, nfs: { isSupported: false, why: 'no nfs client' } } };
	assert.deepEqual(capabilityOfKind(state, 'smb'), { isSupported: true, why: '' });
	assert.deepEqual(capabilityOfKind(state, 'nfs'), { isSupported: false, why: 'no nfs client' });
	assert.match(capabilityOfKind(state, 'ftp').why, /version before FTP/);
	assert.equal(capabilityOfKind(null, 'smb').isSupported, false);
});

test('a connection as it is typed: what is missing said in a sentence, the fields of its kind alone handed on, never a password', () => {
	const draft = connectionDraftOf('smb');
	assert.equal(draft.port, 445);
	assert.equal(draft.isDirectOffered, true);
	assert.equal('password' in draft, false);
	assert.match(connectionWhyOf(draft, { isNameNeeded: false }), /address of the machine/);
	assert.match(connectionWhyOf({ ...draft, host: 'a/b' }, { isNameNeeded: false }), /no slash/);
	assert.match(connectionWhyOf({ ...draft, host: '192.168.1.10' }, { isNameNeeded: false }), /account/);
	assert.match(connectionWhyOf({ ...draft, host: '192.168.1.10', user: 'me', port: 0 }, { isNameNeeded: false }), /port/);
	const typed = { ...draft, host: ' 192.168.1.10 ', user: 'me' };
	assert.equal(connectionWhyOf(typed, { isNameNeeded: false }), '');
	assert.match(connectionWhyOf(typed), /name/);
	assert.match(connectionWhyOf({ ...typed, name: 'x'.repeat(65) }), /64/);
	assert.deepEqual(connectionFieldsOf(typed), { host: '192.168.1.10', port: 445, user: 'me', domain: '' });
	assert.equal(connectionNameDefaultOf(typed), '192.168.1.10');
	// what the service is handed: a name by itself where none is typed, the folder, direct mode of smb alone
	assert.deepEqual(connectionParamsOf(typed, { agentId: 'a1', folder: ' home / disks ' }), { agentId: 'a1', name: '192.168.1.10', folder: 'home/disks', kind: 'smb', host: '192.168.1.10', port: 445, user: 'me', domain: '', isDirectOffered: true });
	// ftp: its port follows the kind unless one was typed; an account is not asked for (anonymous)
	const ftp = connectionDraftKindSet(typed, 'ftp');
	assert.equal(ftp.port, 21);
	assert.equal(connectionDraftKindSet({ ...typed, port: 4455 }, 'ftp').port, 4455);
	assert.equal(connectionWhyOf({ ...ftp, user: '' }, { isNameNeeded: false }), '');
	assert.deepEqual(connectionParamsOf({ ...ftp, security: 'tls' }, { agentId: 'a1' }), { agentId: 'a1', name: '192.168.1.10', folder: '', kind: 'ftp', host: '192.168.1.10', port: 21, user: 'me', security: 'tls' });
	// webdav: an address that begins with http(s)://
	const dav = connectionDraftOf('webdav');
	assert.match(connectionWhyOf(dav, { isNameNeeded: false }), /web address/);
	assert.match(connectionWhyOf({ ...dav, url: 'dav.example/files' }, { isNameNeeded: false }), /http:\/\/ or https:\/\//);
	assert.deepEqual(connectionFieldsOf({ ...dav, url: 'https://dav.example/files/', user: 'me' }), { url: 'https://dav.example/files', user: 'me' });
	assert.equal(connectionNameDefaultOf({ ...dav, url: 'https://dav.example/files/' }), 'dav.example');
	// nfs: the folder the server gives out, no account, version 3 unless said
	const nfs = connectionDraftOf('nfs');
	assert.match(connectionWhyOf({ ...nfs, host: 'nas.local' }, { isNameNeeded: false }), /gives out/);
	assert.deepEqual(connectionFieldsOf({ ...nfs, host: 'nas.local', export: 'volume1/backup/' }), { host: 'nas.local', export: '/volume1/backup', version: 3 });
	assert.equal(connectionNameDefaultOf({ ...nfs, host: 'nas.local', export: '/volume1/backup' }), 'nas.local backup');
	// the patch of a draft against the connection as it is: what differs, alone
	assert.deepEqual(connectionPatchOf(connectionDraftOf('smb', NAS), NAS), {});
	assert.deepEqual(connectionPatchOf({ ...connectionDraftOf('smb', NAS), host: 'nas.local', isDirectOffered: false, name: ' NAS 2 ' }, NAS), { name: 'NAS 2', host: 'nas.local', isDirectOffered: false });
});

test('a connection as it is said: where it leads, the account, its state in a word, what a check answered', () => {
	assert.equal(connectionAddressOf(NAS), '//192.168.1.10');
	assert.equal(connectionAddressOf({ ...NAS, port: 1445 }), '//192.168.1.10:1445');
	assert.equal(connectionAddressOf(FTP), 'ftps://192.168.1.9:2121');
	assert.equal(connectionAddressOf(DAV), 'https://dav.example/files');
	assert.equal(connectionAddressOf(NFS), 'nas.local:/volume1/backup');
	assert.equal(connectionAccountOf(NAS), 'me');
	assert.equal(connectionAccountOf({ ...NAS, domain: 'HOME' }), 'HOME\\me');
	assert.equal(connectionAccountOf(NFS), 'no account');
	assert.equal(connectionSaysOf(NAS).label, 'Ready');
	assert.equal(connectionSaysOf(FTP).label, 'Password needed');
	// a password that is missing is said whether its agent answers or not
	assert.equal(connectionSaysOf(FTP, { isAgentOnline: false }).label, 'Password needed');
	assert.equal(connectionSaysOf(NAS, { isAgentOnline: false }).label, 'Agent away');
	assert.deepEqual([connectionSaysOf(DAV).label, connectionSaysOf(DAV).says], ['Not reached', 'timed out']);
	assert.equal(connectionSaysOf(NFS).label, 'Not tried yet');
	assert.equal(connectionSaysOf({ ...NFS, state: { state: 'notSupported', message: 'no nfs client' } }).says, 'no nfs client');
	assert.equal(connectionHasSecret(NAS), true);
	assert.equal(connectionHasSecret(FTP), false);
	assert.equal(connectionHasSecret(NFS), null);
	assert.equal(connectionHasSecret({ ...DAV, hasSecret: true }), true);
	// a check: reached with its shares, or what is wrong in a sentence
	const reached = checkSaysOf({ code: 0, message: '', data: { isReached: true, message: '', detail: '', shareList: [{ name: 'Data' }, { name: 'media' }] } });
	assert.deepEqual([reached.isReached, reached.shareList, reached.text], [true, ['Data', 'media'], 'Reached. It shares 2 folders: Data, media.']);
	assert.equal(checkSaysOf({ code: 0, data: { isReached: true } }).text, 'Reached.');
	const refused = checkSaysOf({ code: 0, data: { isReached: false, message: 'STATUS_LOGON_FAILURE', detail: 'accountRefused' } });
	assert.deepEqual([refused.isReached, refused.detail], [false, 'accountRefused']);
	assert.match(refused.text, /account or the password was refused/);
	assert.match(checkSaysOf({ code: 0, data: { isReached: false, message: 'timed out', detail: 'hostUnreached' } }).text, /Nothing answers at that address.*\(timed out\)/);
	assert.match(checkSaysOf({ code: 0, data: { isReached: false, detail: 'secretNeeded' } }).text, /keeps no password/);
	// a detail this page does not know: what the agent said; a refusal (the agent away): the caller's words
	assert.equal(checkSaysOf({ code: 0, data: { isReached: false, message: 'certificate expired', detail: 'somethingNew' } }).text, 'certificate expired');
	assert.equal(checkSaysOf({ code: -4, message: 'away', data: { reason: 'agentAway' } }, { refusalText: 'The agent at home does not answer.' }).text, 'The agent at home does not answer.');
});

test('what lies on a connection; a space of the version before: the places its agents know stand for the connections', () => {
	const driveList = [
		{ driveId: 'd1', name: 'media', agentId: 'a1', access: { kind: 'smb', connectionId: 'c1', share: 'media', path: 'films' } },
		{ driveId: 'd2', name: 'Data', agentId: 'a1', access: { kind: 'smb', connectionId: 'c1', share: 'Data', path: '' } },
		{ driveId: 'd3', name: 'scan', agentId: 'a1', access: { kind: 'local', path: '/srv/scan' } },
		{ driveId: 'd4', name: 'old', agentId: 'a1', access: { kind: 'smb', location: 'nas', share: 'x', path: '' } },
		{ driveId: 'device', name: 'This phone', isDevice: true },
	];
	assert.deepEqual(driveListOfConnection(NAS, driveList).map((one) => one.name), ['Data', 'media']);
	assert.deepEqual(driveListOfMachine('a1', driveList).map((one) => one.name), ['scan']);
	assert.equal(connectionOfAccess(driveList[0].access, 'a1', [NAS, FTP]), NAS);
	assert.equal(connectionOfAccess(driveList[2].access, 'a1', [NAS]), null);
	assert.equal(accessWhereOf(driveList[0].access), 'media/films');
	assert.equal(accessWhereOf({ kind: 'ftp', connectionId: 'c2', path: '' }), 'its root');
	assert.equal(accessWhereOf({ kind: 'nfs', connectionId: 'c4', path: 'daily' }), '/daily');
	const legacyList = legacyConnectionListOf([{ agentId: 'a1', name: 'raspi', state: { locationList: [{ name: 'nas', host: '192.168.1.10', port: 445, user: 'me', isDirectOffered: false, hasPassword: true }] } }, { agentId: 'a2', name: 'x', state: null }]);
	assert.deepEqual(legacyList.map((one) => [one.connectionId, one.isLegacy, one.kind, one.location, one.isDirectOffered, one.hasPassword]), [['place:a1:nas', true, 'smb', 'nas', false, true]]);
	// a drive of the version before names its place by its name
	assert.equal(connectionOfAccess(driveList[3].access, 'a1', legacyList), legacyList[0]);
	assert.deepEqual(driveListOfConnection(legacyList[0], driveList).map((one) => one.name), ['old']);
});

test('the virtual folders: made, renamed and put into another with what they hold, removed without losing anything', () => {
	const state = { folderList: ['office', 'office/old', 'empty'], connectionList: [NAS, FTP, DAV, NFS] };
	assert.equal(folderNormalize(' a / b //c/ '), 'a/b/c');
	assert.deepEqual(folderAllListOf(state.folderList, state.connectionList), ['empty', 'home', 'office', 'office/old']);
	assert.match(folderNameWhy(''), /name/);
	assert.match(folderNameWhy('a/b'), /slash/);
	assert.equal(folderNameNextOf('', ['Folder', 'office']), 'Folder 2');
	assert.equal(folderNameNextOf('office', ['Folder', 'office']), 'Folder');
	// made by hand, so an empty one exists; a name that is there is refused, and a folder six deep
	assert.deepEqual(folderAddOf(state, 'office/new').folderList, ['empty', 'office', 'office/new', 'office/old']);
	assert.match(folderAddOf(state, 'Home').why, /already/);
	assert.match(folderAddOf(state, 'a/b/c/d/e/f').why, /5 deep/);
	// renamed: the connections in it follow, and it is kept by hand under its new name
	const renamed = folderMoveOf(state, 'office', 'work');
	assert.deepEqual(renamed.folderList, ['empty', 'work', 'work/old']);
	assert.deepEqual(renamed.changeList, [{ connectionId: 'c2', folder: 'work/old' }]);
	// put into another folder; never into itself, never onto a name that is there, never deeper than five
	assert.deepEqual(folderMoveOf(state, 'office', 'home/office').changeList, [{ connectionId: 'c2', folder: 'home/office/old' }]);
	assert.match(folderMoveOf(state, 'office', 'office/old/office').why, /into itself/);
	assert.match(folderMoveOf(state, 'office', 'home').why, /already/);
	assert.match(folderMoveOf(state, 'office', 'a/b/c/d/office').why, /5 deep/);
	// a folder a connection alone made exist is kept by hand once it is moved (it would vanish with its last connection else)
	assert.deepEqual(folderMoveOf(state, 'home', 'house').folderList, ['empty', 'house', 'office', 'office/old']);
	// removed: what it holds stands in the folder above
	const removed = folderRemoveOf(state, 'office');
	assert.deepEqual(removed.folderList, ['empty', 'old']);
	assert.deepEqual(removed.changeList, [{ connectionId: 'c2', folder: 'old' }]);
	assert.deepEqual(folderRemoveOf(state, 'home'), { folderList: ['empty', 'office', 'office/old'], changeList: [{ connectionId: 'c1', folder: '' }] });
});

test('the tree: folders first, the connections in them by name, an item per agent for the folders of its machine', () => {
	const agentList = [
		{ agentId: 'a1', name: 'raspi', isOnline: true, state: { capability: { local: { isSupported: true } } } },
		{ agentId: 'a2', name: 'office', isOnline: true, state: { capability: { local: { isSupported: false } } } },
	];
	const driveList = [{ driveId: 'd3', name: 'scan', agentId: 'a2', access: { kind: 'local', path: '/srv/scan' } }];
	const itemList = connectionTreeBuild({ connectionList: [NAS, FTP, DAV, NFS], folderList: ['office', 'empty'], agentList, driveList });
	assert.deepEqual(itemList.map((item) => [item.id, item.parentId, item.name]), [
		['folder:empty', null, 'empty'], ['folder:home', null, 'home'], ['folder:office', null, 'office'], ['folder:office/old', 'folder:office', 'old'],
		['connection:c4', null, 'Backup'], ['connection:c3', null, 'Docs'], ['connection:c1', 'folder:home', 'NAS'], ['connection:c2', 'folder:office/old', 'Scanner'],
		// a machine that may hold none, and holds one all the same, is listed too
		['machine:a2', null, "Folders of office's machine"], ['machine:a1', null, "Folders of raspi's machine"],
	]);
	// a folder that holds nothing is drawn without an arrow, and takes what is let go on it
	assert.deepEqual(itemList.filter((item) => item.kind === TREE_FOLDER).map((item) => [item.path, item.isFolder, item.isTaking]), [['empty', false, true], ['home', true, false], ['office', true, false], ['office/old', true, false]]);
	assert.deepEqual(itemList.filter((item) => item.kind === TREE_CONNECTION).length, 4);
	assert.deepEqual(itemList.filter((item) => item.kind === TREE_MACHINE).map((item) => item.thing.agentId), ['a2', 'a1']);
	assert.deepEqual(treeLeafListUnder(itemList, 'folder:office').map((item) => item.id), ['connection:c2']);
	assert.deepEqual(treeLeafListUnder(itemList, 'folder:empty'), []);
	assert.deepEqual(treeIdRead(treeIdOf(TREE_CONNECTION, 'place:a1:nas')), { kind: 'connection', key: 'place:a1:nas' });
});
