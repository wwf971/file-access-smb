// The pictures, films and sound of the phone looked through in the app, on the emulator (../../doc/mobile-capacitor.md):
// the entry of the drawer, the layer by kind and by where the things come from, a picture pressed shown by
// the viewer of the portal, the back button closing the viewer first and the layer then.
//
//   VITE_FILE_REMOTE_BACKEND=memory npm run apk      (any build shows it: the phone's own storage is asked)
//   emulator -avd <name> -no-window …                (or a phone on a cable)
//   node script-check/media-walk.cjs
//
// It puts two small pictures on the phone (DCIM/Camera, Pictures/Screenshots), allows the app the storage
// as its person would on the phone's own screen, and removes the two pictures at its end.
const path = require('node:path');
const commonDir = process.env.CAPACITOR_COMMON_DIR || path.resolve(__dirname, '../../../capacitor-common');
const { sampleMake, checkMake, sleep, SHOT_DIR } = require(path.join(commonDir, 'script/walk-lib.cjs'));
const { emulatorBuild } = require(path.join(commonDir, 'script/emulator-lib.cjs'));

const PACKAGE = 'io.github.wwf971.fileremote';
const { adb, shot, withPage, mediaTell } = emulatorBuild({ pkg: PACKAGE });
const APK = path.resolve(__dirname, '../build-apk/file-remote-0.1.0-debug.apk');
const CAMERA = 'DCIM/Camera/file-remote-walk-photo.png';
const SCREEN = 'Pictures/Screenshots/file-remote-walk-screenshot.png';
const ENTRY = 'Pictures, films, sound';

(async () => {
	const check = checkMake();
	const sample = sampleMake();
	adb('install', '-r', APK);
	adb('shell', 'mkdir -p /sdcard/DCIM/Camera /sdcard/Pictures/Screenshots');
	adb('push', path.join(sample, 'board-1.png'), `/sdcard/${CAMERA}`);
	adb('push', path.join(sample, 'board-2.png'), `/sdcard/${SCREEN}`);
	await mediaTell([`/sdcard/${CAMERA}`, `/sdcard/${SCREEN}`]);
	adb('shell', 'am', 'force-stop', PACKAGE);
	adb('shell', 'appops', 'set', PACKAGE, 'MANAGE_EXTERNAL_STORAGE', 'allow');
	adb('shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`);
	await sleep(4000);

	console.log('the entry of the drawer, and the layer');
	await withPage(async (page) => {
		await page.waitForSelector('[aria-label="Home, drives and bookmarks"]', { timeout: 20000 }).catch(() => { throw new Error('the app does not show its drives: a build for a backend that signs somebody in shows its sign-in screen first (build with VITE_FILE_REMOTE_BACKEND=memory, or sign in)'); });
		await page.click('[aria-label="Home, drives and bookmarks"]');
		await page.waitForSelector('.MuiDrawer-root .fr-side-row-name');
		const rowList = await page.$$eval('.MuiDrawer-root .fr-side-row-name', (list) => list.map((one) => one.innerText));
		shot('m01-drawer');
		check.that(rowList.includes(ENTRY) && rowList.includes('This phone'), 'the drawer has the entry, beside the drive of the phone', rowList);
		await page.click(`.MuiDrawer-root .fr-side-row-name:text-is("${ENTRY}")`);
		await page.waitForSelector('[data-media] [data-media-item]', { timeout: 20000 });
		await sleep(1500);
		shot('m02-media');
		check.same(await page.$$eval('[data-media-kind]', (list) => list.map((one) => one.dataset.mediaKind)), ['image', 'video', 'audio'], 'first the kinds: pictures, films, sound');
		const sourceList = await page.$$eval('[data-media-source]', (list) => list.map((one) => one.dataset.mediaSource));
		check.that(sourceList[0] === '*' && sourceList[1] === 'DCIM/Camera' && sourceList[2] === 'Pictures/Screenshots', 'then where they come from: all, the camera first, then screenshots', sourceList);
		check.that(!(await page.isVisible('[data-media-chosen]')), 'nothing is ticked here: a press opens');
		await page.click('[data-media-source="DCIM/Camera"]');
		await page.waitForSelector(`[data-media-item="${CAMERA}"] img`);
		await page.click(`[data-media-item="${CAMERA}"]`);
		await page.waitForSelector('.fr-viewer img', { timeout: 20000 });
		await page.waitForFunction(() => { const img = document.querySelector('.fr-viewer img'); return img && img.complete && img.naturalWidth > 0; }, null, { timeout: 20000 });
		shot('m03-viewer');
		check.that((await page.getAttribute('[data-media]', 'aria-hidden')) === 'true', 'the picture pressed is shown by the viewer of the portal, the layer unseen under it');
		check.that(await page.isVisible('button[aria-label="Crop…"]'), 'as a file of This phone: the viewer offers what it offers of one (Crop…)');
	});

	console.log('the back button: the viewer first, the layer then');
	adb('shell', 'input', 'keyevent', '4');
	await sleep(1200);
	await withPage(async (page) => {
		check.that(!(await page.isVisible('.fr-viewer')) && (await page.getAttribute('[data-media]', 'aria-hidden')) === null, 'back closes the viewer, and the layer is seen again');
		check.that((await page.getAttribute('[data-media-source="DCIM/Camera"]', 'aria-pressed')) === 'true', 'where it was left: the camera is still the source shown');
		await page.click('[data-media-source="Pictures/Screenshots"]');
		await page.waitForSelector(`[data-media-item="${SCREEN}"]`);
		shot('m04-screenshots');
		check.that(!(await page.isVisible(`[data-media-item="${CAMERA}"]`)), 'a source shows its own things alone');
	});
	adb('shell', 'input', 'keyevent', '4');
	await sleep(1000);
	await withPage(async (page) => {
		check.that(!(await page.isVisible('[data-media]')) && (await page.isVisible('[aria-label="Home, drives and bookmarks"]')), 'back again closes the layer: the portal stands as it stood');
		shot('m05-end');
	});

	console.log('from a folder of This phone: the button in its line opens the layer at that folder');
	await withPage(async (page) => {
		await page.click('[aria-label="Home, drives and bookmarks"]');
		await page.waitForSelector('.MuiDrawer-root .fr-side-row-name');
		await page.click('.MuiDrawer-root .fr-side-row-name:text-is("This phone")');
		await page.waitForSelector('[aria-label="Pictures, films and sound of this phone"]', { timeout: 15000 });
		await page.click('.fr-list >> text=Pictures').catch(() => page.click('text=Pictures'));
		await page.click('text=Screenshots');
		await page.waitForSelector('.fr-path-step[data-last]:text-is("Screenshots")', { timeout: 15000 });
		shot('m06-folder');
		await page.click('[aria-label="Pictures, films and sound of this phone"]');
		await page.waitForSelector(`[data-media] [data-media-item="${SCREEN}"]`, { timeout: 20000 });
		check.that((await page.getAttribute('[data-media-source="Pictures/Screenshots"]', 'aria-pressed')) === 'true', 'opened from the folder of screenshots, the layer shows that source');
		shot('m07-from-folder');
		await page.click('[data-media] [aria-label="Close"]');
		check.that(!(await page.isVisible('[data-media]')), 'its own button closes it');
	});
	adb('shell', `rm -f /sdcard/${CAMERA} /sdcard/${SCREEN}`);
	await mediaTell([`/sdcard/${CAMERA}`]).catch(() => {});
	console.log(`${check.count} checks held; the screenshots: ${SHOT_DIR}`);
})().catch((error) => { console.error(String(error?.message ?? error)); process.exit(1); }).then(() => process.exit(0));
