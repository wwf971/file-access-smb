import { observable, runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Server } from 'lucide-react';
import { StatusChip } from '@wwf971/react-comp-misc/mui';
import { phoneDriveGet } from '@capacitor-common/device/phone-get.js';
import { DEVICE_DRIVE_ID, driveSourceBuild } from '@capacitor-common/drive/drive-source.js';
import { ServeScreen } from '@capacitor-common/serve/ServeScreen.jsx';
import { ServeStore } from '@capacitor-common/serve/ServeStore.js';
import { serveBuild } from '@capacitor-common/serve/serve.js';
import { filePickByInput, fileSaveByDownload, serveStandInBuild } from '@capacitor-common/serve/serve-standin.js';
import '@capacitor-common/style/device-dialog.css';
import { pluginGet } from './device-plugin.js';

// The file server of the phone, as the app shows it: an entry "File server" in the drawer of the portal
// Files with what it is doing now, and the screen of capacitor-common over the app
// (@capacitor-common/serve/ServeScreen.jsx, documented in its doc/serve.md). Another machine of the same
// network puts files into the folders shared (a desk sends a build to Download/Local Send) and takes
// files from them.
//
//   serveEntryList()    what host.sideEntryList answers (device-host.js): the row of the drawer
//   FileServeLayer      the screen, drawn where the portal stands (FileDevice.jsx)
//   fileServeBack()     the back button of the phone: what the screen has open is closed first, then the
//                       screen (asked first while something is not saved) -> whether the press was used
//
// On the phone the plugin LocalServe of capacitor-common answers (registered by MainActivity); in a browser
// (npm run dev) its stand-in, a server that serves nothing but whose state follows the settings
// (window.serveStandIn.walk: a file that "comes", what the phone "allows", where and when it "is").

const isNative = Capacitor.isNativePlatform();
const EXPORT_FOLDER = 'Download';
const LEAD = 'Other machines of the same network read and put files in the folders of this phone shared here, with the accounts made here: a desk sends a build to Download/Local Send. It speaks FTP and nothing is encrypted, so it is for a network you trust.';

const serveState = observable({ isOpen: false });
let made = null;

// the storage of the phone as a drive: the app's own engine on the phone, capacitor-common's made-up
// folders in a browser
function phoneGet() {
	const plugin = pluginGet();
	return plugin ? driveSourceBuild({ plugin }).deviceHost : phoneDriveGet();
}

function serveMake() {
	const standIn = isNative ? null : serveStandInBuild();
	if (standIn) window.serveStandIn = standIn;
	const phone = phoneGet();
	const serve = serveBuild({ plugin: isNative ? registerPlugin('LocalServe') : standIn });

	// Export…: on the phone into its Downloads (written over when it is there), in a browser a download.
	// Where the phone has not allowed all files, it says so (-8, accessNeeded): the screen asks for it at
	// once and exports again. A browser says the same while its stand-in "allows" no files, so the asking is
	// walked there too
	const accessNeeded = { code: -8, message: 'the phone has not allowed the app all files', data: { reason: 'accessNeeded', what: 'storage' } };
	const fileSave = async ({ name, text }) => {
		if (!isNative) return (await serve.accessGet()).data?.access?.storage === 'granted' ? fileSaveByDownload({ name, text }) : accessNeeded;
		const path = `${EXPORT_FOLDER}/${name}`;
		const result = await phone.source.textWrite(DEVICE_DRIVE_ID, path, text, { isForced: true });
		if (result.code !== 0) return result.data?.reason === 'accessNeeded' ? accessNeeded : { code: result.code, message: result.message, data: null };
		return { code: 0, message: '', data: { says: `Written as ${path} on this phone.` } };
	};

	// the folders of a folder of the phone, for the folder of a share to be gone to
	const folderListRun = async (path) => {
		// a browser: the made-up storage is "allowed" once the stand-in of the server says all files are
		if (!isNative && (await serve.accessGet()).data?.access?.storage === 'granted') await phone.accessAsk();
		const nameList = [];
		let cursor;
		for (;;) {
			const result = await phone.source.dirList(DEVICE_DRIVE_ID, path, { limit: 500, cursor });
			if (result.code !== 0) {
				if (result.data?.reason === 'accessNeeded') throw new Error('The app may not read the folders of the phone yet: allow “All files” under “What the phone must allow”, or type the folder above.');
				// a folder that is not there yet (it is made when the server starts): nothing to go into
				if (result.data?.reason === 'entryMissing') return [];
				throw new Error(result.message || 'The folder was not read.');
			}
			for (const entry of result.data?.entryList ?? []) if (entry.isDir) nameList.push(entry.name);
			cursor = result.data?.cursor;
			if (!cursor) break;
		}
		return nameList;
	};

	const store = new ServeStore({ serve, fileSave, filePick: () => filePickByInput() });
	store.start();
	return { store, folderListRun };
}

function serveGet() {
	if (!made) made = serveMake();
	return made;
}

const open = () => runInAction(() => { serveState.isOpen = true; });
const close = () => runInAction(() => { serveState.isOpen = false; });

export function fileServeBack() {
	if (!serveState.isOpen) return false;
	if (!serveGet().store.backPress()) close();
	return true;
}

// what the server is doing now, in a word, at the right end of its row
const ServeChip = observer(function ServeChip() {
	const { state } = serveGet().store;
	return state.isRunning ? <StatusChip label="Serving" color="success" /> : state.mode === 'off' ? <StatusChip label="Off" color="default" /> : <StatusChip label="Waiting" color="warning" />;
});

export const serveEntryList = () => [{ id: 'serve', name: 'File server', icon: <Server size={16} />, end: <ServeChip />, onOpen: open }];

export const FileServeLayer = observer(function FileServeLayer() {
	if (!serveState.isOpen) return null;
	const { store, folderListRun } = serveGet();
	return <ServeScreen store={store} onClose={close} title="File server" lead={LEAD} folderListRun={folderListRun} />;
});
