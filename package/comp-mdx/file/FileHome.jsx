import { useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { Cloud, Ellipsis, Link2, Lock, LockOpen, LogIn, Pencil, Plus, Power, PowerOff, RefreshCw, Settings2, ShieldCheck, Smartphone, Trash2, WifiOff } from 'lucide-react';
import { ActionMenu } from '@wwf971/react-comp-misc/mui';
import { Button, CircularProgress, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { eventIsOwn } from '@wwf971/react-comp-misc/mui/menu-point.js';
import { WhyMark } from '@wwf971/react-comp-misc/mui/WhyMark.jsx';
import { accessWhereOf, connectionOfAccess } from './file-connection.js';
import { driveIsOff } from './file-drive.js';
import { ACCESS_LOCAL, pathName, pathParent } from './file-format.js';
import { placeOf } from './file-tab.js';
import { agoText, countText } from './file-words.js';
import { BookmarkTree } from './FileBookmark.jsx';
import { DirectChip, usePull } from './FileBrowse.jsx';
import { FileIcon, StateChip, markKindOf, sizeOf, timeOf } from './file-ui.jsx';

// Home (../../doc/files.md#home): where a person starts. The file access points of the account (in the
// code: its drives), each a tile saying whether its agent answers and which way it is asked, with what is
// done to the access point itself behind its ⋯ (renamed, turned off or on, made read only or editable,
// removed) and Add a file access point… beside their heading; the bookmarks; where the person was lately and what was opened lately (kept on this device);
// the way to every public link.
//
// Home is drawn before the space is read (FileStore.open): the drives as this device kept them stand at
// once, with a small turning mark beside their heading until the service said them again (DriveReadMark);
// where nothing is known yet, where they were not read, and where nobody is signed in, one line in their
// place says so (DriveSays). What is of the device itself is used meanwhile.

// what is done to a drive itself, as the entries of its menu: each says what choosing it does. They are
// changes of the space of the account (every device sees them), so Edit has no say in them
function driveMenuItemListOf(drive) {
	const isOff = driveIsOff(drive);
	return [
		{ id: 'rename', label: 'Rename…', icon: <Pencil size={15} />, detail: 'Another name for it, on every device', isFocusLeft: true },
		isOff
			? { id: 'on', label: 'Turn on', icon: <Power size={15} />, detail: 'Read again, on every device; its public links open again' }
			: { id: 'off', label: 'Turn off', icon: <PowerOff size={15} />, detail: 'Kept and listed, but read by nothing, on any device; its public links open nothing' },
		drive.setting?.isEditable
			? { id: 'readOnly', label: 'Make read only', icon: <Lock size={15} />, detail: 'Nothing of it is changed, on any device' }
			: { id: 'editable', label: 'Make editable', icon: <LockOpen size={15} />, detail: 'Files may be made, uploaded, renamed, moved and deleted; a deleted file is gone for good' },
		{ id: 'remove', label: 'Remove…', icon: <Trash2 size={15} />, detail: 'Forgotten here with its public links; nothing on the disk is deleted', isDividerBefore: true, isFocusLeft: true },
	];
}

// the ⋯ of a drive (on its tile, at the end of its row in the side): while a change of it waits for the
// service, a spinner stands in its place
export const DriveMenu = observer(function DriveMenu({ store, drive, isNarrow = false }) {
	if (store.isLink || drive.isDevice) return null;
	const choose = (item) => {
		if (item.id === 'rename') store.dialogOpen({ kind: 'driveRename', driveId: drive.driveId, name: drive.name });
		else if (item.id === 'on' || item.id === 'off') void store.driveDisabledSet(drive.driveId, item.id === 'off');
		else if (item.id === 'editable' || item.id === 'readOnly') void store.driveEditableSet(drive.driveId, item.id === 'editable');
		else if (item.id === 'remove') void store.driveRemoveAsk(drive.driveId);
	};
	// a press on the menu is no press on the tile or the row it stands in
	return (
		<span className="fr-drive-menu" data-drive-menu={drive.driveId} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
			{store.isDrivePending(drive.driveId)
				? <span className="fr-drive-menu-wait" role="status" aria-label={`${drive.name} is being changed`}><CircularProgress size={14} /></span>
				: <ActionMenu label={`What is done with ${drive.name}`} icon={<Ellipsis size={16} />} isNarrow={isNarrow} itemList={driveMenuItemListOf(drive)} onChoose={choose} />}
		</span>
	);
});

// the right button of the mouse on a tile or a row of a drive opens its ⋯
export function driveMenuOnContext(event) {
	if (!eventIsOwn(event)) return;
	const button = event.currentTarget.querySelector('.fr-drive-menu [aria-haspopup="menu"]');
	if (!button) return;
	event.preventDefault();
	button.click();
}

// the storage of the device itself, among the drives: opened like any, and saying when the app was not
// let into it yet
const DeviceTile = observer(function DeviceTile({ store, drive }) {
	const isNeeded = store.deviceAccess === 'needed';
	return (
		<div className="fr-drive" role="button" tabIndex={0} onClick={() => store.go(placeOf(drive.driveId))} onKeyDown={(event) => { if (event.key === 'Enter') store.go(placeOf(drive.driveId)); }}>
			<div className="fr-drive-head"><FileIcon kind="device" size={22} /><span className="fr-drive-name">{drive.name}</span></div>
			<div className="fr-drive-sub">Its own storage: copy things here to keep them</div>
			<div className="fr-drive-chips">
				{isNeeded ? <StateChip tone="warn" icon={<ShieldCheck size={11} />} title="The app was not let into the storage of this device yet. Press to allow it" onClick={() => void store.deviceAccessAsk()}>Allow access</StateChip> : <StateChip icon={<Smartphone size={11} />} title="Read and written where it lies: nothing of it goes anywhere unless you copy it">On this device</StateChip>}
			</div>
		</div>
	);
});

export const DriveTile = observer(function DriveTile({ store, drive }) {
	if (drive.isDevice) return <DeviceTile store={store} drive={drive} />;
	const agent = store.agentGet(drive.agentId);
	const isOff = driveIsOff(drive);
	const isAway = !isOff && drive.isAgentOnline === false;
	const isUnreached = !isOff && !isAway && drive.state?.state === 'unreached';
	// what it lies on (its connection by its name; the machine of its agent), and where within it: the share
	// and the folder (smb), the folder (any other)
	const connection = connectionOfAccess(drive.access, drive.agentId, store.connection.shownList);
	// (before the space is read no connection is known: an smb drive says the name of its own, which the device kept)
	const on = drive.access?.kind === ACCESS_LOCAL ? agent?.name ?? '' : connection?.name ?? (drive.access?.location || agent?.name) ?? '';
	const where = drive.access?.kind === ACCESS_LOCAL ? drive.access.path ?? '' : drive.access?.share ? accessWhereOf(drive.access) : drive.access?.path ? `/${drive.access.path}` : '';
	return (
		<div className="fr-drive" role="button" tabIndex={0} data-drive={drive.driveId} data-away={isAway ? '' : undefined} data-off={isOff ? '' : undefined}
			title={isOff ? 'Turned off: press to see why it is not opened, and to turn it on' : isAway ? 'The agent at home does not answer' : undefined}
			onClick={() => store.go(placeOf(drive.driveId))} onKeyDown={(event) => { if (event.key === 'Enter') store.go(placeOf(drive.driveId)); }} onContextMenu={driveMenuOnContext}>
			<div className="fr-drive-head"><FileIcon kind="drive" size={22} /><span className="fr-drive-name">{drive.name}</span><DriveMenu store={store} drive={drive} /></div>
			<div className="fr-drive-sub" title={`${connection ? `${connection.name}, reached by ${agent?.name ?? 'an agent no longer here'}` : on}${where ? `: ${where}` : ''}`}>{on}{on && where ? ' · ' : ''}{where}</div>
			{isOff ? (
				<div className="fr-drive-chips">
					<StateChip tone="off" icon={<PowerOff size={11} />} title="Turned off: nothing reads it, on any device, and its public links open nothing, until it is turned on (its ⋯)">Off</StateChip>
				</div>
			) : (
			<div className="fr-drive-chips">
				{isAway ? <StateChip tone="away" icon={<WifiOff size={11} />} title="The agent at home does not answer. The machine it runs on may be off, or off the network">Agent away</StateChip> : null}
				{isUnreached ? <StateChip tone="warn" title={`${drive.state?.message || 'The agent answers, the folder of this access point does not'}. Its connection is looked at in Connections.`}>Not reached</StateChip> : null}
				{!isAway ? <DirectChip store={store} drive={drive} /> : null}
				{(!store.directHost || drive.access?.kind !== 'smb') && !isAway && !isUnreached ? <StateChip icon={<Cloud size={11} />} title="Asked through the cloud: the agent at home does it">Online</StateChip> : null}
				{!drive.isEditable ? <StateChip icon={<Lock size={11} />} title="Read only: nothing of it is changed. Make editable, in its ⋯, changes that">Read only</StateChip> : null}
			</div>
			)}
		</div>
	);
});

// beside the heading of the drives, while those listed are what this device kept: they are being read again
export const DriveReadMark = observer(function DriveReadMark({ store, size = 12 }) {
	if (store.spaceState !== 'kept') return null;
	const kept = store.driveKept?.timeMs ? ` (read ${timeOf(store.driveKept.timeMs)})` : '';
	const says = `As this device remembers them${kept}: being read again`;
	return (
		<Tooltip title={says} disableInteractive>
			<span className="fr-space-mark" role="status" aria-label={says} data-space-mark=""><RefreshCw size={size} className="fr-spin" /></span>
		</Tooltip>
	);
});

// in the place of the drives of the account while they are not as the service said them: read for the
// first time, not read (why, and Try again; those this device kept stay listed under it), nobody signed in
// (the host's own way in). The rest of Home is used meanwhile
const DriveSays = observer(function DriveSays({ store }) {
	const state = store.spaceState;
	if (state === 'ready' || state === 'kept') return null;
	if (state === 'reading') {
		return (
			<div className="fr-card fr-space-says" role="status" data-space-says="reading">
				<CircularProgress size={16} />
				<span className="fr-space-says-text"><span>Reading your file access points…</span></span>
			</div>
		);
	}
	if (state === 'signedOut') {
		return (
			<div className="fr-card fr-space-says" data-space-says="signedOut">
				<span className="fr-space-says-text">
					<span>Sign in to reach your files at home</span>
					{store.deviceHost ? <span className="fr-space-says-sub">What lies on this device is used without an account.</span> : null}
				</span>
				<Button size="small" variant="contained" startIcon={<LogIn size={14} />} onClick={() => store.host.signIn()} sx={{ flex: 'none' }}>Sign in</Button>
			</div>
		);
	}
	const isAgain = store.isSpaceReading;
	return (
		<div className="fr-card fr-space-says" role="alert" data-error="" data-space-says="failed">
			<span className="fr-space-says-text">
				<span className="fr-space-says-name">{store.driveKept ? 'Your file access points were not read again' : 'Your file access points were not read'}</span>
				<span className="fr-space-says-sub">{store.refusal.text}{store.driveKept ? ' They are listed as this device remembers them.' : ''}</span>
			</span>
			<Button size="small" variant="outlined" aria-disabled={isAgain ? 'true' : undefined} startIcon={isAgain ? <CircularProgress size={13} color="inherit" /> : <RefreshCw size={13} />}
				onClick={() => { if (!isAgain) void store.load(); }} sx={{ flex: 'none' }}>Try again</Button>
		</div>
	);
});

// Add a file access point…, beside the heading of the access points: greyed out where no agent could reach one, saying why
// and what to do (a mark for a finger; pressed, it says the same)
const DriveAddButton = observer(function DriveAddButton({ store }) {
	const why = store.driveAddWhy;
	return (
		<>
			{why ? <WhyMark why={why} label="Why no file access point is added now" /> : null}
			<Button size="small" variant="text" startIcon={<Plus size={14} />} aria-disabled={why ? 'true' : undefined} onClick={() => store.driveAddOpen()} data-drive-add=""
				sx={{ height: 26, whiteSpace: 'nowrap', ...(why ? { color: 'text.disabled' } : {}) }}>Add a file access point…</Button>
		</>
	);
});

export const FileHome = observer(function FileHome({ store, isWide }) {
	const driveNameOf = (driveId) => store.driveGet(driveId)?.name ?? '';
	// where the person was in a drive that went, or that is turned off, leads nowhere now: not listed
	const placeList = store.recent.placeList.filter((one) => store.driveIsUsed(one.driveId)).slice(0, 6);
	const fileList = store.recent.fileList.filter((one) => store.driveIsUsed(one.driveId)).slice(0, 6);
	const runningCount = store.jobRunningList.length;
	// known to hold none: said only once the service said so
	const isNoDrive = store.status === 'ready' && store.driveList.every((drive) => drive.isDevice);
	// pulled down from its top, the space is read again: what another device made, turned off or removed shows
	const boxRef = useRef(null);
	const pullRef = useRef(null);
	usePull(boxRef, pullRef, store.refresh);
	return (
		<div className="fr-home" ref={boxRef}>
			<div className="fr-pull" ref={pullRef} aria-hidden="true"><span /></div>
			<div className="fr-home-inner">
				<section>
					<div className="fr-section-head">
						<span className="fr-section-title">File access points</span><span className="fr-section-count">{store.driveList.length || ''}</span><DriveReadMark store={store} /><span className="fr-space" />
						<DriveAddButton store={store} />
					</div>
					<DriveSays store={store} />
					{isNoDrive ? (
						<div className="fr-card">
							<div className="fr-card-empty">
								No file access point yet. One is a folder of a network disk, a server, or a machine at home, opened here as a tile.
								{store.driveAddWhy ? ` ${store.driveAddWhy}` : ' Add a file access point… asks for the address and the account of the disk, then which folder it is, step by step.'}
								<div className="fr-card-empty-actions">
									{store.driveAddWhy ? null : <Button size="small" variant="contained" startIcon={<Plus size={14} />} onClick={() => store.driveAddOpen()}>Add a file access point…</Button>}
									{store.canManageOpen ? <Button size="small" variant={store.driveAddWhy ? 'contained' : 'text'} startIcon={<Settings2 size={14} />} onClick={store.manageOpen}>Open Manage</Button> : null}
								</div>
							</div>
						</div>
					) : null}
					{store.driveList.length > 0 ? <div className="fr-drive-grid" style={isNoDrive ? { marginTop: 8 } : undefined}>{store.driveList.map((drive) => <DriveTile key={drive.driveId} store={store} drive={drive} />)}</div> : null}
				</section>

				{runningCount > 0 ? (
					<section>
						<div className="fr-card">
							<button type="button" className="fr-card-row" onClick={() => store.jobPanelSet(true)}>
								<CircularProgress size={16} />
								<span className="fr-card-row-text"><span className="fr-card-row-name">{countText(runningCount, 'job')} running</span></span>
								<span className="fr-card-row-end">Show</span>
							</button>
						</div>
					</section>
				) : null}

				{/* wide: the bookmarks stand in the side panel, once */}
				{isWide ? null : (
					<section>
						<div className="fr-card" style={{ padding: '2px 0 6px' }}><BookmarkTree store={store} isWide={false} /></div>
					</section>
				)}

				{placeList.length > 0 ? (
					<section>
						<div className="fr-section-head">
							<span className="fr-section-title">Where you were lately</span><span className="fr-space" />
							<Button size="small" variant="text" onClick={store.recentClear} sx={{ height: 24 }}>Forget</Button>
						</div>
						<div className="fr-card">
							{placeList.map((one) => (
								<button type="button" className="fr-card-row" key={`${one.driveId}:${one.path}`} onClick={() => store.go(placeOf(one.driveId, one.path))}>
									<FileIcon kind="dir" size={20} />
									<span className="fr-card-row-text">
										<span className="fr-card-row-name">{pathName(one.path) || driveNameOf(one.driveId)}</span>
										<span className="fr-card-row-sub">{one.path ? `${driveNameOf(one.driveId)}${pathParent(one.path) ? ` / ${pathParent(one.path)}` : ''}` : 'The access point itself'}</span>
									</span>
									<span className="fr-card-row-end">{agoText(one.timeMs, store.now())}</span>
								</button>
							))}
						</div>
					</section>
				) : null}

				{fileList.length > 0 ? (
					<section>
						<div className="fr-section-head"><span className="fr-section-title">Opened lately</span></div>
						<div className="fr-card">
							{fileList.map((one) => (
								<button type="button" className="fr-card-row" key={`${one.driveId}:${one.path}`} onClick={() => store.viewerOpen(one.driveId, one.path, { name: one.name, isDir: false, size: one.size, mtimeMs: one.mtimeMs })}>
									<FileIcon kind={markKindOf(one)} size={20} />
									<span className="fr-card-row-text">
										<span className="fr-card-row-name">{one.name}</span>
										<span className="fr-card-row-sub">{driveNameOf(one.driveId)}{pathParent(one.path) ? ` / ${pathParent(one.path)}` : ''} · {sizeOf(one.size)}</span>
									</span>
									<span className="fr-card-row-end">{agoText(one.timeMs, store.now())}</span>
								</button>
							))}
						</div>
					</section>
				) : null}

				{/* the links are of an account: not offered while nobody is signed in */}
				{store.isSignInWanted ? null : (
				<section>
					<div className="fr-card">
						<button type="button" className="fr-card-row" onClick={() => store.linkPanelOpen()}>
							<Link2 size={18} />
							<span className="fr-card-row-text"><span className="fr-card-row-name">Shared links</span><span className="fr-card-row-sub">The folders anyone holding an address reads</span></span>
						</button>
					</div>
				</section>
				)}
			</div>
		</div>
	);
});
