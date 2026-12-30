import { useEffect, useMemo } from 'react';
import { observer } from 'mobx-react-lite';
import { PortalSwitcher, useDocStores } from '@wwf971/react-doc';
import { Button, CircularProgress } from '@wwf971/react-comp-misc/mui/material.js';
import { fileApiBuild, transportLinkBuild } from '../file/file-api.js';
import { linkKeyOfSearchGet, linkKeyRead } from '../file/file-format.js';
import { hostPageBuild } from '../file/file-host.js';
import { FileDesk } from '../file/FileDesk.jsx';
import { FileStore } from '../file/FileStore.js';
import { Says, StateChip, timeOf } from '../file/file-ui.jsx';
import { linkRefusalTitleOf } from '../file/file-words.js';

// The portal Shared of a space (../../doc/files.md#the-portal-shared): one folder of a drive as a public
// link opens it, for whoever holds the link. No account and no sign-in: every reading api is asked
// through the public api linkCall of the service, with the key the address carries. Nothing is changed
// through a link, and a link that shares its folder alone enters no folder below it.
//
// The key is read from the address (?link={serviceId}.{token}) and kept as the head of the place of the
// portal ({key}/{the folder shown}), so the address stays a link of its own and a reload finds it.

const storeByKey = new Map();

function sharedStoreGet(key, stores) {
	const held = storeByKey.get(key);
	if (held && held.stores === stores) return held.store;
	const api = fileApiBuild(transportLinkBuild({
		publicCall: (serviceId, apiName, params) => stores.serviceStore.publicCall(serviceId, apiName, params),
		key,
	}));
	const store = new FileStore({ api, host: hostPageBuild() });
	store.placeHeadSet(key);
	storeByKey.set(key, { stores, store });
	return store;
}

// the head of a place {key}/{path}
const headOf = (at) => String(at ?? '').replace(/^\/+/, '').split('/')[0];

export const SharedPortal = observer(function SharedPortal({ config = {} }) {
	const stores = useDocStores();
	const portal = config.portal;
	// the key of the link: what the address was opened with, else the head of the place of the portal
	const keyOfAddress = useMemo(() => (typeof window === 'undefined' ? '' : linkKeyOfSearchGet(window.location.search)), []);
	const at = portal?.at ?? '';
	const key = keyOfAddress || headOf(at);
	const isKey = linkKeyRead(key) !== null;
	const store = useMemo(() => sharedStoreGet(key, stores), [key, stores]);

	useEffect(() => { store.goSet((place, option) => portal?.atSet?.(place, option)); }, [store, portal]);
	useEffect(() => {
		if (!isKey) return undefined;
		if (store.status === 'idle') void store.load();
		store.start();
		return () => store.stop();
	}, [store, isKey]);
	useEffect(() => {
		// the link is the place of the portal, whatever else the address held
		if (isKey && headOf(at) !== key) portal?.atSet?.(key, { historyMode: 'replace' });
		else store.placeApply(at);
	}, [store, at, key, isKey, portal]);
	useEffect(() => {
		const before = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => { document.body.style.overflow = before; };
	}, []);

	let body = null;
	if (!isKey) {
		body = <Says title="This address opens nothing" says="It holds no key of a public link. Ask whoever gave it to you for the whole address." isError />;
	} else if (store.status === 'idle' || store.status === 'loading') {
		body = <Says title="Opening the folder…"><CircularProgress size={18} /></Says>;
	} else if (store.status === 'error') {
		body = (
			<Says title={linkRefusalTitleOf(store.refusal)} says={store.refusal.text} isError>
				{store.refusal.isFinal ? null : <Button size="small" onClick={() => void store.load()}>Try again</Button>}
			</Says>
		);
	}
	const link = store.link;
	const says = `You read this folder by a public link${link?.isDeep ? ', with the folders below it' : ' (the folder alone, not the folders in it)'}: nothing is changed, and no account is needed${link?.timeExpireMs ? `. The link ends ${timeOf(link.timeExpireMs)}` : ''}`;
	return (
		<div style={{ height: '100dvh' }}>
			<FileDesk
				store={store}
				access={body}
				barLeading={portal?.isSwitcherOffered ? <PortalSwitcher /> : null}
				barTrailing={<StateChip title={says}>Shared by a link · read only</StateChip>}
			/>
		</div>
	);
});
