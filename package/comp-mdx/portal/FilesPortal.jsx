import { useEffect, useMemo } from 'react';
import { observer } from 'mobx-react-lite';
import { Settings2 } from 'lucide-react';
import { AuthSessionLine, PortalSwitcher, useDocStores } from '@wwf971/react-doc';
import { Button, CircularProgress, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { fileApiBuild, transportAccountBuild } from '../file/file-api.js';
import { PORTAL_MANAGE, PORTAL_SHARED, TEMPLATE_NAME, sharedUrlBuild } from '../file/file-format.js';
import { hostPageBuild } from '../file/file-host.js';
import { OWNER_ANYONE } from '../file/file-keep.js';
import { FileDesk } from '../file/FileDesk.jsx';
import { FileStore } from '../file/FileStore.js';
import { Says } from '../file/file-ui.jsx';
import { preferenceGet } from '../manage/manage-config.js';
import { accessOf } from '../manage/manage-format.js';

// The portal Files of a space (../../doc/files.md): the drives of the account signed in, as a file
// manager. What it draws is FileDesk, which the portal Shared and the app on a phone draw too; here: who
// is asked (the one instance of the account, through the service layer of the page), whether the account
// is served, where a public link leads (packageConfig SharedUrl, else the portal Shared of this page),
// and the way to the portal Manage (in the bar, and handed to the desk as host.manageOpen: Home offers
// it where no drive can be made yet).
//
// The store lives as long as the page (one per space and service layer), so the tabs and what was read
// are still there after a look at another portal. Where the active tab is (the drive, the folder) is the
// place of the portal: its address is a link, and Back and Forward of the browser walk the folders.
//
// Once the account is served the desk is drawn at once (store.open): the drives as this browser kept them
// for that account stand on Home, marked as being read again, until the service said them; nothing kept,
// Home says that they are being read. What was kept is dropped when the person signs out, and when
// another account is served. A visitor who is not served sees what the page says of that, as before.

const storeByKey = new Map();
// where a link leads is asked when a link is shown, so the store made once reads what the page says now
const sharedUrlByKey = new Map();
// the way to the portal Manage of the page as it is now (none: the page holds no such portal)
const manageOpenByKey = new Map();

function filesStoreGet(ref, stores) {
	const held = storeByKey.get(ref);
	if (held && held.stores === stores) return held.store;
	const api = fileApiBuild(transportAccountBuild({ serviceStore: stores.serviceStore, templateName: TEMPLATE_NAME }));
	const host = hostPageBuild({ linkUrlBuild: (key) => sharedUrlBuild(sharedUrlByKey.get(ref)?.() ?? '', key, typeof window === 'undefined' ? undefined : window.location.href) });
	// read when it is asked for: there is a way to Manage only where the page holds that portal
	Object.defineProperty(host, 'manageOpen', { enumerable: true, get: () => manageOpenByKey.get(ref) ?? undefined });
	const store = new FileStore({ api, host });
	storeByKey.set(ref, { stores, store });
	return store;
}

export const FilesPortal = observer(function FilesPortal({ data = {}, config = {} }) {
	const stores = useDocStores();
	const portal = config.portal;
	const ref = config.objectFrontend?.ref ?? data.ref ?? '';
	const store = useMemo(() => filesStoreGet(ref, stores), [ref, stores]);
	const serviceStore = stores.serviceStore;
	const require = serviceStore?.requireGet?.(TEMPLATE_NAME);
	const backend = serviceStore?.backendGet?.(require?.state?.backendId);
	const providerRef = serviceStore?.backendProviderRefGet?.(backend) ?? '';
	const access = accessOf(require, 'read your files');
	const isServed = access === null;
	const preference = preferenceGet(config.packageConfig);
	const portalOf = (name) => (portal?.portalList ?? []).find((one) => one.providerRef === ref && one.name === name);
	const managePortal = portalOf(PORTAL_MANAGE);
	const sharedPortal = portalOf(PORTAL_SHARED);
	// where whoever holds a link is sent: the address the page is configured with, else the portal Shared of this page
	sharedUrlByKey.set(ref, () => preference.SharedUrl || (sharedPortal ? stores.portalStore?.hrefGet?.(sharedPortal.id) ?? '' : ''));

	// whose drives they are, for what the browser keeps of them: who is signed in to the provider of the
	// backend; a backend that names none is of whoever uses the browser
	const authStore = stores.authStore;
	const session = providerRef ? authStore?.sessionGet?.(providerRef) : null;
	const owner = !isServed ? '' : providerRef ? (session?.status === 'signedIn' ? String(session.identity?.subject ?? '') : '') : OWNER_ANYONE;
	const isSignedOut = Boolean(providerRef) && Boolean(session) && session.status !== 'signedIn' && authStore?.sessionIsPending?.(providerRef) === false;

	useEffect(() => { store.goSet((at, option) => portal?.atSet?.(at, option)); }, [store, portal]);
	// the account is served: the desk is drawn with what the browser kept of its drives, and they are asked
	// (again after a sign-in)
	useEffect(() => {
		if (!isServed) return undefined;
		if (owner) store.open({ owner });
		if (store.status === 'idle' || store.status === 'error') void store.load();
		store.start();
		return () => store.stop();
	}, [store, isServed, owner]);
	// signed out: what the browser kept of the account's drives and bookmarks is dropped
	useEffect(() => { if (isSignedOut) store.keptDrop(); }, [store, isSignedOut]);
	const at = portal?.at ?? '';
	useEffect(() => { store.placeApply(at); }, [store, at]);
	// the window of the portal is its own: nothing behind it scrolls
	useEffect(() => {
		const before = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => { document.body.style.overflow = before; };
	}, []);

	const manageOpen = () => { if (managePortal) portal?.open?.(managePortal.id); };
	manageOpenByKey.set(ref, managePortal ? manageOpen : null);
	let body = null;
	if (access) {
		body = <Says title={access.title} says={access.says} isError={access.isError}>{access.isWaiting ? <CircularProgress size={18} /> : null}</Says>;
	} else if (store.isOpen) {
		// the desk is drawn: Home says how the drives stand (read again, being read, not read)
		body = null;
	} else if (store.status === 'idle' || store.status === 'loading') {
		body = <Says title="Reading your access points…"><CircularProgress size={18} /></Says>;
	} else if (store.status === 'error') {
		body = <Says title="Your access points were not read" says={store.refusal.text} isError><Button size="small" onClick={() => void store.load()}>Try again</Button></Says>;
	}
	// an account without a drive yet is shown Home all the same: it says what a drive is, and makes one
	return (
		<div style={{ height: '100dvh' }}>
			<FileDesk
				store={store}
				access={body}
				// the switcher names the portal already: no second "Files" beside it
				title={portal?.isSwitcherOffered ? '' : 'Files'}
				barLeading={portal?.isSwitcherOffered ? <PortalSwitcher /> : null}
				barTrailing={(
					<>
						{managePortal ? (
							<Tooltip title="The agents, the access points and the links of your account">
								<Button variant="text" size="small" startIcon={<Settings2 size={14} />} onClick={manageOpen} sx={{ minWidth: 0 }}><Typography component="span" variant="body2">Manage</Typography></Button>
							</Tooltip>
						) : null}
						{providerRef ? <AuthSessionLine providerRef={providerRef} isNameShown={false} reason="Your access points are kept for your account." /> : null}
					</>
				)}
			/>
		</div>
	);
});
