// A sample world for the bench and the tests: two agents, a network at home (an smb disk with three shares
// and one account, an ftp server, a webdav folder, an nfs export), a connection of each kind (one of them
// whose password its agent does not keep, in a folder of the tree), four drives (one read only, two whose
// share offers direct mode, one a folder of the machine of the second agent), folders, texts, a large file.
// The pictures and sound a browser can make are added by the bench (bench/src/bench-media.js); here
// everything is text or made-up bytes.
//
// What a walk types: the smb disk at 192.168.1.10 lets in the account me with SAMPLE_PASSWORD; the ftp
// server at 192.168.1.9 the account scan with the same; the webdav folder https://dav.home.example/files
// the account me; the nfs export 192.168.1.10:/volume1/backup nobody (it has no account).

import { nodeDir, nodeFile, worldMemoryBuild } from './file-api-memory.js';

const DAY = 86400000;
export const SAMPLE_PASSWORD = 'open-sesame';

export function worldSample({ stepMs = 300, now = () => Date.now(), mediaList = [] } = {}) {
	const world = worldMemoryBuild({ stepMs, now });
	const t0 = now() - 40 * DAY;
	const text = (name, body, day = 0) => nodeFile(name, body, { mtimeMs: t0 + day * DAY, type: 'text/plain' });
	const blob = (name, size, day = 0) => nodeFile(name, new Uint8Array(0), { mtimeMs: t0 + day * DAY, size });
	world.agentAdd('agent1', 'raspi 5', { hostName: 'raspberrypi' });
	// its machine has no nfs client: that kind is greyed for it, saying so
	world.agentAdd('agent2', 'office box', { hostName: 'office-pc', capability: { nfs: { isSupported: false, why: 'Its machine has no NFS client (nfs-common is not installed).' } } });
	// the network at home
	world.machineAdd({ kind: 'smb', host: '192.168.1.10', accountList: [{ user: 'me', password: SAMPLE_PASSWORD }] });
	world.machineAdd({
		kind: 'ftp', host: '192.168.1.9', accountList: [{ user: 'scan', password: SAMPLE_PASSWORD }],
		root: nodeDir('', [nodeDir('incoming', [text('scan-2026-12-29.txt', 'a page scanned\n', 38)], t0 + 38 * DAY), nodeDir('archive', [nodeDir('2025', [])], t0 + 2 * DAY)]),
	});
	world.machineAdd({
		kind: 'webdav', url: 'https://dav.home.example/files', accountList: [{ user: 'me', password: SAMPLE_PASSWORD }],
		root: nodeDir('', [nodeDir('calendar', []), nodeDir('documents', [text('letter.md', '# A letter\n', 20), nodeDir('tax', [])], t0 + 20 * DAY)]),
	});
	world.machineAdd({ kind: 'nfs', host: '192.168.1.10', export: '/volume1/backup', root: nodeDir('', [nodeDir('daily', [blob('2026-12-29.tar', 900 * 1024 * 1024, 39)]), nodeDir('weekly', [])]) });
	// the connections of the account: the disk every sample drive lies on, and one of each other kind in a
	// folder of the tree; the webdav one was taken in from a file, and its password never typed
	world.connectionAdd({ connectionId: 'conn-nas', agentId: 'agent1', name: 'nas', kind: 'smb', host: '192.168.1.10', port: 445, user: 'me', domain: '', isDirectOffered: true, password: SAMPLE_PASSWORD });
	world.connectionAdd({ connectionId: 'conn-scanner', agentId: 'agent1', name: 'Scanner', folder: 'office', kind: 'ftp', host: '192.168.1.9', port: 21, user: 'scan', security: 'none', password: SAMPLE_PASSWORD });
	world.connectionAdd({ connectionId: 'conn-dav', agentId: 'agent1', name: 'Documents (WebDAV)', folder: 'office', kind: 'webdav', url: 'https://dav.home.example/files', user: 'me' });
	world.connectionAdd({ connectionId: 'conn-backup', agentId: 'agent1', name: 'Backup', kind: 'nfs', host: '192.168.1.10', export: '/volume1/backup', version: 3 });
	world.connectionFolderList = ['office', 'office/old'];
	world.driveAdd({
		driveId: 'drive-data', name: 'Data', agentId: 'agent1', isEditable: true,
		direct: { kind: 'smb', host: '192.168.1.10', port: 445, share: 'Data', path: '', user: 'me', domain: '', isOffered: true },
		root: nodeDir('', [
			nodeDir('project', [
				nodeDir('web-slide', [text('README.md', '# web-slide\n\nSlides drawn with cards.\n', 3), text('package.json', '{\n  "name": "web-slide"\n}\n', 3)], t0 + 3 * DAY),
				nodeDir('rust-apps', [text('AGENTS.md', '# rust-apps\n', 5)], t0 + 5 * DAY),
				text('todo.txt', 'buy a cable\ncall the landlord\nrenew the domain\n', 30),
			], t0 + 30 * DAY),
			nodeDir('Note', [text('2026-12-01.md', '# December\n\n- [ ] first\n- [x] second\n', 10), text('ideas.md', 'An idea a day.\n', 12)], t0 + 12 * DAY),
			nodeDir('photo', [...mediaList, blob('raw-0001.cr3', 31 * 1024 * 1024, 8)], t0 + 20 * DAY),
			nodeDir('empty', [], t0 + 1 * DAY),
			nodeDir('.config', [text('hidden.yaml', 'a: 1\n', 1)], t0 + 1 * DAY),
			text('readme.txt', 'The data share of the house.\nEverything here is backed up on Sundays.\n', 2),
			text('notes with a long name that goes on and on to see where it ends.md', 'long\n', 4),
			blob('backup-2026-12.tar.gz', 3.4 * 1024 * 1024 * 1024, 25),
			blob('manual.pdf', 820 * 1024, 15),
			blob('setup.exe', 12 * 1024 * 1024, 6),
		]),
	});
	world.driveAdd({
		driveId: 'drive-media', name: 'media', agentId: 'agent1', isEditable: true,
		direct: { kind: 'smb', host: '192.168.1.10', port: 445, share: 'media', path: '', user: 'me', domain: '', isOffered: true },
		root: nodeDir('', [
			nodeDir('data', [nodeDir('file', [blob('one.bin', 12, 1)]), nodeDir('image', []), nodeDir('literature', [blob('paper.pdf', 2 * 1024 * 1024, 9)]), nodeDir('software', [])], t0 + 9 * DAY),
			nodeDir('film', [blob('holiday-2025.mp4', 1.8 * 1024 * 1024 * 1024, 14), blob('clip.mov', 48 * 1024 * 1024, 16)], t0 + 16 * DAY),
			nodeDir('many', Array.from({ length: 1300 }, (unused, index) => text(`file-${String(index).padStart(4, '0')}.txt`, `number ${index}\n`, index % 30)), t0 + 30 * DAY),
		]),
	});
	world.driveAdd({ driveId: 'drive-multi', name: 'Multimedia', agentId: 'agent1', isEditable: false, direct: null, root: nodeDir('', [nodeDir('music', [blob('song.flac', 30 * 1024 * 1024, 2)]), text('about.txt', 'read only\n', 2)]) });
	world.driveAdd({ driveId: 'drive-office', name: 'Office scans', agentId: 'agent2', isEditable: true, access: { kind: 'local', path: '/srv/scan' }, root: nodeDir('', [text('scan-001.txt', 'a scan\n', 1)]) });
	return world;
}
