import { useCallback, useEffect, useMemo } from 'react';
import { observer } from 'mobx-react-lite';
import { FolderOpen } from 'lucide-react';
import { AuthSessionLine, PortalSwitcher, useDocStores } from '@wwf971/react-doc';
import { Button, CircularProgress, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { fileApiBuild, transportAccountBuild } from '../file/file-api.js';
import { PORTAL_FILES, PORTAL_SHARED, TEMPLATE_NAME } from '../file/file-format.js';
import { placeAtBuild, placeOf } from '../file/file-tab.js';
import { preferenceGet } from '../manage/manage-config.js';
import { accessOf } from '../manage/manage-format.js';
import { ManageAccess } from '../manage/ManageShell.jsx';
import { ManageStore } from '../manage/ManageStore.js';
import { ManageView } from '../manage/ManageView.jsx';

// The portal Manage of a space (../../doc/README.md#the-portal-manage): the local agents of the
// account signed in, the network places each knows, its drives and its public links. What it draws is
// ManageView; here: who is asked (the one instance of the account, through the service layer of the
// page), whether the account is served, the address of a public link of a folder (packageConfig
// SharedUrl, else the portal Shared of this page), and the way to the portal Files.
//
// The store lives as long as the page; the place shown (the overview, an agent, a drive) is the
// place of the portal, so Back and Forward walk it.

const storeByKey = new Map();

function manageStoreGet(ref, stores) {
	const held = storeByKey.get(ref);
	if (held && held.stores === stores) return held.store;
	const store = new ManageStore({ api: fileApiBuild(transportAccountBuild({ serviceStore: stores.serviceStore, templateName: TEMPLATE_NAME })) });
	storeByKey.set(ref, { stores, store });
	return store;
}

export const ManagePortal = observer(function ManagePortal({ data = {}, config = {} }) {
	const stores = useDocStores();
	const portal = config.portal;
	const ref = config.objectFrontend?.ref ?? data.ref ?? '';
	const store = useMemo(() => manageStoreGet(ref, stores), [ref, stores]);
	const serviceStore = stores.serviceStore;
	const require = serviceStore?.requireGet?.(TEMPLATE_NAME);
	const backend = serviceStore?.backendGet?.(require?.state?.backendId);
	const providerRef = serviceStore?.backendProviderRefGet?.(backend) ?? '';
	const access = accessOf(require);
	const isServed = access === null;
	const preference = preferenceGet(config.packageConfig);
	const portalOf = (name) => (portal?.portalList ?? []).find((one) => one.providerRef === ref && one.name === name);
	const filesPortal = portalOf(PORTAL_FILES);
	const sharedPortal = portalOf(PORTAL_SHARED);
	// where whoever holds a link is sent: the address the page is configured with, else the portal Shared of this page
	const sharedUrlGet = useCallback(() => preference.SharedUrl || (sharedPortal ? stores.portalStore?.hrefGet?.(sharedPortal.id) ?? '' : ''), [preference.SharedUrl, sharedPortal, stores]);

	useEffect(() => { store.goSet((at, option) => portal?.atSet?.(at, option)); }, [store, portal]);
	useEffect(() => {
		if (!isServed) return undefined;
		if (store.status === 'idle' || store.status === 'error') void store.load();
		store.start();
		return () => store.stop();
	}, [store, isServed]);
	const at = portal?.at ?? '';
	useEffect(() => { store.placeApply(at); }, [store, at]);

	// the drive opened in the portal Files, at its root (the address of a place there: file-tab.js)
	const driveOpen = (driveId) => { if (filesPortal) portal?.open?.(filesPortal.id, { at: placeAtBuild(placeOf(driveId)) }); };
	let body = null;
	if (access) {
		body = <ManageAccess title={access.title} says={access.says} isError={access.isError}>{access.isWaiting ? <CircularProgress size={18} /> : null}</ManageAccess>;
	} else if (store.status === 'idle' || (store.status === 'loading' && store.agentList.length === 0 && store.driveList.length === 0)) {
		body = <ManageAccess title="Reading your agents and access points…"><CircularProgress size={18} /></ManageAccess>;
	} else if (store.status === 'error') {
		body = (
			<ManageAccess title="Your agents and access points were not read" says={store.refusal.text} isError>
				<Button variant="outlined" size="small" onClick={() => void store.load()}>Try again</Button>
			</ManageAccess>
		);
	}
	return (
		<ManageView
			store={store}
			access={body}
			sharedUrlGet={sharedUrlGet}
			onDriveOpen={filesPortal ? driveOpen : undefined}
			barLeading={portal?.isSwitcherOffered ? <PortalSwitcher /> : null}
			barTrailing={(
				<>
					{filesPortal ? (
						<Tooltip title="Your access points, as a file manager">
							<Button variant="text" size="small" startIcon={<FolderOpen size={14} />} onClick={() => portal?.open?.(filesPortal.id)}>Files</Button>
						</Tooltip>
					) : null}
					{providerRef ? <AuthSessionLine providerRef={providerRef} isNameShown={false} reason="Your agents and access points are kept for your account." /> : null}
				</>
			)}
		/>
	);
});
