<!-- The backend of file-remote on AWS: what it is made of, what the provider answers itself and what it asks an agent, connections (the row and the copy of the agent, the places of the version before taken up), how an agent is given a credential, public links, the scripts in the order of a deployment, deploying the version of connections, what no script here makes, the tests. Code: /backend_aws. The rows and the apis: file-remote-data.md. Parent: file-remote.md. -->

# The backend on AWS

The backend is a **provider** of the backend service subsystem of the deployment (`@aws_oa/_doc_page_service`): one Lambda function running a service script of react-doc. It has no address of its own. A page asks the subsystem, the subsystem checks who asks and hands the call to the function as the instance of that account.

```text
 a page, the app (signed in)  the backend service subsystem          the provider (one function)
   POST /api/call   ───►      the account, its instance (a space)  ───►  file_service.py   the apis
                              the api, its parameters                    file_space.py     the logic
 an agent, a link             POST /public/api/call                        │
   (no account)     ───►      an api that says it is public        ───►   ├─ the table    (rows of spaces and agents)
                                                                           ├─ the bucket   (bytes on their way)
                                                                           ├─ a queue per agent   ──►  the agent at home
                                                                           └─ sts: a credential for an agent
```

It is a sub-project of the deployment that lives in this repository, not in aws_oa: it finds aws_oa by `AWS_OA_DIR`, or `aws_oa_dir` of the git-ignored `backend_aws/config.0.yaml` (`aws_oa_dir.py`), and is named, configured and deployed by aws_oa's rules (`@aws_oa/doc/aws_oa.md`).

## What is made

Every name is `{prefix}--{resource}`, the prefix in `config.yaml` (`name_prefix`, the deployment's in `config.0.yaml`).

| resource | name | what for |
| --- | --- | --- |
| a table | `--data` | the rows of every space (agents, connections, drives, bookmarks, links, uploads begun) and of every agent (its state, the results of its tasks, its jobs). No index; rows with `expireAt` end by themselves |
| a bucket | `--content` | everything below `stage/{agentId}/`: bytes on their way, both ways, removed after a day. Private; read and written only by signed addresses (CORS: GET, HEAD, PUT from any origin) |
| a function, its role | `--provider`, `--provider-role` | the provider |
| a role | `--agent-role` | what an agent is given a credential of (below). Trusted to the provider role alone |
| a queue per agent | `--agent-{agentId}` | the tasks of one agent. Made by the provider when the agent is made, removed with it |
| a group of the user pool | `product-file-remote` | who may hold a space (the audience of the template) |

Nothing costs while nobody asks: a table billed per request, a bucket that empties itself, a function, queues.

## The provider

**One instance is one space** (the template says `instance.mode: single`). The script (`backend/file_service.py`) holds no logic: each api makes the `Space` of the instance (`backend/file_space.py`, START READING HERE) and asks it. `Space` knows no platform: it works on the table and the bucket of `protocol/file_cloud.py` and on a platform adapter for the queues and the credentials (`backend/file_platform_aws.py` on AWS, `file_store_local.py` in memory).

**What it answers itself**, from the table alone: the space (`spaceGet`), agents, connections and drives made, changed and removed (their agent is told, and need not be there), the folders of connections, bookmarks, public links (issued, changed, revoked), jobs (`jobGet`, `jobList`: the rows the agents write), and the signing of addresses of the bucket.

**What it asks the agent of a connection**: its server looked at now (`connectionCheck`), a folder of it looked into (`connectionLook`).

**What it asks the agent of a drive**: everything of the files. A list, a thing, counts, a text, a search, the bytes of files brought to the bucket, small pictures; and, for a drive that is editable, a folder made, a text written, a rename, copies, moves, deletes, an upload taken.

- **The access of the drive goes with every task** (`drive_ask`): the provider is the truth of what a drive is, and an agent keeps nothing of a drive it could get wrong. An agent is told of the drives bound to it (`driveBind`, and when it connects) only so that it can say whether each is reached.
- **A connection is a row, and a copy at its agent** (`connection_create`, `connection_set`, `connection_remove`). The row (`conn#`) is the truth of everything but the secret; the agent keeps the copy that carries the secret. The provider tells the agent at once (`connection_tell`: `connectionSet` with the row, and the password of the call where one was typed) and hands it every row when it connects. The password is in the task of that one tell and nowhere else: not in the row, not in the answer, not in a log; an agent that was away is told the connection without it, says `secretNeeded`, and the password is typed again. An agent that says it holds no such connection (`-3 connectionMissing`) is told of it and asked again, once (`agent_data_healed`). A connection a drive names is not removed (`-8 connectionInUse`) unless its drives go with it (`isDeep`); the connections of an agent go with the agent.
- **A drive of a connection is of the agent of that connection** (`access_arg`): an access is checked against the row of the connection it names (its kind, its agent), and `direct` of an smb drive is read from that row.
- **The places of the version before** (`connection_migrate`, `file-remote-data.md#the-version-before-network-places`): when an agent says connections it made itself from places (`state.connectionList`, `isTold: false`), reading the space (`space_get`), the agent connecting (`agent_connect`) or `connectionMigrate` gives each its row and makes the drives that named the place name the connection. An agent that says no connection is of the version before: its drives are left as they are, and no connection is made for it (`-4 agentOutdated`). `agentCall locationSet` and `locationRemove` are passed to the agent, and the row follows what an agent of this version answers (`connection_adopt`).
- **The provider is the gate of every change.** A drive is read only until its owner makes it editable (`driveSet` with `setting.isEditable`); every api that changes a drive asks `drive_editable_get` first, and a read-only drive answers `-8 driveReadOnly` before any agent is asked. Whether the agent can write where the drive lies is the agent's to say (`-8 accessReadOnly`).
- **A drive turned off is asked nothing.** Its owner turns a drive off without removing it (`driveSet` with `setting.isDisabled`): `drive_use_get` stands before every api that reads a drive, changes it or asks its agent for it (and before `drive_editable_get`), and `link_call` asks the same of the drive of a link, so a page and whoever holds a link are answered `-8 driveDisabled` before any agent is asked. The agent is told to let go of the drive (`driveUnbind`: it no longer looks at its folder) and of it again when it is turned on; `agentConnect` hands over the drives in use alone. Its row, its bookmarks and its links stay; `driveSet` and `driveRemove` work on it. **Jobs that run when a drive is turned off are not stopped**: the agent holds everything a job needs, so it ends as it would, and `jobCancel` stops it; only what is asked after the drive was turned off is refused.
- **A text goes through the bucket**, never through the queue (a queue takes 256 KB): `textWrite` puts it at `stage/{agentId}/write/{id}` (gzip), the task names it and says its sha256, and the provider removes it however the call ended. So a write that was given up is never done later.
- **An answer too long for a row comes through the bucket too** (`dataKey` of the result row): a folder of thousands of files is listed whole.
- **A large file is a job.** `fileUrlGet` hands the agent an id for each path; a file larger than `bring.inline_size_max` is brought by a job of that id, and the page watches it. `jobGet` signs the addresses of a file brought when it is read.
- **An upload is two calls**: `uploadBegin` keeps what the upload is of in a row (a day at most) and answers a signed address to put the bytes at; `uploadEnd` checks that they are there and asks the agent to take them (a job).
- **The waits** (`config.yaml: wait`) stay under what the subsystem waits for a provider (25 s).

## Asking an agent

```text
agent_ask(agent, op, params, wait)
  -> its state row older than 150 s?          -4 agentAway, at once
  -> a task signed with its secret            file_protocol.task_build
  -> into its queue
  -> its result row a#{agent} / task#{task}   read every 150 ms
  -> found: what the agent answered           { code, message, data }   (dataKey: read from the bucket, removed)
     not within wait: -4 agentTimeout
```

**How many at once.** While an agent works on a request, two functions of the deployment wait for it: the subsystem and this provider. An account of AWS is held to a number of functions at once for all it runs (a new account to **ten**, until more is asked for: Service Quotas, *Lambda, concurrent executions*), so there the sixth request of a moment is turned away: a 503 of the gateway, or `-4 providerUnreachable` when it is the provider that finds no room. Nothing of such a request was done. The page keeps below it and asks its reads again (`@file-access-smb/package/doc/files.md#the-seams-in-code`, `file-gate.js`); several people at once need the larger quota.

## The credential of an agent

An agent holds no key of AWS. It holds its id and its secret (in its join token), and asks the public api `agentConnect`, signed with the secret. The provider answers where its queue, the table and the bucket are, its connections (their rows: no secret), the drives bound to it, and **a credential for an hour**:

```text
the provider role ──sts:AssumeRole──► the agent role, with a SESSION POLICY naming only:
                                        its queue                       receive, delete, visibility
                                        the table, leading key a#{agent}
                                        the bucket, stage/{agent}/*
```

- The agent role says **which actions** any agent may do; the session policy says **which resources** this agent's are. A session may do only what both allow. No IAM user is made for an agent.
- The rows of a space (`s#…`: the secrets of agents, the connections, the links, the bookmarks) are reachable by no agent: an agent is handed its connections by the provider, and writes what it says of them in its own state row.
- A role assumed by a role lasts an hour at most: the agent asks again before it ends.

## Public links of a folder

The links are those of every service of the deployment (`@aws_oa/aws_utils/public_link_util.py`): rows of the space (scope: the drive), a validity and a revocation that hold at the next request. A link gives `read` always, and `deep` where its owner says so. Whoever holds a link asks `linkCall { token, api, params }` at the public door:

| a link asks | answered |
| --- | --- |
| `linkGet` | what it opens: the name of the folder, whether it is deep, when it ends, whether the agent is online. Nothing of the drive |
| `dirList`, `entryGet`, `fileUrlGet`, `thumbGet`, `textGet` | for the folder of the link: a path asked is of that folder, and none leaves it. A link that is not deep reads its own folder alone (`-8 linkNotDeep` below it: it sees the names of the folders in it, and enters none) |
| `dirCount`, `fileSearch` | a deep link: below its folder; a link that is not deep: `dirCount` refused, a search of its own folder alone |
| `jobGet` | the jobs the link itself began (a large file it asked for) |
| anything else | `-8 linkApiNotAllowed`: a link never changes anything |

The links of a drive go when the drive is removed. While a drive is turned off its links are kept and open nothing: every api a link asks, `linkGet` too, answers `-8 driveDisabled` (*this folder is not shared now*), and they open their folders again when the drive is turned on.

## Scripts, in the order of a deployment

Run from `backend_aws/` with the python of the deployment scripts and the repository of the deployment named:

```sh
export AWS_OA_DIR=/path/to/aws_oa          # or aws_oa_dir in config.0.yaml
PY=/opt/anaconda3/envs/wwf/bin/python3      # boto3, yaml; python 3.8 is enough

$PY ensure_architect.py                     # the group, the table, the bucket, the two roles, the function
$PY service_register.py                     # the template registered at the subsystem (who may use it: the first time only)
$PY space_manage.py agent-create raspi5     # an agent of the space: prints its join token
$PY space_manage.py connection-create "NAS" --agent raspi5 --kind smb --host 192.168.1.10 --user someone --password-ask
$PY space_manage.py drive-create "Data" --connection "NAS" --share Data --editable      # a file access point of it
$PY check_deploy.py                         # as one account: its agents, its connections, its drives listed, bytes through the bucket
$PY check_deploy.py --write DRIVE           # also a change made and undone in that drive
```

| script | what |
| --- | --- |
| `ensure_architect.py` | everything above, ensured; `--delete all` (asks a confirmation with today's date) removes it with every queue of an agent |
| `service_register.py` | registered or registered again; `--show`, `--pause`, `--resume`, `--terminate`, `--remove` |
| `space_manage.py` | the space of one account worked from this machine, through the maintenance door of the subsystem: agents, `agent-call`, connections (`connection-list`, `connection-create`, `connection-set`, `connection-check`, `connection-look`, `connection-remove [--deep]`: the password of an account typed at a prompt with `--password-ask`, and kept by the agent alone; `connection-migrate [--dry-run]`: the places of the version before taken up, printing what it did), drives (`drive-create --connection C [--share S] [--path P]`, or `--agent A --access JSON` for a folder of a machine; `drive-set` with `--off` and `--on` to turn one off and on again, `drive-list` saying which are off, `drive-check`, `drive-remove`, `ls`), `api`, `space-remove`. The account: `--user-id`, else `space.userId` of `product.0.yaml`, else its operator |
| `check_deploy.py` | the deployed backend checked as one account: its agents, its connections (listed with what their agents say; asked now where the agent keeps connections; the drives that still name a place of the version before said), its drives |
| `local_serve.py` | everything on one machine (below) |

### Deploying the version of connections

The agent first, then the provider, then the pages. Each step alone keeps every drive of the version before readable (`file-remote-data.md#the-version-before-network-places`: which mixes were checked), so a step may wait for the next.

```sh
# 1. the agent: its program sent again (data/ stays). it reads its file of the version before, turns its places
#    into connections (their passwords kept), and goes on answering the provider of the version before
python3 agent/agent_send.py raspi5 install
python3 agent/agent_send.py raspi5 status          # version 1.1.0; its connections, each "made from a place of the version before"

# 2. the provider (the function, with protocol/ beside it)
$PY ensure_architect.py
$PY service_register.py                             # the template declared again: the apis of connections

# 3. the places taken up: reading the space does it; said here, and checked
$PY space_manage.py connection-migrate --dry-run    # what it would do
$PY space_manage.py connection-migrate              # each connection its row, each drive naming its connection
$PY space_manage.py connection-list
$PY check_deploy.py

# 4. the pages (package/, the app)
```

| deployed so far | the drives of the version before |
| --- | --- |
| 1 alone | as before: the provider of the version before asks by the name of the place, and the agent answers it over its connection of that name. Direct mode as before (the agent still says its places) |
| 2 alone (the agent not yet updated) | as before: nothing is rewritten while the agent says no connection; a place is passed through by its name. No connection can be made for that agent (`-4 agentOutdated`) |
| 1 and 2 | taken up at the first read of the space (a page opened, `check_deploy.py`, `connection-migrate`): every drive names its connection, the password stays where it was. A page of the version before still reads `access.location` and still asks `locationList`, `locationSet`, `locationRemove` |
| back to the agent of the version before, after 1 | its file still says its places with their passwords (written beside the connections): it runs as before. Drives taken up meanwhile still carry the name of their place. Updated again, the agent makes its connections anew and takes the ids of the rows by their names |

**What no script here makes** (the deployment's own files): the role `product-file-remote` listed among the groups of the pool (`@aws_oa/_0_auth_cognito/config.0.yaml`; `ensure_architect.py` here makes the group itself), and the sign-up policy `file-remote` that gives it (`@aws_oa/_doc_page_config/config.0.yaml`: `signUp.policyByName`, written by that folder's `ensure_architect.py`). An account that existed before the product is given the role when it signs in at the product's way in, or in the app (the policy taken once); an operator may instead give it the allowance `service/file-remote` (`@aws_oa/_0_auth_cognito/user_allowance.py`).

## On one machine

`local_serve.py --seed` (`launch-dev file-remote-local`, port 45281): the subsystem in memory with the template registered (audience `account`: nobody signs in), the provider on a table, a bucket and queues in memory, and **a real agent in the same process** on a sample folder written into a temporary place (`sample_drive.py`): two drives of it (one editable, one read only), bookmarks, two public links whose keys it prints. An agent made in the portal Manage is started there too. A connection made there is asked for real: an smb, ftp or webdav server this machine reaches (a container: below), nfs where the machine has the library libnfs. The bucket is read and written at `/__object/content/{key}`. Run it with the python of the repository's `.venv` (`pyyaml boto3 smbprotocol pillow`).

## Tests

```sh
cd backend_aws && ../.venv/bin/python test.py      # script, migrate, policy, subsystem (about two minutes)
```

| item | what |
| --- | --- |
| `script` | the script behind the frame of a provider with **a real agent of this process** on the sample folder: every api and its refusals, a drive turned off and on again; **connections**: made of every kind with what is refused of each, checked, looked into, changed, their folders, removed while a drive names them and with their drives; a webdav connection asked whole through a small webdav server of the test (`sample_webdav.py`): a drive of it listed, read, written, uploaded to, copied to a folder of the machine and back, deleted; a wrong password, a server that is down, a password that is missing, an agent of the version before, an agent that is away, an agent that missed a connection; **no row, no answer and no line of the agent's log holds a password** (every answer of the test is looked at) (see the head of `test.py`) |
| `migrate` | the places of the version before taken up, in each order of a deployment: the provider of this version with an agent of the version before (nothing rewritten, a place passed through, `agentOutdated`); the agent updated on its file of the version before (its places become connections, the passwords kept; a task naming a place is answered; a provider that names no connection drops none); the provider taking them up (a row each, every drive naming its connection, once); an agent of the version before started on the file again, then updated again |
| `policy` | the session policy of a credential, and what a provider on AWS hands sts and sqs |
| `subsystem` | the script registered at the subsystem in memory: one space per account, another account reaches nothing, calls as a page and as anybody |

Nothing is made on AWS by the test; the deployed backend is checked by `check_deploy.py`.

**Against real servers** (containers on this desk, 2026-12-30; nothing of it is kept in the repository). Through the local stack, as a page asks: a connection made, checked, looked into, two file access points of it, a text written and written over, 3 MB uploaded and read back, a small picture, counts, a search, a rename, a folder copied to a folder of the machine and back, a copy within, a move between two access points, everything deleted; a wrong password (`accountRefused`), a password that is missing (`secretNeeded`), a host that is down (`hostUnreached`); the connection removed with its drives.

| kind | servers | where the agent ran |
| --- | --- | --- |
| smb | Samba (`dockurr/samba`): the shares of the account listed too | this desk (a process), and the agent's image |
| ftp | vsftpd (plain, and explicit tls with the session of the control connection asked again for the data; no MLSD: LIST read), Pure-FTPd (tls; two sessions at most: a file waits for the session of another), pyftpdlib (MLSD) | this desk, and the agent's image |
| webdav | Apache httpd `mod_dav`: http and https (a certificate of its own), basic and digest, and without an account | this desk, and the agent's image |
| nfs | NFS-Ganesha 4.3, versions 3 and 4, asked with libnfs 5.0.2 from a process that is not root | the agent's image alone (this desk has no libnfs: the agent says `notSupported` there, which was checked) |

The mixes of versions were run too: the tests of the version before (the 167 checks of its item `script`) against the provider of the version before with the agent of this version, and against the provider of this version with the agent of the version before.
