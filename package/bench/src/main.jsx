import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { fileApiBuild, transportAccountBuild, transportLinkBuild } from '@file-remote/comp-mdx/file/file-api.js';
import { nodeDir, nodeFile, transportMemoryBuild, transportMemoryLinkBuild } from '@file-remote/comp-mdx/file/file-api-memory.js';
import { deviceMemoryBuild } from '@file-remote/comp-mdx/file/file-device-memory.js';
import { linkKeyOfSearchGet, sharedUrlBuild } from '@file-remote/comp-mdx/file/file-format.js';
import { hostPageBuild } from '@file-remote/comp-mdx/file/file-host.js';
import { worldSample } from '@file-remote/comp-mdx/file/file-sample.js';
import { sourceCloudBuild } from '@file-remote/comp-mdx/file/file-source.js';
import { FileDesk } from '@file-remote/comp-mdx/file/FileDesk.jsx';
import { FileStore } from '@file-remote/comp-mdx/file/FileStore.js';
import { Says } from '@file-remote/comp-mdx/file/file-ui.jsx';
import { linkRefusalTitleOf } from '@file-remote/comp-mdx/file/file-words.js';
import { mediaListMake } from './bench-media.js';
import { benchServiceStoreCreate } from './bench-service-store.js';
import './bench.css';

// The Files UI drawn alone (../../doc/files.md#the-bench). What the address says:
//
//   (nothing)                          a world kept in the memory of the page (file-sample.js), the account
//   ?backend=http://127.0.0.1:45281    the backend service subsystem of this machine (launch-dev file-remote-local)
//   ?link={key}                        the portal Shared: the folder of that link (of the memory, or of the backend)
//   ?link=make                         memory: a link to Data/project is made first (&deep=1: with its subfolders)
//   ?device=1                          as the app on a phone: a direct host that reaches Data and media (memory), and
//                                      the storage of the phone as a drive (&allowed=1: the app is let into it already)
//   ?manage=1                          memory: the portal Manage in the place of the desk (bench-manage.jsx), its
//                                      place in the hash (#connection: the connections of the account)
//   ?old=1                             memory: the space answers as a provider of the version before did (no
//                                      connections: the network places of its agents stand for them)
//   ?dark=1                            the dark theme          ?away=1   memory: the agent at home is away
//   ?slow=1                            memory: every answer takes a while (?slow=4000: that many ms)
//   ?early=1                           the desk drawn before the space is read (FileStore.open), as the app and the
//                                      portal Files draw it: the drives the browser kept stand at once, read again
//                                      (&fail=1: the space is not read; &out=1: nobody is signed in, the host signs in)

const params = new URLSearchParams(window.location.search);
const backendUrl = params.get('backend') ?? '';
const isDevice = params.get('device') === '1';
const isEarly = params.get('early') === '1';
document.documentElement.classList.toggle('dark', params.get('dark') === '1' || (params.get('dark') === null && window.matchMedia('(prefers-color-scheme: dark)').matches && params.get('light') !== '1'));

const linkUrlBuild = (key) => {
	const url = new URL(window.location.href);
	url.hash = '';
	for (const name of ['device', 'away', 'slow', 'deep']) url.searchParams.delete(name);
	return sharedUrlBuild(url.toString(), key);
};

// the place of the active tab kept in the hash of the address, as a portal keeps it in its own
const atGet = () => decodeURIComponent(window.location.hash.replace(/^#/, ''));

async function storeMake() {
	let linkKey = linkKeyOfSearchGet(window.location.search);
	if (backendUrl) {
		const serviceStore = benchServiceStoreCreate(backendUrl);
		const transport = linkKey
			? transportLinkBuild({ publicCall: (serviceId, api, callParams) => serviceStore.publicCall(serviceId, api, callParams), key: linkKey })
			: transportAccountBuild({ serviceStore });
		const store = new FileStore({ api: fileApiBuild(transport), host: hostPageBuild({ linkUrlBuild }) });
		return { store, linkKey };
	}
	const world = worldSample({ stepMs: 450, mediaList: await mediaListMake() });
	window.benchWorld = world;
	if (params.get('away') === '1') world.agentAwaySet('agent1', true);
	if (params.get('old') === '1') world.isConnectionServed = false;
	if (params.get('slow')) world.latencyMs = Number(params.get('slow')) > 1 ? Number(params.get('slow')) : 900;
	if (linkKey === 'make') {
		const owner = fileApiBuild(transportMemoryBuild(world));
		const made = await owner.linkCreate('drive-data', 'project', { permissionList: params.get('deep') === '1' ? ['read', 'deep'] : ['read'], expire: { durationSec: 86400 } });
		linkKey = made.data.link.key;
	}
	// &fail=1: the service is not reached; &out=1: nobody is signed in. window.benchIsBack = true: it answers again
	const refusal = params.get('out') === '1' ? { code: -7, message: 'nobody is signed in', data: null } : params.get('fail') === '1' ? { code: -9, message: 'the service was not reached', data: null } : null;
	const transportAccount = transportMemoryBuild(world);
	const transportOwn = !refusal ? transportAccount : {
		...transportAccount,
		call: async (...argList) => {
			if (window.benchIsBack) return transportAccount.call(...argList);
			await new Promise((resolve) => { setTimeout(resolve, world.latencyMs); });
			return refusal;
		},
	};
	const api = fileApiBuild(linkKey ? transportMemoryLinkBuild(world, linkKey) : transportOwn);
	const sourceCloud = sourceCloudBuild(api, { put: world.uploadPut });
	const host = hostPageBuild({ linkUrlBuild });
	if (isDevice) {
		// a phone at home: the two shares answer, and are asked "directly" (the same world, said to be direct)
		world.directSeal = (drive, publicKey) => ({ key: publicKey, iv: '', data: JSON.stringify({ host: drive.direct.host, share: drive.direct.share, user: 'me', password: 'x' }) });
		host.kind = 'device';
		host.account = { name: 'someone@example.com', signOut: () => window.alert('signed out (the bench signs nobody in)') };
		// its own storage as a drive, kept in the memory of the page (&allowed=1: the app is let in already)
		host.deviceHost = deviceMemoryBuild({
			cloudWorld: world, isGranted: params.get('allowed') === '1',
			root: nodeDir('', [
				nodeDir('Download', [nodeFile('ticket.pdf', new Uint8Array(0), { size: 220 * 1024, mtimeMs: Date.now() - 86400000 })], Date.now() - 86400000),
				nodeDir('DCIM', [nodeDir('Camera', (await mediaListMake()).slice(0, 4), Date.now() - 3600000)], Date.now() - 3600000),
				nodeDir('Documents', [nodeFile('notes.txt', 'kept on the phone\n', { mtimeMs: Date.now() - 7200000, type: 'text/plain' })], Date.now() - 7200000),
				nodeDir('Music', [], Date.now() - 9000000),
			]),
		}).deviceHost;
		host.directHost = {
			probe: async () => { await new Promise((resolve) => { setTimeout(resolve, 700); }); return window.benchIsNear !== false; },
			open: async () => ({ code: 0, message: '', data: null }),
			close: () => {},
			source: { ...sourceCloud, kind: 'direct' },
			changeListen: (fn) => { window.benchNetworkChange = fn; return () => {}; },
		};
	}
	const store = new FileStore({ api, host, sourceCloud, ...(isDevice ? { sealKeyMake: async () => ({ publicKey: 'PUB', open: async (sealed) => JSON.parse(sealed.data) }) } : {}) });
	return { store, linkKey };
}

function Bench() {
	const [held, heldSet] = useState(null);
	useEffect(() => {
		let isOver = false;
		void storeMake().then(async ({ store, linkKey }) => {
			if (isOver) return;
			// the portal Manage over the same world, in the place of the desk
			if (params.get('manage') === '1' && window.benchWorld) {
				const { BenchManage } = await import('./bench-manage.jsx');
				heldSet({ manage: <BenchManage world={window.benchWorld} /> });
				return;
			}
			window.benchStore = store;
			if (linkKey) store.placeHeadSet(linkKey);
			store.goSet((at) => { if (atGet() !== at) window.location.hash = at ? encodeURIComponent(at).replace(/%2F/g, '/') : ''; });
			// ?early=1: the desk before the space is read
			if (isEarly && !linkKey) {
				if (params.get('out') === '1') { store.host.account = null; store.host.signIn = () => store.noticeSet('info', 'The bench signs nobody in.'); }
				store.open({ owner: params.get('out') === '1' ? '' : 'bench' });
			}
			store.placeApply(atGet() || (linkKey ?? ''));
			void store.load();
			store.start();
			heldSet({ store });
		});
		const onHash = () => window.benchStore?.placeApply(atGet());
		window.addEventListener('hashchange', onHash);
		return () => { isOver = true; window.removeEventListener('hashchange', onHash); window.benchStore?.stop(); };
	}, []);
	if (!held) return null;
	if (held.manage) return held.manage;
	const { store } = held;
	return <div className="bench-device"><BenchDesk store={store} /></div>;
}

import { observer } from 'mobx-react-lite';
import { Button, CircularProgress } from '@wwf971/react-comp-misc/mui/material.js';

// what a portal says in the place of the desk while the space is not read
const BenchDesk = observer(function BenchDesk({ store }) {
	let access = null;
	if (store.isOpen) access = null;
	else if (store.status === 'idle' || store.status === 'loading') access = <Says title={store.isLink ? 'Opening the folder…' : 'Reading your drives…'}><CircularProgress size={18} /></Says>;
	else if (store.status === 'error') access = <Says title={store.isLink ? linkRefusalTitleOf(store.refusal) : 'Your drives were not read'} says={store.refusal.text} isError>{store.refusal.isFinal ? null : <Button size="small" onClick={() => store.load()}>Try again</Button>}</Says>;
	return <FileDesk store={store} access={access} />;
});

createRoot(document.getElementById('root')).render(<Bench />);
