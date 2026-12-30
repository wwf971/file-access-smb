// The check of the storage of the phone as a drive (../../../doc/mobile-capacitor.md#checking-the-phones-storage):
// everything the drive "device" answers, done once in a folder of its own in Download, which is removed
// at the end; with a share given, copies between the phone and the share (one engine does both); with an
// address given, bytes sent to it and taken from it (urlPut, urlTake). Run by the screen DirectCheck.jsx
// of a build made for it, after the check of a share; each step is said as it ends.
//
// Everything it writes, renames and removes lies in the ONE folder it made (Download/file-remote-check-{id}):
// nothing else of the phone is changed.
//
//   deviceCheckRun({ directHost, access?, urlBase?, onStep }) -> { stepList, failCount }
//     access    the share of the check of direct mode, opened here once more as the drive "check-device":
//               left out, the steps between the phone and a share are left out
//     urlBase   an address that takes a PUT at {urlBase}/{name} and answers a GET of it with the same
//               bytes (the object route of the local stack: http://127.0.0.1:45281/__object/content/stage/check,
//               reached through adb reverse): left out, urlPut and urlTake are left out
//     step      { name, isOk, ms, detail }

import { DEVICE_DRIVE_ID } from './direct-host.js';

const SHARE_DRIVE_ID = 'check-device';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function jobWait(source, jobId) {
	for (let count = 0; count < 1200; count += 1) {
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
	canvas.width = 1600;
	canvas.height = 900;
	const context = canvas.getContext('2d');
	context.fillStyle = '#16a34a';
	context.fillRect(0, 0, 1600, 900);
	context.fillStyle = '#ffffff';
	context.fillRect(400, 300, 800, 300);
	return new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.9); });
}

export async function deviceCheckRun({ directHost, access = null, urlBase = '', onStep = () => {} }) {
	const deviceHost = directHost.deviceHost;
	const source = deviceHost.source;
	const D = DEVICE_DRIVE_ID;
	const stepList = [];
	const tag = Math.random().toString(36).slice(2, 8);
	const folderName = `file-remote-check-${tag}`;
	const folder = `Download/${folderName}`;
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
	const ended = () => ({ stepList, failCount: stepList.filter((one) => !one.isOk).length });

	let isGranted = false;
	await step('device: the drive is the same source, and says whether the storage may be read', async () => {
		need(deviceHost.source === directHost.source, 'the storage of the phone has a source of its own');
		need(deviceHost.drive.driveId === D && deviceHost.drive.name, 'no drive');
		const found = done(await deviceHost.accessGet(), 'accessGet');
		isGranted = found.isGranted === true;
		return `isGranted ${found.isGranted}, the way: ${found.way}`;
	});
	if (!isGranted) {
		await step('device: until it is allowed, every function refuses (-8 accessNeeded)', async () => {
			const thumb = (await source.thumbGet(D, ['Download/x.jpg'])).data?.byPath?.['Download/x.jpg'];
			for (const [name, result] of [
				['dirList', await source.dirList(D, '')], ['entryGet', await source.entryGet(D, 'Download')], ['urlGet', await source.urlGet(D, 'Download/x.txt')],
				['folderCreate', await source.folderCreate(D, folder)], ['textGet', await source.textGet(D, 'Download/x.txt')], ['thumbGet', thumb],
			]) need(result?.code === -8 && result.data?.reason === 'accessNeeded', `${name} answered ${result?.code} ${JSON.stringify(result?.data)}`);
			return 'allow the access (the button below, or adb shell appops set … MANAGE_EXTERNAL_STORAGE allow), then check again';
		});
		return ended();
	}

	await step('device dirList: the root of the storage, sorted, a page at a time; a folder that is not there', async () => {
		const all = done(await source.dirList(D, ''), 'dirList');
		const nameList = all.entryList.map((one) => one.name);
		need(nameList.includes('Download') && nameList.includes('Android'), `no Download or Android in ${nameList.join(', ')}`);
		need(all.entryList.every((one) => !one.name.startsWith('.')), 'a hidden name is listed');
		const first = done(await source.dirList(D, '', { limit: 2 }), 'dirList page 1');
		need(first.entryList.length === 2 && first.cursor, 'no second page');
		const second = done(await source.dirList(D, '', { limit: 2, cursor: first.cursor }), 'dirList page 2');
		need(second.entryList[0].name === nameList[2], `page 2 begins with ${second.entryList[0]?.name}, not ${nameList[2]}`);
		const turned = done(await source.dirList(D, '', { sort: 'name', isReverse: true }), 'dirList reversed').entryList.filter((one) => one.isDir).map((one) => one.name);
		const folderList = all.entryList.filter((one) => one.isDir).map((one) => one.name);
		need(turned[0] === folderList[folderList.length - 1], `turned, the folders begin with ${turned[0]}`);
		need((await source.dirList(D, 'no-such-folder-of-the-check')).code === -3, 'a folder that is not there');
		return `${all.total} in the root: ${nameList.join(', ')}`;
	});
	await step('device: a folder the phone lets no app read lists empty or refuses cleanly', async () => {
		const found = await source.dirList(D, 'Android/data');
		need(typeof found.code === 'number' && (found.code !== 0 || Array.isArray(found.data?.entryList)), JSON.stringify(found).slice(0, 200));
		return found.code === 0 ? `listed: ${found.data.entryList.length} things` : `refused: ${found.code} ${found.message}`;
	});
	await step('device folderCreate, twice', async () => {
		done(await source.folderCreate(D, `${folder}/sub one`), 'folderCreate');
		const again = await source.folderCreate(D, `${folder}/sub one`);
		need(again.code === -8 && again.data?.reason === 'targetExists', `made twice answered ${again.code}`);
	});
	const text = 'héllo\n世界 — line two\n';
	await step('device textWrite + textGet: new, read back, a stale base, its line endings kept', async () => {
		const entry = done(await source.textWrite(D, `${folder}/note.txt`, text, { isNew: true }), 'textWrite').entry;
		const read = done(await source.textGet(D, `${folder}/note.txt`), 'textGet');
		need(read.text === text && read.encoding === 'utf-8' && read.lineEnding === 'lf', JSON.stringify(read).slice(0, 200));
		need((await source.textWrite(D, `${folder}/note.txt`, text, { isNew: true })).code === -8, 'isNew over a file');
		const stale = await source.textWrite(D, `${folder}/note.txt`, 'other', { base: { mtimeMs: entry.mtimeMs - 5000, size: entry.size + 1 } });
		need(stale.code === -2 && stale.data?.reason === 'fileChanged' && stale.data?.entry, `a stale base answered ${stale.code}`);
		done(await source.textWrite(D, `${folder}/crlf.txt`, 'x', { isNew: true }), 'textWrite');
		// a file with the line endings of Windows, put there as bytes: written again from a page, it keeps them
		const sent = done(await source.upload(D, folder, new File([new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0x62, 0x0d, 0x0a])], 'windows.txt'), {}), 'upload');
		await jobWait(source, sent.jobId);
		const win = done(await source.textGet(D, `${folder}/windows.txt`), 'textGet');
		need(win.text === 'a\nb\n' && win.isBomKept && win.lineEnding === 'crlf', JSON.stringify(win).slice(0, 200));
		done(await source.textWrite(D, `${folder}/windows.txt`, 'c\nd\n'), 'textWrite');
		const back = new Uint8Array(await (await fetch(done(await source.urlGet(D, `${folder}/windows.txt`), 'urlGet').url)).arrayBuffer());
		need(back.length === 9 && back[0] === 0xef && back[4] === 0x0d && back[5] === 0x0a, `the bytes: ${[...back].join(' ')}`);
		need((await source.textGet(D, `${folder}/sub one`)).code !== 0, 'a folder read as a text');
	});
	await step('device entryRename: a name, its case alone, a name that is taken, a bad name', async () => {
		const renamed = done(await source.entryRename(D, `${folder}/note.txt`, 'Note renamed.txt'), 'entryRename');
		need(renamed.path === `${folder}/Note renamed.txt`, renamed.path);
		need((await source.entryGet(D, `${folder}/note.txt`)).code === -3, 'the old name is still there');
		const cased = done(await source.entryRename(D, `${folder}/Note renamed.txt`, 'NOTE renamed.txt'), 'a rename of its case alone');
		const listed = done(await source.dirList(D, folder), 'dirList').entryList.map((one) => one.name);
		need(cased.path === `${folder}/NOTE renamed.txt` && listed.includes('NOTE renamed.txt') && !listed.includes('Note renamed.txt'), listed.join(', '));
		const taken = await source.entryRename(D, `${folder}/crlf.txt`, 'windows.txt');
		need(taken.code === -8 && taken.data?.reason === 'targetExists', `a name that is taken answered ${taken.code}`);
		need((await source.entryRename(D, `${folder}/crlf.txt`, 'a/b')).code === -1, 'a name with /');
	});
	const bytes = new Uint8Array(3 * 1024 * 1024 + 123);
	for (let index = 0; index < bytes.length; index += 1) bytes[index] = (index * 31 + (index >> 8)) & 0xff;
	await step('device upload: 3 MB through the address of the phone, a clash, a name with a number', async () => {
		const file = new File([bytes], 'up load+1.bin');
		const sent = done(await source.upload(D, folder, file, {}), 'upload');
		const job = await jobWait(source, sent.jobId);
		need(job.state === 'done' && job.kind === 'take' && job.result?.path === `${folder}/up load+1.bin`, JSON.stringify(job));
		need(done(await source.entryGet(D, `${folder}/up load+1.bin`), 'entryGet').entry.size === bytes.length, 'its size');
		need((await source.upload(D, folder, file, {})).code === -8, 'the same name again');
		const renamed = done(await source.upload(D, folder, file, { onExist: 'rename' }), 'upload rename');
		need((await jobWait(source, renamed.jobId)).result?.path === `${folder}/up load+1 (2).bin`, 'no name with a number');
	});
	await step('device urlGet: fetched whole by the page (CORS), a part of it (Range), the same address twice', async () => {
		const found = done(await source.urlGet(D, `${folder}/up load+1.bin`), 'urlGet');
		need(found.size === bytes.length && found.downloadUrl && found.name === 'up load+1.bin', JSON.stringify(found).slice(0, 200));
		const begun = Date.now();
		const whole = await fetch(found.url);
		const back = new Uint8Array(await whole.arrayBuffer());
		const msFirst = Date.now() - begun;
		need(whole.status === 200 && back.length === bytes.length, `whole: ${whole.status}, ${back.length} bytes`);
		for (let index = 0; index < back.length; index += 4099) need(back[index] === bytes[index], `byte ${index} differs`);
		const part = await fetch(found.url, { headers: { Range: 'bytes=1000000-1000099' } });
		const partBytes = new Uint8Array(await part.arrayBuffer());
		need(part.status === 206 && partBytes.length === 100 && partBytes[0] === bytes[1000000], `part: ${part.status}, ${partBytes.length} bytes`);
		need(part.headers.get('Content-Range') === `bytes 1000000-1000099/${bytes.length}` && part.headers.get('Accept-Ranges') === 'bytes', `the page reads Content-Range ${part.headers.get('Content-Range')}, Accept-Ranges ${part.headers.get('Accept-Ranges')}`);
		const again = done(await source.urlGet(D, `${folder}/up load+1.bin`), 'urlGet');
		need(again.url === found.url, 'a file that did not change has another address');
		const begunAgain = Date.now();
		need((await (await fetch(found.url)).arrayBuffer()).byteLength === bytes.length, 'the second read');
		const preflight = await fetch(found.url, { method: 'OPTIONS' });
		need(preflight.status === 204, `a preflight answered ${preflight.status}`);
		return `first read ${msFirst} ms, second ${Date.now() - begunAgain} ms`;
	});
	await step('device thumbGet: a small picture of a photo, read where it lies; no picture of a text', async () => {
		const sent = done(await source.upload(D, folder, new File([await pictureMake()], 'photo.jpg'), {}), 'upload');
		await jobWait(source, sent.jobId);
		const asked = done(await source.thumbGet(D, [`${folder}/photo.jpg`, `${folder}/NOTE renamed.txt`], 256), 'thumbGet');
		const found = asked.byPath[`${folder}/photo.jpg`];
		need(found?.url, `no url: ${JSON.stringify(found)}`);
		need(typeof asked.byPath[`${folder}/NOTE renamed.txt`]?.code === 'number', 'a text was made a picture of');
		const blob = await (await fetch(found.url)).blob();
		const image = await createImageBitmap(blob);
		need(Math.max(image.width, image.height) === 256, `${image.width} x ${image.height}`);
		return `${image.width} x ${image.height}, ${blob.size} bytes, fetched by the page`;
	});
	await step('device: a name that begins with a dot is left out unless hidden names are asked for', async () => {
		done(await source.textWrite(D, `${folder}/.hidden-of-the-check`, 'x', { isNew: true }), 'textWrite');
		need(!done(await source.dirList(D, folder), 'dirList').entryList.some((one) => one.name.startsWith('.')), 'listed');
		need(done(await source.dirList(D, folder, { isHiddenShown: true }), 'dirList').entryList.some((one) => one.name === '.hidden-of-the-check'), 'not listed when asked for');
	});
	await step('device dirCount + search', async () => {
		const counted = done(await source.dirCount(D, 'Download', [folderName]), 'dirCount');
		need(counted.countByName[folderName] === 7, `counted ${counted.countByName[folderName]}`);
		const hit = done(await source.search(D, folder, 'RENAMED'), 'search');
		need(hit.hitList.length === 1 && hit.hitList[0].path === `${folder}/NOTE renamed.txt`, JSON.stringify(hit.hitList));
	});
	await step('device entryCopy phone → phone: a copy, a clash, a number, replace, a move (a rename), into itself', async () => {
		const to = { driveId: D, path: `${folder}/sub one` };
		const copied = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/up load+1.bin` }, { driveId: D, path: `${folder}/NOTE renamed.txt` }], to }), 'entryCopy').jobId);
		need(copied.state === 'done' && copied.result.pathList.length === 2 && copied.result.failList.length === 0 && copied.byteDone === copied.byteTotal, JSON.stringify(copied));
		const made = done(await source.entryGet(D, `${folder}/sub one/up load+1.bin`), 'entryGet').entry;
		const from = done(await source.entryGet(D, `${folder}/up load+1.bin`), 'entryGet').entry;
		need(made.size === bytes.length && Math.abs(made.mtimeMs - from.mtimeMs) < 2000, `the copy: ${made.size} bytes, changed ${made.mtimeMs} (the file: ${from.mtimeMs})`);
		const clash = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/NOTE renamed.txt` }], to }), 'entryCopy').jobId);
		need(clash.state === 'failed' && clash.result.failList[0]?.reason === 'targetExists', JSON.stringify(clash));
		const numbered = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/NOTE renamed.txt` }], to, onExist: 'rename' }), 'entryCopy').jobId);
		need(numbered.result?.pathList?.[0] === `${folder}/sub one/NOTE renamed (2).txt`, JSON.stringify(numbered));
		const replaced = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/NOTE renamed.txt` }], to, onExist: 'replace' }), 'entryCopy').jobId);
		need(replaced.state === 'done' && replaced.result.failList.length === 0, JSON.stringify(replaced));
		done(await source.folderCreate(D, `${folder}/moved`), 'folderCreate');
		const moved = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/sub one` }], to: { driveId: D, path: `${folder}/moved` }, isMove: true }), 'move').jobId);
		need(moved.state === 'done' && moved.result.pathList[0] === `${folder}/moved/sub one` && moved.byteTotal === 0, JSON.stringify(moved));
		need((await source.entryGet(D, `${folder}/sub one`)).code === -3, 'what was moved is still where it was');
		need((await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/moved` }], to: { driveId: D, path: folder }, isMove: true }), 'move').jobId)).state === 'failed', 'a folder moved to where it lies');
		need((await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/moved` }], to: { driveId: D, path: `${folder}/moved/sub one` } }), 'copy').jobId)).state === 'failed', 'a folder copied into itself');
	});

	if (access) {
		const S = SHARE_DRIVE_ID;
		const shareFolder = `file-remote-check-device-${tag}`;
		const isShare = await step('share: opened beside the phone, in the same engine', async () => {
			done(await directHost.open(S, access), 'open');
			done(await source.folderCreate(S, shareFolder), 'folderCreate');
		});
		if (isShare) {
			await step('phone → share: a folder with everything below it, in one job', async () => {
				const job = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: D, path: `${folder}/moved` }, { driveId: D, path: `${folder}/photo.jpg` }], to: { driveId: S, path: shareFolder } }), 'entryCopy').jobId);
				need(job.state === 'done' && job.result.failList.length === 0 && job.result.pathList.length === 2 && job.byteDone === job.byteTotal && job.byteTotal > bytes.length, JSON.stringify(job));
				need(done(await source.entryGet(S, `${shareFolder}/moved/sub one/up load+1.bin`), 'entryGet').entry.size === bytes.length, 'the size on the share');
				return `${job.itemDone} things, ${job.byteDone} bytes`;
			});
			await step('share → phone: copied back beside (a clash), then moved with a number (the share no longer holds it)', async () => {
				done(await source.folderCreate(D, `${folder}/from share`), 'folderCreate');
				const copied = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: S, path: `${shareFolder}/moved` }], to: { driveId: D, path: `${folder}/from share` } }), 'entryCopy').jobId);
				need(copied.state === 'done' && copied.result.failList.length === 0, JSON.stringify(copied));
				const back = new Uint8Array(await (await fetch(done(await source.urlGet(D, `${folder}/from share/moved/sub one/up load+1.bin`), 'urlGet').url)).arrayBuffer());
				need(back.length === bytes.length, `${back.length} bytes came back`);
				for (let index = 0; index < back.length; index += 4099) need(back[index] === bytes[index], `byte ${index} differs`);
				const clash = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: S, path: `${shareFolder}/photo.jpg` }], to: { driveId: D, path: folder } }), 'entryCopy').jobId);
				need(clash.state === 'failed' && clash.result.failList[0]?.reason === 'targetExists', JSON.stringify(clash));
				const moved = await jobWait(source, done(await source.entryCopy({ itemList: [{ driveId: S, path: `${shareFolder}/photo.jpg` }], to: { driveId: D, path: folder }, isMove: true, onExist: 'rename' }), 'move').jobId);
				need(moved.state === 'done' && moved.result.pathList[0] === `${folder}/photo (2).jpg`, JSON.stringify(moved));
				need((await source.entryGet(S, `${shareFolder}/photo.jpg`)).code === -3, 'what was moved is still on the share');
			});
			await step('share: the one folder the check made there is removed, the drive closed', async () => {
				const removed = await jobWait(source, done(await source.entryDelete(S, [shareFolder]), 'entryDelete').jobId);
				need(removed.state === 'done' && removed.result.failList.length === 0, JSON.stringify(removed));
				directHost.close(S);
			});
		}
	}

	if (urlBase) {
		const address = `${urlBase.replace(/\/+$/, '')}/file-remote-check-${tag}.bin`;
		await step('urlPut: the bytes of a file of the phone put at an address, said as they go', async () => {
			const job = await jobWait(source, done(await source.urlPut(D, `${folder}/up load+1.bin`, { url: address, method: 'PUT', headerByName: { 'Content-Type': 'application/octet-stream' } }), 'urlPut').jobId);
			need(job.state === 'done' && job.kind === 'bring' && job.result?.size === bytes.length && job.byteDone === bytes.length && job.byteTotal === bytes.length, JSON.stringify(job));
			const refused = await jobWait(source, done(await source.urlPut(D, `${folder}/up load+1.bin`, { url: `${urlBase.replace(/\/__object\/.*$/, '')}/no-such-route-of-the-check`, method: 'PUT', headerByName: {} }), 'urlPut').jobId);
			need(refused.state === 'failed' && /answered \d+/.test(refused.message), `an address that refuses: ${JSON.stringify(refused)}`);
			need((await source.urlPut(D, `${folder}/moved`, { url: address, method: 'PUT' })).code === -1, 'a folder put at an address');
			return refused.message;
		});
		await step('urlTake: the bytes at an address taken into a folder made for them; a clash, a number, an address that is none', async () => {
			const job = await jobWait(source, done(await source.urlTake(D, `${folder}/taken/deep`, { name: 'taken.bin', url: address, size: bytes.length }), 'urlTake').jobId);
			need(job.state === 'done' && job.kind === 'take' && job.result?.path === `${folder}/taken/deep/taken.bin` && job.result.entry.size === bytes.length && job.byteDone === bytes.length, JSON.stringify(job));
			const back = new Uint8Array(await (await fetch(done(await source.urlGet(D, `${folder}/taken/deep/taken.bin`), 'urlGet').url)).arrayBuffer());
			for (let index = 0; index < back.length; index += 4099) need(back[index] === bytes[index], `byte ${index} differs`);
			const clash = await jobWait(source, done(await source.urlTake(D, `${folder}/taken/deep`, { name: 'taken.bin', url: address }), 'urlTake').jobId);
			need(clash.state === 'failed' && /already/.test(clash.message), JSON.stringify(clash));
			const numbered = await jobWait(source, done(await source.urlTake(D, `${folder}/taken/deep`, { name: 'taken.bin', url: address, onExist: 'rename' }), 'urlTake').jobId);
			need(numbered.result?.path === `${folder}/taken/deep/taken (2).bin`, JSON.stringify(numbered));
			const missing = await jobWait(source, done(await source.urlTake(D, `${folder}/taken`, { name: 'none.bin', url: `${address}-not-there` }), 'urlTake').jobId);
			need(missing.state === 'failed' && /answered 404/.test(missing.message), JSON.stringify(missing));
			need((await source.entryGet(D, `${folder}/taken/none.bin`)).code === -3 && !done(await source.dirList(D, `${folder}/taken`, { isHiddenShown: true }), 'dirList').entryList.some((one) => one.name.endsWith('.tmp')), 'a failed take left something');
			need((await source.urlTake(D, folder, { name: 'a/b', url: address })).code === -1, 'a bad name');
		});
		await step('urlTake: given up while it goes', async () => {
			const begun = done(await source.urlTake(D, folder, { name: 'cancelled.bin', url: address }), 'urlTake');
			done(await source.jobCancel(begun.jobId), 'jobCancel');
			const job = await jobWait(source, begun.jobId);
			need(job.state === 'cancelled' || job.state === 'done', job.state);
			if (job.state === 'cancelled') need((await source.entryGet(D, `${folder}/cancelled.bin`)).code === -3, 'a take given up left its file');
			return job.state === 'done' ? 'it was done before it heard (a short file on a fast line)' : 'cancelled, nothing left';
		});
	}

	await step('device entryDelete: the one folder the check made, with everything in it', async () => {
		const removed = await jobWait(source, done(await source.entryDelete(D, [folder]), 'entryDelete').jobId);
		need(removed.state === 'done' && removed.result.failList.length === 0 && removed.itemDone === removed.itemTotal, JSON.stringify(removed));
		need((await source.entryGet(D, folder)).code === -3, 'the folder is still there');
	});
	return ended();
}
