import { observable, runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { Images } from 'lucide-react';
import { IconButton, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { PhoneMedia } from '@capacitor-common/media/PhoneMedia.jsx';
import { DEVICE_DRIVE_ID } from '@file-remote/comp-mdx/file/file-format.js';

// The pictures, films and sound of the phone, looked through without going folder by folder: an entry
// "Pictures, films, sound" in the drawer of the portal Files, and the layer of capacitor-common over the app
// (@capacitor-common/media/PhoneMedia.jsx): first a kind, then where the things come from (the camera,
// screenshots, downloads…), the latest first. A thing pressed is a file of the drive "This phone", so it is
// SHOWN BY THE VIEWER OF THE PORTAL as any file of that drive is (stepped through, cropped, trimmed, saved,
// its folder gone to); the layer stays unseen under it, and stands where it was left once the viewer is closed.
//
//   mediaEntryList(store)   what host.sideEntryList answers (device-host.js): the row of the drawer, there
//                           where the portal has the storage of the phone as a drive
//   MediaPlaceButton        what host.placeActionOf answers: a button in the line of a folder of This phone
//   FileMediaLayer          the layer, drawn where the portal stands (FileDevice.jsx)
//   fileMediaBack()         the back button of the phone: the layer is closed, unless a file is shown over it
//                           (that is the portal's to close first) -> whether the press was used

// isOpen; dir: the folder of the phone it was opened from (shown first where it holds pictures), null: none
const mediaState = observable({ isOpen: false, dir: null }, {}, { deep: false });
let storeShown = null;

const open = (dir = null) => runInAction(() => { mediaState.isOpen = true; mediaState.dir = dir; });
const close = () => runInAction(() => { mediaState.isOpen = false; });

export function fileMediaBack() {
	if (!mediaState.isOpen || storeShown?.viewer) return false;
	close();
	return true;
}

export const mediaEntryList = (store) => (store?.deviceHost?.media ? [{ id: 'media', name: 'Pictures, films, sound', icon: <Images size={16} />, onOpen: () => open() }] : []);

// in the line of a folder of This phone: the same layer, opened where one is (a folder that holds pictures is
// the source shown first)
export function MediaPlaceButton({ place, store }) {
	if (place?.driveId !== DEVICE_DRIVE_ID || !store?.deviceHost?.media) return null;
	return (
		<Tooltip title="The pictures, films and sound of this phone, whatever folder they lie in" disableInteractive>
			<IconButton size="small" aria-label="Pictures, films and sound of this phone" onClick={() => open(place.path || null)}><Images size={16} /></IconButton>
		</Tooltip>
	);
}

export const FileMediaLayer = observer(function FileMediaLayer({ store }) {
	storeShown = store;
	const deviceHost = store.deviceHost;
	if (!mediaState.isOpen || !deviceHost?.media) return null;
	// a thing of the phone's index is a file of the drive of the phone: shown as one, with what its folder holds
	// read beside it, so that the viewer steps to the files next to it
	const show = (item) => {
		void store.folderLoad(DEVICE_DRIVE_ID, item.dir, { isQuiet: true });
		void store.viewerOpen(DEVICE_DRIVE_ID, item.path, { name: item.name, isDir: false, size: item.size, mtimeMs: item.timeMs });
	};
	return <PhoneMedia deviceHost={deviceHost} title="Pictures, films, sound" dir={mediaState.dir} onOpen={show} onClose={close} isHidden={Boolean(store.viewer)} />;
});
