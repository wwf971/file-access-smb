<!-- The local agent of file-remote: what it is, its ops, its connections (the copy it keeps, their secrets, their state), how it reaches files (smb, ftp, webdav, nfs: each from user space; a folder of its machine) and what each kind needs installed, jobs, what it keeps (its file, and a file of the version before), how it is installed on a machine and sent there, how it is removed. Code: /agent. Parent: file-remote.md. -->

# The local agent

One process on a machine at home. It asks the storages of its network through **connections** (smb, ftp, webdav, nfs) and reads folders of its machine, and does what the provider asks through its queue. It opens every connection itself: nothing at home listens to the internet, and nothing is mounted on its machine.

```text
 AWS                                            the agent (agent_loop.py)
  its queue ───── a task, signed ─────►  the task loop ──► a pool of workers ──► Agent.op_run(op, params)
  the table ◄──── its result (a row) ───                                          │
  the table ◄──── its state, every minute       the beat                          ├─ agent_file.py   lists, texts, bytes, small pictures
  the table ◄──── the row of each job           agent_job.py: a thread per job    ├─ agent_job.py    copy, move, delete, bring, take
  the bucket ◄──► bytes on their way                                              └─ agent_access.py a folder of the machine | a connection:
                                                                                     agent_connection.py   which kind, its secret, its check
                                                                                     agent_access.py (smb), agent_access_ftp.py,
                                                                                     agent_access_webdav.py, agent_access_nfs.py
```

- **Every op is named in one table** (`Agent.OP_TABLE`) and is asked two ways, done the same way: a task of the provider (its signature checked), and the local api on the loopback address of the machine (`agent_http.py`: what `agent-host.sh op` and `agent_send.py` use).
- **The agent keeps nothing of a drive.** Every task that names a drive carries its access. The agent remembers the drives bound to it only to say whether each is reached (looked at every five minutes, and when a connection or a drive changes).
- **It keeps its connections**: the copy of the rows of the provider, and **the secret of each, which is kept nowhere else** (below).
- **A task that waited too long is not done**: five minutes for a read, two for a change (whoever asked has given up).

## Connections

`agent_connection.py`. A connection is how the agent reaches a storage: an address and an account (`file-remote-data.md#a-connection`). The provider keeps its row; the agent keeps a copy **with its secret** (`agent.yaml: connectionList`, each with `secret: { password }`).

| op | asked by | what |
| --- | --- | --- |
| `connectionSet { connection, secret? }` | the provider, when a connection is made or changed | the row taken into the copy; `secret { password }` replaces the password, absent: the one kept stays. The sessions kept of it are let go, and it is looked at |
| `connectionRemove { connectionId }` | the provider | let go, with its password |
| `connectionCheck { connectionId, connection? }` | a page (`connectionCheck`) | its server asked now, with a session of its own: `{ isReached, message, detail, shareList? }`. smb: the disks the account sees, asked of the server service of the host (the pipe `srvsvc`, `agent_smb_share.py`) |
| `connectionLook { connectionId, connection?, share?, path? }` | a page (`connectionLook`) | the folders of a folder of it, before a drive is made |
| at `agentConnect` | the agent, when it connects | its connections brought to what the provider says: one the provider told of before and no longer names is dropped; the secrets of the others are kept |

- **What it says of each** (its state row, `connectionList`): the row, `hasSecret` (never the secret), and a state: `ready`, `unreached` (with what the server said), `secretNeeded` (it has an account and no password is kept), `notSupported` (this machine lacks what the kind needs), `unknown` (not looked at yet). A connection is looked at when it is made or changed, and every five minutes.
- **A wrong password is not said to a server again and again**: a connection whose account was refused is not looked at by itself any more (it is asked when it is set again, or checked by its owner), the drives of it are said unreached without asking, and a request of a page that meets the refusal is answered from memory for twenty seconds. A server locks an account that keeps failing.
- **A connection without its secret** (the agent was away when the password was typed; a connection taken in from a file): every op of it answers `-4 driveUnreached` with `detail: secretNeeded`, and a page asks for the password.
- **The places of the version before.** A file `agent.yaml` of the version before says network places (`locationList`: smb alone, each with its password) and no connection. Read by this version, each place becomes a connection of kind smb (an id made then, its name and its password kept, `isTold: false` until the provider has its row), once. The places are written back beside the connections at every save, so an agent of the version before started on the file still finds them. A task whose access names a place by its name (`access.location`) is answered over the connection of that name, `locationList` / `locationSet` / `locationRemove` are answered over the smb connections, and the state still says `locationList`: a provider and a page of the version before work as before. What a provider of the version before answers a connect (no connection) drops none.

## How it reaches files

`agent_access.py`: one small interface (`list`, `stat`, `open_read` from an offset on, `read_range`, `write_stream`, `mkdir`, `rename`, `remove`, `rmdir`, `copy_file`, `is_same_volume`, `writable_why`), five ways. **Every way but `local` asks its server from user space**: nothing is mounted, so the agent runs in a plain container, without root.

| access | how | notes | the machine needs |
| --- | --- | --- | --- |
| `smb` | smb requests (the library smbprotocol) | a folder is listed with ONE request (sizes and times are what the folder answered); a file is read and written as a stream, never whole in memory; a copy on one share is done by the server itself; a move on one share is a rename | `pip install smbprotocol` (in `requirements.txt`) |
| `ftp` | the standard library (`ftplib`): plain, or explicit tls (`security: tls`: the control and the data connection, the data one going on with the tls session of the control one, as servers ask). Passive (the data connection goes to the host of the session, whatever address the server names), UTF-8 | a folder is listed with MLSD where the server has it (exact sizes, times in UTC), with LIST otherwise (the unix form and the form of Windows read; times to the minute, taken as UTC; a thing's own time by MDTM). A range is asked by REST. ONE session is kept per connection for what is short, made anew when it broke; a file on its way takes a session of its own (four at once; a server that takes no more sessions is waited for), so a large file never stands before a list. A move on one server is a rename; a copy passes through the agent | nothing |
| `webdav` | the standard library (`http.client`): http and https, an account by basic or digest authentication (learned from the first 401) | a folder is listed with ONE `PROPFIND` (depth 1); a range is asked by `Range`; a file is `PUT` with its length said ahead where it is known (a server may refuse a body in chunks), to a temporary name, then `MOVE`d over; `MKCOL`, `MOVE` (a rename), `COPY` (a copy on one server is done by the server itself), `DELETE` (a folder only when it is empty). Connections of http are kept and used again | nothing |
| `nfs` | the shared library **libnfs** of the system, loaded with `ctypes` when an nfs connection is first asked (`agent_access_nfs.py`): versions 3 and 4 | a folder is listed with the sizes and times the server answers with it; a file is read part by part from any offset; a move on one export is a rename. One context per export, asked one request after another; a context that failed (the lease of nfs 4 ended) is made anew and the request asked again. **No account**: the server sees the uid and gid of the agent's process and the address of its machine | the package `libnfs-utils` of debian / ubuntu (it brings `libnfs.so`; **the image of the agent installs it**). Optional: without it the agent runs, and says `capability.nfs.isSupported: false` with why. No module of python, nothing compiled |
| `local` | a folder of the machine. In a container the machine is seen below `/host` | read only unless the agent was installed with `host_mode: rw` (`-8 accessReadOnly` otherwise); `none`: no local drive | nothing |

- **What a server refuses is said one way**: nothing there (`-3 entryMissing`), refused (`-8 accessReadOnly`), something there already (`-8 targetExists`), and a connection that is not reached (`-4 driveUnreached`, `data.detail`: `hostUnreached`, `accountRefused`, `secretNeeded`, `notSupported`, `rootMissing`, `securityRefused`, `failed`).
- **A certificate is not checked** (ftp with tls, webdav over https): a disk at home signs its own. tls keeps the password and the bytes from whoever listens; it does not prove who the server is.
- **An nfs server that takes only ports below 1024** (the export option `secure`, the default of many) refuses the agent, which is not root in its container: the export is given `insecure` (Synology: *allow connections from non-privileged ports*).
- **Everything that goes through the interface works for every kind**: lists, counts, searches, texts, the bytes of files and large files as jobs, small pictures, uploads, copies and moves within and across kinds, deletes. Not through it, and so of smb alone: direct mode (the phone asks the share itself), and the list of shares of `connectionCheck`.

- **A file is written whole or not at all**: to a temporary name beside it (`.{name}.file-remote-{id}.tmp`, left out of every list), then renamed over it.
- **A text keeps what it was**: its encoding (UTF-8, UTF-16 with its mark, or gb18030 / shift_jis / big5 where a text without a mark is no UTF-8), its mark and its line endings. A page sees lines ended by `\n`.
- **Small pictures** (`thumbStage`, the library pillow): made once per state of a picture, kept in `data/cache/thumb/` for a week.

## Jobs

`agent_job.py`. A job has a thread of its own and a row (`a#{agentId} / job#{jobId}`) written when its state changes and at most once a second in between. Three jobs that change a disk run at once; the rest wait.

| kind | what |
| --- | --- |
| `bring` | a file larger than what a call brings, carried to the bucket in parts |
| `take` | a file a page uploaded, taken from the bucket to the drive, then removed from the bucket |
| `copy`, `move` | things into a folder, a folder with everything below it. A name that is taken: refused (said in `failList` with `reason: targetExists`), given a number, or replaced. A move on one disk is a rename; any other is a copy, then the removal of what was copied whole |
| `delete` | files and folders, a folder with everything in it |

A thing that cannot be done is said in the result and the rest goes on; a job ends `failed` when nothing of it was done. `jobCancel` is heard between two files and between two parts of a large one. Jobs running when the agent stops end `cancelled`.

## Direct mode

`agent_direct.py`: the access of a share sealed for the key of a phone (`file-remote-direct.md`). Refused unless the drive is of an smb connection that offers it (`isDirectOffered`).

## What it keeps

Everything lies beside its program, never under a user folder:

```text
{dir}/agent/, protocol/      the program
{dir}/data/agent.yaml        who it is (the parts of its join token), its connections WITH THEIR PASSWORDS
                             (connectionList; and locationList: the smb ones as the places of the version
                             before), the drives bound to it. readable by its owner alone
{dir}/data/api.token         the token of its local api
{dir}/data/cache/thumb/      small pictures
{dir}/data/log/              (run mode process)
```

## On its machine

`script-host/agent-host.sh` (in the folder of the agent): `install | start | stop | restart | status | log [N] | op NAME [JSON|-] | join TOKEN|- | uninstall`. `agent.env` says how it runs: `RUN_MODE` (container: docker, restarted unless stopped; process), `NAME`, `PORT` (its local api, on the loopback address), `HOST_MODE` (none | ro | rw).

`script-host/agent-clean.sh --dry-run | --yes` removes the agent whole: its container and image, then its folder. The agent mounts nothing, so nothing of a disk is below its folder; the script still refuses when something is mounted there.

## Sending an agent to its machine

`agent_send.py NAME COMMAND` works an agent by ssh (a key, never a password). `NAME` is a machine of `agent/config.yaml` / `config.0.yaml` (`agent_by_name`).

```sh
# an agent made in the space (the portal Manage, or space_manage.py agent-create NAME): its join token
python3 backend_aws/space_manage.py agent-token raspi5 | tail -1 | python3 agent/agent_send.py raspi5 install --token-stdin
python3 agent/agent_send.py raspi5 status
python3 agent/agent_send.py raspi5 log -n 50
python3 agent/agent_send.py raspi5 install        # its program sent again (an update): data/ stays, it connects by itself
```

A connection is made in the pages (the password typed there travels in the secret of the call and is kept in no row), or from a desk: `space_manage.py connection-create "NAS" --agent raspi5 --kind smb --host 192.168.1.10 --user … --password-ask`, then `space_manage.py drive-create "Data" --connection "NAS" --share Data`. `agent_send.py raspi5 status` says the connections of the agent and how each is.

**An update** (`agent_send.py NAME install`) sends the program again and builds its image: `data/` stays, so its connections and their passwords stay. The image is built on the machine of the agent, and installs libnfs from the package index of its system (a build that does not reach the index goes on without it: no nfs connection, everything else).

## Run it on one machine

`backend_aws/local_serve.py --seed` starts a real agent in its own process on a sample folder (`file-remote-backend.md#on-one-machine`); the tests of `backend_aws/test.py` run the same agent in memory (its webdav access against a small webdav server of the test; the kinds against real servers: `file-remote-backend.md#tests`). The agent has no tests of its own beside those.
