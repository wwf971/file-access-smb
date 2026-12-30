import { useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Folder, FolderPlus, Star } from 'lucide-react';
import { IconButton, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import { BOOKMARK_FOLDER, bookmarkRowList } from './file-bookmark.js';
import { pathNormalize } from './file-format.js';

// The bookmarks of the account as a tree (../../doc/files.md#bookmarks): the kit's file tree, a row a
// place or a folder of places. A click goes to a place; a folder folds. Names are typed in their place,
// rows are dragged into another order or into a folder (a wide frame; a finger scrolls with a drag, so
// on a phone Move to… of the menu files a thing). What the order is kept as: ranks (file-bookmark.js).

export const BookmarkTree = observer(function BookmarkTree({ store, isWide, isHeadShown = true, sx }) {
	const [renameAskId, renameAskIdSet] = useState(null);
	const itemList = store.bookmarkList;
	// the tree's rows: each folder, then what it holds, in the person's order
	const rowList = useMemo(() => bookmarkRowList(itemList).map((one) => ({ ...one, parentId: one.parentId || null, isFolder: one.kind === BOOKMARK_FOLDER, isTaking: one.kind === BOOKMARK_FOLDER })), [itemList]);
	const place = store.placeActive;
	const selected = rowList.find((one) => !one.isFolder && one.driveId === place.driveId && one.path === pathNormalize(place.path));
	const driveNameOf = (item) => store.driveGet(item.driveId)?.name ?? '';
	const isOffOf = (item) => store.isDriveOff(item.driveId);
	const folderNew = (parentId = '') => {
		const id = store.bookmarkFolderAdd('New folder', parentId);
		if (parentId) store.bookmarkFoldedSet(store.bookmarkFoldedIdList.filter((one) => one !== parentId));
		renameAskIdSet(id);
	};
	const menuOf = (item) => [
		...(item.isFolder ? [{ label: 'New folder in it', onClick: () => folderNew(item.id) }] : [
			{ label: 'Open', onClick: () => store.bookmarkOpen(item) },
			{ label: 'Open in a new tab', onClick: () => store.bookmarkOpen(item, { isNewTab: true }) },
		]),
		{ label: 'Move to…', onClick: () => store.dialogOpen({ kind: 'bookmarkMove', id: item.id }) },
		'divider',
		{ label: item.isFolder ? 'Remove the folder…' : 'Remove the bookmark', color: 'error', onClick: () => (item.isFolder ? store.dialogOpen({ kind: 'bookmarkRemove', id: item.id, name: item.name }) : store.bookmarkRemove(item.id)) },
	];
	return (
		<TreeView
			itemList={rowList}
			selectedId={selected?.id ?? null}
			label="Bookmarks"
			title={isHeadShown ? 'Bookmarks' : ''}
			action={isHeadShown ? (
				<Tooltip title="A new folder of bookmarks" disableInteractive>
					<IconButton size="small" aria-label="A new folder of bookmarks" onClick={() => folderNew('')}><FolderPlus size={15} /></IconButton>
				</Tooltip>
			) : null}
			// said only once they were read: before that, that they are being read (or why they are not)
			empty={store.bookmark.status === 'ready' ? 'No bookmark yet. Open a folder and press its star.' : store.isSignInWanted ? 'Bookmarks are kept for your account: sign in to see them.' : store.bookmark.status === 'error' ? 'Your bookmarks were not read.' : 'Reading your bookmarks…'}
			rowHeight={isWide ? 28 : 40}
			foldedIdList={store.bookmarkFoldedIdList}
			onFoldedChange={store.bookmarkFoldedSet}
			onOpen={(item) => store.bookmarkOpen(item)}
			iconOf={(item) => (item.isFolder ? <Folder size={15} className="fr-bm-folder" /> : <Star size={14} />)}
			// a drive that is not listed is gone only once the service said the drives
			textOf={(item) => (item.isFolder ? '' : !driveNameOf(item) ? (store.status === 'ready' ? 'access point gone' : '') : isOffOf(item) ? `${driveNameOf(item)} · off` : driveNameOf(item))}
			isDimmedOf={(item) => !item.isFolder && !store.driveIsUsed(item.driveId) && (store.status === 'ready' || Boolean(store.driveGet(item.driveId)))}
			titleOf={(item) => (item.isFolder ? item.name : `${driveNameOf(item) || 'an access point that is no longer there'}${item.path ? ` / ${item.path}` : ''}${isOffOf(item) ? ' (the access point is turned off: a press offers to turn it on)' : ''}`)}
			menuOf={menuOf}
			spaceMenuOf={() => [{ label: 'New folder', onClick: () => folderNew('') }]}
			onRename={(item, name) => store.bookmarkRename(item.id, name)}
			renameAskId={renameAskId}
			onRenameEnd={() => renameAskIdSet(null)}
			onMove={isWide ? (item, { parentId, beforeId, afterId }) => store.bookmarkMove(item.id, { parentId: parentId ?? '', beforeId, afterId }) : undefined}
			sx={sx}
		/>
	);
});
