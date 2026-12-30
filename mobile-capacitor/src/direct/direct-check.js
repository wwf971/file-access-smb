// The check of direct mode on a phone (../../../doc/mobile-capacitor.md#checking-direct-mode): everything
// a direct source does, done once against a real share, in a folder of its own that is removed at the
// end. Run by the screen DirectCheck.jsx of a build made for it; each step is said as it ends.
//
//   directCheckRun({ directHost, access, onStep, isSaveChecked }) -> { stepList, failCount }
//     access   { host, port, share, path, user, password, domain }: the share and a folder in it the
//              account may write
//     step     { name, isOk, ms, detail }

const DRIVE_ID = 'check';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function jobWait(source, jobId) {
	for (let count = 0; count < 600; count += 1) {
		const read = await source.jobGet([jobId]);
		const job = read.data?.jobList?.[0];
		if (!job) return { state: 'missing' };
		if (['done', 'failed', 'cancelled'].includes(job.state)) return job;
		await sleep(100);
	}
	return { state: 'timeout' };
}

async function pictureMake() {
	const canvas = document.createElement('canvas');
	canvas.width = 1200;
	canvas.height = 800;
	const context = canvas.getContext('2d');
	context.fillStyle = '#2563eb';
	context.fillRect(0, 0, 1200, 800);
	context.fillStyle = '#ffffff';
	context.fillRect(300, 250, 600, 300);
	return new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
}

export async function directCheckRun({ directHost, access, onStep = () => {}, isSaveChecked = false, fileSave }) {
	const source = directHost.source;
	const stepList = [];
	const folder = `file-remote-check-${Math.random().toString(36).slice(2, 8)}`;
	const step = async (name, run) => {
		const begun = Date.now();
		let one;
		try {
			const detail = await run();
			one = { name, isOk: true, ms: Date.now() - begun, detail: detail ?? '' };
		} catch (error) {
			one = { name, isOk: false, ms: Date.now() - begun, detail: String(error?.message ?? error) };
		}
		stepList.push(one);
		onStep(one);
		return one.isOk;
	};
	const need = (isTrue, why) => { if (!isTrue) throw new Error(why); };
	const done = (result, why) => { need(result?.code === 0, `${why}: ${result?.code} ${result?.message}`); return result.data; };

	await step('probe: the host answers', async () => {
		need(await directHost.probe({ kind: 'smb', host: access.host, port: access.port }), 'no answer on the smb port');
		need(!(await directHost.probe({ kind: 'smb', host: '192.0.2.1', port: 445 })), 'a host that is nowhere answered');
	});
	await step('open: a wrong password is refused cleanly', async () => {
		const refused = await directHost.open(DRIVE_ID, { ...access, password: `${access.password}-not` });
		need(refused.code === -4 && refused.data?.reason === 'driveUnreached', `answered ${refused.code} ${refused.message}`);
		return refused.message;
	});
	const isOpen = await step('open', async () => { done(await directHost.open(DRIVE_ID, access), 'open'); });
	if (!isOpen) return { stepList, failCount: stepList.filter((one) => !one.isOk).length };

	await step('dirList: the folder of the drive, a page at a time', async () => {
		const first = done(await source.dirList(DRIVE_ID, '', { limit: 2 }), 'dirList');
		need(Array.isArray(first.entryList) && typeof first.total === 'number', 'no entryList');
		if (first.cursor) {
			const second = done(await source.dirList(DRIVE_ID, '', { limit: 2, cursor: first.cursor }), 'dirList page 2');
			need(second.entryList[0]?.name !== first.entryList[0]?.name, 'the second page repeats the first');
		}
		const missing = await source.dirList(DRIVE_ID, 'no-such-folder-of-the-check');
		need(missing.code === -3, `a folder that is not there answered ${missing.code}`);
		return `${first.total} in the root: ${first.entryList.map((one) => one.name).join(', ')}`;
	});
	await step('folderCreate', async () => {
		done(await source.folderCreate(DRIVE_ID, `${folder}/sub one`), 'folderCreate');
		const again = await source.folderCreate(DRIVE_ID, `${folder}/sub one`);
		need(again.code === -8 && again.data?.reason === 'targetExists', `made twice answered ${again.code}`);
	});
	const text = 'héllo\n世界 — line two\n';
	let textEntry = null;
	await step('textWrite + textGet: a new text, read back the same', async () => {
		textEntry = done(await source.textWrite(DRIVE_ID, `${folder}/note.txt`, text, { isNew: true }), 'textWrite').entry;
		const read = done(await source.textGet(DRIVE_ID, `${folder}/note.txt`), 'textGet');
		need(read.text === text, `read back ${JSON.stringify(read.text)}`);
		need(read.encoding === 'utf-8' && read.lineEnding === 'lf', `${read.encoding} ${read.lineEnding}`);
		const twice = await source.textWrite(DRIVE_ID, `${folder}/note.txt`, text, { isNew: true });
		need(twice.code === -8, `isNew over a file answered ${twice.code}`);
	});
	await step('textWrite: a file changed since it was read is not written over', async () => {
		const stale = await source.textWrite(DRIVE_ID, `${folder}/note.txt`, 'other', { base: { mtimeMs: textEntry.mtimeMs - 5000, size: textEntry.size + 1 } });
		need(stale.code === -2 && stale.data?.reason === 'fileChanged' && stale.data?.entry, `a stale base answered ${stale.code}`);
		done(await source.textWrite(DRIVE_ID, `${folder}/note.txt`, 'a\r\nb\r\n', { base: { mtimeMs: textEntry.mtimeMs, size: textEntry.size } }), 'textWrite with its base');
		const read = done(await source.textGet(DRIVE_ID, `${folder}/note.txt`), 'textGet');
		need(read.text === 'a\nb\n', `read back ${JSON.stringify(read.text)}`);
	});
	await step('entryRename', async () => {
		const renamed = done(await source.entryRename(DRIVE_ID, `${folder}/note.txt`, 'Note renamed.txt'), 'entryRename');
		need(renamed.path === `${folder}/Note renamed.txt`, renamed.path);
		need((await source.entryGet(DRIVE_ID, `${folder}/note.txt`)).code === -3, 'the old name is still there');
		const bad = await source.entryRename(DRIVE_ID, renamed.path, 'a/b');
		need(bad.code === -1, `a name with / answered ${bad.code}`);
	});
	const bytes = new Uint8Array(3 * 1024 * 1024 + 123);
	for (let index = 0; index < bytes.length; index += 1) bytes[index] = (index * 31 + (index >> 8)) & 0xff;
	await step('upload: 3 MB through the address of the phone', async () => {
		const file = new File([bytes], 'up load+1.bin');
		let progress = 0;
		const sent = done(await source.upload(DRIVE_ID, folder, file, { onProgress: () => { progress += 1; } }), 'upload');
		const job = await jobWait(source, sent.jobId);
		need(job.state === 'done' && job.kind === 'take' && job.result?.path === `${folder}/up load+1.bin`, `the job: ${JSON.stringify(job)}`);
		const entry = done(await source.entryGet(DRIVE_ID, `${folder}/up load+1.bin`), 'entryGet').entry;
		need(entry.size === bytes.length, `size ${entry.size}`);
		const clash = await source.upload(DRIVE_ID, folder, file, {});
		need(clash.code === -8, `the same name again answered ${clash.code}`);
		const renamed = done(await source.upload(DRIVE_ID, folder, file, { onExist: 'rename' }), 'upload rename');
		need((await jobWait(source, renamed.jobId)).result?.path === `${folder}/up load+1 (2).bin`, 'no name with a number');
		return `${progress} progress events`;
	});
	await step('urlGet: the bytes read back whole, and a part of them (Range)', async () => {
		const found = done(await source.urlGet(DRIVE_ID, `${folder}/up load+1.bin`), 'urlGet');
		need(found.size === bytes.length && found.downloadUrl, 'no size or downloadUrl');
		const whole = await fetch(found.url);
		const back = new Uint8Array(await whole.arrayBuffer());
		need(whole.status === 200 && back.length === bytes.length, `whole: ${whole.status}, ${back.length} bytes`);
		for (let index = 0; index < back.length; index += 4099) need(back[index] === bytes[index], `byte ${index} differs`);
		const part = await fetch(found.url, { headers: { Range: 'bytes=1000000-1000099' } });
		const partBytes = new Uint8Array(await part.arrayBuffer());
		need(part.status === 206 && partBytes.length === 100 && partBytes[0] === bytes[1000000], `part: ${part.status}, ${partBytes.length} bytes`);
		need(part.headers.get('Content-Range') === `bytes 1000000-1000099/${bytes.length}`, `Content-Range ${part.headers.get('Content-Range')}`);
		const tail = await fetch(found.url, { headers: { Range: 'bytes=-10' } });
		need(tail.status === 206 && (await tail.arrayBuffer()).byteLength === 10, 'the last 10 bytes');
	});
	await step('thumbGet: a small picture of a picture', async () => {
		const picture = await pictureMake();
		const sent = done(await source.upload(DRIVE_ID, folder, new File([picture], 'picture.png'), {}), 'upload');
		await jobWait(source, sent.jobId);
		const asked = done(await source.thumbGet(DRIVE_ID, [`${folder}/picture.png`, `${folder}/Note renamed.txt`], 256), 'thumbGet');
		const found = asked.byPath[`${folder}/picture.png`];
		need(found?.url, `no url: ${JSON.stringify(found)}`);
		need(typeof asked.byPath[`${folder}/Note renamed.txt`]?.code === 'number', 'a text was made a picture of');
		const image = await new Promise((resolve, reject) => {
			const one = new Image();
			one.onload = () => resolve(one);
			one.onerror = () => reject(new Error('the small picture does not load'));
			one.src = found.url;
		});
		need(Math.max(image.naturalWidth, image.naturalHeight) === 256, `${image.naturalWidth} x ${image.naturalHeight}`);
		return `${image.naturalWidth} x ${image.naturalHeight}`;
	});
	await step('dirCount + search', async () => {
		const counted = done(await source.dirCount(DRIVE_ID, '', [folder]), 'dirCount');
		need(counted.countByName[folder] === 5, `counted ${counted.countByName[folder]}`);
		const hit = done(await source.search(DRIVE_ID, folder, 'RENAMED'), 'search');
		need(hit.hitList.length === 1 && hit.hitList[0].path === `${folder}/Note renamed.txt`, JSON.stringify(hit.hitList));
	});
	await step('entryCopy: a copy, a clash, a name with a number, a move', async () => {
		const copied = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/up load+1.bin` }, { driveId: DRIVE_ID, path: `${folder}/Note renamed.txt` }], to: { driveId: DRIVE_ID, path: `${folder}/sub one` } }), 'entryCopy').jobId);
		need(copied.state === 'done' && copied.result.pathList.length === 2 && copied.result.failList.length === 0, JSON.stringify(copied));
		need(copied.byteDone === copied.byteTotal && copied.byteTotal > bytes.length, `${copied.byteDone} of ${copied.byteTotal}`);
		const entry = done(await source.entryGet(DRIVE_ID, `${folder}/sub one/up load+1.bin`), 'entryGet').entry;
		need(entry.size === bytes.length, `the copy has ${entry.size} bytes`);
		const clash = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/Note renamed.txt` }], to: { driveId: DRIVE_ID, path: `${folder}/sub one` } }), 'entryCopy').jobId);
		need(clash.state === 'failed' && clash.result.failList[0]?.reason === 'targetExists', JSON.stringify(clash));
		const numbered = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/Note renamed.txt` }], to: { driveId: DRIVE_ID, path: `${folder}/sub one` }, onExist: 'rename' }), 'entryCopy').jobId);
		need(numbered.result?.pathList?.[0] === `${folder}/sub one/Note renamed (2).txt`, JSON.stringify(numbered));
		done(await source.folderCreate(DRIVE_ID, `${folder}/moved`), 'folderCreate');
		const moved = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/sub one` }], to: { driveId: DRIVE_ID, path: `${folder}/moved` }, isMove: true }), 'move').jobId);
		need(moved.state === 'done' && moved.result.pathList[0] === `${folder}/moved/sub one`, JSON.stringify(moved));
		need((await source.entryGet(DRIVE_ID, `${folder}/sub one`)).code === -3, 'what was moved is still where it was');
		const same = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/moved` }], to: { driveId: DRIVE_ID, path: folder }, isMove: true }), 'move to where it lies').jobId);
		need(same.state === 'failed', 'a folder was moved to where it lies');
		const into = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: DRIVE_ID, path: `${folder}/moved` }], to: { driveId: DRIVE_ID, path: `${folder}/moved/sub one` } }), 'copy into itself').jobId);
		need(into.state === 'failed', 'a folder was copied into itself');
	});
	if (isSaveChecked && fileSave) {
		await step('fileSave: into the Downloads of the phone', async () => {
			const found = done(await source.urlGet(DRIVE_ID, `${folder}/picture.png`), 'urlGet');
			const saved = done(await fileSave({ url: found.downloadUrl, name: `file-remote-check-${folder.slice(-6)}.png` }), 'fileSave');
			return JSON.stringify(saved);
		});
	}
	await step('entryDelete: the folder of the check, with everything in it', async () => {
		const removed = await jobWait(source, done(await source.entryDelete(DRIVE_ID, [folder]), 'entryDelete').jobId);
		need(removed.state === 'done' && removed.result.failList.length === 0, JSON.stringify(removed));
		need(removed.itemDone === removed.itemTotal && removed.itemTotal >= 9, `${removed.itemDone} of ${removed.itemTotal}`);
		need((await source.entryGet(DRIVE_ID, folder)).code === -3, 'the folder is still there');
	});
	await step('close: a closed drive is not asked', async () => {
		directHost.close(DRIVE_ID);
		await sleep(300);
		const after = await source.dirList(DRIVE_ID, '');
		need(after.code === -4, `answered ${after.code}`);
	});
	return { stepList, failCount: stepList.filter((one) => !one.isOk).length };
}
