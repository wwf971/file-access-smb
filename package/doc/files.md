<!-- The portals Files and Shared of the package file-remote, and the same thing drawn by the app on a phone: what a person sees and does (Home, the file access points themselves made, turned off and removed, the connections of the account as a tree of files a person keeps, a folder, tabs, choosing, edit mode, copy and paste, uploads, jobs, a file shown, bookmarks, public links, direct mode), the store behind it, its seams (the api, a source, a host), its files, its tests and the bench its looks are checked on. The service behind it: @file-access-smb/doc/file-remote.md (its concepts), @file-access-smb/doc/file-remote-data.md (its apis). -->

# Files: the Page and the App

The files of a network disk at home, or of a folder of a machine there, as a file manager: in a browser, and in the app on a phone. **One tree of components draws both**: it is laid out by the width of its own frame, and what differs between a doc page and a phone is handed in.

**The words.** A **connection** is how an agent at home reaches a storage: an address and an account (SMB, FTP, WebDAV, NFS). A **file access point** (short: *access point*) is a folder reached through a connection, or a folder of the machine of an agent, opened as a tile on Home. One connection carries any number of access points. **In the code and in the contract an access point is a `drive`** (`driveId`, `driveList`, `DriveAdd`: no identifier is renamed); what a person reads says *file access point* and *connection*, never *drive*, *place* or *location* (`@file-access-smb/doc/file-remote-data.md#a-connection`).

<!--renderComp=DiagramText-->
```text
 the portal Files      the account signed in, its drives          FilesPortal.jsx ─┐
 the portal Shared     one folder, by a public link, read only    SharedPortal.jsx ├─► FileDesk (store)
 the app on a phone    the account signed in, direct mode         mobile-capacitor ─┘        │
                                                                                             ▼
                       FileStore: the drives, the tabs, the folders read, what is chosen,
                       the clipboard, the jobs, the file shown, the bookmarks, the links
                          │ api      every api of the service        file-api.js
                          │ source   how the files of a drive are    file-source.js: cloud (the agent at home
                          │          asked, per drive                does it), direct (the phone asks the disk)
                          │ host     what the place it runs in       file-host.js: a page, or a device
                          ▼          gives
                       the backend service subsystem ──► the provider ──► the agent at home
```

- **Nothing of an access point is kept by the service.** A list, a change: each is asked when it is needed. What the page keeps is on the device alone: the tabs open, how each folder is listed, where the person was lately, **the access points and the bookmarks of the account as they were read last** ([Home before the service answered](#home-before-the-service-answered)), and **the files shown lately** ([what is kept of a file](#what-is-kept-of-a-file)), so one shown again is not asked again.
- **A press on a thing is the action**: a folder is entered, a file is shown. Choosing is a long press on a phone, a box or Ctrl / Shift with the press on a wide frame.
- **Nothing of a disk is changed unless Edit is on**, and an access point that is read only never is. **Edit is on from the start**; what cannot be done is still shown, greyed out, with a mark that says why ([Edit mode](#edit-mode)).
- **Material UI**, from react-comp-misc's kit: the tabs (`TabStrip`), the tree of bookmarks (`TreeView`), View | Edit and list | tiles (`PageModeSwitch`), the forms (`FormDialog`), names that clash (`FileClashList`), two texts compared (`TextDiff`), the menus at the pointer (`pointMenuProps`). What the kit lacked and is general went into the kit (`text-diff-lines.js`; `FileClashList` in a narrow place; `WhyMark`, the mark that says why something cannot be done; `ZoomStage`, a picture or a film looked at closely; `FilmPlayer`, a film played and walked a frame at a time).

## The frame

<!--renderComp=DiagramText-->
```text
 narrow (a phone, a narrow pane)               wide
┌ ☰ Files        View|Edit  jobs  ⋯ ┐        ┌ Files                 View|Edit  jobs  ⋯  Manage  account ┐
├ tabs: Home | photo | project     + ┤        ├ tabs ─────────────────────────────────────────────── + ┤
│ Home: the drives, the bookmarks,   │        │ Home      │ ← → ↑ ⌂ › Data › project            ★ ⟳    │
│  where you were lately             │        │ Drives    │ find…                       ⇅  ▦|≣  + New   │
│ or a folder: ↑ ⌂ › Data › photo ★ ⟳│        │ Bookmarks │ Name                  Size        Changed   │
│  find…              ⇅  ▦|≣  +      │        │  (a tree) │ rows, or tiles                              │
│  rows, or tiles                    │        │           │                                             │
│ ─ 2 chosen: Copy Move Delete …  ─  │        │           │ ─ 2 chosen: Download  Copy  Move  Delete ─  │
│ ─ 3 items copied     Paste here ─  │        │           │ ─ 3 items copied              Paste here ─  │
└────────────────────────────────────┘        └───────────┴─────────────────────────────────────────────┘
  ☰ opens Home, the drives and the              the same three stand in a panel
  bookmarks as a drawer
```

The frame is wide from 760 px of its own width (`useWide`, `data-wide` on `.fr-frame`: the styles follow the frame, never the window, so a narrow pane of a wide window is laid out as a phone).

## Home

Where a person starts, and what a new tab shows.

- **The file access points**, a tile each: its name, the connection it lies on (the agent, for a folder of its machine) and where it lies in it, and its state in a word: `Agent away` (the machine at home does not answer), `Not reached` (the agent answers, the folder does not: its connection says why), `Read only`, `Off` (turned off, [below](#the-file-access-points-themselves)), and which way it is asked (`Direct` / `Cloud`, [Direct mode](#direct-mode)). **Add a file access point…** stands beside their heading, and a ⋯ on each tile.
- **Connections**, a row of the side (the drawer of a phone, the panel of a wide frame): the connections of the account, each with its access points ([Connections](#connections)).
- **This phone**, in the app: the storage of the device as one more access point ([The storage of the device](#the-storage-of-the-device)).
- **The bookmarks**, as a tree ([Bookmarks](#bookmarks)). On a wide frame they stand in the side panel, once.
- **Where you were lately** and **Opened lately**: the last folders gone to and files shown, kept on this device, forgotten by a button.
- **Shared links**: every public link of the account ([Public links](#public-links)).

<a id="home-before-the-service-answered"></a>

### Home before the service answered

Home is drawn **before the space is read** (`store.open({ owner })`: the app does it when it starts, the portal Files once it knows the account is served). What needs no answer is used at once; the access points of the account stand as the device kept them, and are read again behind it.

<!--renderComp=DiagramText-->
```text
 store.spaceState   the place of the drives                                   the rest of Home
 kept               the tiles as this device kept them, ↻ beside "Drives"     as it is: This phone, the bookmarks kept,
                    (Home and the side) until the service said them again     where you were lately
 reading            "Reading your drives…" in one line (the first start:      This phone beside it; "Reading your
                    nothing is kept)                                          bookmarks…"
 failed             "Your drives were not read (again)", why, Try again;      used as it is
                    those kept stay listed under it
 signedOut          "Sign in to reach your drives at home", Sign in           what is of the device; no links
                    (a host that signs a person in itself: host.signIn)
 ready              the tiles as the service said them
```

- **The answer changes the tiles in their places**: one that is still there stays where it is, a new one is added, one that went is removed (a tab that was in it goes Home, and a line says why). Nothing else moves.
- **What is kept is the list alone** (`file-keep.js`): of an access point its id, name, agent, the share and the folder, whether it is changed, turned off, reached (what a tile says); of an agent its id, name and whether it answered; the bookmarks. **Never `direct`** (where a share is on its network, and the account it is asked by: direct mode waits for the answer), no token, no password. Kept for one owner (who is signed in), **dropped when the person signs out and when another owner opens the store**.
- **Nothing remembered is shown as current**: the mark stands while the list is the device's, and an access point removed or turned off elsewhere ends up so with the answer. Until then a press on it asks the service, which refuses.
- **An access point is pressed before the space answered**: its folder is asked as ever; each request waits for what it needs. *Add an access point…* is greyed out, saying that the access points are still being read, until an agent is known.
- **Not read** (the service not reached, the account refused): said in the place of the access points alone, asked again by **Try again** and by itself every minute; the sentence stays while it is asked again. **The bookmarks** are asked beside the space, and a bookmark changed before they were read is not read over.
- A portal that does not open its store (`access` handed to the desk) says *Reading your access points…* in the place of the whole desk, as before: the portal Shared, and the portal Files for whoever is not served.

### The file access points themselves

An access point is made, renamed, turned off and removed **here**, in a browser and in the app alike (the portal Manage does the same, and more: agents). These are changes of the space of the account at the service, **not of a disk**: every device and the web page see them, and Edit has no say in them.

<!--renderComp=DiagramText-->
```text
 File access points  5              + Add a file access point…    the questionnaire, one question a step:
┌ Data             ⋯ ┐ ┌ media            ⋯ ┐                    what it lies on → (a new connection: its address
│ nas · Data         │ │ nas · media        │                    and its account, tried at once) → the folder →
│ (Off)              │ │ (Direct)           │                    its name, with what will be made
└ ╌ dimmed, dashed ╌ ┘ └────────────────────┘                  ⋯ of an access point (the right button too)
   a press says why it is not opened,                            Rename…              another name, on every device
   and offers Turn on and open                                   Turn off | Turn on   kept and listed, read by nothing
                                                                 Make read only | Make editable
                                                                 ─────
                                                                 Remove…              with its public links; the disk untouched
```

- **Add a file access point…** opens the questionnaire (`DriveAddDialog` over a `DriveAdd`: one dialog, one logic, both portals):

<!--renderComp=DiagramText-->
```text
 1 Lies on    the connections there are, by agent, each with its kind, its address and its state; under each agent
              "A folder of {agent}'s machine" (it needs no connection); and, first, New connection…: chosen, its kind
              is asked right under it (SMB, FTP, WebDAV, NFS: a kind the machine of the agent lacks what it needs for
              is greyed with the reason of its capability), and its agent where there are several
 2 Address    (a new connection alone) its fields in everyday words: the address of the machine, the account, the
              password; the port, a domain, its name and direct mode behind More…. CONNECT NOW makes the connection and
              has its agent connect at once: "Reached. It shares 3 folders: Data, media, Multimedia.", or what is wrong
              in a sentence (the account or the password was refused, nothing answers at that address, …). Next waits
              for it. Typed again, the same connection is changed, never a second one made
 3 Folder     of an SMB disk: the shared folders it lists (one not listed is typed), then the folders walked; of any
              other connection the folders from its root, which may itself be the access point; of a machine its
              folders from / (the whole machine is none). The line under it says where the access point will lie
 4 Name       its name (the folder, else the share, else the connection, until one is typed), read only or editable,
              and what will be made
```

  The user's own case, **an SMB disk added by typing its address, its account and its password, then choosing a share**: *New connection… → A network disk (SMB)*, Next, three fields and *Connect now*, Next, a press on the share, Next, *Add the access point*. The access point made is listed at once, Home is not left; a refusal is said in the dialog, which stays.
- **The password is typed once** and never shown again: it is held by its field alone (the state of a component), handed to the call in its **secret** (`connectionCreate`, `connectionSet`: never a parameter), and kept at the agent alone. No store, no log and no file of the page holds it.
- **A new connection begun and given up**: one its agent never reached is taken back (`connectionRemove`: nothing half made is left); one that was reached is kept, and a line says so (*The connection … is kept: it has no file access point yet*).
- **Asked from the page of a connection** (*Add a file access point…* there) the questionnaire opens at the folder (`StepDialog startId`), Back leads to what it lies on. **Change…** of the portal Manage is the same questionnaire without the name, opened at the folder the access point lies in.
- **Where no access point can be made, the button is greyed out and says why and what to do** (its mark; pressed, the same): the account has no agent yet, or no agent answers now. An agent is added and installed in the portal Manage; where the place the portal runs in hands a way to it (`host.manageOpen`, a doc page) Home offers *Open Manage*, and where it does not (the app shows the files alone) the sentence names the web page. A connection, too, is made here ([Connections](#connections)).
- **Turn off** keeps the access point, its name, its bookmarks and its public links, and stops everything else: nothing reads it, on any device (the service refuses, `driveDisabled`), its links open nothing (whoever holds one is told the folder is not shared now), direct mode does not probe it. Its tile is dimmed with the chip `Off`; **it is not entered**: a press on it, on its row of the side, on a bookmark of it or on an address of it says why, and offers **Turn on and open**. Its tabs go Home, its folders read are forgotten, a file of it shown is closed. A job that ran when it was turned off ends as it would (cancel it in Jobs).
- **Make read only | Make editable**: whether its files are changed at all (`setting.isEditable`), the switch the portal Manage has on the page of the access point.
- **Remove…** asks first, in the words of the case: its public links go with it (counted), bookmarks of its folders stay and lead nowhere, **nothing on the disk is touched**.
- **A change is pending until the service answered**: a spinner stands in the place of the ⋯ of the access point, and the list changes only by the answer.
- **What another device did shows when the space is read again** (every minute while the page is seen, *Read everything again*, a pull on Home): an access point turned off or removed elsewhere leaves nothing broken here; a tab that was in it goes Home, and a line says why (*Data was turned off: its tab went Home*). Until then a read of it through the service is refused, and says so. **A phone that asks the share itself** (direct mode) holds its access already: it goes on reading until it reads the space again, a minute at most.

## Connections

The connections of the account, **as a tree of files a person keeps**: in the app from the row *Connections* of the drawer (the app has no portal Manage), in a browser from the same row of the side, and in the portal Manage as a place of its own. One view (`ConnectionView` over a `ConnectionStore`), drawn over the desk; its arrow, and the back button of a phone, lead back.

<!--renderComp=DiagramText-->
```text
 wide                                                                narrow (a phone)
┌ ← Connections 4      + New connection…  New folder  Export…  Import… ┐   ┌ ← Connections 4                   ┐
├ the tree ──────────────┬ the one shown ──────────────────────────────┤   │ + New connection… New folder      │
│ ▾ office               │ ⌬ nas  (Ready)                              │   │   Export… Import…                 │
│     old                │ SMB · //192.168.1.10 · me · reached by raspi │   │ ▾ office                          │
│     Documents  (Pass…) │ [Check now] [Export…] [Remove…]             │   │    Documents  raspi 5 (Password…) │
│     Scanner    (Ready) │ Checked 21:15 +09: Reached. It shares 3 …   │   │    Scanner    raspi 5 (Ready)   ⋯ │
│   Backup       (Ready) │ ┌ How it is reached ────────────────────┐   │   │ Backup        raspi 5 (Ready)   ⋯ │
│   nas          (Ready) │ │ Name, address, port, account, domain  │   │   │ nas           raspi 5 (Ready)   ⋯ │
│   Folders of office    │ │ No changes          [Cancel] [Save]   │   │   │ Folders of office box's machine   │
│     box's machine      │ │ Password  Set, kept at the agent alone│   │   └───────────────────────────────────┘
│   Folders of raspi 5's │ │           [Set password…]             │   │     a press on a connection shows its
│     machine            │ │ Direct mode   [Offered | Not offered] │   │     page in the place of the tree;
│                        │ └───────────────────────────────────────┘   │     ← leads back to the tree
│                        │ ┌ File access points 3   [+ Add a file …] ┐ │
│                        │ │ Data  Data  [In use|Off] [Read only|    │ │
│                        │ │             Editable]  Open  🗑          │ │
└────────────────────────┴─────────────────────────────────────────────┘
```

- **The tree** is the kit's compact file tree (`TreeView`): the **virtual folders** of the account (nothing of a disk: `connectionFolderList`, and every folder a connection lies in), the **connections** in them named by their names, each with the mark of its kind, its agent and its state in a chip (`Ready`, `Password needed`, `Not reached`, `Not tried yet`, `Not supported`, `Agent away`), then **an item per agent** for the folders of its machine (*Folders of {agent}'s machine*: an access point of `kind: local` needs no connection). Folders first, each level by name.
- **New folder** makes a folder at once under the next free name, **its name typed where it stands**. A name is typed in its place (F2, *Rename* of its menu); a thing is **dragged into a folder**, or onto the top; on a phone, which drags nothing, *Move to…* of its ⋯ asks the folder. A folder moved or renamed takes what it holds with it; **a folder removed loses nothing**: what it holds stands in the folder above (asked first when it holds anything). The ⋯ of a thing (and the right button) holds what is done to it; the empty space of the tree what is made there (*New connection…*, *New folder*, *Import…*).
- **New connection…** is the questionnaire of a connection alone (`ConnectionAddDialog` over a `ConnectionAdd`): its kind and its agent, then its address and its account with *Connect now* (the steps the questionnaire of an access point has for a new one). Made, **it stays in the list, chosen**. One its agent did not reach may be kept as it is (*Keep it as it is*): it says so in the list.
- **The page of a connection**: its **fields a draft** (*Not saved* / *No changes*, Save, Cancel: written once, and where the address changed its agent connects again at once); its **password** *Set, kept at the agent alone* or *Not set*, with **Set password…** (asked by itself when a connection whose state is `secretNeeded` is opened, once a visit: typed, handed to its agent, tried at once, a refusal said in the dialog); **Direct mode** *Offered | Not offered* of an SMB connection, a state written at once; **Check now** (its agent connects now: reached with the shares it lists, or what is wrong in a sentence, with the time and its zone); **its file access points**, each opened, turned off or on, made read only or editable, removed, and **Add a file access point…** on this connection; **Export…**; **Remove…**.
- **Remove…** says what lies on it. A connection that an access point names is not removed alone (the service refuses, `connectionInUse`): the dialog names them and asks plainly whether **they go with it, and their public links** (`isDeep`); nothing on the disk is touched either way.
- **A change is pending until the service answered** (a spinner in the place of the chip of its row, on its button), and the list follows the answer; what the service answered is put into the list, not read again. Drives changed with a connection (removed with it, made by an import) are read again with the space.

### Saved as files

**Export…** and **Import…** are buttons of the view, beside *New connection…* (and *Export…* stands on the page of a connection and in every menu). One connection with its access points is **one file**, `{name}.connection.yaml`:

```yaml
kind: file-remote.connection
version: 1
name: NAS at home
folder: home
agent: raspi5                # a hint: the name of the agent it was of
connection: { kind: smb, host: 192.168.1.10, port: 445, user: someone, domain: "", isDirectOffered: true }
accessPointList:
  - { name: Data, share: Data, path: "", isEditable: true, isDisabled: false }
# no password is ever written: it is typed again where the file is taken in
```

- The other kinds write the fields of their kind (`ftp`: host, port, user, security; `webdav`: url, user; `nfs`: host, export, version) and access points that name a `path` alone. **The folders of the machine of an agent are one item too**: `connection: { kind: local }`, each access point a path of that machine. **No password is ever written**, and one found in a file is never read. The format is the page's own (`file-connection-file.js`); no api of the service names it.
- **Export…** lists the tree with a box a thing (a folder ticks what it holds), ticked to start with: the thing of the page that asked, or the folder whose menu asked. Under it **the files**, one a thing ticked, each under a name the person changes (no two alike: the kit's `plainFileList`). One file alone is saved under its name; **several are a folder of files** `connections {date}` where the host makes one (`host.textSave`: the folder the person chooses in a browser that lets a page write one; the Downloads of the phone in the app), else one download a file.
- **Import…** reads the files chosen (`host.textPick`) and shows **each against what the account holds**, by its name and its folder: *New here*, *The same as here* (nothing to take: not ticked), *Here already, and different* (its address or its account differs, its access points differ), or *Not read* with why. Each has **the agent that takes it** (the one of the name the file says, where there is one). For those that differ it asks once what becomes of the ones here: *Keep both* (made beside, under its name with a number) or *Change the one here* (its address and its account as the file says, the access points it lacks added; none removed; offered where the kind and the agent are the same). Then each ticked is made (`connectionCreate`, a `driveCreate` an access point), its row saying what was done; then **the password of each connection made is asked right there, one by one** (*1 of 3*): typed and tried at once, or *Leave it out*: the connection says `Password needed` until it is set.

### A service of the version before

A space that answers no `connectionList` (a provider of the version before) keeps no connection. `ConnectionStore.isServed` is then false: the **network places its agents know stand for the connections** (SMB, by their names: `legacyConnectionListOf`), listed with their access points; *New connection…*, *New folder*, *Import…*, Save, *Set password…*, *Remove…* are **greyed, saying why** (`changeWhy`). An access point is still made on one, as before: its share typed, looked into through its agent (`lookList`), its access naming the place by its name (`{ kind: smb, location, share, path }`). The portal Manage keeps the place of the version before changed at its agent there (`locationSet`), under the word connection.

## A folder

- **The way to it** at its top: Home › the access point › each folder, every step a press; the last is the folder shown. Up, and on a wide frame back and forward of the tab. At its end: the chip of the way the access point is asked, the star that bookmarks the folder, read again.
- **Found by what is typed**: the field narrows what the folder holds to the names holding every word, as it is typed. **Enter, or the button beside it, searches the folders below** (the agent walks them for a few seconds; when it stopped early the result says so). A hit says where it lies; a press shows it, or enters it.
- **Sorted** by name, when it changed, size or kind, either way up (folders first, always), and **shown as a list or as tiles**. Both are kept per folder on the device; a folder never visited is shown as the last one was. Hidden things (names that begin with a dot, what a disk keeps for itself) are shown by a switch of the same menu.
- **A row** says a name, and under it on a phone (in columns on a wide frame) how many things a folder holds or how large a file is, and when it changed, **with its zone** (`2026-12-23 14:05 +09`). How many things a folder holds is asked only for the rows in sight (`dirCount`); a picture has its small picture as its mark, asked the same way (`thumbGet`), in the list and in the tiles. On a phone the mark of a row is 34 px in a box of 38, as tall as the two lines beside it (44 in the tiles); on a wide frame, where a row is one line, 22.
- **A long folder is read a part at a time** (500 things); the rest is read as its end comes into sight, and the foot says how many of how many are shown.
- **Pulled down from its top**, a list is read again (a finger); the ⟳ does the same.
- **A folder that was not read says why**, in words: the agent at home does not answer, the folder of the access point is not reached, with *Try again*. Never a code.

### Choosing, and what is done with what is chosen

A long press on a phone starts choosing; then a press on a row chooses or lets go. On a wide frame a row has a box under the pointer, Ctrl or ⌘ with a press chooses one more, Shift everything between. The box has a narrow column of its own (22 px). While anything is chosen a bar stands at the foot: how many, *All*, and what can be done.

| | when |
| --- | --- |
| Download | files, in a browser (a folder is not downloaded whole: greyed out, saying so). **Not in the app**: there a file is kept by copying it into the storage of the phone |
| Copy | always (a public link copies nothing) |
| Move, Rename, Delete | always shown; greyed out where the access point is not changed now ([Edit mode](#edit-mode)) |
| Bookmark, Share link | one folder of an access point of the account |
| Details | one thing |

**What is greyed out says why.** A mark (an exclamation mark, the kit's `WhyMark`) stands at the end of the bar while anything in it is greyed out; a press on it, or on a greyed out action itself, says the reason in a sentence: Edit is off, the access point is read only (*Make editable*, in its ⋯ on Home, changes that), a public link changes nothing.

The same lines stand in the menu of a thing (the right button of the mouse, or the ⋯ at the end of a row on a wide frame), with *Open* and *Open in a new tab*. The keys of a file manager work where the keyboard is in no field: Ctrl/⌘ + A, C, X (move), V (the group added last), Delete, F2, Alt + ← → ↑, Escape.

## Tabs

Several folders are open at once, each in a tab that **goes back and forward on its own**. A new tab starts at Home; a tab is duplicated, closed, the others closed (its menu), dragged to another place in the line. The tabs and where each has been are kept on the device and are there again at the next start. A tab of an access point that is no longer there, or that is turned off, goes Home.

**The place of the active tab is the place of the portal** (`{driveId}/{path}`; a link: `{key}/{path}`): the address of the page is a link to that folder, and Back and Forward of the browser walk the folders. On a phone the back button closes what is nearest first (a dialog, the file shown, the drawer, what is chosen, a search), then goes back in the tab, then Home, then leaves the app.

## Edit mode

**View | Edit**, in the bar: a state, with both its sides in sight. **Edit is on from the start** wherever the person may change things; switched off, it stays off on this device (kept as `edit`) until it is switched on again. Edit is greyed out, saying why, where nothing can be changed: an access point that is read only (*Make editable*, in its ⋯ on Home, changes that), a public link, Home.

<!--renderComp=DiagramText-->
```text
 a drive is changed now     =  the drive is editable  AND  Edit is on          FileStore.changeWhy
 where it is not            New, Move, Rename, Delete, Paste here: shown, greyed out, a mark saying why
                            the typing of a text: View | Edit of the text greyed out, the same mark
 in both                    reading, Download, Copy, the menu of a thing, bookmarks, public links,
                            and a drive itself: made, renamed, turned off or on, made read only or
                            editable, removed
```

`changeWhy` is the one sentence every greyed out thing says: *Edit is off: switch it on (the pencil at the top) to change things*, *This access point is read only…*, *A public link changes nothing*. Nothing that changes an access point is hidden because of the mode: a person sees what there is, and why not now.

Bookmarks and public links are the account's own notes about places, never a change of a disk: they are made and changed whether Edit is on or not. So is everything done to an access point itself ([The file access points themselves](#the-file-access-points-themselves)): it changes the space of the account, and no file.

## Copy, cut and paste, across tabs

**What was copied or is to be moved is the store's**, not a tab's: chosen in one tab, it is put in any other. **Several groups wait at once** (`clipboardList`): every *Copy* or *Move* adds one, and every folder, and Home, shows a bar for each at its foot.

<!--renderComp=DiagramText-->
```text
 ┌ ⧉ 3 items copied   from Data › photo         ⌄   ✕   [ Paste here ] ┐      a group: what, from where
 │     a.jpg  b.jpg  trip (a folder)                                    │      ⌄ lists what it holds
 ├ ➜ report.pdf to move   from media › work     ⌄   ✕  ! [ Move here ] ┤      ! says why it cannot go here
 └──────────────────────────────────────────────────────────────────────┘
```

- **A group says which it is**: how many things (one alone by its name), copied or to be moved, the folder they lie in; ⌄ lists them, ✕ forgets the group.
- **Paste here / Move here** puts that group into the folder shown. Greyed out, it says why by its mark and when it is pressed: Edit off, a read-only access point, access points of different agents, a folder into itself, the folder they lie in already (a move), Home (*Open the folder they go to*).
- **A group is forgotten once it was put**; one that could not be put stays. The same thing in an older group leaves it when it is added to a new one.

- **Names that clash** in the folder shown are asked about before anything is done: each pair side by side, *Replace*, *Keep both* (under a name with a number) or *Skip*, for each or for all (`FileClashList`). A copy into the folder a thing lies in keeps both by itself.
- **A name that was taken behind the page's back** (the folder is longer than what was read of it, another device was faster) ends in the job itself: its row then offers *Keep both* and *Replace* for those names alone.
- A copy or a move is a **job** of the agent ([Jobs](#jobs)); the folders it touched are read again when it ends. Between the storage of the phone and an access point it is a job of the phone ([below](#the-storage-of-the-device)).
- **What is said about it** (*Copied 3 items*, a refusal) stands just above the bars of the folder (`NoticeSlot`), never over them, and takes no press but its ✕.

## Making and uploading

**New** (where the access point is changed now): a folder, a text file (made empty and opened to be written), **Upload files…** (the files chosen on the device; on a wide frame files are also let go on the folder). An upload says how far it is file by file, two at a time: first the bytes leaving the page, then the job of the agent taking them to the disk. Names that clash are asked about first, as for a paste.

## Jobs

What takes time: a large file brought from home, an upload, a copy, a move, a delete. The bar has a mark with how many run; it opens the list (a sheet from the foot on a phone, a panel under the mark on a wide frame): each with what it is, how far (bytes, things, the path worked on), **Cancel**, and when it ended what it could not do, each with why. Jobs another device of the account began and that still run are listed too.

**A change is pending until it is answered**: the button that asked spins and is greyed out, and what the folder shows changes only when the service said so.

## A file shown

Over the whole frame, with the way back, its name, size and time, read again (↻), Details and Download (in the app: **Copy**, which adds the file as a group to put into a folder of the phone).

| kind | how |
| --- | --- |
| a picture | fitted to the frame and [looked at closely](#looked-at-closely) |
| a film | played from the address the source answered, by [the kit's player](#a-film-played), and looked at closely as a picture is, playing or not. A large one asked through the cloud is brought first: *Bringing it from home… 35 %*, with Cancel |
| sound | played by the browser's own bar, from the address the source answered; brought first as a film is |
| a pdf | drawn page by page with pdf.js where the host hands it (`host.pdfLoad`: the web view of a phone shows no pdf by itself), each page when it comes near what is in sight; else by the browser's own viewer |
| a text | read; where the access point is changed now, typed in ([below](#a-text-written)). Code (json, yaml, python…) in a monospace face, anything else in the page's |
| anything else | a card saying what it is, with Download |

### From one to the next

The pictures, films, sounds and pdfs of a folder are **one strip** (`MediaPager`), in the order the folder is listed: `2 of 7`.

- **The strip follows the finger.** The file before and the one after stand beside the one shown, a gap between them, and are drawn while the finger moves; let go past a fifth of the width, or fast, the strip slides on (240 ms), else it slides back. At the first and the last it gives a little and comes back. ← →, and the arrows at the sides of a wide frame, do the same.
- **A picture or a film larger than the frame is moved by the drag**, not the strip; back at its fit, the drag is the strip's again. A second finger takes a swipe back and scales instead.
- **A pdf is scrolled up and down by itself, and swiped sideways** as the others are (`touch-action: pan-y` on what scrolls: without it the browser takes the sideways drag too). In a browser that shows a pdf in a frame of its own, the arrows step.
- **A strip still sliding holds nobody up**: a swipe or an arrow meanwhile steps on from there.
- **The neighbours are asked beforehand** (`viewerWarm`), so the next one is there when it comes into sight; until its bytes are, its small picture of the list stands in its place.
- Only what is shown plays: a film, a sound or a pdf beside it is drawn as its mark and its name until it is the one shown.

### Looked at closely

A picture and a film alike (the kit's `ZoomStage`): **two fingers moved apart or together** scale it about what stands between them and carry it at once, up to eight times; the wheel (a touchpad's pinch) scales it about the pointer; two taps bring it to 2.5 times and back. While it is larger than the frame a finger carries it, never past its edges, and nothing is stepped however far it is dragged; ***Original size*** at its corner brings it back whole.

### A film played

The kit's `FilmPlayer`; the web view's own controls stay over a film that stands, and know no frame.

<!--renderComp=DiagramText-->
```text
 ┌──────────────────────────────┐     a press on ( ‖ ) in the middle, or on ‖ at the foot    plays, stops
 │            4 of 14           │     a press anywhere else       the controls come, or go at once
 │                              │     nothing pressed for 2.6 s   they go by themselves, playing or not
 │            ( ‖ )             │     ‹ Frame ›                   stops it, and shows the frame before or after:
 │                              │                                 the sign goes, the bar stays for the next press
 │ ━━━━━━━━●──────────────────  │                                 held down: frame after frame
 │ ‖ (‹ Frame ›) 0:05/0:06 1× ♪ │     standing, the time is said to the thousandth: 0:05.267
 └──────────────────────────────┘
```

- **A frame is a frame of the film**, whatever its rate (`film-frame.js` of the kit): the browser says when the frame it shows begins, and the next one is looked for from there, so none is skipped at 24, 30 or 60 a second, nor where a phone's camera wrote them unevenly. Ten quick presses are ten frames.
- Keys on a wide frame: space or K plays and stops, `,` and `.` a frame; ← → step through the folder, as for a picture.
- The whole screen is offered in a browser; the web view of the app gives it to no page.
- A film whose address ended, or that the browser does not read, says so with *Try again*.

### What is kept of a file

**A file shown once is not asked again** (`file-cache.js`). Its key is the access point, the path, **its size and when it changed**: a file changed on the disk is another key, so what is kept is never stale by itself.

| | kept | where |
| --- | --- | --- |
| a picture, a pdf (to 64 MB each) | the bytes | `CacheStorage` of the device (`file-remote-bytes-v1`), so the next start has them too; the memory of the page where there is none |
| a small picture of the list | the bytes | the same |
| a text | what was read, with what the file was then | the same |
| a film, a sound, anything larger | the address that answers it, for as long as it holds | the memory of the page |

- 600 MB at most: what was shown longest ago goes first. The index is kept by the host (`cache-index`).
- **↻ in the bar of a file reads it again** from the disk and keeps the new one; under the name the bar says *kept on this device* when what is shown came from there.
- A folder read again drops the small pictures of the files that changed. A file written here has another size and time, so another key: what was kept of the old one is simply never asked for again, and goes when the room is needed.
- A file of the phone's own storage is not kept a second time: it is read where it lies.

**Download** hands `host.fileSave` the address that answers the bytes as a file to keep (`downloadUrl` of the source): the download of a browser, the Downloads of a phone.

### A text written

The bar of a text has View | Edit of its own (the same state as the bar's). In Edit the text is typed in; **nothing is written until Save** (Ctrl/⌘+S): the name shows ● and *Not saved*, and leaving the file, or Edit, asks first.

- A save carries what the file was when it was read (its size and time). **A file changed on the disk meanwhile is never written over without asking**: a dialog shows both (the disk at the left, what was typed at the right; one column on a phone) and offers *Keep mine* and *Take theirs*. Closing it decides nothing.
- A save that is refused says why, and what was typed stays.
- A text over 2 MB is not shown: it is downloaded.

## The storage of the device

In the app, the phone's own storage is **one more access point**, *This phone* (`host.deviceHost`, `DEVICE_DRIVE_ID`): entered, listed, searched, sorted, changed like any other, in tabs beside the access points at home. It is asked by the app itself (`deviceHost.source`: the same functions as any source) and never leaves the phone.

- **It is opened once**: the tile says *Allow access*, a press opens the setting of the system (all files), and the tile follows when the person comes back (`accessGet`, `accessAsk`, `accessListen`). Until then a folder of it says so, with *Allow…*.
- **This is how a file is kept on the phone, and sent from it**: Copy or Move in an access point, *Paste here* in a folder of the phone; and the other way round. There is no Download in the app, and no *Upload files…* in a folder of the phone.
- It has no bookmark in the account and no public link: both are places of the access points at home.

<!--renderComp=DiagramText-->
```text
 a group put into a folder                                        FileStore.wayOf(group, place)
   every drive of it by the same source   a job of that source    (cloud: the agent; direct: the phone)
   else, the phone at one end             carried                 file-transfer.js, transferRun
     to the phone     urlGet (a large one is brought first)  →  deviceHost.source.urlTake   the phone fetches
                                                                                             it into the folder
     from the phone   uploadBegin  →  deviceHost.source.urlPut  →  uploadEnd                 the phone sends it,
                                                                                             the agent takes it
     a move           the source is deleted when its copy is there
   else (two agents)                      refused, saying so
```

A carry is a row of [Jobs](#jobs) like any other: how many of how many, the file on its way, Cancel, and what it could not carry with why. Folders are walked and made on the way; names that clash are asked about first, as for any paste. An access point in direct mode and the storage of the phone are one engine in the app (the same source object), so between them a copy is a single job of the phone and no byte goes through the cloud.

## Bookmarks

A folder (or an access point) is bookmarked by its star. The bookmarks are **a tree**: folders that nest, made with the folder button of *Bookmarks*. A name is typed in its place; on a wide frame a row is dragged into another order, or into a folder; on a phone *Move to…* of its menu files it. A bookmark whose access point is no longer there is dimmed and says so; one whose access point is turned off is dimmed and says `off`, and a press on it offers to turn the access point on.

- **Kept with the account** (`bookmarkGet`, `bookmarkSet` with a version), so every device has them. Every change is a function from the list to the list (`file-bookmark.js`): one that met another device's write is made again on what that one wrote.
- **The order is the person's**: a rank per thing, given the first time something is dragged (the kit's `rank.js`); nothing is ranked before.

## Public links

**Share link** on a folder lists the links to it; **Shared links** of Home lists every link of the account. A link is made in a form: what it opens (*This folder*: its files and the names of its folders; *Its subfolders too*), for how long (1 hour, 24 hours, 7 days, 30 days, no end), a note of the owner's own. Each link says its state by the clock (`Active`, `Ended`, `Revoked`), and its address is copied by a button. Revoking (for good) and forgetting ask first.

The address is the page of the portal Shared with `?link={key}` (`host.linkUrlBuild`: the `SharedUrl` of the package's config, else the portal Shared of the page itself).

### The portal Shared

Whoever holds a link opens the folder without an account: the same desk, with one "access point" (the folder of the link), no Home, no tabs, no bookmarks, **read only**. A link that shares its folder alone shows the folders in it dimmed, and a press on one says why it is not opened; it is answered no search below. A link of an access point its owner turned off opens nothing and says so (*This folder is not shared now*); the link is kept, and opens its folder again when the access point is turned on. The key is read from the address and kept as the head of the place of the portal, so a reload finds it.

## Direct mode

On a phone (`host.directHost`), an access point whose share answers on the network the phone is on is asked **by the phone itself** (`@file-access-smb/doc/file-remote-direct.md`). The store does it by itself when it starts, and when the network changes:

<!--renderComp=DiagramText-->
```text
 each smb drive in use whose connection offers it, unless turned off here
   probe            the share answers from here?                       directHost.probe(drive.direct)
   directAccessGet  the access, sealed by the agent for a key          file-direct-seal.js
                    made in this page
   open             a session of the share                             directHost.open(driveId, access)
   look             its root listed once                               -> the drive is Direct
 every ask of that drive goes to the direct source                     FileStore.sourceOf(driveId)
 an ask that finds the share gone                                      -> the drive is Cloud again, and the
                                                                          same ask is made the cloud way, once
```

- **A chip beside the name of an access point says which way it is asked** (`Direct` / `Looking` / `Cloud`); a press switches, and what was turned off for an access point stays off on this device. *Direct mode: when the disk is near*, in the ⋯ of the bar, is the switch for all.
- **Something naming several access points** (a copy from one to another) is direct only when every one of them is.
- **A job says its source by its id**: one of a direct source begins with `direct.`.

## The seams in code

| | file | what |
| --- | --- | --- |
| the api | `file-api.js` | the one place the names of the apis are written: `fileApiBuild(transport)` over the account (`transportAccountBuild`) or a link (`transportLinkBuild`) |
| what is asked at once | `file-gate.js` | under every transport: four requests on their way at a time, small pictures and counts two of them at most, so a file that is opened finds a way past them. **A read the service had no room for is asked again** (up to three times, a moment later each); a change never is. Why: a request takes two functions of the deployment while the agent works on it, and an account of AWS may be held to ten at once for all it runs: the next one is turned away (503) |
| a source | `file-source.js` | the functions every way of asking the files of an access point answers; `sourceCloudBuild(api)`; what a direct host hands in; `urlTake` and `urlPut`, which only a source of the device answers |
| a host | `file-host.js` | `kind`, `directHost`, `deviceHost`, `keep`, `fileSave`, `textSave` and `textPick` (texts the page itself made saved where the person keeps files, one alone or several as a folder of files, and files chosen and read as texts: the connections of the account written as files and taken in again; absent, the page's own download and chooser: `textSaveByPage`, `textPickByInput`), `linkUrlBuild`, `backListen`, `account`, `signIn` (the host's own way to sign in, where the portal is drawn while nobody is signed in: Home offers it in the place of the access points), `pdfLoad`, `viewerActionOf` (a button of the host's own for the file shown), `placeActionOf` (a button of the host's own in the line of the folder shown), `sideEntryList` (rows of the host's own in the side, under the places: an icon, a name, a state at the right end, what a press opens), `manageOpen` (the portal Manage opened, where the host has one beside the files: a doc page; the app has none); `hostPageBuild()` for a doc page |
| what is kept | `file-cache.js` | `cacheBuild({ keep, storage })`: `keyOf`, `bytesTake`, `jsonGet` / `jsonPut`, `addressGet` / `addressPut`, `drop`, `clear`; the store makes one, or is handed one (`new FileStore({ cache })`) |
| the space kept | `file-keep.js` | the access points and the bookmarks of an account as a device keeps them between two starts: `driveKeptMake` / `driveKeptRead`, `bookmarkKeptMake` / `bookmarkKeptRead` (each for one owner), `OWNER_ANYONE` (a place that signs nobody in) |
| a carry | `file-transfer.js` | `transferRun({ from, to, itemList, target, isMove })` between two sources of which one is the device's |
| the store | `FileStore.js` | `new FileStore({ api, host, cache? })`; `open({ owner })` (the desk before the space is read), `load()`, `start()`, `stop()`, `keptDrop()` (signed out), `spaceState`, `isSpaceReading`, `driveKept`, `isSignInWanted`, `goSet(fn)`, `placeApply(at)`, `placeHeadSet(key)` (a link); the access points themselves: `driveAddOpen()`, `driveAddWhy`, `driveRename`, `driveDisabledSet`, `driveEditableSet`, `driveRemoveAsk` / `driveRemove`, `isDriveOff(driveId)`, `isDrivePending(driveId)`; `connection` (the connections of the account: a `ConnectionStore`), `connectionOpen()` (shown over the desk) |
| an access point made | `DriveAdd.js`, `FileDrive.jsx`, `file-drive.js` | the questionnaire of an access point: what it lies on, the folder looked into (`new DriveAdd({ api, agentListGet, driveGet, connectionListGet, isConnectionServedGet, connectionHook, … })`: `open({ driveId?, agentId?, connectionId?, isLocal? })`, `set`, `sourceList`, `source`, `browse`, `folderWhy`, `access`, `finish`, `close`; it holds a `ConnectionAdd` for a new connection), its dialog (`DriveAddDialog`), the question before a removal (`DriveRemoveDialog`), and what both work out (what an access point may lie on, an access, where one lies in a line, `driveIsOff`). The portal Manage draws the same ones |
| a connection | `file-connection.js`, `file-connection-file.js` | what is no state: the kinds and the fields of each, a connection as it is typed (`connectionDraftOf`, `connectionWhyOf`, `connectionParamsOf`, `connectionPatchOf`), as it is said (`connectionAddressOf`, `connectionSaysOf`, `checkSaysOf`), the virtual folders (`folderAddOf`, `folderMoveOf`, `folderRemoveOf`), the tree (`connectionTreeBuild`), the places of the version before (`legacyConnectionListOf`); and the file of a connection: `connectionFileOf`, `connectionFileTextOf`, `connectionFileRead`, `importRowOf` (pure; the second but for the package `yaml`) |
| the connections | `ConnectionStore.js`, `ConnectionAdd.js`, `FileConnection.jsx`, `FileConnectionAdd.jsx` | `new ConnectionStore({ api, agentListGet, driveListGet, hostGet, noticeSet, refusalTextOf, onSpaceChange, onSelect?, drive })`: `spaceApply(data)` (what `spaceGet` answered), `isServed`, `shownList`, `treeItemList`, `open` / `close` / `select`, `addOpen`, `folderAdd`, `rename`, `move`, the draft of the one shown (`draftSet`, `draftSave`), `check`, `secretSet`, `directSet`, `removeAsk` / `remove`, `exportOpen` / `exportRun`, `importPick` / `importRun` / `importSecretSet`; `hook`: what a questionnaire that makes a connection tells it. `new ConnectionAdd({ api, agentListGet, … })`: `open`, `set`, `draftSet`, `connect({ password })`, `finish`, `close`. Drawn by `ConnectionView` (`ConnectionDialogs`), `ConnectionAddDialog`, `connectionAddStepListOf`. The portal Manage holds the same model and draws the same view |
| the desk | `FileDesk.jsx` | `<FileDesk store barLeading? barTrailing? access? title? />`: fills what it is put in |

`comp-mdx/file/` imports nothing of react-doc: the portals (`comp-mdx/portal/`) are the only files that do, and the app on a phone draws `FileDesk` without a doc page around it.

## The files

<!--renderComp=DiagramText-->
```text
comp-mdx/file/
  file-format.js         names, a path, what a file is shown as, the key of a link          pure
  file-api.js            every api as a function, over a transport                          pure
  file-gate.js           how much is asked at once, what is asked again                pure
  file-source.js         a source; the cloud source; a direct host                          pure
  file-direct-seal.js    the access of a share, unsealed in the page
  file-host.js           a host; the host of a doc page
  file-cache.js          what is kept of the files shown, on the device
  file-keep.js           what is kept of the space: the drives and the bookmarks, for one owner   pure
  file-connection.js     a connection: its kinds, as it is typed and said, its folders, the tree   pure
  file-connection-file.js  a connection with its access points as a file, read back, against what is there
  file-transfer.js       a carry between the storage of the device and a drive
  file-tab.js            a place, a tab and where it has been                               pure
  file-list.js           sorted, found, chosen in a range, names that clash                 pure
  file-bookmark.js       the tree of bookmarks, its changes, its ranks                      pure
  file-words.js          a refusal as a sentence, a job in words                            pure
  file-drive.js          a drive before it is one: what an agent says, what one may lie on,  pure
                         an access; a drive turned off; what removing one says
  DriveAdd.js            the questionnaire that makes a drive (the portal Manage holds one too)
  ConnectionAdd.js       the questionnaire that makes a connection: its kind, its fields, Connect now
  ConnectionStore.js     the connections of the account: the tree, the one shown, what is done to them
  file-api-memory.js     the service kept in the memory of the page: tests, the bench
  file-device-memory.js  the storage of a device kept in the memory of the page: tests, the bench
  file-sample.js         a sample world for both
  FileStore.js           the store (START READING HERE)
  FileDesk.jsx           the frame: the bar, the tabs, the side, what was said
  FileHome.jsx           Home          FileBrowse.jsx   a folder: path, tools, list, bars
  FileViewer.jsx         a file shown  FileDialog.jsx   the dialogs, one at a time
  FileBookmark.jsx       the tree      FileLink.jsx     the links of a folder, of the space
  FileDrive.jsx          the questionnaire of a drive drawn, the question before one is removed
  FileConnectionAdd.jsx  a new connection drawn: its kind, its fields, the password, Connect now
  FileConnection.jsx     the connections drawn: the tree, the page of one, their dialogs; FileConnection.css
  FileJob.jsx            the jobs      FileEdit.jsx     View | Edit
  FileNotice.jsx         what was said, and the place it stands in
  file-ui.jsx            marks, chips, a long press, the width of the frame
  File.css               the looks no shared part draws
comp-mdx/portal/
  FilesPortal.jsx        the account's desk in a doc page
  SharedPortal.jsx       a link's desk in a doc page
comp-mdx/manage/         the portal Manage (../doc/README.md#the-portal-manage)
bench/                   the desk drawn alone (and, ?manage=1, the portal Manage)
```

## Tests

```sh
cd package && npm test          # node --test comp-mdx/file/*.test.js (and the Manage part's)
```

| file | what |
| --- | --- |
| `file-tab.test.js`, `file-list.test.js`, `file-bookmark.test.js` | the pure parts: places and histories, sorting and choosing and clashes, the tree and its ranks |
| `file-keep.test.js` | only what a tile says is kept of an access point (no `direct`, nothing it is not handed), read by its owner alone, the bookmarks |
| `FileStore.test.js` | the store over the memory of the page: the space read, tabs and the address, hidden things, sorting and paging, nothing changed with Edit off or on a read-only access point, rename (a tab below follows), delete as a job, copy in one tab and paste in another, several groups each put in its own folder, a move greyed out with its reason, clashes, an upload, a text saved and changed elsewhere meanwhile, a large file brought and downloaded, the agent away, bookmarks met by another device, links, a link that is not deep, direct mode turning itself on and falling back, a file shown again without being asked again and read again by ↻, the storage of the device opened and carried to and from; an access point made from Home by the questionnaire (a connection chosen, its shares listed, a folder walked to; a refusal kept in it; no agent, or none that answers, said with what to do), **the user's own case** (an SMB disk added by typing its address, its account and its password, a wrong password said, the address changed and tried again, a share chosen), a new connection given up (taken back, or kept and said), an access point turned off (refused everywhere, its link told, its tabs Home, on again), renamed, made read only, removed, the same done on another device, direct mode leaving an access point that is off alone; **the desk before the space is read**: the access points kept drawn before the answer and replaced by it, an access point removed or turned off elsewhere between two starts, dropped for another account and for nobody, the first start with the storage of the device used before the answer and a tab of an access point not known yet left where it is, the space not read and asked again, an address asked meanwhile, the bookmarks kept and one changed before they were read |
| `file-gate.test.js` | the places at once, what somebody waits for first, a read asked again, a change never |
| `file-cache.test.js` | a key per size and time, bytes kept and found again, the oldest dropped at the limit, an address that ended, dropped by the start of a key |
| `file-connection.test.js` | the kinds and what the machine of an agent can do, a connection as it is typed (what is missing in a sentence, the fields of its kind alone, never a password), as it is said (address, account, state, a check), what lies on one, the places of the version before, the virtual folders (made, moved with what they hold, removed without losing anything), the tree |
| `file-connection-file.test.js` | the file of a connection written exactly as above and read back, the other kinds and the folders of a machine, no password ever written or read, a file that does not read saying why, a file against what the account holds (new, the same, different), the agent that takes it |
| `ConnectionStore.test.js` | the model over the memory of the page: the tree, a folder made with its name typed, things renamed and put into folders, a folder removed, the fields of a connection as a draft (kept while it is said again), Check now, direct mode, a password asked at once and kept nowhere on the page (a wrong one said, an agent away said), a connection removed with its access points, Export of one and of a folder through the host, Import (each file against what is there, made, its password asked, left out, kept beside or the one here changed), a new connection alone, **a space of the version before** |
| `file-transfer.test.js` | a file and a folder carried down and up, a move that deletes its source only when the copy is there, a name kept under a number, a cancel, what failed listed |

## The bench

`bench/` draws the desk alone, by vite, with no doc page around it: what its looks are checked on, at 412 × 860 and 1280 × 800.

```sh
cd package/bench && npx vite --port 45286        # the libraries are found from the folders above (a workspace), or npm install
```

| address | what |
| --- | --- |
| `/` | a world kept in the memory of the page (`file-sample.js`), with pictures, a sound and a film the browser makes: two agents (the machine of the second has no NFS client: that kind is greyed for it), a network at home (an SMB disk at 192.168.1.10 with the shares Data, media, Multimedia and the account `me`; an FTP server at 192.168.1.9, account `scan`; a WebDAV folder `https://dav.home.example/files`, account `me`; an NFS export `192.168.1.10:/volume1/backup`), a connection of each kind (the WebDAV one without its password). The password of every account is `open-sesame` (`SAMPLE_PASSWORD`); any other is refused, any other address is not reached |
| `?manage=1` | the portal Manage over the same world, in the place of the desk (`bench-manage.jsx`); its place is the hash (`#connection`: the connections). The panel of the public links of a folder is the package public-link's own, which only a doc page draws: a stand-in says so in its place |
| `?old=1` | the space answers as a provider of the version before did: no connections, the places of its agents standing for them |
| `?backend=http://127.0.0.1:45281` | the backend service subsystem of this machine (`launch-dev file-remote-local`), through react-doc's own driver |
| `?link={key}` | the portal Shared for that link (of the backend, or `?link=make` in the memory; `&deep=1`) |
| `?device=1` | as the app on a phone: a direct host that reaches two access points, an account in the drawer, and the storage of the phone as an access point kept in the memory of the page (`&allowed=1`: the app is let into it already) |
| `?dark=1`, `?away=1`, `?slow=1` | the dark theme; the agent away; every answer late (`?slow=4000`: by that many ms) |
| `?early=1` | the desk drawn before the space is read, as the app and the portal Files draw it: the access points the browser kept stand at once (`&fail=1`: the space is not read; `&out=1`: nobody is signed in, and the host signs in; `window.benchIsBack = true`: it answers again) |

The page sets `window.benchStore` and `window.benchWorld`: a walk in a browser access points the store and looks at the frame.

## Not done

- **A folder downloaded whole** (as an archive): files are downloaded one by one.
- **A text is typed in a plain field**: no syntax colours, no search in it.
- **A film through the cloud is brought whole before it plays**: nothing is played while it comes. Direct mode plays as far as the player asks. A film is not kept on the device: only its address is, while it holds.
- **A carry goes one file at a time**, and one stopped half way starts that file again.
- **The connections of a folder stand by name**: nobody orders them by hand (no rank), and a folder is no page of its own.
- **Several files exported in a browser that lets no page write a folder** (Firefox, Safari) are downloaded one after another, not as a folder.
- **A password is asked again by an import**: nothing carries it (a file holds none, by design); the same account on several connections is typed once each.
- **What is kept has no page of its own**: no list of it, no button that empties it but ↻ of a file (the store has `cache.clear()` and `cache.stat()`).
- **The rows of a folder are all drawn** (a part of 500 at a time): a folder of tens of thousands of things would want rows drawn only where they are seen (the kit's `VirtualTable`).
- **An upload refused by a name taken behind the page's back** says so and is uploaded again; only a copy or a move offers *Keep both* / *Replace* in its job.
