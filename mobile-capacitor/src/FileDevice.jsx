import { useEffect, useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { TRANSPORT_ACCOUNT, fileApiBuild } from '@file-remote/comp-mdx/file/file-api.js';
import { keepLocalBuild } from '@file-remote/comp-mdx/file/file-host.js';
import { OWNER_ANYONE } from '@file-remote/comp-mdx/file/file-keep.js';
import { sourceCloudBuild } from '@file-remote/comp-mdx/file/file-source.js';
import { FileStore } from '@file-remote/comp-mdx/file/FileStore.js';
import { FileDesk } from '@file-remote/comp-mdx/file/FileDesk.jsx';
import { DeviceAsk, DeviceSignIn, addressShown } from '@capacitor-common/auth/DeviceSignIn.jsx';
import { DeviceAuthStore, authConfigOfEnv } from '@capacitor-common/auth/device-auth.js';
import { deviceServiceStoreCreate } from '@capacitor-common/auth/device-service-store.js';
import { accountAskedGet } from '@capacitor-common/auth/device-space.js';
import { phoneDriveGet } from '@capacitor-common/device/phone-get.js';
import { deviceHostBuild } from './device-host.js';
import { accountApiBuild, ownerOf } from './device-start.js';
import { pluginGet } from './device-plugin.js';
import { pdfLoad } from './device-pdf.js';
import { FileEditLayer, ViewerEditButton, fileEditBack } from './FileEdit.jsx';
import { FileMediaLayer, MediaPlaceButton, fileMediaBack, mediaEntryList } from './FileMedia.jsx';
import { FileServeLayer, fileServeBack, serveEntryList } from './FileServe.jsx';

// The app on the device (../doc/mobile-capacitor.md): the portal Files of the package in the whole
// screen, without the doc page around it.
//
// THE DESK IS THERE AT ONCE (../doc/mobile-capacitor.md#how-the-app-starts). Nothing waits for the cloud
// before it is drawn: the store is made when the app starts and opened on what the phone kept (the tabs,
// the places gone to lately, the drives of the account as they were read last), so Home, the drive This
// phone, the pictures, films and sound and the file server are used from the first moment. The space of the
// account is looked for behind it, by the first request that needs it, and every request waits for it.
//
//   signed in             a session kept on the phone: the desk, with the drives kept marked as being read
//                         again until the service said them. the space of the account is looked for at the
//                         backend service subsystem (made the first time; an account without the role of the
//                         product takes the product's sign-up policy once); not found, not reached or refused,
//                         the place of the drives on Home says so with Try again, the rest stays as it is
//   signed out            the same desk without an account: what lies on the phone needs none. The place of
//                         the drives says Sign in, which opens the sign-in screen over the desk
//                         (capacitor-common's DeviceSignIn: react-doc's own sign-in form, with the app's name,
//                         words and mark; Not now and the back button put it away). a backend whose status
//                         says it signs nobody in (auth.kind "none": the stack of a development machine) is
//                         asked without one
//   a session that ended  (the service or the user pool takes it no longer): the phone forgets it, what it
//                         kept of the account's drives with it, and the sign-in screen stands over the desk
//                         by itself, saying so
//   a picture or a film   of This phone, looked at in the viewer: cut in space or in time by the editors of
//                         capacitor-common (FileEdit.jsx), the cut written beside it
//   pictures, films, sound   of the phone whatever folder they lie in, by kind and by where they come from
//                         (capacitor-common's part media): an entry of the drawer, its layer over the app, a
//                         thing pressed shown by the viewer of the portal (FileMedia.jsx)
//   the file server       of the phone (capacitor-common's part serve): an entry of the drawer with what it
//                         is doing now, its screen over the app (FileServe.jsx)
//   the back button       first a second code asked, then the sign-in screen, an editor, the screen of the file
//                         server (what it has open first), the layer of pictures, films and sound (a file shown
//                         over it first, by the portal), then what the portal has open (host.backListen), then
//                         the app goes to the background
//
// Signing in, the session kept on the phone and the space of the account are capacitor-common's
// (@capacitor-common/auth/); here: which backend, which template, which policy, and the app's words.
//
// What is read when the app is built (script-build/env-gen.mjs writes .env.local):
//   VITE_FILE_REMOTE_SUBSYSTEM_URL, VITE_FILE_REMOTE_AUTH_*   the backend and the user pool
//   VITE_FILE_REMOTE_SHARED_URL    the page a public link opens
//   VITE_FILE_REMOTE_PRODUCT_URL   where a person registers (said on the sign-in screen)
//   VITE_FILE_REMOTE_POLICY        the sign-up policy that gives the role of the product
//   VITE_FILE_REMOTE_BACKEND       "memory": a made-up backend kept in the app, nobody signs in (a
//                                  build to look at the app without a deployment)
//
// What the address says, in a browser alone (npm run dev; the page of the app on a phone has no query):
//   ?phone=1      the made-up storage of capacitor-common as the drive This phone (a browser has none), so
//                 that what is of the phone is walked: its folders, its pictures, films and sound
//   ?slow=4000    with the made-up backend: every answer comes that many ms late, and the space is looked
//                 for that long once, as the real one is: how the app starts while the cloud is slow

const env = import.meta.env;
const IS_MEMORY = env.VITE_FILE_REMOTE_BACKEND === 'memory';
const PRODUCT_URL = env.VITE_FILE_REMOTE_PRODUCT_URL || 'https://file-remote.mesospharo.link/';
const POLICY = env.VITE_FILE_REMOTE_POLICY || 'file-remote';
const AUTH_ENV_PREFIX = 'VITE_FILE_REMOTE_AUTH_';
const SESSION_KEEP_KEY = 'file-remote:session';
const APP_NAME = 'File Remote';
// kept on the phone: the backend signs nobody in (the stack of a development machine), so that the next
// start asks it without an account at once; its status is asked again behind the desk all the same
const KEEP_NO_ACCOUNT = 'noAccount';
const keep = keepLocalBuild();
// what the address says, in a browser alone
const query = new URLSearchParams(Capacitor.isNativePlatform() ? '' : window.location.search);
const SLOW_MS = IS_MEMORY ? Math.max(0, Math.min(Number(query.get('slow')) || 0, 30000)) : 0;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// the folder of the icon (the icon factory: file-remote), drawn here as on the launcher
function DeviceMark({ size = 56 }) {
	return (
		<svg className="cap-device-mark" width={size} height={size} viewBox="0 0 256 256" aria-hidden="true">
			<rect x="14" y="14" width="228" height="228" rx="54" fill="#2563eb" />
			<path d="M50 92a14 14 0 0 1 14-14h38l18 18h72a14 14 0 0 1 14 14v66a14 14 0 0 1-14 14H64a14 14 0 0 1-14-14z" fill="#ffffff" />
			<path d="M106 170a16 16 0 0 1-2-31.9a24 24 0 0 1 46-5.6a19 19 0 0 1 2 37.5z" fill="#2563eb" />
		</svg>
	);
}

// the plugin of the app, on a phone alone: a browser asks no share and saves by its own download
const plugin = pluginGet();

function appBuild() {
	if (IS_MEMORY) return { authStore: null, serviceStore: null, configProblem: '' };
	const url = env.VITE_FILE_REMOTE_SUBSYSTEM_URL ?? '';
	const { config, message } = authConfigOfEnv(env, AUTH_ENV_PREFIX);
	const authStore = new DeviceAuthStore({ config, keepKey: SESSION_KEEP_KEY });
	const serviceStore = deviceServiceStoreCreate({ url, authStore });
	const configProblem = message || (url ? '' : 'This build of the app names no backend: it is built again where the deployment is known (script-build/apk-build.sh).');
	return { url, authStore, serviceStore, configProblem: configProblem ? `This build of the app cannot sign in: ${configProblem}` : '' };
}

// the made-up backend, asked at once and brought when the first request needs it (its files are no part of
// what the app loads to start). ?slow: every answer late, and the space looked for once, as the real one is
function memoryApiBuild() {
	let madePromise = null;
	const madeGet = () => {
		if (!madePromise) {
			madePromise = Promise.all([import('@file-remote/comp-mdx/file/file-sample.js'), import('@file-remote/comp-mdx/file/file-api-memory.js'), sleep(SLOW_MS)]).then(([{ worldSample }, { transportMemoryBuild }]) => {
				const world = worldSample();
				world.latencyMs = SLOW_MS;
				return { world, transport: transportMemoryBuild(world) };
			});
		}
		return madePromise;
	};
	const api = fileApiBuild({
		kind: TRANSPORT_ACCOUNT,
		call: async (...argList) => (await madeGet()).transport.call(...argList),
		instanceGet: async () => (await madeGet()).transport.instanceGet(),
		forget: () => {},
	});
	return { api, sourceCloud: sourceCloudBuild(api, { put: async (...argList) => (await madeGet()).world.uploadPut(...argList) }) };
}

// The portal of one account, or of nobody: its host, its store, opened on what the phone kept. Made in one
// go, without a request: what is drawn first is the desk. (Made anew when another person signs in, when the
// person signs out, when a session ended: FileDevice gives it a key.)
//   account     { isAsked }: whether the backend asks for an account (true | false | null: not known yet),
//               as it is now
//   signInOpen  the sign-in screen of the app, opened
function deskBuild({ app, account, signInOpen }) {
	const { authStore, serviceStore } = app;
	const held = { store: null };
	const { host, backPress } = deviceHostBuild({
		plugin,
		// a browser asked for the made-up storage of a phone (?phone=1)
		deviceHost: !plugin && query.get('phone') === '1' ? phoneDriveGet() : null,
		sharedUrl: env.VITE_FILE_REMOTE_SHARED_URL ?? '',
		// signing out: what the phone kept of the drives and the bookmarks of the account goes with the session
		accountGet: () => (authStore?.isSignedIn ? { name: authStore.name, signOut: () => { held.store?.keptDrop(); return authStore.signOut(); } } : null),
		signInGet: authStore ? () => (account.isAsked === false ? undefined : signInOpen) : null,
		pdfLoad,
		// in the bar of the viewer: a picture or a film of This phone cut by an editor (FileEdit.jsx)
		viewerActionOf: (viewer, fileStore) => <ViewerEditButton viewer={viewer} store={fileStore} />,
		// in the line of a folder of This phone, and
		placeActionOf: (place, fileStore) => <MediaPlaceButton place={place} store={fileStore} />,
		// in the drawer: the pictures, films and sound of the phone whatever folder they lie in (FileMedia.jsx),
		// and the file server of the phone, with what it is doing now (FileServe.jsx)
		sideEntryList: (fileStore) => [...mediaEntryList(fileStore), ...serveEntryList(fileStore)],
	});
	// the api of the account: its space is looked for by the first request that needs it (device-start.js)
	const { api, sourceCloud } = IS_MEMORY ? memoryApiBuild() : { api: accountApiBuild({ authStore, serviceStore, account, policy: POLICY, appName: APP_NAME, where: addressShown(PRODUCT_URL) }), sourceCloud: null };
	const store = new FileStore({ api, host, ...(sourceCloud ? { sourceCloud } : {}) });
	held.store = store;
	store.open({ owner: ownerOf(authStore, account) });
	return { store, backPress };
}

const DeviceDesk = observer(function DeviceDesk({ app, backSet, account, isAccountAsked, signInOpen }) {
	const desk = useMemo(() => deskBuild({ app, account, signInOpen }), [app, account, signInOpen]);
	const { store, backPress } = desk;

	// the space is asked for behind the desk: nothing drawn waits for it
	useEffect(() => {
		backSet(backPress);
		void store.load();
		store.start();
		return () => {
			backSet(null);
			store.stop();
		};
	}, [store, backPress, backSet]);

	// nobody signed in, and the status of the backend came: one that signs nobody in (a development machine)
	// is asked for its drives without an account; one that asks for an account shows nothing of one
	useEffect(() => {
		if (isAccountAsked === null || !app.authStore || app.authStore.isSignedIn) return;
		store.open({ owner: isAccountAsked === false ? OWNER_ANYONE : '' });
		if (isAccountAsked === false) void store.load();
	}, [store, app, isAccountAsked]);

	return (
		<>
			<FileDesk store={store} />
			<FileMediaLayer store={store} />
			<FileEditLayer store={store} />
			<FileServeLayer />
		</>
	);
});

// the sign-in screen, over the desk: asked for by the person (Home, the drawer), or standing there by itself
// when a session ended. Not now and the back button put it away: what lies on the phone needs no account
const SignInLayer = observer(function SignInLayer({ app, onClose }) {
	return (
		<div className="file-device-sign-in" role="dialog" aria-label={`Sign in to ${APP_NAME}`}>
			<DeviceSignIn authStore={app.authStore} name={APP_NAME} says="The files of your disks at home, from anywhere." mark={<DeviceMark />} productUrl={PRODUCT_URL} configProblem={app.configProblem} />
			<div className="file-device-sign-in-foot">
				<button type="button" className="doc-button" onClick={onClose}>Not now</button>
				<span>The files of this phone and its file server need no account.</span>
			</div>
		</div>
	);
});

export const FileDevice = observer(function FileDevice() {
	const app = useMemo(appBuild, []);
	const { authStore } = app;
	// what the portal handed to hear the back button with (deviceHostBuild: backPress)
	const back = useMemo(() => ({ press: null, signInClose: null }), []);
	const backSet = useMemo(() => (press) => { back.press = press; }, [back]);
	const isSignedIn = Boolean(authStore?.isSignedIn);

	// the sign-in screen over the desk: opened by the person, or by a session that ended (the auth store says
	// why above the form); gone once somebody is signed in
	const [isSignInShown, setSignInShown] = useState(false);
	const signInOpen = useMemo(() => () => setSignInShown(true), []);
	const sessionNotice = authStore?.notice ?? '';
	useEffect(() => { if (!isSignedIn && sessionNotice) setSignInShown(true); }, [isSignedIn, sessionNotice]);
	useEffect(() => { if (isSignedIn) setSignInShown(false); }, [isSignedIn]);
	const isSignInOver = Boolean(authStore) && !isSignedIn && isSignInShown;
	back.signInClose = isSignInOver ? () => setSignInShown(false) : null;

	// the back button of Android: what stands over the app first (a second code asked, the sign-in screen),
	// then what the portal has open, then the app goes to the background (its tabs stay as they are)
	useEffect(() => {
		if (!Capacitor.isNativePlatform()) return undefined;
		const listening = CapacitorApp.addListener('backButton', () => {
			if (authStore?.stepUp) { authStore.stepUpClose(); return; }
			if (authStore?.isSignedIn && authStore.signIn) { authStore.signInClose(); return; }
			if (back.signInClose) { back.signInClose(); return; }
			if (fileEditBack()) return;
			if (fileServeBack()) return;
			if (fileMediaBack()) return;
			if (back.press?.() === true) return;
			void CapacitorApp.minimizeApp();
		});
		return () => { void listening.then((one) => one.remove()); };
	}, [authStore, back]);

	// true | false | null (not known yet): whether the backend asks for an account. a session kept on the
	// phone is of one that does; without one its status is asked, behind the desk
	// (a backend that said last time that it signs nobody in is taken to do so until its status says otherwise)
	const [isAccountAsked, setAccountAsked] = useState(IS_MEMORY ? false : authStore.isSignedIn ? true : keep.get(KEEP_NO_ACCOUNT) === true ? false : null);
	// the same, as the desk reads it whenever it asks
	const account = useMemo(() => ({ isAsked: null }), []);
	account.isAsked = isAccountAsked;
	useEffect(() => {
		if (IS_MEMORY || isSignedIn) return undefined;
		let isLeft = false;
		void accountAskedGet(app.url).then((isAsked) => {
			if (isLeft) return;
			keep.set(KEEP_NO_ACCOUNT, isAsked ? undefined : true);
			setAccountAsked(isAsked);
		});
		return () => { isLeft = true; };
	}, [app, isSignedIn]);
	// somebody signed in: the backend asks for an account
	useEffect(() => { if (isSignedIn && isAccountAsked !== true) setAccountAsked(true); }, [isSignedIn, isAccountAsked]);

	// one desk per person: another, or nobody, is another desk
	const subject = authStore?.identity?.subject ?? '';
	return (
		<div className="cap-device">
			{/* where the portal stands, and what lies over it: the editors, the file server, the sign-in screen */}
			<div className="cap-device-stage">
				<DeviceDesk key={subject} app={app} backSet={backSet} account={account} isAccountAsked={isAccountAsked} signInOpen={signInOpen} />
				{isSignInOver ? <SignInLayer app={app} onClose={() => setSignInShown(false)} /> : null}
			</div>
			{authStore && isSignedIn ? <DeviceAsk authStore={authStore} /> : null}
		</div>
	);
});
