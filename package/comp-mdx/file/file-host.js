// A host: what the place the portal Files runs in gives it, beyond the service. A doc page in a browser
// and the app on a phone hand the store (FileStore) one object of the same shape, so the store and what
// draws it (FileDesk) know nothing of either.
//
//   host = {
//     kind          'page' (a browser) | 'device' (the app on a phone)
//     directHost    null | a direct host (file-source.js#a-direct-host): how drives are asked directly.
//                   a browser has none (it sends no smb request)
//     deviceHost    null | the storage of the device itself as a drive (the app on a phone; a browser has none):
//                   {
//                     drive       { driveId: 'device' (file-format.js: DEVICE_DRIVE_ID), name }
//                                 what is listed beside the drives of the account ("This phone")
//                     source      a source (file-source.js) that answers for the drive 'device': its root ('') is
//                                 the shared storage of the phone. it may be the very object of directHost.source
//                                 (one engine on the device): a copy between the phone and a drive that is direct
//                                 now is then ONE entryCopy of it
//                     accessGet() -> Promise<{ code, message, data: { isGranted } }>
//                                 whether the app may read and write the storage of the phone
//                     accessAsk() -> the same, after the person was shown the phone's own screen that allows it
//                   }
//     keep          { get(key) -> value | undefined, set(key, value) }
//                   small things kept on this device alone (the tabs open, how a folder is listed, whether
//                   direct mode is wanted, and the drives and bookmarks of the account as they were read
//                   last: file-keep.js): values are plain json; set(key, undefined) forgets one
//     fileSave({ url, name, size }) -> Promise<{ code, message, data }>
//                   the bytes at url saved where the person keeps files (a browser: its download; the
//                   app: the Downloads of the phone). url is the downloadUrl of a source (file-source.js):
//                   it answers the bytes as a file to keep, under its name
//     textSave({ fileList: [{ name, text }], folderName }) -> Promise<{ code, message, data: { says } }>
//                   (absent: the page's own, textSaveByPage)
//                   texts the page itself made (the connections of the account written as files: a backup),
//                   saved where the person keeps files. One file alone is saved under its name; several are a
//                   folder of files, named folderName where the host makes the folder itself (the app: in the
//                   Downloads of the phone; a browser: the folder the person chooses, else one download a file).
//                   says: where they lie, in a sentence. -6: the person gave it up
//     textPick({ isMany, accept }) -> Promise<[{ name, text }]>      (absent: the page's own, textPickByInput)
//                   files chosen by the person and read as texts (the same files taken in again); [] when
//                   nothing was chosen. accept: the suffixes offered ('.yaml,.yml')
//     pdfLoad       null | () -> Promise<the module of pdf.js (pdfjs-dist), its worker set>
//                   given: a pdf is drawn page by page with it (the web view of a phone shows no pdf by
//                   itself); null: the browser's own viewer, in a frame
//     viewerActionOf(viewer, store) -> an element | null      (absent: none)
//                   a button of the host's own in the bar of the file shown (the app: Crop… of a picture,
//                   Trim… of a film that lies on the phone)
//     placeActionOf(place, store) -> an element | null      (absent: none)
//                   a button of the host's own in the line of the folder shown, before "Read this folder
//                   again": what the host itself shows of that place ({ driveId, path }) another way (the
//                   app: the pictures, films and sound of the phone, where the place is on its storage)
//     sideEntryList(store) -> [{ id, name, icon?, end?, onOpen() }]      (absent: none)
//                   rows of the host's own in the side (the drawer of a phone, the panel of a wide frame),
//                   under the places: what the host itself shows beside the files (the app: a screen of
//                   its own). icon: an element before the name; end: an element at the right end of the
//                   row (a state in a word); a press closes the drawer and calls onOpen. Read while the
//                   side is drawn, so an entry may say a state that changes
//     linkUrlBuild(key) -> the address whoever holds the public link of that key opens
//     backListen(fn) -> stop
//                   the back button of a device: fn() answers true when it used the press (a viewer
//                   closed, a folder left); false lets the device do its own (leave the app). a browser:
//                   never called
//     account       null | { name, signOut() }     who is signed in, where the host itself shows it
//                   nowhere else (the app: in its drawer; a doc page has its own account control). read
//                   whenever it is drawn, so a host may answer it as things are now (a getter)
//     signIn()      (absent: the host signs nobody in itself)
//                   the host's own way to sign in, opened: where the portal is drawn while nobody is signed
//                   in (the app, whose own things need no account). With account null, Home offers it in
//                   the place of the drives, and the side in the place of the account; the drives of an
//                   account are not listed until somebody is signed in (FileStore: isSignInWanted)
//     manageOpen()  (absent: there is none here)
//                   the portal Manage opened, where the host has one beside the files (a doc page that
//                   holds it): where agents are added and installed. Home offers it where no drive can be
//                   made yet; without it (the app, which shows the files alone) the same sentence names the
//                   web page instead
//   }
//
// hostPageBuild: the host of a doc page in a browser.

const KEEP_PREFIX = 'file-remote:';

export function keepLocalBuild(storage = globalThis.localStorage, prefix = KEEP_PREFIX) {
	return {
		get(key) {
			try {
				const text = storage?.getItem(prefix + key);
				return text === null || text === undefined ? undefined : JSON.parse(text);
			} catch {
				return undefined;
			}
		},
		set(key, value) {
			try {
				if (value === undefined) storage?.removeItem(prefix + key);
				else storage?.setItem(prefix + key, JSON.stringify(value));
			} catch {
				// a storage that is full or forbidden keeps nothing: the page works without
			}
		},
	};
}

// a browser downloads what an anchor with a name leads to; a signed address of the bucket answers the
// bytes with the name of the file (the service signs it so)
export async function fileSaveByAnchor({ url, name }) {
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = name ?? '';
	anchor.rel = 'noopener';
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	return { code: 0, message: '', data: null };
}

const TEXT_TYPE = 'text/yaml';

function textDownload({ name, text }, doc) {
	const view = doc.defaultView;
	const url = view.URL.createObjectURL(new view.Blob([String(text)], { type: TEXT_TYPE }));
	const anchor = doc.createElement('a');
	anchor.href = url;
	anchor.download = name;
	anchor.rel = 'noopener';
	doc.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	view.setTimeout(() => view.URL.revokeObjectURL(url), 10000);
}

// texts saved by a browser: one file is its download; several are written into a folder the person
// chooses, where the browser lets a page do that, else downloaded one after another
export async function textSaveByPage({ fileList = [], folderName = '' }, doc = globalThis.document) {
	const view = doc?.defaultView;
	if (!view || fileList.length === 0) return { code: -1, message: 'nothing to save', data: null };
	if (fileList.length > 1 && typeof view.showDirectoryPicker === 'function') {
		try {
			const chosen = await view.showDirectoryPicker({ mode: 'readwrite', id: 'file-remote-connection' });
			const folder = folderName ? await chosen.getDirectoryHandle(folderName, { create: true }) : chosen;
			for (const file of fileList) {
				const writable = await (await folder.getFileHandle(file.name, { create: true })).createWritable();
				await writable.write(String(file.text));
				await writable.close();
			}
			return { code: 0, message: '', data: { says: `${fileList.length} files written into ${folderName ? `${chosen.name}/${folderName}` : chosen.name}. No password is in them.` } };
		} catch (error) {
			if (error?.name === 'AbortError') return { code: -6, message: 'given up', data: null };
			// a browser that refuses the folder (a system folder, no permission): downloaded instead
		}
	}
	for (const [index, file] of fileList.entries()) {
		// a browser asks before it takes many downloads at once: a moment between two
		if (index > 0) await new Promise((resolve) => { view.setTimeout(resolve, 180); });
		textDownload(file, doc);
	}
	return { code: 0, message: '', data: { says: fileList.length === 1 ? `Downloaded as ${fileList[0].name}. No password is in it.` : `${fileList.length} files downloaded. No password is in them.` } };
}

// files chosen in the chooser of the browser (the web view of a phone has the same one), read as texts
export function textPickByInput({ isMany = false, accept = '' } = {}, doc = globalThis.document) {
	return new Promise((resolve) => {
		const input = doc.createElement('input');
		input.type = 'file';
		input.multiple = Boolean(isMany);
		if (accept) input.accept = accept;
		input.style.display = 'none';
		input.setAttribute('data-text-pick', '');
		const end = (value) => {
			input.remove();
			resolve(value);
		};
		input.addEventListener('change', () => {
			const fileList = [...(input.files ?? [])];
			Promise.all(fileList.map((file) => file.text().then((text) => ({ name: file.name, text })))).then(end, () => end([]));
		});
		input.addEventListener('cancel', () => end([]));
		doc.body.appendChild(input);
		input.click();
	});
}

export function hostPageBuild({ linkUrlBuild = () => '', keep = keepLocalBuild(), manageOpen = null } = {}) {
	return {
		...(manageOpen ? { manageOpen } : {}),
		kind: 'page',
		directHost: null,
		deviceHost: null,
		keep,
		fileSave: fileSaveByAnchor,
		textSave: (asked) => textSaveByPage(asked),
		textPick: (asked) => textPickByInput(asked),
		linkUrlBuild,
		backListen: () => () => {},
		account: null,
		pdfLoad: null,
	};
}
