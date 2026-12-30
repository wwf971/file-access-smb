import { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import {
	ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardPaste, Cloud, Copy, Download, Ellipsis, FilePlus, FolderInput, FolderPlus, FolderSearch, House,
	Info, Link2, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Star, Trash2, Upload, X, Zap,
} from 'lucide-react';
import { Button, CircularProgress, Divider, IconButton, ListItemIcon, Menu, MenuItem, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionMenu, SearchField, WhyDisabled } from '@wwf971/react-comp-misc/mui';
import { eventIsOwn, pointMenuProps } from '@wwf971/react-comp-misc/mui/menu-point.js';
import { PageModeSwitch, viewModeListOf } from '@wwf971/react-comp-misc/mui/PageModeSwitch.jsx';
import { WhyMark } from '@wwf971/react-comp-misc/mui/WhyMark.jsx';
import { ACCESS_SMB, isThumbOffered, pathJoin, pathName, pathParent, pathPartList } from './file-format.js';
import { LOOK_GRID, LOOK_LIST, SORT_KIND, SORT_NAME, SORT_SIZE, SORT_TIME } from './file-list.js';
import { placeOf } from './file-tab.js';
import { countText } from './file-words.js';
import { NoticeSlot } from './FileNotice.jsx';
import { DIRECT_ON, DIRECT_PROBING } from './FileStore.js';
import { FileIcon, Says, StateChip, Tick, entrySaysOf, markKindOf, sizeOf, timeOf, useInSight, useLongPress } from './file-ui.jsx';

// A folder of a drive, as the active tab shows it (../../doc/files.md#a-folder): the way down to it, the
// tools of the list (found by what is typed, the sort, list or tiles, what is made here), what it holds
// as rows or as tiles, and at its foot what is chosen with what can be done to it, or what waits to be
// pasted. A press on a thing is the action (a folder is entered, a file is shown); a long press on a
// phone, a box or Ctrl / Shift with the press on a wide frame, chooses. What changes a drive is shown
// only where the drive is changed now (store.canChange: an editable drive, Edit on).

const SORT_LABEL = { [SORT_NAME]: 'Name', [SORT_TIME]: 'Changed', [SORT_SIZE]: 'Size', [SORT_KIND]: 'Kind' };

// what can be done with the things given (those chosen, or the one a menu was opened on): each
// { id, label, icon, run, why? (greyed out, saying why), tone?, isDividerBefore? }
export function actionListOf(store, itemList, { isMenu = false } = {}) {
	if (itemList.length === 0) return [];
	const one = itemList.length === 1 ? itemList[0] : null;
	const driveId = itemList[0].driveId;
	const list = [];
	if (isMenu && one) {
		list.push({ id: 'open', label: one.isDir ? 'Open' : 'Show', icon: <ArrowRight size={16} />, run: () => store.entryOpen(one.driveId, one.path, one.entry) });
		if (one.isDir && !store.isLink) list.push({ id: 'openTab', label: 'Open in a new tab', icon: <Plus size={16} />, run: () => store.entryOpen(one.driveId, one.path, one.entry, { isNewTab: true }) });
	}
	const drive = store.driveGet(driveId);
	const changeWhy = store.changeWhy(driveId);
	// a device that shows its own storage as a drive downloads nothing: a thing is copied there
	if (!store.deviceHost) {
		const downloadWhy = store.downloadWhy(itemList);
		list.push({ id: 'download', label: 'Download', icon: <Download size={16} />, why: downloadWhy, run: () => { void store.download(itemList); store.selectionClear(); } });
	}
	if (!store.isLink) {
		list.push({ id: 'copy', label: 'Copy', icon: <Copy size={16} />, run: () => store.clipboardAdd('copy', itemList), isDividerBefore: isMenu });
		// what changes the drive is shown greyed out where the drive is not changed now, saying why
		list.push({ id: 'move', label: 'Move', icon: <FolderInput size={16} />, why: changeWhy, run: () => store.clipboardAdd('move', itemList) });
		if (one) list.push({ id: 'rename', label: 'Rename', icon: <Pencil size={16} />, why: changeWhy, run: () => store.dialogOpen({ kind: 'rename', item: one }) });
	}
	if (one?.isDir && !store.isLink && !drive?.isDevice) {
		const isMarked = Boolean(store.bookmarkOf(one.driveId, one.path));
		list.push({ id: 'bookmark', label: isMarked ? 'Unmark' : 'Bookmark', icon: <Star size={16} fill={isMarked ? 'currentColor' : 'none'} />, run: () => { store.bookmarkPlaceToggle(one.driveId, one.path); store.selectionClear(); } });
		list.push({ id: 'link', label: 'Share link', icon: <Link2 size={16} />, run: () => { void store.linkPanelOpen({ driveId: one.driveId, path: one.path }); store.selectionClear(); } });
	}
	if (one) list.push({ id: 'details', label: 'Details', icon: <Info size={16} />, run: () => store.dialogOpen({ kind: 'details', item: one }) });
	if (!store.isLink) list.push({ id: 'delete', label: 'Delete', icon: <Trash2 size={16} />, tone: 'danger', why: changeWhy, run: () => store.deleteAsk(itemList), isDividerBefore: isMenu });
	return list;
}

// ------------------------------------------------------------------------------------- the path

// which way a drive is asked: pressed, the other way
export const DirectChip = observer(function DirectChip({ store, drive, isStatic = false }) {
	if (!store.directHost || !drive || drive.access?.kind !== ACCESS_SMB) return null;
	const state = store.directStateOf(drive.driveId);
	const why = store.directWhyNot(drive);
	// isStatic: said, not switched (inside something that is pressed itself)
	const toggle = isStatic ? undefined : () => store.directToggle(drive.driveId);
	if (state === DIRECT_ON) return <StateChip tone="direct" icon={<Zap size={11} />} title="This access point is asked by this device itself, on the network of the disk. Press to ask it through the cloud" onClick={toggle}>Direct</StateChip>;
	if (state === DIRECT_PROBING) return <StateChip icon={<RefreshCw size={11} className="fr-spin" />} title="Looking for the disk on this network">Looking</StateChip>;
	return <StateChip icon={<Cloud size={11} />} title={why || 'This access point is asked through the cloud. Press to ask the disk itself when it is on this network'} onClick={toggle}>Cloud</StateChip>;
});

const PathBar = observer(function PathBar({ store, isWide }) {
	const place = store.placeActive;
	const drive = store.driveActive;
	const folder = store.folderActive;
	const stepsRef = useRef(null);
	const partList = pathPartList(place.path);
	// the folder shown is the last step: brought into sight
	useEffect(() => { const box = stepsRef.current; if (box) box.scrollLeft = box.scrollWidth; }, [place.driveId, place.path]);
	const isMarked = Boolean(store.bookmarkOf(place.driveId, place.path));
	const isBusy = folder?.status === 'loading' || folder?.isRefreshing;
	const isRoot = partList.length === 0;
	return (
		<div className="fr-path">
			{isWide ? (
				<>
					<Tooltip title={store.canBack ? 'Go back' : 'Nowhere to go back to in this tab'} disableInteractive><span><IconButton size="small" aria-label="Go back" disabled={!store.canBack} onClick={store.back}><ArrowLeft size={16} /></IconButton></span></Tooltip>
					<Tooltip title={store.canForward ? 'Go forward' : 'Nowhere to go forward to in this tab'} disableInteractive><span><IconButton size="small" aria-label="Go forward" disabled={!store.canForward} onClick={store.forward}><ArrowRight size={16} /></IconButton></span></Tooltip>
				</>
			) : null}
			<Tooltip title={isRoot && store.isLink ? 'This is the folder the link opens' : 'To the folder above'} disableInteractive>
				<span><IconButton size="small" aria-label="To the folder above" disabled={isRoot && store.isLink} onClick={store.up}><ArrowUp size={isWide ? 16 : 19} /></IconButton></span>
			</Tooltip>
			<div className="fr-path-steps" ref={stepsRef} role="navigation" aria-label="The way to this folder">
				{store.isLink ? null : (
					<>
						<button type="button" className="fr-path-step" aria-label="Home" title="Home: your access points" onClick={() => store.go(placeOf(''))}><House size={16} /></button>
						<span className="fr-path-sep"><ChevronRight size={14} /></span>
					</>
				)}
				<button type="button" className="fr-path-step" data-last={isRoot ? '' : undefined} onClick={() => store.go(placeOf(place.driveId))}>
					<FileIcon kind={store.isLink ? 'dir' : drive?.isDevice ? 'device' : 'drive'} size={15} />{drive?.name ?? 'An access point'}
				</button>
				{partList.map((part, index) => (
					<span key={`${index}:${part}`} style={{ display: 'contents' }}>
						<span className="fr-path-sep"><ChevronRight size={14} /></span>
						<button type="button" className="fr-path-step" data-last={index === partList.length - 1 ? '' : undefined} onClick={() => store.go(placeOf(place.driveId, partList.slice(0, index + 1).join('/')))}>{part}</button>
					</span>
				))}
			</div>
			<DirectChip store={store} drive={drive} />
			{drive && !drive.isEditable && !store.isLink ? <StateChip icon={<Lock size={11} />} title="This access point is read only: Make editable, in its ⋯ on Home, lets it be changed">Read only</StateChip> : null}
			{store.isLink || drive?.isDevice ? null : (
				<Tooltip title={isMarked ? 'Bookmarked: press to remove the bookmark' : 'Bookmark this folder'} disableInteractive>
					<IconButton size="small" aria-label={isMarked ? 'Remove the bookmark of this folder' : 'Bookmark this folder'} aria-pressed={isMarked} onClick={() => store.bookmarkPlaceToggle(place.driveId, place.path)}>
						<Star size={16} fill={isMarked ? 'currentColor' : 'none'} color={isMarked ? 'var(--fr-folder)' : 'currentColor'} />
					</IconButton>
				</Tooltip>
			)}
			{/* a button of the host's own for the place shown (file-host.js: placeActionOf) */}
			{store.host.placeActionOf?.(place, store) ?? null}
			<Tooltip title="Read this folder again" disableInteractive>
				<IconButton size="small" aria-label="Read this folder again" onClick={store.refresh}><RefreshCw size={16} className={isBusy ? 'fr-spin' : undefined} /></IconButton>
			</Tooltip>
		</div>
	);
});

// ------------------------------------------------------------------------------------ the tools

const Tools = observer(function Tools({ store, isWide, onUpload }) {
	const place = store.placeActive;
	const view = store.viewActive;
	const state = store.tabStateActive;
	const [sortAnchor, sortAnchorSet] = useState(null);
	const filterText = state?.filterText ?? '';
	const canChange = store.canChangeHere;
	// a link that shares its folder alone is answered no search below it
	const canSearchBelow = !store.isLink || Boolean(store.link?.isDeep);
	const sortChoose = (sort) => { store.viewSet(sort === view.sort ? { isReverse: !view.isReverse } : { sort, isReverse: false }); sortAnchorSet(null); };
	return (
		<div className="fr-tools">
			<div className="fr-tools-find">
				<SearchField value={filterText} onChange={store.filterSet} placeholder={isWide && canSearchBelow ? 'Find in this folder (Enter: search the folders below)' : 'Find in this folder'} label="Find in this folder" fullWidth
					onKeyDown={(event) => { if (event.key === 'Enter' && filterText.trim() && canSearchBelow) void store.searchRun(filterText); }} />
			</div>
			{filterText.trim() && canSearchBelow ? (
				<Tooltip title="Search the folders below this one for these words" disableInteractive>
					<IconButton size="small" aria-label="Search the folders below" onClick={() => void store.searchRun(filterText)}><FolderSearch size={17} /></IconButton>
				</Tooltip>
			) : null}
			<span className="fr-space" />
			<Tooltip title={`Sorted by ${SORT_LABEL[view.sort].toLowerCase()}${view.isReverse ? ', the other way up' : ''}`} disableInteractive>
				<IconButton size="small" aria-label="How this folder is sorted" aria-haspopup="menu" onClick={(event) => sortAnchorSet(event.currentTarget)}><ArrowUpDown size={17} /></IconButton>
			</Tooltip>
			<Menu anchorEl={sortAnchor} open={Boolean(sortAnchor)} onClose={() => sortAnchorSet(null)}>
				{Object.entries(SORT_LABEL).map(([sort, label]) => (
					<MenuItem key={sort} onClick={() => sortChoose(sort)}>
						<ListItemIcon>{view.sort === sort ? (view.isReverse ? <ArrowDown size={15} /> : <ArrowUp size={15} />) : null}</ListItemIcon>{label}
					</MenuItem>
				))}
				<Divider />
				<MenuItem onClick={() => { store.hiddenShownSet(!store.isHiddenShown); sortAnchorSet(null); }}>
					<ListItemIcon>{store.isHiddenShown ? <Check size={15} /> : null}</ListItemIcon>Show hidden things
				</MenuItem>
			</Menu>
			<PageModeSwitch value={view.look === LOOK_GRID ? 'icon' : 'list'} onChange={(next) => store.viewSet({ look: next === 'icon' ? LOOK_GRID : LOOK_LIST })} label="How this folder is shown" modeList={viewModeListOf('Tiles, with a small picture of each picture', 'One a row')} isIconOnly />
			{canChange ? (
				<ActionMenu label="New" icon={<Plus size={isWide ? 16 : 18} />} isLabelShown={isWide} variant={isWide ? 'outlined' : undefined}
					itemList={[
						{ id: 'folder', label: 'New folder', icon: <FolderPlus size={16} />, isFocusLeft: true },
						{ id: 'text', label: 'New text file', icon: <FilePlus size={16} />, isFocusLeft: true },
						...(store.driveActive?.isDevice ? [] : [{ id: 'upload', label: 'Upload files…', icon: <Upload size={16} />, isDividerBefore: true }]),
					]}
					onChoose={(item) => {
						if (item.id === 'upload') onUpload();
						else store.dialogOpen({ kind: item.id === 'folder' ? 'folderNew' : 'textNew', driveId: place.driveId, path: place.path });
					}} />
			) : store.isLink ? null : <WhyMark why={`Nothing is made or changed here now. ${store.changeWhy(place.driveId)}`} label="Why nothing is changed here" />}
		</div>
	);
});

// ------------------------------------------------------------------------- what the folder holds

// one thing of the folder, as a row or as a tile. plain props: drawn again only when its own changed
function EntryRow({ entry, look, isChosen, isSelecting, isCut, count, thumb, barredWhy, onPress, onLong, onMenu, onTick, isWide }) {
	const press = useLongPress(onLong);
	const kind = markKindOf(entry);
	const mark = thumb ? <img src={thumb} alt="" loading="lazy" draggable={false} /> : <FileIcon kind={kind} size={look === LOOK_GRID ? 44 : isWide ? 18 : 34} />;
	const common = {
		role: 'row', 'data-name': entry.name, 'data-chosen': isChosen ? '' : undefined, 'data-cut': isCut ? '' : undefined, 'data-barred': barredWhy ? '' : undefined,
		title: barredWhy || undefined, 'aria-selected': isChosen,
		onClick: onPress,
		onContextMenu: (event) => { if (!eventIsOwn(event)) return; press.onContextMenu(event); if (event.defaultPrevented) return; event.preventDefault(); onMenu({ x: event.clientX, y: event.clientY }); },
		onPointerDown: press.onPointerDown, onPointerMove: press.onPointerMove, onPointerUp: press.onPointerUp, onPointerCancel: press.onPointerCancel, onPointerLeave: press.onPointerLeave, onClickCapture: press.onClickCapture,
	};
	const tick = isSelecting || isWide ? <span className="fr-row-tick" onClick={(event) => { event.stopPropagation(); onTick(event); }}><Tick isOn={isChosen} isShown={isSelecting} /></span> : null;
	if (look === LOOK_GRID) {
		return (
			<div className="fr-tile" {...common}>
				{tick}
				<div className="fr-tile-mark">{mark}</div>
				<div className="fr-tile-name">{entry.name}</div>
				<div className="fr-tile-sub">{entrySaysOf(entry, count) || '\u00a0'}</div>
			</div>
		);
	}
	return (
		<div className="fr-row" {...common}>
			{tick}
			<span className="fr-row-mark">{mark}</span>
			<span className="fr-row-text">
				<span className="fr-row-name">{entry.name}</span>
				<span className="fr-row-sub"><span>{entrySaysOf(entry, count)}</span><span>{timeOf(entry.mtimeMs)}</span></span>
			</span>
			<span className="fr-row-size fr-col-size">{entrySaysOf(entry, count)}</span>
			<span className="fr-row-time fr-col-time">{timeOf(entry.mtimeMs)}</span>
			<span className="fr-row-more">
				<IconButton size="small" aria-label={`What can be done with ${entry.name}`} onClick={(event) => { event.stopPropagation(); const box = event.currentTarget.getBoundingClientRect(); onMenu({ x: box.left, y: box.bottom }); }}><Ellipsis size={15} /></IconButton>
			</span>
		</div>
	);
}

const PULL_MAX = 84;
const PULL_GO = 62;

// drawn down from its top, a list is read again (a finger alone: a wheel scrolls). Home is read again so too
export function usePull(boxRef, pullRef, onPull) {
	useEffect(() => {
		const box = boxRef.current;
		const pull = pullRef.current;
		if (!box || !pull) return undefined;
		let startY = null;
		let height = 0;
		const set = (value) => { height = value; pull.style.height = `${value}px`; pull.dataset.go = value >= PULL_GO ? '1' : ''; pull.firstChild.textContent = value >= PULL_GO ? 'Let go to read again' : 'Pull to read again'; };
		const onStart = (event) => { startY = box.scrollTop <= 0 && event.touches.length === 1 ? event.touches[0].clientY : null; };
		const onMove = (event) => {
			if (startY === null) return;
			const delta = event.touches[0].clientY - startY;
			if (delta <= 0 || box.scrollTop > 0) { if (height) set(0); return; }
			set(Math.min(PULL_MAX, delta * 0.5));
		};
		const onEnd = () => {
			if (height >= PULL_GO) onPull();
			startY = null;
			if (height) set(0);
		};
		box.addEventListener('touchstart', onStart, { passive: true });
		box.addEventListener('touchmove', onMove, { passive: true });
		box.addEventListener('touchend', onEnd);
		box.addEventListener('touchcancel', onEnd);
		return () => {
			box.removeEventListener('touchstart', onStart);
			box.removeEventListener('touchmove', onMove);
			box.removeEventListener('touchend', onEnd);
			box.removeEventListener('touchcancel', onEnd);
		};
	}, [boxRef, pullRef, onPull]);
}

const EntryList = observer(function EntryList({ store, isWide, onMenu }) {
	const place = store.placeActive;
	const folder = store.folderActive;
	const view = store.viewActive;
	const state = store.tabStateActive;
	const boxRef = useRef(null);
	const pullRef = useRef(null);
	const moreRef = useRef(null);
	const entryList = store.entryShownList;
	const chosenSet = useMemo(() => new Set(state?.selectedNameList ?? []), [state?.selectedNameList]);
	const isSelecting = store.isSelecting;
	const cutSet = useMemo(() => new Set(store.clipboardList.filter((group) => group.mode === 'move').flatMap((group) => group.itemList.filter((item) => item.driveId === place.driveId).map((item) => item.path))), [store.clipboardList, place.driveId]);
	usePull(boxRef, pullRef, store.refresh);
	// what the rows in sight still lack: how many things a folder holds, the small picture of a picture
	useInSight(boxRef, (nameList) => {
		const byName = new Map(entryList.map((entry) => [entry.name, entry]));
		const folderNameList = nameList.filter((name) => byName.get(name)?.isDir);
		const pictureNameList = nameList.filter((name) => byName.get(name) && !byName.get(name).isDir && isThumbOffered(name));
		if (folderNameList.length) void store.countNeed(place.driveId, place.path, folderNameList);
		if (pictureNameList.length) void store.thumbNeed(place.driveId, place.path, pictureNameList);
	}, `${folder?.key}:${entryList.length}:${view.look}:${folder?.timeLoadedMs}`);
	// the rest of a long folder is read as its end comes into sight
	useEffect(() => {
		const box = boxRef.current;
		const more = moreRef.current;
		if (!box || !more || typeof IntersectionObserver === 'undefined') return undefined;
		const observer = new IntersectionObserver((list) => { if (list.some((one) => one.isIntersecting)) void store.folderMore(place.driveId, place.path); }, { root: box, rootMargin: '300px 0px' });
		observer.observe(more);
		return () => observer.disconnect();
	}, [store, place.driveId, place.path, folder?.cursor, entryList.length]);
	// another folder is shown from its top
	useEffect(() => { if (boxRef.current) boxRef.current.scrollTop = 0; }, [place.driveId, place.path]);

	if (!folder || (folder.status === 'loading' && folder.entryList.length === 0)) return <div className="fr-scroll"><Says title="Reading this folder…"><CircularProgress size={18} /></Says></div>;
	if (folder.status === 'error') {
		return (
			<div className="fr-scroll">
				{folder.refusal.reason === 'accessNeeded' ? (
					<Says title="The storage of this device is not opened to the app yet" says="Allow it once, on the screen of the device that opens: the folders of the device are then listed here, and files are copied to and from them." icon={<ShieldCheck size={28} />}>
						<Button size="small" variant="contained" onClick={() => void store.deviceAccessAsk()}>Allow…</Button>
					</Says>
				) : (
					<Says title={folder.refusal.isAway ? 'The agent at home does not answer' : 'This folder was not read'} says={folder.refusal.isAway ? 'The machine it runs on may be off, or off the network. Nothing is lost: try again when it is back.' : folder.refusal.text} isError>
						<Button size="small" onClick={store.refresh}>Try again</Button>
					</Says>
				)}
			</div>
		);
	}
	const filterText = state?.filterText ?? '';
	const onPress = (entry) => (event) => {
		const name = entry.name;
		if (event.shiftKey) { store.selectRange(name); return; }
		if (event.ctrlKey || event.metaKey || isSelecting) { store.selectToggle(name); return; }
		store.entryOpen(place.driveId, pathJoin(place.path, name), entry);
	};
	const sortHead = (sort, label) => (
		<button type="button" onClick={() => store.viewSet(sort === view.sort ? { isReverse: !view.isReverse } : { sort, isReverse: false })} title={`Sort by ${label.toLowerCase()}`}>
			{label}{view.sort === sort ? (view.isReverse ? <ArrowDown size={12} /> : <ArrowUp size={12} />) : null}
		</button>
	);
	const rowList = entryList.map((entry) => {
		const path = pathJoin(place.path, entry.name);
		return (
			<EntryRow key={entry.name} entry={entry} look={view.look} isWide={isWide} isChosen={chosenSet.has(entry.name)} isSelecting={isSelecting} isCut={cutSet.has(path)}
				count={entry.isDir ? folder.countByName[entry.name] : undefined} thumb={entry.isDir ? '' : folder.thumbByName[entry.name] || ''}
				barredWhy={entry.isDir ? store.enterWhy(place.driveId, path) : ''}
				onPress={onPress(entry)} onLong={() => store.selectOnly(entry.name)} onTick={(event) => (event.shiftKey ? store.selectRange(entry.name) : store.selectToggle(entry.name))}
				onMenu={(point) => onMenu(point, store.itemOf(place.driveId, path, entry))} />
		);
	});
	return (
		<div className="fr-scroll" ref={boxRef} role="table" aria-label="What this folder holds" aria-busy={folder.isRefreshing || undefined}>
			<div className="fr-pull" ref={pullRef} aria-hidden="true"><span /></div>
			{view.look === LOOK_LIST ? (
				<div className="fr-list-head" role="row">
					<span className="fr-col-name">{sortHead(SORT_NAME, 'Name')}</span>
					<span className="fr-col-size" style={{ display: 'flex' }}>{sortHead(SORT_SIZE, 'Size')}</span>
					<span className="fr-col-time" style={{ display: 'flex' }}>{sortHead(SORT_TIME, 'Changed')}</span>
					<span className="fr-col-end" />
				</div>
			) : null}
			{entryList.length === 0 ? (
				<Says title={filterText ? 'Nothing here is named so' : 'This folder is empty'}
					says={filterText ? (folder.cursor ? `Among the ${folder.entryList.length.toLocaleString('en-US')} things read so far. Search the folders below, or scroll on.` : 'Search the folders below this one with the button beside the field.') : store.canChangeHere ? 'Make a folder, or upload files, with New.' : ''} />
			) : view.look === LOOK_GRID ? <div className="fr-grid">{rowList}</div> : rowList}
			{folder.cursor || folder.isMoreLoading ? (
				<div className="fr-list-foot" ref={moreRef}>
					{folder.isMoreLoading ? <CircularProgress size={14} /> : null}
					<span>Showing {folder.entryList.length.toLocaleString('en-US')} of {folder.total.toLocaleString('en-US')}</span>
					{!folder.isMoreLoading ? <Button size="small" variant="text" onClick={() => store.folderMore(place.driveId, place.path)}>Read more</Button> : null}
				</div>
			) : entryList.length > 0 ? <div className="fr-list-foot"><span>{countText(folder.total, 'item')}{filterText ? `, ${entryList.length.toLocaleString('en-US')} named so` : ''}</span></div> : null}
		</div>
	);
});

// what a search below the folder found: each with where it lies
const SearchResult = observer(function SearchResult({ store, isWide, onMenu }) {
	const search = store.tabStateActive?.search;
	if (!search) return null;
	const place = store.placeActive;
	const where = pathName(place.path) || store.driveActive?.name || 'this access point';
	return (
		<>
			<div className="fr-search-head">
				<span className="fr-foot-text">
					{search.status === 'loading' ? `Searching below ${where} for “${search.query}”…`
						: search.status === 'error' ? 'The search was not answered'
							: `${countText(search.hitList.length, 'thing')} below ${where} named “${search.query}”${search.isMore ? ' (the first found)' : ''}${search.isPartial ? ' · the agent stopped after a while: not everything was looked at' : ''}`}
				</span>
				<Button size="small" variant="text" startIcon={<X size={14} />} onClick={store.searchClose}>Close</Button>
			</div>
			<div className="fr-scroll" role="table" aria-label="What the search found">
				{search.status === 'loading' ? <Says><CircularProgress size={18} /></Says> : null}
				{search.status === 'error' ? <Says title="The search was not answered" says={search.refusal.text} isError><Button size="small" onClick={() => store.searchRun(search.query)}>Try again</Button></Says> : null}
				{search.status === 'ready' && search.hitList.length === 0 ? <Says title="Nothing below this folder is named so" /> : null}
				{search.status === 'ready' ? search.hitList.map((hit) => (
					<div key={hit.path} className="fr-row" role="row"
						onClick={() => (hit.entry.isDir ? store.go(placeOf(place.driveId, hit.path)) : store.entryOpen(place.driveId, hit.path, hit.entry))}
						onContextMenu={(event) => { if (!eventIsOwn(event)) return; event.preventDefault(); onMenu({ x: event.clientX, y: event.clientY }, store.itemOf(place.driveId, hit.path, hit.entry)); }}>
						<span className="fr-row-mark"><FileIcon kind={markKindOf(hit.entry)} size={isWide ? 18 : 26} /></span>
						<span className="fr-row-text">
							<span className="fr-row-name">{hit.entry.name}</span>
							<span className="fr-row-sub" style={{ display: 'flex' }}><span>{pathParent(hit.path) ? `in ${pathParent(hit.path)}` : `in ${where}`}</span><span>{hit.entry.isDir ? '' : sizeOf(hit.entry.size)}</span></span>
						</span>
					</div>
				)) : null}
			</div>
		</>
	);
});

// ------------------------------------------------------------------------- the bars at the foot

const SelectionBar = observer(function SelectionBar({ store }) {
	const itemList = store.selectedItemList;
	const shownCount = store.entryShownList.length;
	if (!store.isSelecting) return null;
	const actionList = actionListOf(store, itemList);
	// what is greyed out says why in one mark: pressed, it tells (a finger rests on no greyed-out button)
	const offList = actionList.filter((action) => action.why);
	const whyList = [...new Set(offList.map((action) => action.why))].map((why) => `${offList.filter((action) => action.why === why).map((action) => action.label).join(', ')}: ${why}`);
	return (
		<div className="fr-foot" role="toolbar" aria-label="What is chosen">
			<div className="fr-foot-line">
				<span className="fr-foot-text">{itemList.length === 0 ? 'Choose things' : `${countText(itemList.length, 'item')} chosen`}</span>
				{itemList.length > 0 ? <WhyMark why={whyList} label="Why some of these cannot be done" /> : null}
				{itemList.length < shownCount ? <Button size="small" variant="text" onClick={store.selectAll}>All {shownCount.toLocaleString('en-US')}</Button> : null}
				<Tooltip title="Choose nothing" disableInteractive><IconButton size="small" aria-label="Choose nothing" onClick={store.selectionClear}><X size={17} /></IconButton></Tooltip>
			</div>
			{itemList.length > 0 ? (
				<div className="fr-actions">
					{actionList.map((action) => (
						<Tooltip key={action.id} title={action.why ?? ''} disableInteractive>
							<button type="button" className="fr-action" data-tone={action.tone} aria-disabled={action.why ? 'true' : undefined} onClick={() => { if (action.why) store.noticeSet('info', action.why); else action.run(); }}>
								{action.icon}<span>{action.label}</span>
							</button>
						</Tooltip>
					))}
				</div>
			) : null}
		</div>
	);
});

// how many names of a group are listed when it is opened
const GROUP_NAME_MAX = 8;

// one group of things that wait to be put somewhere: what it is, where it came from, the button that
// puts it into the folder shown (greyed out with a mark that says why), a way to look at its things,
// and a way to forget it
const PasteGroup = observer(function PasteGroup({ store, group }) {
	const [isOpen, isOpenSet] = useState(false);
	const why = store.pasteWhyOf(group);
	const count = group.itemList.length;
	const isMove = group.mode === 'move';
	const isPending = store.isPending(`paste:${group.id}`);
	const what = count === 1 ? group.itemList[0].name : `${group.itemList[0].name} and ${countText(count - 1, 'other')}`;
	return (
		<div className="fr-paste" data-mode={group.mode}>
			<div className="fr-paste-line">
				<button type="button" className="fr-paste-what" aria-expanded={isOpen} onClick={() => isOpenSet(!isOpen)} title="Show what is in this group">
					<span className="fr-paste-icon">{isMove ? <FolderInput size={16} /> : <Copy size={16} />}</span>
					<span className="fr-paste-text">
						<span className="fr-paste-name">{what}</span>
						<span className="fr-paste-from">{isMove ? 'to move' : 'copied'} from {store.clipboardFromText(group)}</span>
					</span>
					{isOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
				</button>
				<WhyMark why={why} label={isMove ? 'Why it is not moved here' : 'Why it is not pasted here'} />
				<Button size="small" variant="contained" disabled={isPending} aria-disabled={why ? 'true' : undefined} className={why ? 'fr-paste-off' : undefined}
					startIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <ClipboardPaste size={15} />} onClick={() => { if (why) store.noticeSet('info', why); else store.paste(group.id); }}>
					{isMove ? 'Move here' : 'Paste here'}
				</Button>
				<Tooltip title="Forget this group" disableInteractive><IconButton size="small" aria-label="Forget this group" onClick={() => store.clipboardDrop(group.id)}><X size={17} /></IconButton></Tooltip>
			</div>
			{isOpen ? (
				<div className="fr-paste-list">
					{group.itemList.slice(0, GROUP_NAME_MAX).map((item) => (
						<span key={`${item.driveId}:${item.path}`} className="fr-paste-item">
							<FileIcon kind={markKindOf(item.entry ?? { name: item.name, isDir: item.isDir })} size={15} />
							<span className="fr-paste-item-name">{item.name}</span>
							<span className="fr-paste-item-size">{item.isDir ? 'folder' : sizeOf(item.entry?.size)}</span>
						</span>
					))}
					{count > GROUP_NAME_MAX ? <span className="fr-paste-item fr-paste-more">and {countText(count - GROUP_NAME_MAX, 'other')}</span> : null}
				</div>
			) : null}
		</div>
	);
});

// the groups that wait, the newest at the bottom, each with its own button
export const PasteBar = observer(function PasteBar({ store }) {
	if (store.clipboardList.length === 0 || store.isSelecting) return null;
	return (
		<div className="fr-foot fr-paste-stack" role="toolbar" aria-label="What waits to be pasted">
			{store.clipboardList.map((group) => <PasteGroup key={group.id} store={store} group={group} />)}
		</div>
	);
});

// --------------------------------------------------------------------------------- the folder

export const FileBrowse = observer(function FileBrowse({ store, isWide }) {
	const [menu, menuSet] = useState(null);   // { point, item }
	const inputRef = useRef(null);
	const place = store.placeActive;
	const drive = store.driveActive;
	const search = store.tabStateActive?.search;
	const onMenu = (point, item) => menuSet({ point, item });
	const menuClose = () => menuSet(null);
	// a menu greys nothing out without saying why (an entry takes no pointer): what cannot be done is left out
	const actionList = menu ? actionListOf(store, [menu.item], { isMenu: true }).filter((action) => !action.why) : [];
	// files let go on the folder are uploaded, where the drive is changed now
	const canDrop = store.canChangeHere;
	// the keys of a file manager, where the keyboard is not in a field and nothing lies over the folder
	useEffect(() => {
		const onKey = (event) => {
			if (store.dialog || store.viewer || store.linkPanel || event.defaultPrevented) return;
			if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')) return;
			const isCommand = event.ctrlKey || event.metaKey;
			const key = event.key.toLowerCase();
			const itemList = store.selectedItemList;
			if (key === 'escape' && (store.isSelecting || store.clipboardList.length > 0)) { if (store.isSelecting) store.selectionClear(); else store.clipboardDrop(store.clipboardList[store.clipboardList.length - 1].id); }
			else if (isCommand && key === 'a') { event.preventDefault(); store.selectAll(); }
			else if (isCommand && key === 'c' && itemList.length && !store.isLink) store.clipboardAdd('copy', itemList);
			else if (isCommand && key === 'x' && itemList.length && !store.isLink) store.clipboardAdd('move', itemList);
			else if (isCommand && key === 'v' && store.clipboardList.length > 0) store.paste();
			else if ((key === 'delete' || (isCommand && key === 'backspace')) && itemList.length && store.canChangeHere) store.deleteAsk(itemList);
			else if (key === 'f2' && itemList.length === 1 && store.canChangeHere) store.dialogOpen({ kind: 'rename', item: itemList[0] });
			else if (event.altKey && key === 'arrowleft') store.back();
			else if (event.altKey && key === 'arrowright') store.forward();
			else if (event.altKey && key === 'arrowup') store.up();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [store]);
	if (!drive) return <Says title="This access point is no longer there" says="It was removed, here or on another device."><Button size="small" onClick={() => store.go(placeOf(''))}>Home</Button></Says>;
	return (
		<div className="fr-main" data-place={`${place.driveId}:${place.path}`}
			onDragOver={canDrop ? (event) => { if ([...(event.dataTransfer?.types ?? [])].includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } } : undefined}
			onDrop={canDrop ? (event) => { if (event.dataTransfer?.files?.length) { event.preventDefault(); store.upload(event.dataTransfer.files); } } : undefined}>
			<PathBar store={store} isWide={isWide} />
			<Tools store={store} isWide={isWide} onUpload={() => inputRef.current?.click()} />
			{search ? <SearchResult store={store} isWide={isWide} onMenu={onMenu} /> : <EntryList store={store} isWide={isWide} onMenu={onMenu} />}
			<NoticeSlot store={store} />
			<SelectionBar store={store} />
			<PasteBar store={store} />
			<input ref={inputRef} type="file" multiple hidden onChange={(event) => { store.upload(event.target.files); event.target.value = ''; }} />
			<Menu {...pointMenuProps(menu?.point ?? null, menuClose)}>
				{actionList.flatMap((action) => {
					const entry = (
						<MenuItem key={action.id} disabled={Boolean(action.why)} onClick={() => { menuClose(); action.run(); }} sx={action.tone === 'danger' ? { color: 'error.main' } : undefined}>
							<ListItemIcon sx={action.tone === 'danger' ? { color: 'error.main' } : undefined}>{action.icon}</ListItemIcon>{action.label}{action.id === 'rename' || action.id === 'delete' || action.id === 'link' || action.id === 'details' ? '…' : ''}
						</MenuItem>
					);
					return action.isDividerBefore ? [<Divider key={`${action.id}:rule`} />, entry] : [entry];
				})}
			</Menu>
		</div>
	);
});
