import assert from 'node:assert/strict';
import test from 'node:test';
import {
	PLACE_AGENT, PLACE_CONNECTION, PLACE_DRIVE, accessLineOf, accessOf, accessOfSource, agentSaysOf, agentStateRead, driveDirectSaysOf, driveNameOf, driveSaysOf, driveSourceListOf, folderTextOf,
	hostModeSaysOf, installStepListOf, linkFolderListOf, linkGivesTextOf, locationAddressOf, locationDraftOf, locationParamsOf, locationWhyOf, managePlaceBuild, managePlaceRead,
	manageTreeBuild, nameNextOf, refusalOf, settingDraftOf, settingPatchOf, settingSaidOf, shareNameOf, sourceAnswerOfAccess,
} from './manage-format.js';
import { legacyConnectionListOf } from '../file/file-connection.js';
import { driveIsOff, driveRemoveSaysOf } from '../file/file-drive.js';

const NAS = { name: 'nas', host: '192.168.1.10', port: 445, user: 'me', domain: '', isDirectOffered: true };
const STATE = {
	version: '1.0.0', host: { name: 'raspi5', platform: 'Linux' }, runMode: 'container', hostMode: 'ro',
	capability: { smb: { isSupported: true, why: '' }, local: { isSupported: true, isWritable: false, why: 'the machine is bound read only' }, thumb: { isSupported: true, why: '' } },
	locationList: [NAS], jobCount: { running: 1, waiting: 2 },
};

test('the place of the portal is read and built', () => {
	assert.deepEqual(managePlaceRead(''), { kind: '', id: '' });
	assert.deepEqual(managePlaceRead('agent/a1'), { kind: PLACE_AGENT, id: 'a1' });
	assert.deepEqual(managePlaceRead('/drive/d1/'), { kind: PLACE_DRIVE, id: 'd1' });
	// the connections of the account, and one thing of their tree
	assert.deepEqual(managePlaceRead('connection'), { kind: PLACE_CONNECTION, id: '' });
	assert.deepEqual(managePlaceRead('connection/connection:c1'), { kind: PLACE_CONNECTION, id: 'connection:c1' });
	assert.equal(managePlaceBuild(PLACE_CONNECTION), 'connection');
	assert.equal(managePlaceBuild(PLACE_CONNECTION, 'machine:a1'), 'connection/machine:a1');
	assert.deepEqual(managePlaceRead('vault/v1'), { kind: '', id: '' });
	assert.equal(managePlaceBuild(PLACE_DRIVE, 'd1'), 'drive/d1');
	assert.equal(managePlaceBuild('', ''), '');
});

test('the tree: an agent a folder of its drives, a drive without its agent at the top', () => {
	const tree = manageTreeBuild(
		[{ agentId: 'b', name: 'office' }, { agentId: 'a', name: 'Home' }],
		[{ driveId: 'd2', agentId: 'a', name: 'media' }, { driveId: 'd1', agentId: 'a', name: 'Data' }, { driveId: 'd3', agentId: 'gone', name: 'Old' }],
	);
	assert.deepEqual(tree.map((one) => [one.id, one.parentId]), [['agent/a', null], ['drive/d1', 'agent/a'], ['drive/d2', 'agent/a'], ['agent/b', null], ['drive/d3', null]]);
	assert.equal(tree[0].isFolder, true);
});

test('the next free name', () => {
	assert.equal(nameNextOf('Agent', []), 'Agent');
	assert.equal(nameNextOf('Agent', ['agent', 'Agent 2']), 'Agent 3');
});

test('an agent says how it is', () => {
	assert.equal(agentSaysOf({}).label, 'Never connected');
	assert.equal(agentSaysOf({ timeSeenMs: 1, isOnline: true }).label, 'Online');
	const away = agentSaysOf({ timeSeenMs: 1000, isOnline: false }, 1000 + 5 * 60 * 1000);
	assert.equal(away.label, 'Away');
	assert.match(away.says, /5 min ago/);
});

test('what an agent said of itself is read safely', () => {
	const read = agentStateRead(STATE);
	assert.equal(read.hostName, 'raspi5');
	assert.equal(read.capabilityLocal.isWritable, false);
	assert.equal(read.jobRunning, 1);
	assert.deepEqual(agentStateRead(null).locationList, []);
	assert.equal(hostModeSaysOf(read).main, 'Read only');
	assert.equal(hostModeSaysOf(agentStateRead({ capability: { local: { isSupported: true, isWritable: true } } })).main, 'Read and write');
	assert.equal(hostModeSaysOf(agentStateRead({ hostMode: 'none' })).isOn, false);
});

test('a network place as it is typed', () => {
	const draft = locationDraftOf(null);
	assert.equal(draft.port, 445);
	assert.equal(draft.isDirectOffered, true);
	assert.match(locationWhyOf(draft, { isNew: true, nameList: [] }), /name/);
	const typed = { ...draft, name: 'nas', host: '192.168.1.10', user: 'me' };
	assert.match(locationWhyOf(typed, { isNew: true, nameList: [] }), /password/);
	assert.match(locationWhyOf({ ...typed, password: 'x' }, { isNew: true, nameList: ['nas'] }), /already/);
	assert.equal(locationWhyOf({ ...typed, password: 'x' }, { isNew: true, nameList: [] }), '');
	// a place the agent keeps a password of is changed without typing it again
	assert.equal(locationWhyOf(typed, { isNew: false, nameList: ['nas'], hasPassword: true }), '');
	assert.match(locationWhyOf({ ...typed, port: 0 }, { isNew: false, hasPassword: true }), /port/);
	// no password in what is handed over unless one was typed
	assert.equal('password' in locationParamsOf(typed), false);
	assert.equal(locationParamsOf({ ...typed, password: 'x', isDirectOffered: false }).password, 'x');
	assert.equal(locationParamsOf({ ...typed, isDirectOffered: false }).isDirectOffered, false);
	assert.equal(locationAddressOf(NAS), '192.168.1.10');
	assert.equal(locationAddressOf({ host: 'nas.local', port: 1445 }), 'nas.local:1445');
	assert.equal(locationDraftOf({ ...NAS, isDirectOffered: false }).isDirectOffered, false);
});

const AGENT = { agentId: 'a1', name: 'raspi 5', isOnline: true, state: STATE };
const CONNECTION = { connectionId: 'c1', agentId: 'a1', name: 'NAS', folder: '', kind: 'smb', host: '192.168.1.10', port: 445, user: 'me', domain: '', isDirectOffered: true, state: { state: 'ready' } };
const FTP = { connectionId: 'c2', agentId: 'a1', name: 'Scanner', folder: 'office', kind: 'ftp', host: '192.168.1.9', port: 2121, user: 'scan', security: 'tls', state: { state: 'secretNeeded' } };

test('what an access point may lie on: the connections, then the machine of every agent', () => {
	const sourceList = driveSourceListOf({ agentList: [AGENT], connectionList: [CONNECTION, FTP] });
	assert.deepEqual(sourceList.map((one) => one.id), ['conn:c1', 'conn:c2', 'local:a1']);
	assert.equal(sourceList[0].isDisabled, false);
	assert.equal(sourceList[0].says, 'SMB · //192.168.1.10 · me');
	assert.equal(sourceList[0].state.label, 'Ready');
	// a kind the agent says nothing of is one its version does not know: greyed, saying so
	assert.equal(sourceList[1].isDisabled, true);
	assert.match(sourceList[1].why, /version before FTP/);
	assert.equal(sourceList[2].isDisabled, false);
	assert.match(sourceList[2].says, /does not write it/);
	// an agent that is away looks into nothing; one installed without its machine has no folder to give
	const away = driveSourceListOf({ agentList: [{ ...AGENT, isOnline: false }], connectionList: [CONNECTION] });
	assert.deepEqual(away.map((one) => one.isDisabled), [true, true]);
	assert.match(away[0].why, /away/);
	const bare = driveSourceListOf({ agentList: [{ ...AGENT, state: { capability: { local: { isSupported: false, why: 'installed without its machine' } } } }], connectionList: [] });
	assert.equal(bare[0].why, 'installed without its machine');
	// a space of the version before: the places its agents know stand for the connections, named by their names
	const legacy = driveSourceListOf({ agentList: [AGENT], connectionList: legacyConnectionListOf([AGENT]) });
	assert.deepEqual(legacy.map((one) => [one.id, one.location]), [['conn:place:a1:nas', 'nas'], ['local:a1', '']]);
});

test('the access of an access point, and where it lies in a line', () => {
	const [smb, ftp, local] = driveSourceListOf({ agentList: [AGENT], connectionList: [CONNECTION, FTP] });
	assert.equal(shareNameOf(' /Data/ '), 'Data');
	// of an smb connection the first name walked is the share
	assert.deepEqual(accessOfSource(smb, ['/Data/', 'a', 'b']), { kind: 'smb', connectionId: 'c1', share: 'Data', path: 'a/b' });
	assert.deepEqual(accessOfSource(smb, ['Data']), { kind: 'smb', connectionId: 'c1', share: 'Data', path: '' });
	assert.deepEqual(accessOfSource(ftp, ['incoming']), { kind: 'ftp', connectionId: 'c2', path: 'incoming' });
	assert.deepEqual(accessOfSource(ftp, []), { kind: 'ftp', connectionId: 'c2', path: '' });
	assert.deepEqual(accessOfSource(local, ['srv', 'files']), { kind: 'local', path: '/srv/files' });
	const [place] = driveSourceListOf({ agentList: [AGENT], connectionList: legacyConnectionListOf([AGENT]) });
	assert.deepEqual(accessOfSource(place, ['Data', 'a']), { kind: 'smb', location: 'nas', share: 'Data', path: 'a' });
	// a drive bound again starts at what it lies on
	assert.deepEqual(sourceAnswerOfAccess({ kind: 'smb', connectionId: 'c1', share: 'Data', path: 'a/b' }, 'a1', [CONNECTION]), { sourceId: 'conn:c1', partList: ['Data', 'a', 'b'] });
	assert.deepEqual(sourceAnswerOfAccess({ kind: 'ftp', connectionId: 'c2', path: 'x' }, 'a1', [FTP]), { sourceId: 'conn:c2', partList: ['x'] });
	assert.deepEqual(sourceAnswerOfAccess({ kind: 'smb', location: 'nas', share: 'Data', path: '' }, 'a1', legacyConnectionListOf([AGENT])), { sourceId: 'conn:place:a1:nas', partList: ['Data'] });
	assert.deepEqual(sourceAnswerOfAccess({ kind: 'local', path: '/srv/files' }, 'a1', []), { sourceId: 'local:a1', partList: ['srv', 'files'] });
	assert.deepEqual(sourceAnswerOfAccess({ kind: 'smb', connectionId: 'gone', share: 'Data', path: '' }, 'a1', []), { sourceId: '', partList: [] });
	assert.equal(accessLineOf({ kind: 'smb', connectionId: 'c1', share: 'Data', path: 'a/b' }, [CONNECTION]), '//192.168.1.10/Data/a/b');
	assert.equal(accessLineOf({ kind: 'ftp', connectionId: 'c2', path: 'incoming' }, [CONNECTION, FTP]), 'ftps://192.168.1.9:2121/incoming');
	assert.equal(accessLineOf({ kind: 'smb', location: 'nas', share: 'Data', path: 'a/b' }, [NAS]), '//192.168.1.10/Data/a/b');
	assert.equal(accessLineOf({ kind: 'smb', location: 'nas', share: 'Data', path: '' }, []), 'the connection nas/Data');
	assert.equal(accessLineOf({ kind: 'smb', connectionId: 'gone', share: 'Data', path: '' }, []), 'a connection that is no longer there/Data');
	assert.equal(accessLineOf({ kind: 'local', path: '/srv/files' }), '/srv/files on the machine');
	assert.equal(driveNameOf({ kind: 'smb', share: 'Data', path: '' }), 'Data');
	assert.equal(driveNameOf({ kind: 'smb', share: 'Data', path: 'a/Films' }), 'Films');
	assert.equal(driveNameOf({ kind: 'local', path: '/srv/files' }), 'files');
	assert.equal(driveNameOf({ kind: 'nfs', connectionId: 'c', path: '' }, 'Backup'), 'Backup');
});

test('a drive says how it is', () => {
	assert.equal(driveSaysOf({ isAgentOnline: false, state: { state: 'ready' } }).label, 'Agent away');
	assert.equal(driveSaysOf({ isAgentOnline: true, state: { state: 'ready' } }).label, 'Ready');
	const unreached = driveSaysOf({ isAgentOnline: true, state: { state: 'unreached', message: 'the share does not answer' } });
	assert.equal(unreached.tone, 'error');
	assert.equal(unreached.says, 'the share does not answer');
	assert.equal(driveSaysOf({ isAgentOnline: true, state: { state: 'unknown' } }).label, 'Not looked at yet');
	assert.deepEqual(settingPatchOf({ isEditable: true }, {}), { isEditable: true });
	assert.deepEqual(settingPatchOf({ isEditable: true }, { isEditable: true }), {});
});

test('a drive turned off: its state, its draft, what is said of it, what removing one says', () => {
	const off = { isAgentOnline: true, state: { state: 'disabled' }, setting: { isEditable: true, isDisabled: true }, access: { kind: 'smb', location: 'nas' }, direct: null };
	assert.equal(driveIsOff(off), true);
	assert.equal(driveIsOff({ setting: { isEditable: true } }), false);
	assert.equal(driveIsOff(null), false);
	// off is said before anything of its agent
	assert.equal(driveSaysOf(off).label, 'Off');
	assert.equal(driveSaysOf({ ...off, isAgentOnline: false }).label, 'Off');
	assert.match(driveSaysOf(off).says, /public links open nothing/);
	assert.equal(driveDirectSaysOf(off).main, 'Not while it is off');
	// a row written before the key was there is in use
	assert.deepEqual(settingDraftOf({ isEditable: true }), { isEditable: true, isDisabled: false });
	assert.deepEqual(settingPatchOf({ isEditable: true, isDisabled: true }, { isEditable: true }), { isDisabled: true });
	assert.deepEqual(settingPatchOf({ isEditable: false, isDisabled: false }, off.setting), { isEditable: false, isDisabled: false });
	assert.match(settingSaidOf({ isDisabled: true }), /turned off/);
	assert.match(settingSaidOf({ isDisabled: false, isEditable: true }), /in use again.*editable/);
	assert.match(refusalOf({ code: -8, message: 'x', data: { reason: 'driveDisabled' } }).text, /turned off/);
	// one question for both portals: what goes with a drive, what stays
	assert.match(driveRemoveSaysOf(), /with its public links: every device stops listing it; bookmarks of its folders lead nowhere\. Its connection stays\. Nothing on the disk is touched/);
	assert.match(driveRemoveSaysOf({ linkCount: 2, bookmarkCount: 1 }), /with its 2 public links: every device stops listing it; the bookmark of a folder of it leads nowhere/);
	assert.match(driveRemoveSaysOf({ linkCount: 0, bookmarkCount: 0 }), /^The file access point is removed from your account: every device stops listing it\. Its connection stays\. Nothing on the disk is touched/);
});

test('direct mode of a drive', () => {
	assert.equal(driveDirectSaysOf({ access: { kind: 'local', path: '/srv' } }).main, 'Not for this access point');
	// a phone asks an smb disk itself, no other kind of connection
	assert.match(driveDirectSaysOf({ access: { kind: 'ftp', connectionId: 'c2', path: '' } }).sub, /another kind of connection/);
	assert.equal(driveDirectSaysOf({ access: { kind: 'smb', location: 'nas' }, direct: null }).main, 'Not known yet');
	assert.equal(driveDirectSaysOf({ access: { kind: 'smb', location: 'nas' }, direct: { host: '192.168.1.10', isOffered: false } }).main, 'Not offered');
	const on = driveDirectSaysOf({ access: { kind: 'smb', location: 'nas' }, direct: { host: '192.168.1.10', isOffered: true } });
	assert.equal(on.isOn, true);
	assert.match(on.sub, /192\.168\.1\.10/);
});

test('the links of a drive, a folder each', () => {
	const linkList = [
		{ linkId: 'l1', target: { driveId: 'd', path: 'b' }, state: 'active', permissionList: ['read', 'deep'] },
		{ linkId: 'l2', target: { driveId: 'd', path: '' }, state: 'revoked', permissionList: ['read'] },
		{ linkId: 'l3', target: { driveId: 'd', path: '/b/' }, state: 'expired', permissionList: ['read'] },
	];
	const folderList = linkFolderListOf(linkList);
	assert.deepEqual(folderList.map((one) => [one.path, one.linkList.length, one.countActive]), [['', 1, 0], ['b', 2, 1]]);
	assert.equal(linkGivesTextOf(linkList[0]), 'Its subfolders too');
	assert.equal(linkGivesTextOf(linkList[1]), 'This folder');
	assert.equal(folderTextOf(''), '/ (the whole access point)');
	assert.equal(folderTextOf('a/b'), '/a/b');
});

test('installing an agent: the token in both commands, the name of the machine from its name', () => {
	const stepList = installStepListOf('tok123', 'Raspi 5');
	assert.equal(stepList.length, 2);
	assert.match(stepList[0].code, /agent_send\.py raspi-5 install --token-stdin <<< 'tok123'/);
	assert.match(stepList[1].code, /join tok123/);
});

test('a refusal in words, and what a requirement says of the account', () => {
	assert.equal(refusalOf({ code: 0 }).text, '');
	assert.match(refusalOf({ code: -4, message: 'x', data: { reason: 'agentAway' } }).text, /away/);
	assert.equal(refusalOf({ code: -4, message: 'the share does not answer', data: { reason: 'driveUnreached' } }).text, 'the share does not answer');
	assert.match(refusalOf({ code: -9, message: '' }).text, /not reached/);
	assert.equal(accessOf({ state: { status: 'met' } }), null);
	assert.equal(accessOf({ state: { status: 'noInstance' } }), null);
	assert.match(accessOf({ state: { status: 'signedOut' } }).title, /Sign in/);
	assert.equal(accessOf({ state: { status: 'down' } }).isError, true);
	assert.equal(accessOf(undefined).isError, true);
});
