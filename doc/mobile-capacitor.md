<!-- The portal Files of file-remote built into an Android app with Capacitor: the package's React components as they are, how the app starts (the desk at once, the cloud behind it), signing in inside the app (react-doc's own sign-in forms on a session the app keeps), a native engine on the phone (an smb client for direct mode, the storage of the phone itself as a drive, bytes carried between a drive and an address) with a loopback address the page reads bytes at, files saved into the Downloads of the phone, a picture or a film of the phone cropped or trimmed from the viewer, what the app takes from capacitor-common (the package the Capacitor apps of this desk share), the build of the apk, how it is run and checked. Code: /mobile-capacitor. Parent: file-remote.md; direct mode itself: file-remote-direct.md. -->

# The app on Android

The portal **Files** (`@file-access-smb/package/comp-mdx/file/FileDesk.jsx`) is a React component drawn with the DOM and CSS, laid out for a phone first. [Capacitor](https://capacitorjs.com) runs a web app inside the web view of a native app, so the same components become an Android app as they are: the folder `mobile-capacitor/` builds them with vite and wraps them into an apk, as the apps of elastic-language-acquisition and zene-incubator are made. Two things are the app's own: **a person signs in inside it**, and **a native smb client** lets it ask a network disk itself when the phone is at home (direct mode). What it shares with the other Capacitor apps of this desk is not kept here but in **capacitor-common** (`@capacitor-common/doc/README.md`; found beside this repository's folder, `CAPACITOR_COMMON_DIR` else): [what the app takes from it](#what-the-app-takes-from-capacitor-common).

<!--renderComp=DiagramText-->
```text
the package (../package)            mobile-capacitor/
comp-mdx/file/ FileDesk, FileStore ─▶ src/FileDevice.jsx        the app: the desk at once, the sign-in over it
  imported as they are               src/device-host.js         the host of the device
capacitor-common (beside the         src/FileEdit.jsx           Crop… / Trim… in the bar of the viewer
  repository): sign-in, styles,   ─▶ src/direct/direct-host.js  the direct source  ──┐ calls
  host files, the engine of drives,       │ vite build                              ▼
  the editors                             ▼                     android/…/smb/      the plugin SmbDirect
react-doc (beside this repository)   dist/                        SmbDirectPlugin    probe, open, close a share
  aws-utils: the kind cognito     ─▶      │ cap sync android      SmbDrive, SmbHost  a folder of a share (smbj)
  the driver of the subsystem             ▼                     capacitor-common/android (one module)
                                     android/                     DriveEnginePlugin, DriveCore   drives, lists, jobs
                                          │ gradle assembleDebug  PhoneDrive, LoopServer         the phone, bytes at 127.0.0.1
                                          ▼                       MediaEditPlugin                a crop, a trim
                                     build-apk/file-remote-0.1.0-debug.apk
```

## What is the same, what differs

| | the portal Files of the doc page | the app on Android |
| --- | --- | --- |
| the components | `package/comp-mdx/file/` | the same files, imported from `../package` |
| the store | `FileStore` made by the portal, with the host of a page (`hostPageBuild`) | `FileStore` made by `FileDevice.jsx`, with the host of the device (`device-host.js`) |
| who signs in | the auth layer of the doc page (its sign-in dialog, the way in of the product) | the app itself: **Sign in**, in the place of the drives, opens the sign-in form over the desk; the session is kept on the phone until **Sign out**. What lies on the phone needs no account |
| what is there before the service answered | the drives as the browser kept them, marked as read again, once the page knows the account is served | **the whole desk, at once** ([How the app starts](#how-the-app-starts)): This phone, its pictures, films and sound, the file server, the tabs, and the drives as the phone kept them |
| the service | the backend the page names in `.doc-page/service.yaml`, through the service layer of the page | one backend service subsystem named when the app is built, through react-doc's own driver of it |
| a drive | asked through the service (the cloud source) | the same, **or by the phone itself** when the disk is near (the direct source: `file-remote-direct.md`) |
| a file saved | the download of the browser | into **Downloads** of the phone |
| the folders of the device itself | none: a browser shows no folder of its machine | the drive **This phone**, once its person allowed the app the storage: a file is copied or moved between it and any other drive |
| a pdf | the browser's own viewer | drawn page by page with pdf.js (a web view shows no pdf); its legacy build, for a web view some years old |
| going back | Back of the browser | the back button: first what the portal has open (a viewer, a selection, a folder left), then the app goes to the background |
| a drive made, renamed, turned off, removed | Home of the portal Files, and the portal Manage | Home of the portal Files, as in a browser (`@file-access-smb/package/doc/files.md#the-drives-themselves`) |
| Manage (agents, network places, where a drive lies) | the portal Manage | not in the app: done in a browser, at the product. Where no drive can be made yet, Home says so and names the web page |
| a public link opened | the portal Shared | not in the app: a link opens in the browser of whoever holds it |

## The files

<!--renderComp=DiagramText-->
```text
package.json                 vite, React, MobX, Material UI, lucide-react, Geist, pdf.js,
                             Capacitor 8: core, android, app, cli
vite.config.js               @file-remote, @capacitor-common, @react-doc, the kit of react-comp-misc, one copy of
                             react, mobx …
test-register.mjs            the aliases @capacitor-common and @file-remote for the tests in node
index.html                   viewport-fit=cover: under the bars
capacitor.config.json        id io.github.wwf971.fileremote, name File Remote, mixed content, system bars
src/main.jsx                 the styles of capacitor-common (base, shared classes, the app as the screen), .dark;
                             the app, or the check of direct mode
src/FileDevice.jsx           the desk at once (FileDesk on a store opened on what the phone kept), the space of
                             the account behind it; the sign-in screen (capacitor-common's, with the app's words
                             and mark), the editors, the file server over it
src/device-start.js          the start as far as it draws nothing: the api whose first request looks for the
                             space, whose drives the phone keeps   (direct/device-start.test.js)
src/FileEdit.jsx             Crop… / Trim… for a picture or a film of the phone: the button in the bar of the
                             viewer, the editor of capacitor-common, the new file beside the original
src/FileMedia.jsx            the pictures, films and sound of the phone whatever folder they lie in: its row in the
                             drawer, its button in the line of a folder of This phone, the layer of capacitor-common
                             over the app, a thing pressed shown by the viewer of the portal
src/FileServe.jsx            the file server of the phone: its row in the drawer with what it is doing now, the
                             screen of capacitor-common over the app, the plugin LocalServe or its stand-in
src/device-host.js           the host: directHost, deviceHost, keep, fileSave, linkUrlBuild, backListen, account,
                             signIn, pdfLoad, viewerActionOf, placeActionOf, sideEntryList
script-check/media-walk.cjs  the pictures, films and sound of the phone, walked on the emulator
src/device-plugin.js         the plugin SmbDirect, registered once
src/device-pdf.js            pdf.js (its legacy build) with its worker, loaded at the first pdf
src/direct/direct-host.js    the direct host, the storage of the phone as a drive, and their one source:
                             capacitor-common's source of drives over the plugin SmbDirect, and what a share
                             adds (probe, open, close)   (direct-host.test.js)
src/direct/direct-check.js   every function of the direct source run once against a share
src/direct/device-check.js   every function of the drive "This phone" run once, copies between it and a
                             share, bytes sent to and taken from an address
src/direct/DirectCheck.jsx   the screen of a build made for those checks
src/device.css               the app's own colour (--cap-device-accent) and the screen of the check build
script-build/env-gen.mjs     where the backend is, read from the deployment's own files into .env.local
script-build/apk-build.sh    env, vite build, cap sync, gradle; JDK 21 found by capacitor-common's android-env.sh
android/                     the Android project, adapted; settings.gradle takes in the module :capacitor-common;
                             the smb part of the plugin in app/src/main/java/…/smb/
```

- **The components where they are.** `vite.config.js` names the package `@file-remote`, and nothing of it is copied: a change to the portal is in the next build of the app, and in `npm run dev` at once. react-doc is found beside this repository (`REACT_DOC_DIR` else), react-comp-misc where react-doc's frontend resolves it (`REACT_COMP_MISC_DIR` else); its kit's `mui/vite.cjs` gives the aliases of its entries and the list of what is taken once.
- **One copy of each library.** The files of the package, of capacitor-common, of react-doc and of react-comp-misc lie outside `mobile-capacitor/`, where its `node_modules` is not found by walking up: `resolve.dedupe` takes React, MobX, Material UI and the rest from the app's folder.
- **The files of the portal import nothing of react-doc.** What a doc page gives them comes through the host and the api, so the app needs no stand-in of a doc page; capacitor-common's `src/host/react-doc-host.jsx` is where one would go, and a name it does not answer fails the build ("is not exported").

<a id="how-the-app-starts"></a>

## How the app starts

**Nothing waits for the cloud before the desk is drawn.** The app makes its store when it starts, without a request, and opens it on what the phone kept (`FileStore.open`, `@file-access-smb/package/doc/files.md#home`): Home with the drive **This phone**, the rows of the drawer (*Pictures, films, sound*, *File server*), the tabs and the places gone to lately, and **the drives of the account as they were read last**, marked as being read again. The space of the account is looked for behind it.

<!--renderComp=DiagramText-->
```text
 the app opens          at once                          behind it, each answer when it comes
 ─────────────────────  ───────────────────────────────  ───────────────────────────────────────────────
 a session kept         Home: the drives kept (↻ beside   the status of the subsystem → the space looked for
                        their heading), This phone, the   ONCE (made the first time, the sign-up policy taken
                        drawer, the tabs                  once) → the drives, the bookmarks, the jobs, side by
                                                          side → the tiles in their places, ↻ gone
   the first start      "Reading your drives…" in their   the same → the tiles appear
   nothing kept         place, This phone beside it
   not reached          the same desk                     "Your drives were not read (again)" + Try again in
                                                          their place; asked again every minute by itself
   the session ended    the same desk                     the phone forgets the session and what it kept of the
                                                          account; the sign-in screen stands over the desk
 no session             Home: "Sign in to reach your      nothing is asked of the backend but its status (does
                        drives at home" + Sign in, This   it sign anybody in at all)
                        phone, the drawer
```

- **What is of the phone is used from the first moment**: This phone is entered, its pictures are browsed, the file server screen is opened while the cloud has said nothing yet. None of them asks the service.
- **A drive at home is pressed before the service answered**: its folder is asked as ever, and the request waits for what it needs (the space). Nothing else waits for it.
- **The space is looked for by the first request that needs it, once** (`src/device-start.js`: the transport of the api is handed capacitor-common's `spaceEnsure` as its way to the instance; before, the app asked for it twice in a row, then for the drives). The drives, the bookmarks and the jobs are asked side by side once it is there.
- **What the phone keeps of the account** is the list of its drives (id, name, agent, the share and the folder, whether it is changed, turned off, reached: what a tile says) and its bookmarks, under the subject of the session (`file-remote:drive`, `file-remote:bookmark` in the storage of the web view; `@file-access-smb/package/comp-mdx/file/file-keep.js`). **No token, no password, and not where a share is on its network** (`direct`: asked of the service every time, so direct mode waits for its answer). It is dropped on **Sign out**, when a session ended, and when another account signs in.
- **What is only remembered is marked**: the small turning mark beside *Drives* (Home and the drawer) stands until the service said the drives again. A drive removed or turned off elsewhere is listed as the phone remembers it until then, and ends up removed or off with the answer; a tab that was in it goes Home, and a line says why. Meanwhile the service refuses every request of it.
- **Nobody signed in**: the same desk without an account. *Sign in* (in the place of the drives, and at the foot of the drawer) opens the sign-in screen over the desk; **Not now** and the back button put it away. Tabs that were in a drive of an account are Home.
- **A session that ended** (the subsystem takes it no longer and the pool refuses its refresh): the sign-in screen stands over the desk by itself, saying *Your session ended: sign in again*; put away, the desk is the one of nobody signed in.
- **An account that may not use the app** (the subsystem refuses it a space, and the sign-up policy does not let it in): said in the place of the drives, with who is signed in, why, and where an account is given the app; **Try again** there, **Sign out** in the drawer.

How long it takes, measured in a browser at phone size with every answer of a made-up cloud 4 s late (2026-12-30; before: the app as it was):

| from the app opening to | before | now |
| --- | --- | --- |
| Home drawn | 8.9 s (and saying *No drive yet* until the drives came) | 0.4 s |
| the file server screen open | 17.6 s (the drawer was there once the drives were read) | 0.9 s |
| This phone entered | not before Home, 8.9 s | 0.6 s |
| the drives at home shown | 16.8 s | 0.4 s (kept), 12.9 s the first start ever |
| the drives at home said by the service | 16.8 s (four answers in a row) | 12.3 s (three in a row) |

## Sign-in

A person signs in **inside the app**, with the forms of react-doc's package aws-utils as they are (`AuthSignIn.jsx` on `AuthSignInModel.js`): the user name and the password, or a code sent to the address, then whatever the pool asks (the code of an authenticator app, a first password, a forgotten one). The password goes from the form to Amazon Cognito and nowhere else.

```text
@capacitor-common/auth/device-auth.js   (the app hands it its user pool, VITE_FILE_REMOTE_AUTH_…, and the key of its session)
                     DeviceAuthStore: what the kind's models ask of an auth store, for ONE identity provider
  session            { data: tokens, identity, timeExpire }, kept in the storage of the app's web view
                     (file-remote:session) until Sign out, or until Cognito refuses its refresh token
  credentialGet()    the access token, made anew through the refresh token two minutes before it ends
                     (the kind's own credentialGet); one refresh at a time
  signInDone         what the sign-in form says when Cognito answered tokens
  levelRefusalTake   a backend asked more of the session (a second code, another way in): the kind's
                     step-up form over the app (AuthStepUp.jsx); passed -> the request is sent again
  policyTake(name)   the account takes what a named sign-up policy gives, then a token that says it
```

- **The space of the account.** Signed in, the first request of the app asks the subsystem for the instance of the template `file-remote` and makes it the first time (one space per account); every request waits for it ([How the app starts](#how-the-app-starts)). **An account the subsystem refuses a space (`-8`) takes the sign-up policy of the product once** (`POST /me/policy/take`, policy `file-remote`: what registering at the product gives: the role `product-file-remote`), and asks again; still refused, the place of the drives on Home says that the account may not use the app, with **Try again** (**Sign out** is in the drawer).
- **Nobody registers in the app.** The email that confirms a new address leads back to a page, and the app is none; another identity provider (Google) leaves the page for the same reason. The sign-in screen says where an account is made: the product, in a browser (`VITE_FILE_REMOTE_PRODUCT_URL`, by default `https://file-remote.mesospharo.link/`). An account made there signs in here.
- **A backend that signs nobody in.** The app asks the status of the subsystem when it holds no session, behind the desk: `auth.kind: none` (the stack of a development machine) is asked without an account, and *Sign in* is not offered. The phone remembers that (`file-remote:noAccount`), so the next start asks the drives at once; the status is asked again all the same, and a backend that asks for an account now is treated as one.
- **A session the subsystem does not take** (`-7` that is no step-up) is asked once more with a token made anew; refused again, the session is ended and the sign-in screen, over the desk, says so.
- **The subsystem answers the app's origin.** The page of the app is `https://localhost`; the subsystem and the account service answer any origin (`access-control-allow-origin: *`, the headers `authorization`, `content-type`, `x-client-instance-id`), checked against the deployment on 2026-12-28. Cognito answers any origin by itself.

## The plugin: direct mode on the phone

The plugin **SmbDirect** (registered in `MainActivity`) is **the engine of drives of capacitor-common with the kind of drive that is a share added**: `android/app/src/main/java/io/github/wwf971/fileremote/smb/` keeps what is smb (three files), the rest lies in the module `capacitor-common/android` (`io.github.wwf971.capacitorcommon.drive`), which another app takes as it is for the storage of a phone alone. The page asks it through `src/direct/direct-host.js`, which is the **direct host** of `@file-access-smb/package/comp-mdx/file/file-source.js`: the store of the portal asks a drive through it when the share answers on the network of the phone (`file-remote-direct.md`).

| file | what |
| --- | --- |
| `SmbDirectPlugin.java` (the app) | a few lines over `DriveEnginePlugin`: the name SmbDirect, and what a share adds: `probe`, `open` (a drive of the engine made of a folder of a share), `close` |
| `DriveEnginePlugin.java` (capacitor-common) | the methods the page calls, each run on a thread of its own pool (a request of a share waits for the network) and answered `{ code, message, data }` as an api of the service is; the network of the phone watched (`networkChange`); whether the storage of the phone may be read (`accessGet`, `accessAsk`, `accessChange`); `fileSave` |
| `DriveCore.java` (capacitor-common; it was `SmbCore.java`) | START READING HERE. The drives of the engine (shares opened, and the storage of the phone), what a source answers (lists with paging and sorting, counts, small pictures, search, texts), the jobs (copy, move, delete, an upload, bytes taken from and put at an address), without anything of Capacitor |
| `Drive.java` (capacitor-common) | what a drive is, whichever kind: paths that never leave it, what is hidden, a text read and written as the agent does it, a file written whole through a temporary name, a folder made, a rename; and the few things a kind of drive answers itself (stat, list, a file opened to be read at any place or written from its start, folders made, things moved and removed) |
| `SmbDrive.java` (the app) | the kind that is a folder of a share: each of those asked by smb requests, a refusal of the share said with the code and reason of the contract |
| `PhoneDrive.java` (capacitor-common) | the kind that is the storage of the phone itself ([below](#the-storage-of-the-phone-as-a-drive)) |
| `SmbHost.java` (the app) | one session of one account at one host ([smbj](https://github.com/hierynomus/smbj) 0.15: SMB 2 and 3), shared by the drives of that disk; made again when it was lost. Leases of folders are off: a folder is listed from the disk every time |
| `DriveJob.java` (capacitor-common; it was `SmbJob.java`) | a job in the shape of the service's (`file-remote-data.md#a-job`); its id begins with `direct.` |
| `LoopServer.java` (capacitor-common) | the address the page reads bytes at |
| `DriveRefusal.java` (capacitor-common; it was `SmbRefusal.java`) | a refusal with the code and reason of the contract |

- **The same answers as the service.** Every method answers the data and the refusals of `file-remote-data.md` (`-3 entryMissing`, `-8 targetExists`, `-2 fileChanged` with the entry as it is, `-4 driveUnreached`, `-8 accessReadOnly`, `-1 nameBad`, `-10` with `data.limit`), so the store treats the two sources alike. A list is sorted and cut into pages as `dirList` says (the cursor is an offset into a reading kept half a minute); what a disk keeps for itself and names that begin with a dot are left out unless asked for.
- **A text is read and written as the agent does it** (`agent/agent_file.py`): UTF-8 with or without its mark, UTF-16 with its mark, and without a mark gb18030, shift_jis or big5 when it is no UTF-8; the page gets lines ended by `\n`, and the file keeps its own line endings, its mark and its encoding (UTF-8 when a typed character does not fit the old one). A write goes to a temporary name beside the file and is renamed over it; `base` refuses a file changed since it was read.
- **Jobs run on a thread of the phone.** A copy counts what there is to do first, then says how far it is; inside one share a move is a rename; between two shares of one disk the disk itself copies the bytes (`FSCTL_SRV_COPYCHUNK`, 16 MB a step, so it is cancelled in between), and where a disk does not, the bytes go through the phone. `onExist`: `refuse` (said in `failList`, with its `reason`), `rename` (`name (2).ext`), `replace` (a file by a file; a folder into a folder joins them). The jobs live while the app does: a job of an app that was closed is "no longer known" to the store.
- **Small pictures** are decoded on the phone from the bytes of the share (sampled down while decoding, turned as the camera said), kept as jpeg in the cache of the app by the state of the file, and handed out by the loopback address.

<a id="the-storage-of-the-phone-as-a-drive"></a>

### The storage of the phone as a drive

The phone's own folders are **a drive of the same engine**: the drive `device` ("This phone"), there from the start, whose root is the shared storage of the phone (`/storage/emulated/0`: Download, DCIM, Pictures…). It is what `host.deviceHost` hands the store (`@file-access-smb/package/comp-mdx/file/file-host.js`): `{ drive: { driveId: 'device', name: 'This phone' }, source, accessGet, accessAsk, accessListen }`, where **`source` is the very object of `directHost.source`**. So a file is "downloaded" by copying it into a folder of the phone, and "uploaded" by copying it out of one.

<!--renderComp=DiagramText-->
```text
 a copy between                  done by
 the phone and the phone         one entryCopy of the engine: a move is a rename
 the phone and a drive that      one entryCopy of the engine: the bytes go between the share and the
   is direct now                 storage, a folder with everything below it, in one job of the phone
 the phone and a drive asked     the page (file-transfer.js of the package), file by file, with two jobs
   the cloud way                 of the engine: urlTake (an address -> a file of the phone) and
                                 urlPut (a file of the phone -> an address)
```

- **Everything a source answers, it answers for `device`** (`PhoneDrive.java` is the kind of drive; `Drive.java` says once what holds for both kinds): lists with the same paging, sorting and hidden names (a name that begins with a dot), counts, a search, texts with the same rules, small pictures (a photo is decoded where it lies, sampled down, never read whole into memory), bytes at the loopback address with Range, an upload through it, folders, renames, copies, moves, deletes, jobs whose ids begin with `direct.`.
- **The app reads the storage only once its person allowed it.** From Android 11 on that is "All files access" (`MANAGE_EXTERNAL_STORAGE`), which only the phone's own screen gives: `accessAsk()` opens it for this app (`Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`) and answers `{ isGranted, way }` when the app is in front again. On Android 10 it is the storage permission, asked in a dialog (`requestLegacyExternalStorage`). `accessGet()` says how it is now; `accessListen(fn)` tells a change seen when the app comes back to the front (allowed, or taken away, in the settings of the phone). **Until it is allowed every function of the drive answers `-8` with `data.reason: 'accessNeeded'`**, and nothing of the phone is looked at.
- **What the phone itself keeps from every app** (`Android/data`, `Android/obb`) lists as holding nothing; a folder it lets no app change answers `-8 accessReadOnly`.
- **The storage ignores the case of a name.** A rename that changes the case alone goes through another name, and two paths that differ in case alone are one place (a folder is not copied into itself that way).
- **What the app made, changed or removed is told to the phone** (the media scanner), so a photo copied into DCIM shows in the gallery.
- **`urlTake(driveId, path, { name, url, size, onExist })`**: the bytes at an address streamed into the folder `path` as the file `name` (a temporary name, then its own; the folders of `path` made when they are missing; `onExist` as a copy takes it): a job of kind `take`, saying how far it is, cancelled between two reads, result `{ entry, path }`. An address that answers no 2xx fails it with "the address answered {status}: {what it said}".
- **`urlPut(driveId, path, { url, method, headerByName })`**: the bytes of the file `path` sent to an address (a signed PUT of the bucket): its length is said before the first byte and the bytes are streamed, never cut in chunks (the bucket refuses those): a job of kind `bring`, result `{ size }`. Both work for any drive of the engine, a share that is direct too.

### The loopback address

A page cannot read a share, nor a folder of the phone. So the plugin runs **a small http server on `127.0.0.1` alone**, at a port and below a token made anew at every start of the app, and the direct source answers its addresses:

```text
GET  /{token}/file/{driveId}/{path}        the bytes, straight from the share, with Range: a film is played
                                           and sought without being downloaded; ?download=1: as a file to save
GET  /{token}/thumb/{name}.jpg             a small picture
PUT  /{token}/upload/{driveId}/{folder}?name=&onExist=
                                           an upload: written to the share as it arrives, never held whole
                                           -> { code, message, data: { jobId } } once the file lies there
```

- Nothing on the network reaches it (it listens on the loopback address), and another app on the phone would have to guess the token.
- The page is `https://localhost` and the address plain http: `android.allowMixedContent` lets the page read it, and `res/xml/network_security_config.xml` allows plain http to `127.0.0.1`, `localhost` and `10.0.2.2` alone (the last two: a development machine). It answers any origin (`Access-Control-Allow-Origin: *`, a preflight too) and lets the page read `Content-Range`, `Accept-Ranges`, `Content-Length` and `Content-Type`: the page reads bytes with `fetch` to keep them in a cache of its own, and pdf.js reads a pdf in parts. The address of a file names its state (`?v={mtimeMs}-{size}`): a file that did not change has the same address, which the web view may keep for an hour.
- An upload that is refused is answered after its bytes arrived (a browser reads an answer only then): so `direct-host.js` asks first whether the name is taken, and sends nothing when it is.

### A file saved to the phone

`host.fileSave({ url, name })` is the plugin's `fileSave`: an address of the loopback server (a direct drive) is read from the share and written into **Downloads** through MediaStore, answered when it is done; any other address (a signed address of the bucket) is handed to the download manager of the phone, which shows how far it is, and answered as soon as it took it. Neither asks a storage permission from Android 10 on, which is the oldest the app runs on (`minSdkVersion 29`).

<a id="a-picture-or-a-film-of-the-phone-cut"></a>

## A picture or a film of the phone, cropped or trimmed

In the bar of the viewer, a picture shows **Crop…** and a film **Trim…** (`src/FileEdit.jsx`). Pressed, the editor of capacitor-common lies over the app (`ImageCrop`: a frame with handles over the picture; `FilmTrim`: the film in the kit's player, two handles on a strip of its pictures, the start, the end and the length said, and the start the cut will really have): `@capacitor-common/doc/README.md#the-editors`.

- **Only a file that lies on the phone** (the drive **This phone**) is cut: it is cut by the phone itself, where it lies. For a file of a drive at home the button is greyed out, and the mark beside it says why (*copy it to This phone first*); so it is while the drive is only read.
- **Nothing is written over a file.** What is cut is written **beside the original, under a name that says what was done** (`shelf (cropped).jpg`, `walk (trimmed).mp4`; a name taken gets a number), the original stays as it is, and the phone is told of the new file. Done, the folder is read again and the viewer shows the new file.
- **How the viewer gets the button.** The package knows nothing of a device: its viewer draws in its bar whatever `host.viewerActionOf(viewer, store)` answers (`@file-access-smb/package/comp-mdx/file/file-host.js`; absent in a browser). The host of the device answers `ViewerEditButton` when the app has its plugin; the editor itself is drawn by `FileDevice.jsx` over the portal (`FileEditLayer`), and the back button of the phone closes it first (`fileEditBack`). The file is handed to the editor as a ref of the phone (`deviceHost.refOf(path)`: `file://` + the root of the storage + the path in the drive).
- A film is cut **without being made again** (it starts at the picture that stands by itself at or before the start chosen: the editor says by how much); a picture is decoded **only where it is cut**, and keeps what the camera wrote into it.

<a id="pictures-films-sound"></a>

## The pictures, films and sound of the phone

Whoever looks for a photo of last week does not want to go through `DCIM`, `Pictures` and `Download` folder by folder. The drawer has a row **Pictures, films, sound**, and the line of every folder of **This phone** a button for the same: the layer of capacitor-common's part `media` lies over the app (`src/FileMedia.jsx`; `@capacitor-common/doc/README.md#the-media-of-the-phone`). It shows what the phone's own index knows of its storage, **first by kind** (Pictures, Films, Sound), **then by where the things come from** (*All*, *Camera*, *Screenshots*, *Downloads*, every other folder that holds some), the latest first, gathered by day. Opened from a folder that holds pictures, that folder is the source shown first.

- **A thing pressed is shown by the viewer of the portal**, since it is a file of the drive *This phone*: stepped from to the files beside it in its folder (read quietly for that), cropped or trimmed, saved, its folder gone to. The layer stays unseen under the viewer and is seen again, where it was left, when the viewer is closed.
- **The back button** closes the viewer first, then the layer.
- **How the portal gets the row and the button.** The package knows nothing of a device: it draws what `host.sideEntryList(store)` and `host.placeActionOf(place, store)` answer (`@file-access-smb/package/comp-mdx/file/file-host.js`). Both are there only where the portal has the storage of the phone as a drive, so a browser shows neither.
- Nothing is read until the phone allowed the app its storage: the same question the drive *This phone* asks.

```sh
VITE_FILE_REMOTE_BACKEND=memory npm run apk      # any build shows it; this one needs no sign-in
node script-check/media-walk.cjs                 # 12 checks on the emulator (2026-12-30: 12 of 12)
```

<a id="the-file-server"></a>

## The file server of the phone

The drawer has a row **File server**, with what it is doing now in a word (*Serving*, *Waiting*, *Off*). Pressed, the screen of capacitor-common's part `serve` lies over the app (`src/FileServe.jsx`; all of it is said in `@capacitor-common/doc/serve.md`): the phone opens some of its folders to the other machines of the network over FTP, to the accounts made there, with permissions said folder by folder. A desk sends a build to `Download/Local Send`, and the phone says that it came.

- **A text the page made is written into `Download` of the phone** (`host.textSave` of `src/device-host.js`, through the storage of the phone as a drive: the web view downloads nothing a page made): what Export… of the connections writes, one file an item.
- **How the drawer gets the row.** The package knows nothing of a device: its side draws, under the places, the rows `host.sideEntryList(store)` answers (`@file-access-smb/package/comp-mdx/file/file-host.js`). The host of the device answers the one row.
- **The plugin** is `LocalServe` of capacitor-common, registered by `MainActivity`; in a browser its stand-in (`serve-standin.js`), a server that serves nothing but whose state follows the settings: the whole screen is walked in `npm run dev` (`window.serveStandIn.walk`: a file that "comes", what the phone "allows", where and when it "is").
- **Export…** writes `file-server.yaml` into `Download` of the phone (through the drive This phone; a browser downloads it); **Import…** reads a file chosen with the chooser of the web view. **The folder of a share** is gone to through the folders of the drive This phone. Where the phone has not allowed all files, `fileSave` says so (`-8`, `accessNeeded`) and the screen asks for it at once, then exports again.
- **The places of a case are set on a map** (the state *On (Conditional)*: the server runs while a case holds, at a time, inside any of its places). The map is Leaflet (`leaflet`, a dependency of the app, loaded only when that map is opened), with the standard tiles of OpenStreetMap and their credit line; the tiles are kept on the phone by the screen itself, which says how much is kept and clears it by two limits and by a button.
- **The back button** closes what the screen has open, asks before a draft that is not saved is given up, then closes the screen; only then it is the portal's.

<a id="what-the-app-takes-from-capacitor-common"></a>

<a id="a-build-sent-to-the-phone"></a>

### A build sent to the phone

With the file server on (or on by itself at home: the state *On (Conditional)* with a case that names the place), a build of this desk reaches the phone without a cable and without a download:

```sh
launch-dev phone setup                 # once: finds the phone on the network, asks the account made in the screen and its
                                       # password (kept in the keychain of macOS)
launch-dev phone apk file-remote       # npm run apk, then the apk into Download/Local Send of the phone
launch-dev phone send <file>...        # any other file
launch-dev phone find                  # which phones answer now, and where
```

The phone says that the apk came; a press on that notification opens the installer of the system (*Install unknown apps* is asked for the app the first time), and after the update the file server runs again by itself. The first build that has the file server is installed the old way. What finds the phone and sends: `@capacitor-common/doc/serve.md#sending-from-a-desk`.

## What the app takes from capacitor-common

| part of the package | what the app takes | where |
| --- | --- | --- |
| signing in (`src/auth/`) | `DeviceAuthStore`, `deviceServiceStoreCreate`, `spaceEnsure`, `accountAskedGet`, the screens `DeviceSignIn` (over the desk) and `DeviceAsk`, handed the app's name, words, mark, the key of its session (`file-remote:session`) and its policy (`file-remote`). Not `DeviceWait` and `DeviceRefused`: the app shows its desk instead of waiting, and says a refusal in the place of the drives | `FileDevice.jsx`, `device-start.js` |
| the engine of drives (`src/drive/drive-source.js`; `android/…/drive/`) | the source every drive of the phone's engine answers through, the storage of the phone as the drive `device`, the loopback address, `fileSave`; the app adds the share (`SmbDrive`, `SmbHost`, `SmbDirectPlugin`) | `direct/direct-host.js`, `android/…/smb/` |
| the editors (`src/edit/`; the plugin **MediaEdit**) | `ImageCrop`, `FilmTrim`, written beside the original (`TO_BESIDE`) | `FileEdit.jsx`, `MainActivity.java` |
| the pictures, films and sound of the phone (`src/media/`; asked through the engine's plugin) | `PhoneMedia` for looking: `onOpen`, `isHidden`, `dir` | `FileMedia.jsx` |
| the file server (`src/serve/`; the plugin **LocalServe**) | `ServeScreen`, `ServeStore`, `serveBuild`, the stand-in in a browser; handed the app's words, `fileSave`, `filePick`, `folderListRun` | `FileServe.jsx`, `MainActivity.java` |
| styles and host files (`src/style/`, `src/host/`) | the base (layers, preflight, the theme's colours), react-doc's shared classes, the app as the screen (`cap-device`, the safe area), what the kit and the sign-in forms import by a name | `main.jsx`, `vite.config.js` |
| scripts (`script/`) | `android-env.sh` (the JDK 21 and the SDK found), `node-alias.mjs` (the alias in node) | `script-build/apk-build.sh`, `test-register.mjs` |

Not taken: the device layer of the package (the camera, the pickers, the copies: the portal Files has its own ways), and its explorer of the phone's folders (the portal lists the drive This phone itself).

**Taking it in** is three places: `vite.config.js` (the aliases and the list of what is taken once, from the package's `vite.cjs`), `android/settings.gradle` (the module `:capacitor-common`, found beside this repository's folder; `CAPACITOR_COMMON_DIR` names another place for both) with `implementation project(':capacitor-common')` in `android/app/build.gradle`, and `MainActivity.java` (the plugins registered). **The app does not build without that folder.**

## The backend

Read when the app is built, from the files the deployment itself wrote (`script-build/env-gen.mjs` writes `.env.local`, ignored by git: **no tracked file holds an id of a deployment**):

| variable | what | read from |
| --- | --- | --- |
| `VITE_FILE_REMOTE_SUBSYSTEM_URL` | the backend service subsystem | `{aws_oa}/_doc_page_service/config_gen.yaml`: `doc_page_service.api_endpoint` |
| `VITE_FILE_REMOTE_AUTH_REGION`, `_USER_POOL_ID`, `_CLIENT_ID`, `_ACCOUNT_API_URL` | the user pool, its app client, the account service | `{aws_oa}/_0_auth_cognito/config_gen.yaml`: `auth_provider` |
| `VITE_FILE_REMOTE_SHARED_URL` | the page a public link opens: a link made in the app is this address with `?link={key}` | `backend_aws/product.0.yaml`: `state.sharedUrl` (there once the product was made) |
| `VITE_FILE_REMOTE_PRODUCT_URL` | where a person registers, said on the sign-in screen | `https://file-remote.mesospharo.link/` unless given |
| `VITE_FILE_REMOTE_POLICY` | the sign-up policy that gives the role of the product | `file-remote` unless given |
| `VITE_FILE_REMOTE_BACKEND` | `memory`: a made-up backend kept in the app (`file-api-memory.js` with the sample drives); nobody signs in | |
| `VITE_FILE_REMOTE_START` | `check`: the app is the check of direct mode and of the phone's storage alone | |

`{aws_oa}` is `AWS_OA_DIR`, else `../../aws_oa`. A variable given in the environment of the build stands before `.env.local`. **An app built before the product was made holds no address for public links** (a link made in it has no address to copy): it is built again once `state.sharedUrl` is there.

## Building the apk

What it takes: Node, a **JDK 21** (Capacitor 8 compiles for Java 21), the **Android SDK** with the platform 36, and **capacitor-common** beside this repository's folder (`CAPACITOR_COMMON_DIR` else); Android Studio is not needed. On this Mac: Homebrew's `openjdk@21`, and the SDK in `~/Library/Android/sdk`. Then, in `mobile-capacitor/`:

```sh
npm install
npm run apk                                     # the deployed backend, with sign-in
VITE_FILE_REMOTE_BACKEND=memory npm run apk     # the sample drives kept in the app, nobody signs in
```

The apk is `build-apk/file-remote-0.1.0-debug.apk`. The script takes `JAVA_HOME` only when it is a JDK 21 (this Mac's shell sets a JDK 17), else it looks where macOS, Homebrew and Android Studio keep one. Gradle's own build is in `$TMPDIR/file-remote-mobile-capacitor-android` (`FILE_REMOTE_ANDROID_BUILD_DIR`): what a build writes and removes would make a development server watching the repository reload without end; the apk is copied out of it. `npm run sync` makes the web build and copies it into `android/` without gradle.

A debug apk is signed with this Mac's debug key (`~/.android/debug.keystore`): one built on another machine is refused as an update, uninstall the app first.

## Running it

### In a browser at phone size

```sh
cd mobile-capacitor
node script-build/env-gen.mjs       # once: .env.local
npm run dev                         # http://localhost:45284
```

It signs in to the deployed backend as the app does. There is no plugin in a browser: no drive is direct, and a file is saved by the browser's download. `VITE_FILE_REMOTE_BACKEND=memory npm run dev` shows the sample drives without a backend.

What the address says there (a browser alone: the page of the app on a phone has no query):

| | |
| --- | --- |
| `?phone=1` | the made-up storage of capacitor-common as the drive **This phone** (a browser has none), with its pictures, films and sound: what is of the phone is walked |
| `?slow=4000` | with the made-up backend: every answer comes that many ms late, and the space is looked for that long once, as the real one is. How the app starts while the cloud is slow |

### On the emulator, on a phone

```sh
emulator -avd zene-test                                   # -no-window to run it headless
adb install -r build-apk/file-remote-0.1.0-debug.apk
adb shell am start -n io.github.wwf971.fileremote/.MainActivity
```

A phone: USB debugging on, on a cable, `adb install -r …`; or the apk copied to the phone and opened there (installing from a file is allowed for the app that opens it). The emulator reaches the network of the Mac, so a disk at home answers it too.

**The log of the phone holds nothing typed in the app.** Capacitor writes every call between the page and a plugin, with what it carries, and what the page says on its console, into the log of the phone while its logging is on: a password of a disk in direct mode, or of an account of the file server, would be read there by whoever holds a cable. The app is built with that logging off (`capacitor.config.json`: `loggingBehavior: none`); the check build below, which is read by its log lines and types only a throwaway share, is the one build with it on (`script-build/apk-build.sh`).

<a id="checking-direct-mode"></a>

### Checking direct mode

A build with `VITE_FILE_REMOTE_START=check` is not the app but one screen: a share and an account are typed, and **every function of the direct source is run once** in a folder of its own (`file-remote-check-…`, removed at the end): the probe, a wrong password refused cleanly, lists and pages, a folder, a text written and read back (and not written over when it changed), a rename, an upload of 3 MB through the loopback address, its bytes read back whole and in parts (Range), a small picture, counts, a search, a copy with a clash and a name with a number, a move, a file saved into Downloads, a delete. Each step is said on the screen and in the log of the phone:

```sh
VITE_FILE_REMOTE_START=check npm run apk && adb install -r build-apk/file-remote-0.1.0-debug.apk
adb shell am start -n io.github.wwf971.fileremote/.MainActivity      # type the share, press Check
adb logcat -d | grep '\[direct-check\]'
```

`VITE_FILE_REMOTE_CHECK_ACCESS='{"host":…,"port":445,"share":…,"path":…,"user":…,"password":…}'` fills the fields and runs it at once: for a throwaway share only (the value is in the apk). **Install the real app again afterwards** (the check build has the same id). **`npm run apk` writes `build-apk/file-remote-0.1.0-debug.apk` whatever it is built as**: after a check build, build the app again before the apk is handed to anybody.

<a id="checking-the-phones-storage"></a>

### Checking the phone's storage

The same build then checks **the drive "This phone"** (`src/direct/device-check.js`), in ONE folder it makes in Download (`Download/file-remote-check-…`, removed at the end; nothing else of the phone is changed). With no host typed, the share is left out and this part runs alone.

- **Before the storage is allowed**: the drive is the same source as the direct one, `accessGet` says `isGranted: false`, and `dirList`, `entryGet`, `urlGet`, `folderCreate`, `textGet` and `thumbGet` each answer `-8 accessNeeded`. The button **Allow the storage…** is `accessAsk()`: the phone's own screen; back in the app, press Check again. On an emulator: `adb shell appops set io.github.wwf971.fileremote MANAGE_EXTERNAL_STORAGE allow`.
- **Allowed**: the root listed (sorted, a page at a time, turned), a folder the phone lets no app read (`Android/data`), a folder made twice, a text written and read back (a stale `base`, the line endings and mark of Windows kept), a rename (its case alone, a name that is taken), an upload of 3 MB through the loopback address, its bytes fetched by the page whole and in parts (the CORS headers, a preflight, the same address for the same state), a small picture of a photo, hidden names, counts and a search, **phone → phone** (a copy, a clash, a number, replace, a move as a rename, a folder into itself), and a delete.
- **With the share of the check**: it is opened once more beside the phone, and a folder with everything below it is copied **phone → share** in one job, copied back **share → phone** (its bytes compared), and a file moved from the share to the phone under a numbered name.
- **With an address** (`VITE_FILE_REMOTE_CHECK_URL`: one that takes a PUT at `{address}/{name}` and answers a GET of it; the object route of the stack of this machine, through `adb reverse`): **`urlPut`** of the 3 MB file (and an address that refuses: "the address answered 404: …"), **`urlTake`** of the same bytes into folders made for them (compared; a clash, a number, an address that is none leaves nothing behind), and a take given up while it goes.

```sh
launch-dev file-remote-local                                            # its object route takes a PUT and answers a GET
VITE_FILE_REMOTE_START=check \
  VITE_FILE_REMOTE_CHECK_ACCESS='{"host":"<this Mac in the network>","port":1445,"share":"media","path":"","user":"tester","password":"…"}' \
  VITE_FILE_REMOTE_CHECK_URL='http://127.0.0.1:45281/__object/content/stage/check' npm run apk
adb install -r build-apk/file-remote-0.1.0-debug.apk && adb reverse tcp:45281 tcp:45281
adb shell am start -n io.github.wwf971.fileremote/.MainActivity
adb logcat -d | grep '\[direct-check\]'                                 # "ended: 36 of 36 steps passed"
```

The way the app itself becomes direct (the store's own flow: probe, `directAccessGet`, unsealing, open) is walked in the real app on the network of the disk: the chip of the drive says `Direct`. `adb logcat | grep FileRemoteSmb` says when a session is made, when it is let go, and what a request failed with (never the password of an account).

Without a disk at hand, against the stack of this machine and a share in a container:

```sh
docker run -d --name samba-check -p 1445:445 -e NAME=media -e USER=tester -e PASS=… -v samba-check:/storage dockurr/samba
launch-dev file-remote-local                  # the subsystem, the provider and an agent of this machine (45281)
#   in the portal Manage of its page: a place at THIS MAC'S address in the network, port 1445 (the agent and
#   the emulator both reach it; 127.0.0.1 is the phone itself), and a drive on its share media
VITE_FILE_REMOTE_SUBSYSTEM_URL=http://127.0.0.1:45281 npm run apk
adb install -r build-apk/file-remote-0.1.0-debug.apk && adb reverse tcp:45281 tcp:45281
```

## Checked

2026-12-30, the start ([How the app starts](#how-the-app-starts)), in a browser at phone size (Chrome, 412 × 860, light and dark), the app as `npm run dev` serves it:

- **against a cloud made up inside the browser** (every request to the subsystem and to the user pool answered there, 4 s late; a session of a made-up account put into the storage; `?phone=1`): the times of the table above; the first start ever (*Reading your drives…*, This phone beside it); the next start (the drives kept, the mark, **nothing moved when the answer came**: the boxes of the heading, the tiles, the cards and the tabs compared before and after); This phone entered, its pictures browsed and the file server screen opened before any answer; a drive at home pressed before the space answered (its folder came with the space); the cloud not reached (the sentence with Try again, the drives kept still listed, the file server and This phone used, a drive pressed failing in its own place, Try again reading); a drive removed, one turned off and one made elsewhere between two starts (listed as remembered, then as answered, *media is no longer there: its tab went Home*); a session that ended (the sign-in screen over the desk, what was kept dropped, Not now, This phone entered); nobody signed in (the desk, Sign in from Home and from the drawer, Not now); an account refused (the sentence, Try again once the role was given);
- **with the made-up backend** (`VITE_FILE_REMOTE_BACKEND=memory`, `?slow=4000&phone=1`): the first start and the next;
- `npm test`: 14 tests (the 10 of the direct host, and the order of the start: nothing asked to draw the desk, one lookup of the space, nobody signed in asks nothing, another account, a refused one).

Not checked: the phone itself and the emulator (no apk was built for this), and a session of the deployment restored for real (the walks hand the app a made-up one).

2026-12-29, after the move onto capacitor-common, on the emulator (`zene-test`, Android 16, its web view Chromium 133):

- **the check build, 36 of 36 steps**, against a throwaway Samba in a container of this Mac and a throwaway address that takes a PUT and answers a GET: the 16 of direct mode, the storage refused until it is allowed (18 of 18 before), then the 20 of the storage, phone ↔ share, `urlPut` and `urlTake`;
- **the app with its made-up backend** (`VITE_FILE_REMOTE_BACKEND=memory`), 25 checks of a walk kept in no repository: the drives listed and the phone among them, a folder, a text read; a film of a drive at home with **Trim… greyed out** and its mark saying why; **a picture of the phone** (one the camera had turned, 1200 × 900 as it is kept) **cropped from the viewer**: shown upright in the editor (900 × 1,200), the frame dragged (582 × 956), `shelf (cropped).jpg` written beside it (956 × 582 as it is kept, its turn with it), shown in the viewer and listed in the folder, the original the same byte for byte; **a film of the phone trimmed from the viewer**: `0:02.0 to 0:07.2 · 0:05.2 long, of 0:09.0` said before (0.7 s earlier than the start chosen), `walk (trimmed).mp4` beside it, 5.2 s long, playing, the original the same byte for byte; the back button closing the editor and leaving the viewer;
- `npm test`: 10 tests; the apk built for the deployment shows the sign-in screen (nobody signed in).

Not checked after the move: the app at the deployment signed in (the sign-in files are the same, moved), and the NAS.

2026-12-28, before the move, on the emulator (`zene-test`, Android 16, its web view Chromium 133):

- **the check of direct mode** against a throwaway Samba 4.25 in a container of this Mac (SMB 3.1.1, signed): 16 of 16 steps;
- **the apk as it is handed over, at the deployment**, signed in with a throwaway account whose space had an agent on this Mac and a drive on that share: the three drives listed through AWS, and **the smb drive turned `Direct` by itself** (the probe, `directAccessGet` through AWS, the access unsealed, the share opened). Asked directly: a folder with its counts, a pdf of two pages drawn, a text typed into and saved (`base` sent; the share held the new text). The chip pressed: `Cloud`, the same folder listed through AWS (with the text just written), another text typed into and saved through AWS (its mark kept on the share). The chip pressed again: `Direct`. **The share stopped**: the next list failed, the drive was `Cloud` at once, and the list came through AWS;
- the same walk against the stack of this machine (`launch-dev file-remote-local`), with small pictures in the grid, a picture, a film played, a file saved into Downloads from the share, and through the cloud way a file saved by the download manager of the phone; Back closing the viewer;
- **signing in at the deployment** with an account of no role: the temporary password replaced in the app (`Choose a password`), then *This account may not use File Remote* (its address not let in by the sign-up policy), then, the role given by an admin, **Try again** made its space with a token made anew and showed Home; the app closed and opened again was still signed in; **Sign out** in the drawer showed the sign-in screen. The account and its space were removed;
- against the NAS at home (`192.168.1.10`): the probe answers and an account that is none is refused cleanly (`STATUS_LOGON_FAILURE` -> `-4 driveUnreached`, `detail: accountRefused`). Nothing was read there: its account is the agent's alone, given it by its owner in the portal Manage; until then its drives answer `-4 driveUnreached` through the cloud and name no `direct`;
- `npm test`: the direct host over a made-up plugin.
- **the storage of the phone as a drive** (the same day, after the engine was made to work on either kind of drive): the check build against a throwaway Samba in a container and the object route of the stack of this machine: **36 of 36 steps**: the 16 of direct mode as before, then, the storage not yet allowed, every function refused (`-8 accessNeeded`); **the phone's own screen "All files access"** opened by `accessAsk`, the switch turned on, and the app, back in front, answered `isGranted: true`; then the 20 steps of the storage ([above](#checking-the-phones-storage)): phone → phone, phone → share and share → phone in one job each, `urlPut` and `urlTake` with their refusals, everything it made removed. `npm test`: 10 tests (the storage as a drive of the same source, the access, `urlTake` and `urlPut`).

What the checks found, and what was done:

- **A folder listed from the library's memory.** smbj 0.15 asks a lease of every folder it lists and answers the next list from its own memory until the disk says the folder changed. A disk says nothing of what its own programs change (and the test share, of what was put into it behind its back): files that were there were not listed. The app turns the leases off (`SmbHost.java`: `withDirectoryLeasingEnabled(false)`): a folder is listed from the disk every time.
- **A session let go slowly.** Closing a session says goodbye to the disk, and a disk that no longer answers is waited for as long as any request: the drive took 12 s longer to go back to the cloud. The connection is now closed at once.
- **pdf.js on an older web view.** Its plain build asks more of a browser than a web view of 2025 has (`toHex is not a function`): the app loads its legacy build.
- **A share on a folder of macOS bound into a container** refuses renames and deletes (`STATUS_NOT_SUPPORTED`); on the container's own disk it does not. That is the container's, not the client's.

Not checked: a phone itself (the emulator stands in for it), the app against the NAS with its real account, copies and deletes done directly from the portal's own buttons (the check of direct mode does them through the same source), a second code asked by a backend (no app of the deployment asks one yet; the forms are react-doc's own), the storage of a phone on **Android 10** (the dialog of the storage permission: the emulator is Android 16), `urlTake` and `urlPut` against a signed address of the bucket itself (the check uses the stack of this machine, plain http), and an SD card (the drive is the built-in storage alone).

## What git keeps

| | |
| --- | --- |
| kept | `package.json`, `package-lock.json`, `index.html`, `vite.config.js`, `test-register.mjs`, `capacitor.config.json`, `src/`, `script-build/`, `android/` (its sources, resources, gradle files and wrapper) |
| ignored by `mobile-capacitor/.gitignore` | `node_modules/`, `dist/`, `build-apk/` and any `.apk` or `.aab`, `.env.local` |
| ignored by `android/.gitignore` | `build/`, `.gradle/`, `local.properties`, `app/src/main/assets/public` (the copy of `dist/`), the copied `capacitor.config.json` and `capacitor.plugins.json`, `capacitor-cordova-android-plugins/` |

**The icon** comes from the icon factory (`@icon-factory/README.md`, the icon `file-remote`: a folder holding a cloud, on the blue of the portal Files; in a name of a resource of Android its hyphen is `_`: `ic_file_remote_foreground`): the launcher icons of `android/app/src/main/res/` and the icon of the browser tab in `package/.doc-page/icon/`, each with its `icon-from.yaml`. A change is a new version there, given out again.

## Not done

- **Direct mode without the service.** The account of a share is asked of the agent through the service at every start of the app (sealed for a key of the app: `file-remote-direct.md`), and is kept in memory alone. A phone at home with no way out to the internet reaches no drive.
- **Cutting a file that lies on a drive at home** (it is copied to This phone first, by hand), **cutting a film at the very picture chosen** (capacitor-common's `exact` mode is not built), any other edit of a picture or a film.
- **Opening a file with another app** (`ACTION_VIEW`), **sharing a file into the app**, and uploads that go on while the app is in the background.
- **Other storage of the phone**: an SD card, a USB disk (the drive "This phone" is the built-in shared storage).
- **Jobs that outlive the app.** A copy the phone does itself stops when the app is closed.
- **Registering in the app**, and signing in through another identity provider.
- **The portals Manage and Shared**: a browser, at the product. (Drives are made, turned off and removed in the app; agents and network places are not.)
- **A release apk**: a keystore of the app's own (never in git), a `signingConfig` in `android/app/build.gradle`, `assembleRelease`; `bundleRelease` for Google Play. **iOS**: `npx cap add ios` with Xcode from the same web build, and the plugin written again in Swift.
