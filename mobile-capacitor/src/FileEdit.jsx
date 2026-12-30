import { observable, runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { Crop, Scissors } from 'lucide-react';
import { IconButton, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { WhyMark } from '@wwf971/react-comp-misc/mui/WhyMark.jsx';
import { editGet } from '@capacitor-common/device/phone-get.js';
import { FilmTrim } from '@capacitor-common/edit/FilmTrim.jsx';
import { ImageCrop } from '@capacitor-common/edit/ImageCrop.jsx';
import { TO_BESIDE } from '@capacitor-common/edit/edit.js';
import { DEVICE_DRIVE_ID, SHOW_IMAGE, SHOW_VIDEO, pathParent } from '@file-remote/comp-mdx/file/file-format.js';

// A picture or a film that lies on the phone ("This phone"), cut where it is looked at: in the bar of the
// viewer of the portal Files a button, Crop for a picture and Trim for a film, opens the editor of
// capacitor-common over the app (@capacitor-common/edit/ImageCrop.jsx, FilmTrim.jsx). What is cut is
// written BESIDE the original, under a name that says so ("temple (cropped).jpg"): nothing is ever written
// over a file, and the original stays as it is. Done, the folder is read again and the new file is shown.
//
//   ViewerEditButton   what host.viewerActionOf answers (device-host.js): the button, greyed out with why
//                      beside it for a file that lies on a drive at home (it is cut on the phone itself, so
//                      only a file of the phone is), and while the drive is only read
//   FileEditLayer      the editor, drawn where the portal stands (FileDevice.jsx)
//   fileEditBack()     the back button of the phone: an editor open is closed first -> whether one was

const WORD = { crop: { label: 'Crop', noun: 'picture', done: 'cropped' }, trim: { label: 'Trim', noun: 'film', done: 'trimmed' } };

// editor: null | { kind: crop | trim, ref, name, driveId, path }; opening: the path being opened; says: why not
const editState = observable({ editor: null, opening: '', says: '' });

export function fileEditBack() {
	if (!editState.editor) return false;
	runInAction(() => { editState.editor = null; });
	return true;
}

export const ViewerEditButton = observer(function ViewerEditButton({ viewer, store }) {
	const kind = viewer.kind === SHOW_IMAGE ? 'crop' : viewer.kind === SHOW_VIDEO ? 'trim' : '';
	if (!kind) return null;
	const word = WORD[kind];
	const isOnPhone = viewer.driveId === DEVICE_DRIVE_ID;
	const why = !isOnPhone
		? [`A ${word.noun} is ${word.done} on the phone itself, so only one that lies on This phone is: this one lies on a drive at home.`, 'Copy it to This phone first; what is cut is written beside it there.']
		: !store.canChange(viewer.driveId) ? [`What is ${word.done} is written beside the ${word.noun} as a new file.`, store.changeWhy(viewer.driveId)]
			: editState.says && editState.opening === viewer.path ? editState.says : '';
	const open = async () => {
		runInAction(() => { editState.opening = viewer.path; editState.says = ''; });
		// the file as the editor names it: a ref of the phone, said by the drive it lies on
		const ref = (await store.host.deviceHost?.refOf?.(viewer.path)) ?? '';
		runInAction(() => {
			if (!ref) editState.says = 'The phone does not say where its storage lies: the file cannot be handed to the editor.';
			else editState.editor = { kind, ref, name: viewer.name, driveId: viewer.driveId, path: viewer.path };
		});
	};
	const Icon = kind === 'crop' ? Crop : Scissors;
	const isOff = !isOnPhone || !store.canChange(viewer.driveId);
	return (
		<>
			<Tooltip title={`${word.label}…`} disableInteractive>
				{/* the dark bar of the viewer gives every button one colour: greyed out is said by its own dimness */}
				<span><IconButton aria-label={`${word.label}…`} disabled={isOff} onClick={() => void open()} style={isOff ? { opacity: 0.38 } : undefined}><Icon size={17} /></IconButton></span>
			</Tooltip>
			<WhyMark why={why} label={`Why this ${word.noun} cannot be ${word.done}`} placement="bottom" />
		</>
	);
});

export const FileEditLayer = observer(function FileEditLayer({ store }) {
	const editor = editState.editor;
	if (!editor) return null;
	const close = () => runInAction(() => { editState.editor = null; });
	// the cut lies beside the original: the folder is read again, and the new file is what is shown
	const done = ({ item }) => {
		close();
		const dir = pathParent(editor.path);
		store.folderRefreshOfDrive(editor.driveId);
		void store.viewerOpen(editor.driveId, dir ? `${dir}/${item.name}` : item.name, { name: item.name, isDir: false, size: item.size, mtimeMs: Date.now() });
	};
	const thing = { ref: editor.ref, name: editor.name };
	return editor.kind === 'crop'
		? <ImageCrop edit={editGet()} thing={thing} to={TO_BESIDE} onDone={done} onClose={close} />
		: <FilmTrim edit={editGet()} thing={thing} to={TO_BESIDE} onDone={done} onClose={close} />;
});
