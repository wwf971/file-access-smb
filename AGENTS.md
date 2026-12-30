# Agent guide: file-remote

This repository reads and changes the files of a network disk (smb, ftp, webdav, nfs) or a folder at home, from anywhere, in a browser and in an app on a phone. Paths below are of this folder. Its parts change together:

| folder | what | read |
| --- | --- | --- |
| `protocol/` | what the provider and the agent agree on (the rows of the table, tasks, ops, jobs), and the table, a queue and the bucket as one interface | `doc/file-remote-data.md` |
| `backend_aws/` | the provider on AWS: a sub-project of the deployment whose repository is aws_oa, living outside it; `product.yaml`, `page-id.yaml` | `doc/file-remote-backend.md` |
| `agent/` | the local agent that runs at home | `doc/file-remote-agent.md` |
| `package/` | the react-doc package `file-remote`: the portals Files, Manage and Shared | `package/doc/README.md`, `package/doc/files.md` |
| `mobile-capacitor/` | the portal Files as an Android app: sign-in, direct mode, the phone's pictures, films and sound by kind and source, the apk | `doc/mobile-capacitor.md`, `doc/file-remote-direct.md` |
| `legacy/` | the earlier implementation (file-access-smb). Nothing here uses it; the service still running on the home server is deployed from a copy of its own | `legacy/doc/file-access-smb.md` |

Read `doc/file-remote.md` first (the concepts and how the parts work together), then the document of the part you change.

## The rules

- **`doc/file-remote-data.md` is the contract of every part.** A row, a key, an op or an api that changes there changes in `protocol/`, the provider, the agent, the api module of the package (`package/comp-mdx/file/file-api.js`, the ONE place the api names are written on the page side) and the direct source of the app, in the same change.
- **The portal Files asks every file through a source** (`package/comp-mdx/file/file-source.js`): the cloud source, or the direct one of the app. A function added to one is added to the other, and to the document of the seam.
- **What the place the portal runs in gives it is a host** (`package/comp-mdx/file/file-host.js`): a doc page in a browser and the app hand one object of the same shape. Nothing of a device is written into the package.
- **AWS changes only through the scripts of `backend_aws/`** (`ensure_architect.py`, `service_register.py`, `space_manage.py`), never a one-off call; calls that only read are fine. Names of resources follow `@aws_oa/doc/aws_oa.md` (`{prefix}--{resource}`). Deploying waits for the user's go.
- **Nothing of a drive is kept on AWS.** No row is of a file; the bucket is a place of transfer, emptied after a day. Do not add a table of files.
- **The words.** A **connection** is how an agent reaches a storage (an address, an account); a **file access point** is a folder reached through one, opened as a tile on Home. In the code and in the contract a file access point is a `drive` (`driveId`: no identifier is renamed); what a person reads says *file access point* and *connection*. *Place* and *location* are of the version before (`doc/file-remote-data.md#the-version-before-network-places`): no person reads them any more.
- **The secret of a connection (its password) stays at the agent**: no row, no log, no answer, no export holds it. It travels once, in the secret of the call that sets it. The one way out is direct mode, sealed for a key of the phone, where its owner offers it for the smb connection (`doc/file-remote-direct.md`).
- **A connection is asked from user space**, never through a mount of the machine: smb requests, ftp, webdav, nfs by a library (`doc/file-remote-agent.md#how-it-reaches-files`). A kind added is one class with the interface of `agent/agent_access.py`, a row of the table of `agent/agent_connection.py`, and its fields in `protocol/file_protocol.py`.
- **A drive is read only until its owner makes it editable; a public link never changes anything.** The provider is the gate: every api that changes a drive checks it before an agent is asked.
- **A delete is final** (nothing here keeps what was deleted): every dialog that deletes says so.
- **Never write to the NAS through a mount of the home server's system** (its cifs mounts): the agent asks a share by smb requests from user space, and every other kind of connection the same way.
- The UI is drawn with react-comp-misc's Material UI kit (`@react-comp-misc/mui/README.md#which-component`); what the kit lacks is added there, general. Public links are the package public-link's panel and dialogs.
- Every answer is `{ code, message, data }`; ids are random 0-9 a-z; a time shown carries its zone.

## Run and test

```sh
launch-dev file-remote-local     # everything in memory, a real agent on a sample folder (45281)
launch-dev file-remote           # the package's page against it (45282)

cd package && npm test           # the page side: pure parts and stores, against made-up services
```

`.venv`, at the root of the repository, is a python of this desk with `pyyaml boto3 smbprotocol pillow` (`python3 -m venv .venv && .venv/bin/pip install …`): what the local stack and the tests of the agent run with. An nfs connection needs the shared library libnfs of the system besides (none on this desk: the agent says so, and the tests take it either way). The tests of `backend_aws/` and `agent/`: the documents of those parts.
