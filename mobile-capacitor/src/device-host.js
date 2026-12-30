import { keepLocalBuild, fileSaveByAnchor, textSaveByPage } from '@file-remote/comp-mdx/file/file-host.js';
import { DEVICE_DRIVE_ID, sharedUrlBuild } from '@file-remote/comp-mdx/file/file-format.js';
import { directHostBuild } from './direct/direct-host.js';

// The host of the app (@file-remote/comp-mdx/file/file-host.js): what the phone gives the portal Files
// beyond the service. On the phone: drives asked directly and the storage of the phone itself as a drive
// (the plugin SmbDirect: one engine, one source for both), a file saved into Downloads, texts the page made
// written there too (the connections of the account as files: textSave), the back button; in a browser
// (npm run dev) the same object without what only a phone has.
//
//   deviceHostBuild({ plugin, deviceHost, sharedUrl, accountGet, signInGet, pdfLoad, viewerActionOf, placeActionOf, sideEntryList }) -> { host, backPress }
//     plugin      the plugin SmbDirect, or null where there is none (a browser)
//     deviceHost  the storage of the phone as a drive where there is no plugin (a browser asked for the
//                 made-up one of capacitor-common: FileDevice.jsx, ?phone=1); with a plugin it is the engine's
//     sharedUrl   the address of the page a public link opens (the place of the portal Shared of the
//                 product): a link is that address with ?link={key}. '' : no address is made
//     accountGet  () -> { name, signOut() } | null     who is signed in now (host.account reads it whenever it is drawn)
//     signInGet   () -> a function | undefined          the sign-in screen of the app opened (host.signIn):
//                 undefined where the backend signs nobody in
//     viewerActionOf   (viewer, store) -> what the app draws in the bar of the viewer for the file shown
//                 (on a phone alone: a browser has no editor of the phone)
//     placeActionOf    (place, store) -> what the app draws in the line of the folder shown (the pictures, films
//                 and sound of the phone, where the folder is one of This phone)
//     sideEntryList    (store) -> the rows of the app's own in the drawer (pictures, films and sound; the file server)
//     backPress   () -> whether a listener used the press of the back button (the app asks it first)

// where a text the page made is written on the phone
const TEXT_FOLDER = 'Download';

export function deviceHostBuild({ plugin = null, deviceHost = null, sharedUrl = '', accountGet = null, signInGet = null, pdfLoad, viewerActionOf = null, placeActionOf = null, sideEntryList = null }) {
	const backList = [];
	const direct = plugin ? directHostBuild({ plugin }) : null;
	const host = {
		kind: 'device',
		directHost: direct,
		// "This phone": the storage of the phone as a drive, answered by the source of directHost itself
		deviceHost: direct ? direct.deviceHost : deviceHost,
		keep: keepLocalBuild(),
		// the phone: into its Downloads (a direct drive: read from the share; else the download manager of
		// the phone takes the address and shows how far it is). a browser: its own download
		fileSave: async ({ url, name, size }) => {
			if (!plugin) return fileSaveByAnchor({ url, name, size });
			try {
				const result = await plugin.fileSave({ url, name: name ?? '' });
				return result && typeof result.code === 'number' ? result : { code: -1, message: 'the phone answered nothing that reads', data: null };
			} catch (error) {
				return { code: -1, message: `the file was not saved (${String(error?.message ?? error)})`, data: null };
			}
		},
		// texts the page itself made (the connections of the account written as files, a backup): on the phone
		// into its Downloads, through its storage as a drive (the web view downloads nothing a page made);
		// several as a folder of their own there. a browser: the page's own (a download, a folder chosen)
		textSave: async ({ fileList = [], folderName = '' }) => {
			const source = direct?.deviceHost?.source;
			if (!source) return textSaveByPage({ fileList, folderName });
			const folder = fileList.length > 1 && folderName ? `${TEXT_FOLDER}/${folderName}` : TEXT_FOLDER;
			const refused = (result) => ({
				code: result.code, data: result.data ?? null,
				message: result.data?.reason === 'accessNeeded' ? 'The app may not write the storage of the phone yet: allow it (Allow access, on the tile This phone), then export again.' : result.message || 'the phone did not write the file',
			});
			try {
				if (folder !== TEXT_FOLDER) {
					const made = await source.folderCreate(DEVICE_DRIVE_ID, folder);
					if (made.code !== 0 && made.data?.reason !== 'targetExists') return refused(made);
				}
				for (const file of fileList) {
					const written = await source.textWrite(DEVICE_DRIVE_ID, `${folder}/${file.name}`, String(file.text), { isForced: true });
					if (written.code !== 0) return refused(written);
				}
			} catch (error) {
				return { code: -1, message: `the files were not written (${String(error?.message ?? error)})`, data: null };
			}
			return { code: 0, message: '', data: { says: fileList.length === 1 ? `Written as ${folder}/${fileList[0].name} on this phone. No password is in it.` : `${fileList.length} files written into ${folder} on this phone. No password is in them.` } };
		},
		linkUrlBuild: (key) => sharedUrlBuild(sharedUrl, key),
		backListen: (fn) => {
			backList.push(fn);
			return () => {
				const index = backList.indexOf(fn);
				if (index >= 0) backList.splice(index, 1);
			};
		},
		// who is signed in, as things are now: the portal is drawn before, and while, nobody is
		get account() { return accountGet ? accountGet() ?? null : null; },
		...(pdfLoad ? { pdfLoad } : {}),
		// what the app adds to the bar of the viewer for the file shown (a picture or a film cut by an editor)
		...(viewerActionOf && direct ? { viewerActionOf } : {}),
		// the rows of the app's own in the drawer, under the places
		...(placeActionOf ? { placeActionOf } : {}),
		...(sideEntryList ? { sideEntryList } : {}),
	};
	// the app's own sign-in screen, where the backend asks for an account
	if (signInGet) Object.defineProperty(host, 'signIn', { enumerable: true, get: () => signInGet() ?? undefined });
	// the latest listener first: what was opened last is closed first
	const backPress = () => {
		for (let index = backList.length - 1; index >= 0; index -= 1) {
			try {
				if (backList[index]() === true) return true;
			} catch {
				// a listener that failed did not use the press
			}
		}
		return false;
	};
	return { host, backPress };
}
