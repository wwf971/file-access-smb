<!-- The root document of file-remote: what it is, its concepts, its parts and how they work together. Details of each part are in the documents it points to. -->

# file-remote

The files of a network disk at home (asked by smb, ftp, webdav or nfs), or of a folder of a machine there, read and changed from anywhere: in a browser, and in an app on a phone. Nothing at home is opened to the internet: a **local agent** at home asks AWS what to do, and does it.

```text
 a browser, a phone, anywhere        AWS                                      home
┌──────────────────────┐   ┌───────────────────────────────┐   ┌──────────────────────────────┐
│ portal Files: drives,│   │ the backend service subsystem │   │ a local agent                │
│  tabs, bookmarks,    │──►│  (of the deployment)          │   │  asks a storage through a    │
│  viewers, an editor  │   │        │ carries each call    │   │  connection (smb, ftp,       │
│ portal Manage: the   │   │        ▼                      │   │  webdav, nfs), or reads a    │
│  agents, connections │   │ the provider (a function)     │   │  folder of its machine       │
│ portal Shared: a     │   │   the table: agents, drives,  │◄──│  answers every task: a list, │
│  folder by a link    │   │    links, bookmarks, results  │   │  bytes, a change             │
│ the app on a phone   │   │   the bucket: bytes on their  │◄──│  carries bytes to and from   │
│  (the portal Files)  │   │    way, both ways             │   │  the bucket                  │
└──────────┬───────────┘   │   a queue per agent ──────────────►  listens to its queue       │
           │               └───────────────────────────────┘   └──────────────────────────────┘
           │ direct mode: a phone on the network of the disk asks the disk itself   ▲
           └─────────────────────────── smb requests ───────────────────────────────┘
```

## Concepts

- **A space** is everything one account has here: its agents, its connections, its drives, its bookmarks, its public links. It is the one instance the account holds of the service template `file-remote`.
- **A local agent** is a program on a machine at home. It listens to **its own queue** for what AWS asks, and is managed from the portal Manage.
- **A connection** is how an agent reaches a storage: an address and an account (`file-remote-data.md#a-connection`). Its password is kept by its agent alone. One connection carries any number of file access points; connections lie in virtual folders of the account's own, and are saved as files and taken in again (without their passwords).

  | kind | reaches | a file access point of it is |
  | --- | --- | --- |
  | `smb` | a host and an account | a folder of one of its shares |
  | `ftp` | an ftp server and an account, plain or with tls | a folder of it |
  | `webdav` | the address of a folder of a webdav server (http or https), and an account | a folder below it |
  | `nfs` | an export of an nfs server (no account: the protocol has none) | a folder below it |

  Every kind is asked from user space: nothing is mounted on the machine of the agent.
- **A file access point** is a root folder an account reaches through one agent: a folder of a connection, or a folder of the agent's machine (which needs no connection). It is opened as a tile on Home. **In the code and in the contract it is a `drive`** (`driveId`, `driveCreate`, …: the word of every identifier), and the documents of the parts say *drive* where they speak of the contract. It names how it is reached, its **access**:

  | access | what | written |
  | --- | --- | --- |
  | `smb`, `ftp`, `webdav`, `nfs` | a folder reached through a connection of that kind (`connectionId`; smb: one of its shares) | where the account of the connection may |
  | `local` | a folder of the agent's machine | where the agent was installed to write its machine (`--host-mode rw`) |

  Until this version a connection was a *network place* (smb alone, known to its agent by a name) that a drive named: taken up as connections, once (`file-remote-data.md#the-version-before-network-places`).

- **Nothing of a drive is kept on AWS.** A list, the bytes of a file, a change: each is asked of the agent when a page asks it. The bucket is a place of transfer, emptied after a day.
- **A drive is read only, or editable** (`setting.isEditable`, off by default). Editable, a page makes folders and text files, uploads, renames, copies, moves and deletes.
- **A drive is in use, or turned off** (`setting.isDisabled`). Turned off, it is kept and listed with its name, its bookmarks and its public links, and asked nothing: no page reads it, on any device, and its links open nothing, until its owner turns it on again. It is made, turned off and removed in the portal Files (Home, in a browser and in the app) and in the portal Manage.
- **A job** is what an agent does that takes time: bringing a large file to the bucket, taking an uploaded one from it, copying, moving, deleting. A page is answered its id at once, and reads how far it is.
- **A public link** opens ONE folder of a drive to anyone holding it, without an account, read only, for the time its owner said: the folder alone (`read`), or the folders below it too (`deep`).
- **Bookmarks** are places an account marked (a drive and a path), gathered in folders that nest. They are kept with the space, so every device of the account has them.
- **Direct mode** (the app on a phone): a phone on the same network as a network disk asks the disk itself, by smb requests (an smb connection that offers it), and nothing goes through AWS. It turns itself on when the disk answers, and off by a switch (`file-remote-direct.md`).

## What happens

**A page lists a folder, reads a text, makes a folder, renames**: the provider signs a task into the queue of the drive's agent and waits for its result (a row the agent writes). The agent does it and answers.

**A page shows a picture or opens a file**: the agent uploads its bytes to the bucket and the page is given a signed address. A small file is there within the call; a large one is a job (`bring`) the page watches.

**A page uploads a file**: the page is given a signed address of the bucket and puts the bytes there; then the agent takes them from the bucket to the drive (a job, `take`).

**A page copies, moves or deletes**: a job of the agent, which says how far it is in its row.

**An agent is away**: every call that needs it is refused at once (`-4 agentAway`), and the page says so.

## The parts

| folder | what | document |
| --- | --- | --- |
| `protocol/` | what the provider and the agent agree on: the rows, a connection and its kinds, a task and its signature, the ops of an agent; the table, a queue and the bucket as one interface (on AWS, and in memory) | `file-remote-data.md` |
| `backend_aws/` | the provider on AWS: a service script behind the frame of the backend service subsystem, its ensure, register, check and local scripts; the product (`product.yaml`) | `file-remote-backend.md` |
| `agent/` | the local agent: its code, its image, the scripts on its machine, and the script that sends it there | `file-remote-agent.md` |
| `package/` | the react-doc package `file-remote`: the portals Files, Manage and Shared | `package/doc/README.md` |
| `mobile-capacitor/` | the portal Files as an Android app, with sign-in and direct mode | `mobile-capacitor.md`, `file-remote-direct.md` |
| `legacy/` | the earlier implementation (Flask, PostgreSQL, a service on the home server reached through a reverse proxy). Nothing here uses it | `legacy/doc/file-access-smb.md` |

## Who may what

- A page asks as the account signed in; everything is kept per space, so no account reaches another's.
- **A task is signed** (hmac) with a secret only the provider and that agent hold: an agent does only what the provider asked of it.
- **An agent holds no key of AWS.** It asks the provider (signed with its secret) for a credential that lasts an hour and reaches only its own queue, its own rows and its own objects.
- **The password of a connection stays at its agent**: no row, no log, no answer, no file a connection is saved as holds it. It is typed where the connection is made (or taken in from a file), travels once in the secret of that call, and is typed again when the agent was away. The one exception is direct mode, where its owner allows it for an smb connection: the agent seals the password for a key the phone made a moment ago, and nothing on the way can read it (`file-remote-direct.md`).
- A public link gives reading one folder, nothing else, and never a change.

## Run it on one machine

`backend_aws/local_serve.py --seed` runs everything in memory: the backend service subsystem, the provider, and a real agent on a sample folder in a temporary place. `launch-dev file-remote-local` starts it, `launch-dev file-remote` serves the package's page against it.
