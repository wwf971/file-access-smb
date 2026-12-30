<!-- The package file-remote: the page side of file-remote. Three portals of one frontend object (Files: the file access points of an account as a file manager, and its connections; Manage: its agents, connections, file access points and public links; Shared: a folder by a public link), the portal Manage in detail, the one api module, the config, the scripts making its pages, the product and its address. The portals Files and Shared: files.md. The service behind it: @file-access-smb/doc/file-remote.md (its concepts), @file-access-smb/doc/file-remote-data.md (its apis). -->

# file-remote: the Page

The files of a network disk at home, or of a folder of a machine there, read and changed from anywhere. A **local agent** at home asks the disk what a page asks for (the root document of the project: `@file-access-smb/doc/file-remote.md`). This package is what a person sees of it: **one frontend object, a space, with three portals**.

<!--renderComp=DiagramText-->
```text
 the object Space (type file-remote.space): keeps nothing itself
   │
   ├─ portal Files    the file access points as a file         the account signed in
   │                  manager: tabs, bookmarks, viewers, an
   │                  editor of texts; the connections
   ├─ portal Manage   the agents, the connections, the file    the account signed in
   │                  access points and the public links
   └─ portal Shared   one folder, by a public link             anybody holding the link
                                   │
                                   ▼
             file-api.js: every api of the service template file-remote, asked
             through the service layer of the page (the backend service subsystem
             its .doc-page/service.yaml names), or through linkCall
```

- **The words.** A **connection** is how an agent reaches a storage: an address and an account (SMB, FTP, WebDAV, NFS). A **file access point** is a folder reached through a connection, or a folder of the machine of an agent, opened as a tile in Files. In the code and in the contract an access point is a `drive` (`driveId`: no identifier is renamed); what a person reads says *file access point* and *connection* ([the words](./files.md)).
- **The page keeps nothing of a file.** Every account that opens the page has a space of its own at the service (the one instance of the template `file-remote`, made the first time it is asked for); the object only says which portals there are.
- **Nothing of a file is kept at the service either.** A list, the bytes of a file, a change: each is asked of the agent of the access point when a page asks it. While an agent is away, its access points wait. What the service keeps is what the account set up: its agents, its connections (**never a password**: it stays at the agent), its access points, its bookmarks and its links.
- **The portals Files and Shared** are one file manager, laid out for a wide window and for a phone, and the same components are the app on a phone: [The portals Files and Shared](./files.md).
- **Material UI**, from react-comp-misc's kit (`@react-comp-misc/mui/README.md#which-component`).

## The portal Manage

Where an account sets up what the portal Files shows: the agents at home, the connections (how each agent reaches a disk or a server), the file access points, and the public links issued so far.

<!--renderComp=DiagramText-->
```text
┌ [switcher] Manage ──────────────────────────────────────────────── Files  account ┐
├ Agents and access ┬ the overview │ an agent │ an access point │ the connections ───┤
│   points          │ its head: name, state, what is done to it                     │
│ Connections       │ its parts, a section each                                     │
│ ▾ raspi 5  online │                                                               │
│     Data          │ (Connections: the tree of them, then the one shown:           │
│     media         │  the view the portal Files opens too)                         │
│ ▸ office   away   │                                                               │
├───────────────────┴───────────────────────────────────────────────────────────────┤
│ 2 agents, 1 online · 4 connections · 3 file access points · 4 public links ·  [↻] │
└────────────────────────────────────────────────────────────────────────────────────┘
```

The side is a tree: an agent is a folder of the access points it reaches, each thing once; over it stand *Agents and access points* (the overview) and *Connections*. The place shown is the place of the portal (`agent/{agentId}`, `drive/{driveId}`, `connection`, `connection/{the thing of its tree}`), so its address is a link and Back and Forward walk it. Every form is a dialog; a click on a row enters what the row names. The space is asked again every half minute while the tab is seen, and by the ↻ of the status line.

### The overview

Four tables: the **agents** (state, machine, version, the access points each reaches, when it was last heard), the **connections** (kind, the agent that reaches it, address, account, state, how many access points lie on it; a click shows it among the others), the **file access points** (who reaches it, where it lies, its state (`Off` for one turned off), read only or editable, direct mode) and **every public link** of the space (its access point, its folder, what it gives, its state by the clock, when it ends, its note; the icon of a row copies its address, a click goes to the access point). **Add agent**, **New connection…** and **Add a file access point…** stand at its head.

### Connections

The connections of the account as a tree of files, with the page of the one chosen beside it: **the view the portal Files opens from its side** ([Connections](./files.md#connections): `ConnectionView` over a `ConnectionStore`, which the store of each portal holds). Its virtual folders, a name typed in its place, a thing dragged into a folder; New connection…, New folder, **Export…** and **Import…** (a connection with its access points as a file, `{name}.connection.yaml`: [Saved as files](./files.md#saved-as-files)); on the page of a connection its fields as a draft, its password (*Set password…*), direct mode, *Check now*, its access points and *Remove…* (with them, or not at all while one names it). The thing chosen is the place of the portal (`connection/connection:{connectionId}`, `connection/machine:{agentId}`).

### An agent

| section | what |
| --- | --- |
| the head | its name, **Online**, **Away** (with when it was last heard) or **Never connected**; Rename, **Install…**, **Remove…** (greyed while an access point is bound to it, saying which to move or remove first) |
| The machine | what the agent says of itself, asked of it when the place is opened (↻ asks again): how it runs and its version, its machine, the jobs it works on, **the kinds of connection its machine has what it needs for** (and why not the others: `capability.{smb,ftp,webdav,nfs}`), what it may do with the folders of its own machine (`hostMode`: not at all, read, read and write), whether it makes small pictures |
| Connections | its connections: kind, address, account, whether a password is kept, state, how many access points lie on each; a click shows the connection in Connections; **New connection…** starts the questionnaire with this agent |
| File access points it reaches | its access points; **Add a file access point…** |

- **Add agent** makes an agent at once, with the next free name, and shows how to install it: its **join token** (with Copy), the command that sends the agent from the computer holding this repository (`agent/agent_send.py {machine} install --token-stdin`), and the one that joins an agent already running on the machine. **Install…** shows the same again for an agent made before.
- **A connection** is made by the questionnaire of a connection (its kind, its address and its account, *Connect now*): [Connections](./files.md#connections). Its password is typed, handed to the agent in the secret of the call, and never read again.
- **Direct mode offered** (`isDirectOffered`, an SMB connection): a phone at home may ask this disk itself; the agent hands it the account, sealed for that phone alone (`@file-access-smb/doc/file-remote-direct.md`). A state on the page of the connection, written at once. Off, the account never leaves the agent and the access points of the connection are asked through the service everywhere.
- **A service of the version before** (a space that answers no `connectionList`): the section *Connections* of an agent lists the network places it knows, added and changed at the agent as before (`locationSet`, `PlaceDialog`), under the word connection; everything of the new view is greyed, saying why.

### A file access point

| section | what |
| --- | --- |
| the head | its name, its state (**Ready**, **Not reached** with what the disk said, **Not looked at yet**, **Agent away**, **Off**), **Read only** or **Editable**; Rename, **Open** (the portal Files at its root), **Check now**, **Remove…**. Open, Check now and *Issue a link…* are greyed out while it is off, saying so |
| Where it lies | the agent that reaches it (a click opens the agent), **the connection it lies on** with its address and its folder (a click opens the connection; the path of a folder of the machine), and direct mode as it holds for it; **Change…** starts the questionnaire at the folder it lies in. What the last **Check now** said stands under it: reached or not, written or not, and when |
| In use, and changes | two states, each with both its sides in sight, a draft written by **Save**: **In use \| Off** and **Read only \| Editable**. Off: the access point is kept with its name, its links and its bookmarks, but nothing reads it, on any device, and its links open nothing, until it is turned on again (`setting.isDisabled`; `@file-access-smb/doc/file-remote-data.md`). An editable access point where its agent may not write (a folder of the machine of an agent installed read only; a folder Check now found not writable) says so under the switch |
| Public links | the links of the access point, **a folder each**: the folder, then its links in the panel of the package public-link (issue, change, revoke, forget, details; a click on a row copies its address). **Issue a link…** asks the folder first (the folders of the access point, walked as a page reads them), then what the link gives and how long it is valid |

- **Add a file access point…** is the questionnaire of the portal Files ([the questionnaire](./files.md#the-file-access-points-themselves)): **what it lies on** (a connection there is, a new one made right there, a folder of the machine of an agent; what cannot be chosen is greyed and says why) → for a new connection **its address and its account**, tried at once → **the folder** (of an SMB disk the share first) → **its name and whether it is changed**, with what will be made. Nothing is written or copied on the disk: an access point is a name for a folder.
- **Change…** is the same questionnaire without the name, opened at the folder it lies in: `driveSet` with the new agent and access. Its name, its setting and its links stay; bookmarks and links name a path of the access point, and lead to the same path below its new folder.
- **Remove…** forgets the access point and its public links; its connection stays, nothing on the disk is touched, and the dialog says so (`DriveRemoveDialog`: the question the portal Files asks too).
- **Turn off / Turn on** in the menu of an access point in the tree writes at once; the tree dims one that is off and says `off` beside it.
- **The portal Files does all of this too** ([Home](./files.md#the-file-access-points-themselves), [Connections](./files.md#connections)), in a browser and in the app: the questionnaires and the view of the connections are one (`comp-mdx/file/`), held by the store of each portal. What only Manage does: agents (made, installed, removed), where an access point lies (**Change…**), Check now of an access point, public links issued from a page of their own.
- **A public link gives `read`** (the folder: its files, and the names of its folders) and, where chosen, **`deep`** (the folders below it too). It never changes anything, whatever the access point allows. Its address is the page of the portal Shared with `?link={key}` ([Config](#config)).

### The code

<!--renderComp=DiagramText-->
```text
comp-mdx/portal/ManagePortal.jsx   who is asked, whether the account is served, the ways to Files and Shared
comp-mdx/manage/ManageStore.js     the state: the space, its links, the place, an agent read, the dialogs,
                                   the draft of a drive, the questionnaire of a drive (it holds a DriveAdd),
                                   the connections (it holds a ConnectionStore). Nothing else asks
comp-mdx/manage/ManageView.jsx     the side, the overview, an agent, a drive, the status line; the place
                                   Connections is ConnectionView of comp-mdx/file/
comp-mdx/manage/ManageDialog.jsx   install, rename, remove, a folder for a link; a network place of a service
                                   of the version before
comp-mdx/manage/manage-format.js   what is no state: the place, the tree, the words of a state (pure, tested)
comp-mdx/file/DriveAdd.js          the questionnaire of a drive: what it lies on, the folder looked into, the
                                   drive made. One for the portals Manage and Files
comp-mdx/file/ConnectionAdd.js     the questionnaire of a connection: its kind, its fields, Connect now
comp-mdx/file/ConnectionStore.js   the connections of the account: the tree, the one shown, made, changed,
                                   removed, written as files and taken in. One for the portals Manage and Files
comp-mdx/file/FileDrive.jsx        the questionnaire of a drive drawn (DriveAddDialog), a folder looked into,
                                   the question before a drive is removed
comp-mdx/file/FileConnection.jsx   the connections drawn (ConnectionView, ConnectionDialogs);
                                   FileConnectionAdd.jsx: a new connection drawn
comp-mdx/file/file-drive.js        what both work out: what an agent says of itself, what a drive may lie on,
                                   an access, a drive turned off (pure, tested)
comp-mdx/file/file-connection.js   a connection: its kinds, as it is typed and said, its folders, the tree;
                                   file-connection-file.js: the file of one (pure, tested)
comp-mdx/manage/manage-link.js     the link api of the package public-link over the links of one folder
comp-mdx/manage/manage-config.js   the config of the package
comp-mdx/manage/ManageShell.jsx    the frame (the kit's theme), Manage.css
```

## The api module

`comp-mdx/file/file-api.js` is **the one place** the names of the apis of the service template are written in the package (those of a connection too: `connectionCreate`, `connectionSet`, `connectionRemove`, `connectionCheck`, `connectionLook`, `connectionFolderSet`, the password of the first two in the secret of the call): `fileApiBuild(transport)` gives one function per thing a page does, over a transport of the account (`transportAccountBuild({ serviceStore })`: the one instance of the account, through the service layer of the page) or of a link (`transportLinkBuild({ publicCall, key })`: the public api `linkCall`). The contract it follows: `@file-access-smb/doc/file-remote-data.md`.

## Config

One group of the package-level config of the page (`@react-doc/main/doc_page_impl_config.md#package-level-config`), carried by the three portals:

```yaml
config:
  packageConfig:
    file-remote:
      # the address of the page a public link opens: a link is it with ?link={key}.
      # empty: the portal Shared of this page itself
      SharedUrl: https://shared.example/
```

A page whose portals stand behind a sign-in (a product) names the address of a second placement of it that shows the portal Shared to anybody.

## The scripts

`script-page/` makes and serves the pages of the package. Those that make objects run from react-doc's `main/frontend` (where `tsx` is), the others anywhere; none knows where a checkout of react-doc or of the backends lies (`--react-doc`, `--aws-oa`, or `REACT_DOC_DIR`).

| script | what |
| --- | --- |
| `package-dev.mjs` | serves the package alone as a doc page (its documents, its portals) against the backend service subsystem of this machine: `launch-dev file-remote` (45282), with `launch-dev file-remote-local` (45281) beside it |
| `package-link.mjs` | the packages a page names by their names beyond react-doc's `package/` folder, as links in `generated/package-link/`: this package, and `remote-service` |
| `package-space.mjs` | makes the object Space of the package's own page (`.doc-page/object-frontend/`), once |
| `file-remote-page.mjs` | THE page of file-remote for a deployment: the packages, the one backend (the backend service subsystem, asked as the person signed in), the objects Account and Space with the ids `backend_aws/page-id.yaml` keeps, the portal Files as the entry, `SharedUrl` |
| `page-create.mjs`, `site-dev.mjs` | that page made in `generated/site-page` and served against the DEPLOYED backend: `launch-dev aws-file-remote` (45283) |
| `product-page.mjs` | that page made where the product is pushed from (`backend_aws/product.yaml`: `page.script`) |

## The product

The page placed as the product **File Remote** of the remote backend (`@react-doc/backend_remote/product/doc/README.md`): people go straight to the portal Files, behind a way in of its own (`join`, `signin`), and the portal Shared stands at a second, public placement where the links open.

```sh
launch-dev product file-remote push       # the page made and pushed as the next version of its doc page
launch-dev product file-remote make       # the workspace, the template, the deployment, the product, the place of Shared
launch-dev product file-remote push       # again: the page now names the address of the place of Shared
launch-dev product file-remote upgrade    # the product brought to that version
```

- `backend_aws/product.yaml` says what the product is; `backend_aws/product.0.yaml` beside it (ignored by git) says what is of one deployment: the operator account, the address of the place of Shared (`state.sharedUrl`, written by `make`), and the account whose space the scripts of the backend work by default (`space.userId`).
- **What no script makes**, the deployment's own files: the role `product-file-remote` (a group of the user pool: `cognito.user_pool.groups` of `@aws_oa/_0_auth_cognito/config.0.yaml`; the audience of the service template lists it too) and the sign-up policy `file-remote` that gives it (`doc_page_config.section.signUp.policyByName` of `@aws_oa/_doc_page_config/config.0.yaml`), each put in place by the ensure script of its sub-project.
- The icon of the tab is given out by the icon factory into `.doc-page/icon` (`@icon-factory/README.md`).

<a id="the-address"></a>**Its address.** A product placed has a generated address. Its own name, **`file-remote.{domain}`**, is a name below a domain attached to the deployment, given to the target of the product by the deployment service (`@react-doc/backend_remote/deploy/doc/remote-deploy-contract.md#addresses-and-domains`), asked through its maintenance door as the operator account:

```sh
cd {aws_oa}/_doc_page_deploy
python3 deploy_maintain.py call GET /overview --user-id {operator}        # the targets, the domains and their state
python3 deploy_maintain.py call POST /address/create --user-id {operator} \
  --args '{"host": "file-remote.{domain}", "endpoint": {"kind": "target", "targetId": "{the target of the product}"}}'
```

The address leads to the way in for whoever is not signed in, and to the portal Files after; the generated address keeps working beside it. Public links keep the generated address of the place of Shared.

## Run and test

```sh
launch-dev file-remote-local     # everything in memory, a real agent on a sample folder (45281)
launch-dev file-remote           # the package's page against it (45282)

cd package && npm test           # the pure parts and the stores, each against a made-up service

cd package/bench && npx vite --port 45286     # the Files UI alone; ?manage=1: the portal Manage (files.md#the-bench)
```
