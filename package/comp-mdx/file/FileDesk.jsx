import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Activity, Check, Ellipsis, House, Link2, LogIn, LogOut, Menu as MenuIcon, Plug, Plus, RefreshCw, X, Zap } from 'lucide-react';
import { Badge, Divider, Drawer, IconButton, ListItemIcon, Menu, MenuItem, Popover, ScopedCssBaseline, ThemeProvider, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { pointMenuProps } from '@wwf971/react-comp-misc/mui/menu-point.js';
import { TabStrip } from '@wwf971/react-comp-misc/mui/TabStrip.jsx';
import { themeOfMode, usePageMode } from '@wwf971/react-comp-misc/mui/theme.js';
import { driveIsOff } from './file-drive.js';
import { placeIsHome, placeOf } from './file-tab.js';
import { BookmarkTree } from './FileBookmark.jsx';
import { ConnectionView } from './FileConnection.jsx';
import { DirectChip, FileBrowse, PasteBar } from './FileBrowse.jsx';
import { FileDialogs } from './FileDialog.jsx';
import { EditSwitch } from './FileEdit.jsx';
import { DriveMenu, DriveReadMark, FileHome, driveMenuOnContext } from './FileHome.jsx';
import { JobPanel } from './FileJob.jsx';
import { LinkPanel } from './FileLink.jsx';
import { Notice, NoticeSlot } from './FileNotice.jsx';
import { FileViewer } from './FileViewer.jsx';
import { FileIcon, useWide } from './file-ui.jsx';
import './File.css';

// The portal Files drawn (../../doc/files.md): one tree of components for a browser and for a phone,
// laid out by the width of its own frame. It fills what it is put in.
//
//   <FileDesk store barLeading? barTrailing? access? title? />
//     store         a FileStore (the account's, or a link's)
//     barLeading    what stands first in the bar (the switcher of the portals of a doc page)
//     barTrailing   what stands last in the bar (the way to Manage, who is signed in)
//     access        given: shown in the place of everything under the bar (the account is not served,
//                   the space is being read, it was not read). a store that was opened (FileStore.open) is
//                   drawn without one before its space is read: Home says how the drives stand
//     title         the words of the bar (Files)
//
//   narrow (a phone)                              wide
//   ┌ ☰ Files        View|Edit  ⟳jobs  ⋯ ┐      ┌ Files               View|Edit  jobs  ⋯  [trailing] ┐
//   ├ tabs: Home | photo | project      + ┤      ├ tabs ───────────────────────────────────────── + ┤
//   │ Home: drives, bookmarks, lately     │      │ Home     │ ↑ ⌂ › Data › project        ★ ⟳      │
//   │   or a folder: its path, its tools, │      │ Drives   │ find…                  ⇅  ≣|▦  New    │
//   │   what it holds, the bar of what is │      │ Bookmarks│ Name              Size       Changed   │
//   │   chosen or pasted                  │      │  tree    │ rows                                  │
//   └─────────────────────────────────────┘      └──────────┴───────────────────────────────────────┘
//   the side is a drawer (☰)                      the side is a panel
//
// A file shown covers the frame; the jobs open from the bar; one dialog at a time (FileDialog.jsx). The
// connections of the account (FileConnection.jsx: the tree of them, each with its file access points)
// cover the frame too, opened by the row Connections of the side: the app has no portal Manage.

// the frame: the theme of the page's mode, the look of the portal
function FileShell({ children }) {
	const mode = usePageMode();
	return (
		<ThemeProvider theme={themeOfMode(mode, { isMenuCompact: true })}>
			<ScopedCssBaseline className="desk-kit not-prose fr">{children}</ScopedCssBaseline>
		</ThemeProvider>
	);
}

// the places a person goes to: Home, the file access points, the bookmarks; and the connections of the
// account, which open over the desk. a panel (wide) or a drawer (a phone)
const Side = observer(function Side({ store, isWide }) {
	const place = store.placeActive;
	const account = store.host.account;
	const entryList = store.host.sideEntryList?.(store) ?? [];
	return (
		<>
			<div style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column', paddingTop: 6 }}>
				<button type="button" className="fr-side-row" data-chosen={placeIsHome(place) ? '' : undefined} onClick={() => store.go(placeOf(''))}>
					<House size={16} /><span className="fr-side-row-name">Home</span>
				</button>
				<div className="fr-side-title">
					<span>File access points</span><DriveReadMark store={store} size={11} /><span className="fr-space" />
					<Tooltip title={store.driveAddWhy || 'Add a file access point…'} disableInteractive>
						<IconButton size="small" aria-label="Add a file access point…" aria-disabled={store.driveAddWhy ? 'true' : undefined} onClick={() => store.driveAddOpen()} sx={store.driveAddWhy ? { color: 'text.disabled' } : undefined}><Plus size={15} /></IconButton>
					</Tooltip>
				</div>
				{store.driveList.length === 0 ? <div className="fr-side-note">{{ ready: 'No access point yet.', signedOut: 'Nobody is signed in.', failed: 'Not read.' }[store.spaceState] ?? 'Being read…'}</div> : null}
				{store.driveList.map((drive) => {
					const isOff = driveIsOff(drive);
					const isAway = !isOff && drive.isAgentOnline === false;
					// a row is pressed as a whole; its ⋯ (what is done to the drive itself) is a button of its own in it
					return (
						<div role="button" tabIndex={0} key={drive.driveId} className="fr-side-row" data-side-drive={drive.driveId} data-chosen={place.driveId === drive.driveId ? '' : undefined} data-off={isOff ? '' : undefined}
							onClick={() => store.go(placeOf(drive.driveId))} onKeyDown={(event) => { if (event.key === 'Enter') store.go(placeOf(drive.driveId)); }} onContextMenu={driveMenuOnContext}
							title={isOff ? 'Turned off: press to see why it is not opened, and to turn it on' : isAway ? 'The agent at home does not answer' : undefined}>
							<FileIcon kind={drive.isDevice ? 'device' : 'drive'} size={16} />
							<span className="fr-side-row-name" style={isAway || isOff ? { opacity: 0.55 } : undefined}>{drive.name}</span>
							<span className="fr-side-row-end">{isOff ? 'off' : isAway ? 'away' : <DirectChip store={store} drive={drive} isStatic />}</span>
							<DriveMenu store={store} drive={drive} isNarrow />
						</div>
					);
				})}
				<div style={{ marginTop: 8 }}><BookmarkTree store={store} isWide={isWide} sx={{ flex: '1 0 auto' }} /></div>
			</div>
			{/* under the places: the connections of the account (what the access points above lie on; of an account,
			    so not while nobody is signed in), then the rows of the host's own (file-host.js: sideEntryList) */}
			{!store.isSignInWanted || entryList.length > 0 ? (
				<div className="fr-side-own">
					{store.isSignInWanted ? null : (
						<button type="button" className="fr-side-row" data-side-entry="connections" onClick={() => store.connectionOpen()} title="How your agents reach the disks: each connection with its file access points">
							<Plug size={16} /><span className="fr-side-row-name">Connections</span>
							<span className="fr-side-row-end">{store.connection.isRead ? store.connection.shownList.length || '' : ''}</span>
						</button>
					)}
					{entryList.map((entry) => (
						<button type="button" key={entry.id} className="fr-side-row" data-side-entry={entry.id} onClick={() => { store.sideSet(false); entry.onOpen?.(); }}>
							{entry.icon ?? null}<span className="fr-side-row-name">{entry.name}</span>
							{entry.end ? <span className="fr-side-row-end">{entry.end}</span> : null}
						</button>
					))}
				</div>
			) : null}
			{account ? (
				<div className="fr-account">
					<span className="fr-side-row-name" title={account.name}>{account.name}</span>
					<Tooltip title="Sign out" disableInteractive><IconButton size="small" aria-label="Sign out" onClick={() => account.signOut?.()}><LogOut size={16} /></IconButton></Tooltip>
				</div>
			) : store.isSignInWanted ? (
				// nobody is signed in, and the host signs a person in itself (file-host.js: signIn)
				<div className="fr-account" data-sign-in="">
					<button type="button" className="fr-side-row" data-side-sign-in="" onClick={() => { store.sideSet(false); store.host.signIn(); }}>
						<LogIn size={16} /><span className="fr-side-row-name">Sign in</span>
					</button>
				</div>
			) : null}
		</>
	);
});

// the tabs: the folders open at once, each going back and forward on its own
const Tabs = observer(function Tabs({ store }) {
	const [menu, menuSet] = useState(null);   // { point, tabId }
	const tabList = store.tabList.map((tab) => {
		const drive = store.driveGet(tab.driveId);
		return { id: tab.id, label: store.tabLabelOf(tab), title: placeIsHome(tab) ? 'Home: your file access points' : `${drive?.name ?? ''}${tab.path ? ` / ${tab.path}` : ''}` };
	});
	const close = () => menuSet(null);
	return (
		<div className="fr-tabs">
			<TabStrip tabList={tabList} activeId={store.tabActiveId} label="The folders open" closeLabel="Close the tab" onActivate={store.tabActivate} onClose={store.tabClose}
				onReorder={store.tabMove} onMenu={(tabId, point) => menuSet({ point, tabId })}
				after={<Tooltip title="A new tab" disableInteractive><IconButton size="small" aria-label="A new tab" onClick={() => store.tabNew()} sx={{ alignSelf: 'center', ml: 0.25 }}><Plus size={15} /></IconButton></Tooltip>}
				sx={{ flex: '1 1 auto', minWidth: 0 }} />
			<Menu {...pointMenuProps(menu?.point ?? null, close)}>
				{menu?.tabId ? [
					<MenuItem key="dup" onClick={() => { store.tabDuplicate(menu.tabId); close(); }}>Duplicate the tab</MenuItem>,
					<MenuItem key="others" disabled={store.tabList.length < 2} onClick={() => { store.tabCloseOthers(menu.tabId); close(); }}>Close the other tabs</MenuItem>,
					<MenuItem key="close" onClick={() => { store.tabClose(menu.tabId); close(); }}>Close the tab</MenuItem>,
				] : <MenuItem onClick={() => { store.tabNew(); close(); }}>A new tab</MenuItem>}
			</Menu>
		</div>
	);
});

export const FileDesk = observer(function FileDesk({ store, barLeading = null, barTrailing = null, access = null, title = 'Files' }) {
	const frameRef = useRef(null);
	const jobButtonRef = useRef(null);
	const isWide = useWide(frameRef);
	const [moreAnchor, moreAnchorSet] = useState(null);
	const isLink = store.isLink;
	const place = store.placeActive;
	const runningCount = store.jobRunningList.length;
	// what the bar offers is there once the space is read, or the desk was opened before it (FileStore.open)
	const isServed = !access && (store.status === 'ready' || store.isOpen);
	const moreClose = () => moreAnchorSet(null);
	const isAnyDirect = store.driveList.some((drive) => store.isDirect(drive.driveId));
	return (
		<FileShell>
			<div className="fr-frame" ref={frameRef} data-wide={isWide ? '' : undefined}>
				<div className="fr-bar">
					{barLeading}
					{!isWide && !isLink && isServed ? <IconButton aria-label="Home, file access points, bookmarks and connections" onClick={() => store.sideSet(true)}><MenuIcon size={19} /></IconButton> : null}
					<span className="fr-bar-title">{isLink ? store.link?.name || 'Shared folder' : title}</span>
					<span className="fr-space" />
					{isServed && !isLink ? <EditSwitch store={store} isIconOnly={!isWide} /> : null}
					{isServed && ((isWide && !isLink) || store.jobList.length > 0) ? (
						<Tooltip title={runningCount ? `${runningCount} running: what is copied, moved, deleted, brought` : 'Jobs: what was copied, moved, deleted, brought'} disableInteractive>
							<IconButton ref={jobButtonRef} aria-label="Jobs" onClick={() => store.jobPanelSet(!store.isJobPanelOpen)}>
								<Badge badgeContent={runningCount} color="primary" max={99}><Activity size={18} /></Badge>
							</IconButton>
						</Tooltip>
					) : null}
					{isServed && !isLink ? (
						<>
							<Tooltip title="More" disableInteractive><IconButton aria-label="More" aria-haspopup="menu" onClick={(event) => moreAnchorSet(event.currentTarget)}><Ellipsis size={18} /></IconButton></Tooltip>
							<Menu anchorEl={moreAnchor} open={Boolean(moreAnchor)} onClose={moreClose}>
								<MenuItem onClick={() => { void store.load(); store.refresh(); moreClose(); }}><ListItemIcon><RefreshCw size={15} /></ListItemIcon>Read everything again</MenuItem>
								<MenuItem onClick={() => { void store.linkPanelOpen(); moreClose(); }}><ListItemIcon><Link2 size={15} /></ListItemIcon>Shared links…</MenuItem>
<MenuItem onClick={() => { store.connectionOpen(); moreClose(); }} data-more-connections=""><ListItemIcon><Plug size={15} /></ListItemIcon>Connections…</MenuItem>
								<MenuItem onClick={() => { store.jobPanelSet(true); moreClose(); }}><ListItemIcon><Activity size={15} /></ListItemIcon>Jobs…</MenuItem>
								{store.directHost ? <Divider /> : null}
								{store.directHost ? (
									<MenuItem onClick={() => { store.directWantedSet(!store.isDirectWanted); moreClose(); }} sx={{ alignItems: 'flex-start' }}>
										<ListItemIcon sx={{ mt: 0.25 }}>{store.isDirectWanted ? <Check size={15} /> : <Zap size={15} />}</ListItemIcon>
										<span>Direct mode: when the disk is near<br /><span style={{ fontSize: 12, opacity: 0.7 }}>{isAnyDirect ? 'On now: a disk is asked by this device itself' : store.isDirectWanted ? 'No disk answers on this network now' : 'Off: everything is asked through the cloud'}</span></span>
									</MenuItem>
								) : null}
							</Menu>
						</>
					) : null}
					{barTrailing}
				</div>
				{access ? <div className="fr-main">{access}</div> : (
					<>
						{isLink ? null : <Tabs store={store} />}
						<div className="fr-body">
							{isWide && !isLink ? <aside className="fr-side"><Side store={store} isWide /></aside> : null}
							{placeIsHome(place) ? <div className="fr-main"><FileHome store={store} isWide={isWide} /><NoticeSlot store={store} /><PasteBar store={store} /></div> : <FileBrowse store={store} isWide={isWide} />}
						</div>
						{!isWide && !isLink ? (
							<Drawer open={store.isSideOpen} onClose={() => store.sideSet(false)} container={() => frameRef.current} ModalProps={{ keepMounted: false }} sx={{ position: 'absolute' }}
								slotProps={{ paper: { sx: { position: 'absolute' } }, backdrop: { sx: { position: 'absolute' } } }}>
								<div className="fr-side-drawer"><Side store={store} isWide={false} /></div>
							</Drawer>
						) : null}
						<FileViewer store={store} isWide={isWide} />
					</>
				)}
				{isWide ? (
					<Popover open={store.isJobPanelOpen} anchorEl={jobButtonRef.current} onClose={() => store.jobPanelSet(false)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
						<JobPanel store={store} />
					</Popover>
				) : (
					<Drawer anchor="bottom" open={store.isJobPanelOpen} onClose={() => store.jobPanelSet(false)} container={() => frameRef.current} sx={{ position: 'absolute' }}
						slotProps={{ paper: { sx: { position: 'absolute', borderRadius: '12px 12px 0 0' } }, backdrop: { sx: { position: 'absolute' } } }}>
						<JobPanel store={store} />
					</Drawer>
				)}
				<LinkPanel store={store} />
				{/* the connections of the account, over the desk: its own head leads back; what was said stands over it */}
				{store.connection.isOpen && !isLink ? (
					<div className="fr-layer" data-layer="connections">
						<ConnectionView model={store.connection} onClose={store.connection.close}><Notice store={store} /></ConnectionView>
					</div>
				) : null}
				<FileDialogs store={store} />
				{/* over a file shown, and where no folder is drawn: said over the whole frame. else it stands just above the foot of the folder (NoticeSlot) */}
				{(store.viewer || access) && !store.connection.isOpen ? <Notice store={store} /> : null}
			</div>
		</FileShell>
	);
});
