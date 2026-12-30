import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CONNECTION_FILE_EXTENSION, STATE_DIFFERS, STATE_NEW, STATE_SAME, connectionFileOf, connectionFileRead, connectionFileStemOf, connectionFileTextOf, importAgentIdOf, importNameOf, importRowOf,
} from './file-connection-file.js';

const NAS = { connectionId: 'c1', agentId: 'a1', name: 'NAS at home', folder: 'home', kind: 'smb', host: '192.168.1.10', port: 445, user: 'someone', domain: '', isDirectOffered: true, state: { state: 'ready' } };
const AGENT = { agentId: 'a1', name: 'raspi5', isOnline: true };
const DRIVE = { driveId: 'd1', name: 'Data', agentId: 'a1', access: { kind: 'smb', connectionId: 'c1', share: 'Data', path: '' }, setting: { isEditable: true, isDisabled: false } };

// the file as the contract writes it (@file-access-smb/doc/file-remote-data.md#saved-as-files)
const TEXT = `kind: file-remote.connection
version: 1
name: NAS at home
folder: home
agent: raspi5
connection: { kind: smb, host: 192.168.1.10, port: 445, user: someone, domain: "", isDirectOffered: true }
accessPointList:
  - { name: Data, share: Data, path: "", isEditable: true, isDisabled: false }
# no password is ever written: it is typed again where the file is taken in
`;

test('a connection with its access points is written as the contract says, and read back as it was', () => {
	const file = connectionFileOf({ connection: NAS, agent: AGENT, driveList: [DRIVE, { ...DRIVE, driveId: 'd9', access: { kind: 'smb', connectionId: 'other', share: 'x', path: '' } }] });
	assert.equal(connectionFileTextOf(file), TEXT);
	assert.deepEqual(connectionFileRead(TEXT).file, file);
	assert.equal(CONNECTION_FILE_EXTENSION, '.connection.yaml');
	assert.equal(connectionFileStemOf(' NAS: at/home? '), 'NAS at home');
	assert.equal(connectionFileStemOf('..'), 'connection');
	// the other kinds: the fields of each, an access point naming a path alone
	const ftp = connectionFileOf({ connection: { connectionId: 'c2', agentId: 'a1', name: 'Scanner', folder: '', kind: 'ftp', host: '192.168.1.9', port: 21, user: 'scan', security: 'tls' }, agent: AGENT, driveList: [{ driveId: 'd2', name: 'in', agentId: 'a1', access: { kind: 'ftp', connectionId: 'c2', path: 'incoming' }, setting: { isEditable: false, isDisabled: true } }] });
	assert.match(connectionFileTextOf(ftp), /connection: \{ kind: ftp, host: 192\.168\.1\.9, port: 21, user: scan, security: tls \}\naccessPointList:\n {2}- \{ name: in, path: incoming, isEditable: false, isDisabled: true \}/);
	assert.deepEqual(connectionFileRead(connectionFileTextOf(ftp)).file, ftp);
	// the folders of the machine of an agent are one item too: no connection
	const machine = connectionFileOf({ connection: null, agent: AGENT, driveList: [{ driveId: 'd3', name: 'scan', agentId: 'a1', access: { kind: 'local', path: '/srv/scan' }, setting: {} }] });
	assert.deepEqual(machine.connection, { kind: 'local' });
	assert.deepEqual(machine.accessPointList, [{ name: 'scan', path: '/srv/scan', isEditable: false, isDisabled: false }]);
	assert.deepEqual(connectionFileRead(connectionFileTextOf(machine)).file, machine);
});

test('no password is ever written, and one found in a file is never read; a file that does not read says why', () => {
	const withSecret = { ...NAS, password: 'never', secret: { password: 'never' } };
	const text = connectionFileTextOf(connectionFileOf({ connection: withSecret, agent: AGENT, driveList: [{ ...DRIVE, access: { ...DRIVE.access, password: 'never' } }] }));
	assert.equal(text.includes('never'), false);
	const read = connectionFileRead(`${TEXT.replace('user: someone,', 'user: someone, password: typed-by-hand,')}password: top\n`);
	assert.equal(JSON.stringify(read.file).includes('typed-by-hand'), false);
	assert.equal(JSON.stringify(read.file).includes('top'), false);
	// written by hand in the long form: read the same
	const long = 'kind: file-remote.connection\nversion: 1\nname: Backup\nagent: raspi5\nconnection:\n  kind: nfs\n  host: nas.local\n  export: volume1/backup\naccessPointList:\n  - name: daily\n    path: /daily/\n';
	assert.deepEqual(connectionFileRead(long).file, { kind: 'file-remote.connection', version: 1, name: 'Backup', folder: '', agent: 'raspi5', connection: { kind: 'nfs', host: 'nas.local', export: '/volume1/backup', version: 3 }, accessPointList: [{ name: 'daily', path: 'daily', isEditable: false, isDisabled: false }] });
	assert.match(connectionFileRead('a: [').why, /no YAML that reads/);
	assert.match(connectionFileRead('just a text').why, /holds no connection/);
	assert.match(connectionFileRead('kind: something.else\n').why, /no file of a connection/);
	assert.match(connectionFileRead(TEXT.replace('version: 1', 'version: 2')).why, /later version/);
	assert.match(connectionFileRead(TEXT.replace('kind: smb', 'kind: s3')).why, /kind this page does not know/);
	assert.match(connectionFileRead(TEXT.replace('share: Data, ', '')).why, /names no share/);
	assert.match(connectionFileRead(TEXT.replace('folder: home', 'folder: a/b/c/d/e/f')).why, /deeper than 5/);
});

test('a file against what the account holds: new, the same, different, by its name and its folder', () => {
	const file = connectionFileRead(TEXT).file;
	const there = { connectionList: [NAS], driveList: [DRIVE], agentId: 'a1' };
	assert.equal(importRowOf(file, { connectionList: [], driveList: [] }).state, STATE_NEW);
	const same = importRowOf(file, there);
	assert.deepEqual([same.state, same.there, same.pointList.map((one) => one.state)], [STATE_SAME, NAS, [STATE_SAME]]);
	// another folder is another connection
	assert.equal(importRowOf({ ...file, folder: '' }, there).state, STATE_NEW);
	// its address differs: said, and the one here may be made as the file says
	const moved = importRowOf({ ...file, connection: { ...file.connection, host: 'nas.local' } }, there);
	assert.deepEqual([moved.state, moved.canChange], [STATE_DIFFERS, true]);
	assert.match(moved.says, /address or its account differs/);
	// an access point the one here lacks, and one whose name or setting differs
	const more = importRowOf({ ...file, accessPointList: [{ ...file.accessPointList[0], isEditable: false }, { name: 'media', share: 'media', path: 'films', isEditable: false, isDisabled: false }] }, there);
	assert.deepEqual([more.state, more.pointList.map((one) => [one.state, one.driveId])], [STATE_DIFFERS, [[STATE_DIFFERS, 'd1'], [STATE_NEW, '']]]);
	assert.match(more.says, /access points differ/);
	// another kind under the same name, or another agent: the one here is not changed, the file is taken in beside it
	assert.equal(importRowOf({ ...file, connection: { kind: 'ftp', host: '192.168.1.10', port: 21, user: 'someone', security: 'none' } }, there).canChange, false);
	assert.equal(importRowOf({ ...file, connection: { ...file.connection, host: 'x' } }, { ...there, agentId: 'a2' }).canChange, false);
	assert.equal(importNameOf('NAS at home', 'home', [NAS, { ...NAS, name: 'NAS at home 2' }]), 'NAS at home 3');
	assert.equal(importNameOf('NAS at home', '', [NAS]), 'NAS at home');
	// the agent that takes it: the one of its name, else the one the connection here is of, else one that answers
	const agentList = [{ agentId: 'a2', name: 'office', isOnline: true }, { agentId: 'a1', name: 'raspi5', isOnline: false }];
	assert.equal(importAgentIdOf(file, { agentList }), 'a1');
	assert.equal(importAgentIdOf({ ...file, agent: 'gone' }, { agentList, there: { agentId: 'a1' } }), 'a1');
	assert.equal(importAgentIdOf({ ...file, agent: 'gone' }, { agentList }), 'a2');
	// the folders of a machine: against those of the agent chosen
	const machine = { ...file, name: 'Folders', folder: '', connection: { kind: 'local' }, accessPointList: [{ name: 'scan', path: '/srv/scan', isEditable: false, isDisabled: false }] };
	const local = { driveId: 'd3', name: 'scan', agentId: 'a1', access: { kind: 'local', path: '/srv/scan' }, setting: {} };
	assert.equal(importRowOf(machine, { driveList: [local], agentId: 'a1' }).state, STATE_SAME);
	assert.equal(importRowOf(machine, { driveList: [local], agentId: 'a2' }).state, STATE_NEW);
});
