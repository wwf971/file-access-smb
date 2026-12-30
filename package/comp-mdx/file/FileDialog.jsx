import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Power, Trash2 } from 'lucide-react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DetailDialog, FormDialog } from '@wwf971/react-comp-misc/mui';
import { FileClashList } from '@wwf971/react-comp-misc/mui/FileClashList.jsx';
import { TextDiff } from '@wwf971/react-comp-misc/mui/TextDiff.jsx';
import { bookmarkFolderChoiceList } from './file-bookmark.js';
import { extOf, nameWhy, pathJoin, pathParent } from './file-format.js';
import { countText } from './file-words.js';
import { DriveAddDialog, DriveRemoveDialog } from './FileDrive.jsx';
import { sizeOf, timeOf } from './file-ui.jsx';

// The dialogs of the portal Files, one at a time (store.dialog: { kind, … }): a name asked (a new
// folder, a new text file, a rename), a delete asked about, names that clash where things are put, what
// was typed and not saved, a text changed elsewhere meanwhile, the details of a thing, a bookmark filed;
// and of a drive itself: the questionnaire that makes one (FileDrive.jsx, the portal Manage's own),
// another name, a removal asked about, a drive that is turned off and was pressed.
// Never a popup of the browser: every question is asked here, worded by the case.

const DRIVE_NAME_LENGTH_MAX = 80;

// a name typed: for a new folder, a new text file, another name of a thing.
// isFileName: the name is one a disk takes (a drive is called anything)
const NameDialog = observer(function NameDialog({ store, title, lead, label, nameStart = '', actionLabel, pendingKey, isStemChosen = false, isFileName = true, whyOf = () => '', run }) {
	const [name, nameSet] = useState(nameStart);
	const [refusal, refusalSet] = useState('');
	const isPending = store.isPending(pendingKey);
	const why = (isFileName ? nameWhy(name) : !name.trim() ? 'Give it a name.' : '') || whyOf(name);
	const act = async () => {
		if (why || isPending) return;
		const result = await run(name.trim());
		if (result.code === 0) store.dialogClose();
		else refusalSet(result.code === -1 && result.message ? result.message : store.refusalOf(result).text);
	};
	return (
		<FormDialog title={title} lead={lead} width="xs" actionLabel={actionLabel} actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : undefined}
			isDisabled={Boolean(why) || isPending} actionWhy={name ? why : 'Type a name first.'} onAction={act} onClose={store.dialogClose}>
			<TextField autoFocus label={label} value={name} error={Boolean(name && why) || Boolean(refusal)} helperText={(name && why) || refusal || ' '}
				onChange={(event) => { nameSet(event.target.value); refusalSet(''); }}
				onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void act(); } }}
				onFocus={(event) => {
					// the name without its suffix chosen: what a rename usually changes
					const ext = isStemChosen ? extOf(nameStart) : '';
					event.target.setSelectionRange(0, nameStart.length - ext.length);
				}}
				slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', autoCapitalize: 'off' } }} />
		</FormDialog>
	);
});

// a yes or no asked in the words of the case
function AskDialog({ title, children, actionLabel, actionColor = 'primary', actionIcon, isPending = false, onAction, onClose, cancelLabel = 'Cancel' }) {
	return (
		<Dialog open onClose={isPending ? undefined : onClose} maxWidth="xs" fullWidth>
			<DialogTitle>{title}</DialogTitle>
			<DialogContent><Typography variant="body2" component="div" color="text.secondary">{children}</Typography></DialogContent>
			<DialogActions sx={{ px: 3, pb: 2 }}>
				<Button variant="text" disabled={isPending} onClick={onClose}>{cancelLabel}</Button>
				<Button variant="contained" color={actionColor} disabled={isPending} startIcon={isPending ? <CircularProgress size={13} color="inherit" /> : actionIcon} onClick={onAction}>{actionLabel}</Button>
			</DialogActions>
		</Dialog>
	);
}

const DeleteDialog = observer(function DeleteDialog({ store, dialog }) {
	const itemList = dialog.itemList;
	const folderCount = itemList.filter((item) => item.isDir).length;
	const what = itemList.length === 1 ? itemList[0].name : countText(itemList.length, 'item');
	return (
		<AskDialog title={`Delete ${what}?`} actionLabel="Delete" actionColor="error" actionIcon={<Trash2 size={15} />} isPending={store.isPending('delete')} onAction={() => store.deleteRun(itemList)} onClose={store.dialogClose}>
			{folderCount > 0 ? `${folderCount === 1 && itemList.length === 1 ? 'The folder goes' : 'Folders go'} with everything in ${folderCount === 1 ? 'it' : 'them'}. ` : ''}
			It is deleted from the disk at home and kept nowhere: this cannot be taken back.
			{itemList.length > 1 ? (
				<ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
					{itemList.slice(0, 8).map((item) => <li key={item.path}>{item.name}</li>)}
					{itemList.length > 8 ? <li>and {itemList.length - 8} more</li> : null}
				</ul>
			) : null}
		</AskDialog>
	);
});

// names that clash in the folder things are put into: replace, keep both or skip, for each or for all
const ClashDialog = observer(function ClashDialog({ store, dialog }) {
	const isUpload = dialog.what === 'upload';
	const count = dialog.pairList.length;
	return (
		<FormDialog title={`${countText(count, 'name')} ${count === 1 ? 'is' : 'are'} there already`} width="sm"
			lead={`Choose what is done with ${count === 1 ? 'it' : 'each'}. Whatever does not clash is ${isUpload ? 'uploaded' : 'put there'} as it is.`}
			actionLabel={isUpload ? 'Upload' : 'Go on'} onAction={() => (isUpload ? store.uploadRun(dialog.fileList, dialog.choiceByName) : store.pasteRun(dialog.groupId, dialog.choiceByName))} onClose={store.dialogClose}>
			<FileClashList pairList={dialog.pairList} value={dialog.choiceByName} onChange={(choiceByName) => store.dialogSet({ choiceByName })}
				choiceTitleOf={(choice) => ({ replace: 'What is there is written over: it is kept nowhere', both: 'What comes takes a name with a number', skip: 'What comes is left out' }[choice] ?? '')} />
		</FormDialog>
	);
});

// a text that was changed on the disk since it was read: both shown, one chosen
const ConflictDialog = observer(function ConflictDialog({ store, dialog }) {
	const viewer = store.viewer;
	if (!viewer) return null;
	return (
		<DetailDialog title={`${viewer.name} was changed elsewhere`} isLarge onClose={store.dialogClose}
			headerActions={(
				<>
					<Button size="small" onClick={store.viewerTakeTheirs} title="What you typed is given up; the file as it is on the disk is shown">Take theirs</Button>
					<Button size="small" variant="contained" disabled={viewer.isSaving} onClick={() => store.viewerSave({ isForced: true })} title="What you typed is written over the file on the disk">Keep mine</Button>
				</>
			)}>
			<Typography variant="body2" color="text.secondary" sx={{ flex: 'none' }}>
				The file on the disk is no longer the one you read{dialog.entryTheirs?.mtimeMs ? ` (changed ${timeOf(dialog.entryTheirs.mtimeMs)})` : ''}. Nothing was written. Closing this decides nothing: what you typed stays.
			</Typography>
			<div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
				<TextDiff hunkList={dialog.hunkList} layout={typeof window !== 'undefined' && window.innerWidth < 700 ? 'unified' : 'split'} beforeTitle="On the disk now" afterTitle="What you typed" empty="The two hold the same lines." />
			</div>
		</DetailDialog>
	);
});

const DetailsDialog = observer(function DetailsDialog({ store, dialog }) {
	const { item } = dialog;
	const drive = store.driveGet(item.driveId);
	const folder = store.folderGet(item.driveId, pathParent(item.path));
	const count = item.isDir ? folder?.countByName[item.name] : undefined;
	const rowList = [
		['Kind', item.isDir ? 'Folder' : extOf(item.name) ? `${extOf(item.name).slice(1).toUpperCase()} file` : 'File'],
		...(item.isDir ? (count !== undefined && count !== null && count >= 0 ? [['Holds', countText(count, 'item')]] : []) : [['Size', `${sizeOf(item.entry.size)} (${Number(item.entry.size || 0).toLocaleString('en-US')} bytes)`]]),
		...(item.entry.mtimeMs ? [['Changed', timeOf(item.entry.mtimeMs)]] : []),
		['Access point', drive?.name ?? ''],
		['Where', item.path],
		...(store.isLink ? [] : [['Asked', store.isDirect(item.driveId) ? 'Directly, on the network of the disk' : 'Through the cloud']]),
	];
	return (
		<FormDialog title={item.name} width="xs" onClose={store.dialogClose}>
			<dl className="fr-kv">{rowList.map(([key, value]) => [<dt key={`${key}:k`}>{key}</dt>, <dd key={`${key}:v`}>{value}</dd>])}</dl>
		</FormDialog>
	);
});

// a bookmark, or a folder of bookmarks, filed into another folder (a phone drags nothing)
const BookmarkMoveDialog = observer(function BookmarkMoveDialog({ store, dialog }) {
	const item = store.bookmarkList.find((one) => one.id === dialog.id);
	const [parentId, parentIdSet] = useState(item?.parentId ?? '');
	if (!item) return null;
	const choiceList = bookmarkFolderChoiceList(store.bookmarkList, item.id);
	return (
		<FormDialog title={`Move ${item.name}`} width="xs" actionLabel="Move" isDisabled={parentId === item.parentId} actionWhy="It is there already."
			onAction={() => { store.bookmarkMove(item.id, { parentId }); store.dialogClose(); }} onClose={store.dialogClose}>
			<TextField select label="Into" value={parentId} onChange={(event) => parentIdSet(event.target.value)} helperText={choiceList.length === 0 ? 'There is no other folder of bookmarks yet: make one with the folder button of Bookmarks.' : ' '}>
				<MenuItem value="">The top of the bookmarks</MenuItem>
				{choiceList.map((folder) => <MenuItem key={folder.id} value={folder.id} sx={{ pl: 2 + folder.depth * 2 }}>{folder.name}</MenuItem>)}
			</TextField>
		</FormDialog>
	);
});

// a drive that is turned off was pressed: why it is not opened, and the way to turn it on
const DriveOffDialog = observer(function DriveOffDialog({ store, dialog }) {
	const drive = store.driveGet(dialog.driveId);
	if (!drive) return null;
	return (
		<AskDialog title={`${drive.name} is turned off`} actionLabel="Turn on and open" actionIcon={<Power size={15} />} isPending={store.isDrivePending(drive.driveId)} cancelLabel="Leave it off"
			onAction={() => void store.driveTurnOnAndGo(drive.driveId, dialog.path, { isNewTab: dialog.isNewTab })} onClose={store.dialogClose}>
			A drive that is turned off is kept and listed, but nothing reads it, on any device, and its public links open nothing. Nothing on its disk changed. Turning it on brings all of that back, for every device.
		</AskDialog>
	);
});

export const FileDialogs = observer(function FileDialogs({ store }) {
	const dialog = store.dialog;
	if (!dialog) return null;
	switch (dialog.kind) {
		case 'driveAdd': return <DriveAddDialog add={store.driveAdd} />;
		case 'driveRename':
			return <NameDialog key={dialog.driveId} store={store} title={`Rename the access point ${dialog.name}`} lead="Its name is the same on every device. The folder on the disk keeps its own." label="Its new name" nameStart={dialog.name}
				actionLabel="Rename" pendingKey={store.driveKeyOf(dialog.driveId)} isFileName={false} run={(name) => store.driveRename(dialog.driveId, name)}
				whyOf={(name) => (name.trim() === dialog.name ? 'This is its name now.' : name.trim().length > DRIVE_NAME_LENGTH_MAX ? `A name is at most ${DRIVE_NAME_LENGTH_MAX} characters.` : '')} />;
		case 'driveRemove':
			return <DriveRemoveDialog name={dialog.name} linkCount={dialog.linkCount} bookmarkCount={dialog.bookmarkCount} width="xs" isPending={store.isDrivePending(dialog.driveId)} onRemove={() => void store.driveRemove(dialog.driveId)} onClose={store.dialogClose} />;
		case 'driveOff': return <DriveOffDialog store={store} dialog={dialog} />;
		case 'folderNew':
			return <NameDialog store={store} title="New folder" label="Its name" actionLabel="Make" pendingKey="make" run={(name) => store.folderCreate(dialog.driveId, dialog.path, name)}
				whyOf={(name) => (store.folderGet(dialog.driveId, dialog.path)?.entryList.some((entry) => entry.name.toLowerCase() === name.trim().toLowerCase()) ? 'Something of that name is there already.' : '')} />;
		case 'textNew':
			return <NameDialog store={store} title="New text file" lead="It is made empty and opened to be written." label="Its name" nameStart="note.txt" isStemChosen actionLabel="Make" pendingKey="make" run={(name) => store.textFileCreate(dialog.driveId, dialog.path, name)}
				whyOf={(name) => (store.folderGet(dialog.driveId, dialog.path)?.entryList.some((entry) => entry.name.toLowerCase() === name.trim().toLowerCase()) ? 'Something of that name is there already.' : '')} />;
		case 'rename':
			return <NameDialog store={store} title={`Rename ${dialog.item.name}`} label="Its new name" nameStart={dialog.item.name} isStemChosen={!dialog.item.isDir} actionLabel="Rename" pendingKey="rename"
				run={(name) => store.rename(dialog.item.driveId, dialog.item.path, name)}
				whyOf={(name) => {
					if (name.trim() === dialog.item.name) return 'This is its name now.';
					const isTaken = store.folderGet(dialog.item.driveId, pathParent(dialog.item.path))?.entryList.some((entry) => entry.name !== dialog.item.name && entry.name.toLowerCase() === name.trim().toLowerCase());
					return isTaken ? `${pathJoin(name.trim())} is there already.` : '';
				}} />;
		case 'delete': return <DeleteDialog store={store} dialog={dialog} />;
		case 'clash': return <ClashDialog store={store} dialog={dialog} />;
		case 'conflict': return <ConflictDialog store={store} dialog={dialog} />;
		case 'details': return <DetailsDialog store={store} dialog={dialog} />;
		case 'bookmarkMove': return <BookmarkMoveDialog store={store} dialog={dialog} />;
		case 'bookmarkRemove':
			return <AskDialog title={`Remove the folder ${dialog.name}?`} actionLabel="Remove" actionColor="error" onAction={() => { store.bookmarkRemove(dialog.id); store.dialogClose(); }} onClose={store.dialogClose}>The bookmarks in it are removed with it. Nothing of an access point is touched.</AskDialog>;
		case 'discard':
			return <AskDialog title="Give up what you typed?" actionLabel="Give it up" actionColor="error" cancelLabel="Keep typing" onAction={store.discardConfirm} onClose={store.dialogClose}>{store.viewer?.name ?? 'The file'} was not saved. What you typed since it was last saved is lost.</AskDialog>;
		case 'linkRevoke':
			return <AskDialog title="Revoke this link?" actionLabel="Revoke" actionColor="error" isPending={store.isPending('link')} onAction={() => store.linkRevoke(dialog.link)} onClose={store.dialogClose}>Its address opens nothing any more, for anyone, and that is for good: a revoked link is not made valid again.</AskDialog>;
		case 'linkRemove':
			return <AskDialog title="Forget this link?" actionLabel="Forget" actionColor="error" isPending={store.isPending('link')} onAction={() => store.linkRemove(dialog.link)} onClose={store.dialogClose}>The link is removed with its history. Its address opens nothing any more.</AskDialog>;
		default: return null;
	}
});
