<!-- The data of file-remote on AWS and the contract of its three parts: the one table (its rows and keys), a connection and a drive (a file access point), the bucket, a task and its result, a job, the apis a page asks with their answers and refusals, the network places of the version before and how they are taken up. Code: /protocol/file_protocol.py. Parent: file-remote.md. -->

# The data on AWS, and the apis

One table, one bucket, one queue per agent. Their names: `{prefix}--data`, `{prefix}--content`, `{prefix}--agent-{agentId}` (`@aws_oa/doc/aws_oa.md#sub-project-namespace`).

## The table

Keys `pk` + `sk` (texts). Two kinds of partition: of a space (what its owner says), of an agent (what the agent writes).

| pk | sk | what | written by |
| --- | --- | --- | --- |
| `s#{serviceId}` | `space` | the space of an account | provider |
| `s#{serviceId}` | `agent#{agentId}` | an agent: name, secret, queue | provider |
| `s#{serviceId}` | `conn#{connectionId}` | a connection: how an agent reaches a storage (never its password) | provider |
| `s#{serviceId}` | `drive#{driveId}` | a drive (a file access point): name, agent, access, setting | provider |
| `s#{serviceId}` | `bookmark` | the bookmarks of the account, whole, with a version | provider |
| `s#{serviceId}` | `link#{driveId}#{linkId}` | a public link of a folder of a drive | provider |
| `lt#{sha256 of token}` | `token` | which link a token is | provider |
| `a#{agentId}` | `state` | what the agent last said of itself (its heartbeat) | agent |
| `a#{agentId}` | `task#{taskId}` | the result of a task, removed after an hour (`expireAt`) | agent |
| `a#{agentId}` | `job#{jobId}` | a job and how far it is, removed after a day (`expireAt`) | agent |

No row is of a file: a drive is asked of its agent every time.

```text
space   serviceId, ownerId, name, timeCreatedMs, connectionFolderList: [path]
          connectionFolderList   the virtual folders of connections made by hand (so an empty one exists);
                                 a folder also exists while a connection lies in it
connection   connectionId, agentId, name, folder, kind, …the fields of its kind, isDirectOffered, timeCreatedMs
          (below: a connection)                                                    NEVER A SECRET
drive   driveId, name, agentId, access, setting, timeCreatedMs
          access   { kind: smb | ftp | webdav | nfs, connectionId, share (smb), path } | { kind: local, path }
                   path of a connection: names joined by /, '' its root. never a password.
                   the version before: { kind: smb, location, share, path } (a place named by its name), kept
                   as it is until its agent says its connections; a drive taken up from it keeps location
                   beside connectionId (below: the version before)
          setting  { isEditable, isDisabled }       both false in a new drive: read only, in use
                   isDisabled: the drive is TURNED OFF by its owner. it is kept and listed, and asked nothing
                   until it is turned on again (below: a drive turned off)
agent   agentId, name, secret, queueUrl, timeCreatedMs
agent state    timeMs, version, label, host: { name, platform, python }, runMode, hostMode (none | ro | rw),
               capability: { smb, ftp, webdav, nfs: { isSupported, why }, local: { isSupported, isWritable, why },
                             thumb: { isSupported, why } }
                             a kind whose library the machine of the agent lacks says why (nfs: the library libnfs)
               connectionList: [{ …the connection as its row, hasSecret, isTold, state, message, timeMs }]
                             the copy the agent keeps, WITHOUT ITS SECRET. hasSecret: a password is kept.
                             isTold false: the agent made it itself from a place of the version before, and the
                             provider has no row of it yet. state: ready | secretNeeded | unreached | unknown |
                             notSupported, as the agent last looked (every five minutes, and when it changes)
               locationList: [{ name, host, port, user, domain, isDirectOffered, hasPassword }]
                             the version before: the smb connections as the places they were
               driveList: [{ driveId, state (ready | unreached), message }],
               jobCount: { running, waiting }
bookmark       itemList: [Bookmark], version (a number, one more at every write)
```

## A connection

**A connection** is how an agent reaches a storage: an address and an account. **A drive** (what a person reads as *a file access point*) is a folder reached through a connection, or a folder of the machine of an agent (`kind: local`, which needs no connection). One connection carries any number of drives: a host answers once, with one account, and each of its shares and folders may be a drive.

```text
kind     its fields                                                 its secret   a drive of it names
smb      host, port (445), user, domain                             password     share, path
ftp      host, port (21), user ('' = anonymous), security           password     path (from the root the server shows)
           security: none | tls (explicit tls: AUTH TLS on the port of ftp, the data protected too)
webdav   url (http:// or https://, the folder that is its root),    password     path (below the url)
           user ('' = no account)
nfs      host, export (the folder the server exports),              none         path (below the export)
           version (3 | 4; 3 unless said)
           the connection IS its export: nfs has no step between a server and a folder it gives out, and no
           account (the server sees the address of the agent's machine and the uid of its process)
also     name (1 to 64 characters), folder ('' or names joined by /, 5 deep at most: a virtual folder of the
         account's own tree of connections, nothing of a disk), isDirectOffered (smb alone: a phone on its network
         may ask the share itself, file-remote-direct.md; true unless said)
```

- **The row is the truth of everything but the secret.** So the connections are listed, moved among folders and exported while their agent is away.
- **The agent keeps a copy with the secret, which is kept nowhere else**: no row, no answer, no log, no export holds it. The password travels once, in the secret of the call that sets it (`connectionCreate`, `connectionSet`), inside the task to the agent.
- **The provider tells the agent** of a connection made, changed or removed, as it does of a drive: at once when the agent is there (`isAgentTold`), when it connects otherwise (`agentConnect` hands the agent its connections, without any secret). An agent that was away when a password was typed takes the connection up WITHOUT it: its state says `secretNeeded`, and the password is typed again.
- **A task names the connection** (`access.connectionId`) and the agent finds it in its copy. An agent that holds no such connection says so (`-3 connectionMissing`) and the provider tells it of the connection and asks again, once.
- **What a connection is not reached for** is said the same way everywhere: `state.state` of the connection, `detail` of `connectionCheck`, and `data.detail` of `-4 driveUnreached` of every api of a drive of it.

```text
detail            when
secretNeeded      it has an account (user) and its agent holds no password of it: typed again (connectionSet)
accountRefused    the server refused the account or its password
hostUnreached     nothing answers at its address
notSupported      the machine of the agent lacks what its kind needs (capability.{kind}.why)
rootMissing       the server answers, the folder named does not (a share, an export, the folder of a url)
securityRefused   the server does not take the security asked (ftp: tls)
failed            anything else: message says what the server said
```

- Limits: 100 connections a space (`limit.connectionCountMax`), a folder 5 deep, 200 folders made by hand.

## The bucket

Everything in it is on its way, and is removed by the bucket after a day.

| key | what | put by |
| --- | --- | --- |
| `stage/{agentId}/file/{sha1 of driveId + path}-{mtimeMs}-{size}/{name}` | the bytes of a file a page asked for. The key says which state of the file it is: bytes already there are not uploaded again | agent |
| `stage/{agentId}/thumb/{sha1}-{mtimeMs}-{size}-{px}.jpg` | a small picture of a picture | agent |
| `stage/{agentId}/write/{writeId}` | the text of a file on its way to the agent that writes it (gzip); removed when the write was answered | provider |
| `stage/{agentId}/upload/{uploadId}` | the bytes of a file a page uploads, put there by the page at a signed address | the page |
| `stage/{agentId}/result/{taskId}` | the answer of a task that is too long for a row (gzip json) | agent |

## A task and its result

```text
the provider                                        the agent
  task = { taskId, agentId, op, params, timeMs, sign }
  -> its queue                                        receives it (long polling), checks sign and agentId
                                                      does the op (file_protocol: OP_*)
  reads the row a#{agentId} / task#{taskId}  ◄──────  writes its result { code, message, data }
  (every 150 ms, up to the wait of the call)          (data over 200 KB: put in the bucket, the row names it: dataKey)
```

- An agent whose last heartbeat is older than 150 s is **away**: a call that waits is refused at once (`-4`, `data.reason: agentAway`); one that timed out answers `-4 agentTimeout`.
- **Connecting**: the agent asks the public api `agentConnect` (signed with its secret) and is answered where its queue, the table and the bucket are, its connections (their rows: no secret), the drives bound to it, and a credential for an hour that reaches only those.
- A change that waited more than two minutes in the queue is not done (whoever asked has given up).

## A job

```text
Job  { jobId, kind (bring | take | copy | move | delete), state (waiting | running | done | failed | cancelled),
       message, driveId, itemTotal, itemDone, byteTotal, byteDone, current (the path worked on),
       timeStartMs, timeEndMs, result }
       result   bring: { url, downloadUrl, expireMs, size, mtimeMs, name }          take: { entry, path }
                copy, move: { pathList (where each thing lies now), failList: [{ path, message, reason }] }
                delete: { failList: [{ path, message, reason }] }
```

- `jobId` is `{agentId}.{id}`: the provider reads its row without asking anybody.
- The agent writes the row when the state changes and at most once a second in between.
- A job that ends `done` may still name things it could not do (`failList`); it ends `failed` when nothing of it was done.
- `jobCancel` is heard between two files, and between two parts of a large one.

## The apis of the template `file-remote`

Every answer is `{ code, message, data }`; below, `->` is `data`. A page asks them through the backend service subsystem, as the one instance of its account. **A path** is of its drive: `/` between its names, none at either end, `""` the root of the drive.

```text
the space
  spaceGet()                                   -> { agentList: [Agent], driveList: [Drive], connectionList: [Connection],
                                                    connectionFolderList: [path], limit, timeMs }
      connectionFolderList: the folders made by hand alone (a page adds those its connections lie in)
agents
  agentCreate({ name })                        -> { agent, joinToken }
  agentSet({ agentId, name })                  -> { agent }
  agentJoinTokenGet({ agentId })               -> { joinToken }
  agentRemove({ agentId })                     -> {}         its queue and its connections too; refused while a drive
                                                             is bound to it
  agentCall({ agentId, op, params })           -> what the agent answered     a password goes in secret of the call; op one of
      agentInfo        {}                                       -> the state the agent says of itself
      settingSet       { label?, heartbeatSec? }
      lookList         { access, path? }                        -> { entryList: [{ name, isDir }], path }
                       the folders of a folder of the machine before a drive is chosen (access: { kind: local, path })
      connectionCheck  { connectionId }      connectionLook  { connectionId, share?, path? }
                       as the apis of those names answer; connectionSet and connectionRemove are NOT asked here
                       (-8 opNotAllowed): a connection is changed through its row, by the apis below
      locationList, locationSet, locationRemove                 the version before (below)
connections
  connectionCreate({ agentId, name, kind, folder?, …the fields of its kind, isDirectOffered? })
                                               -> { connection, isAgentTold, agentMessage }
      THE PASSWORD GOES IN THE SECRET OF THE CALL ({ password }), as agentCall's does; never in params (a
      parameter password is refused, -1). isAgentTold false: the agent was away; the row is written all the
      same, and agentMessage says that the password did not reach it. -4 agentOutdated: the agent is of a
      version that keeps no connection
  connectionSet({ connectionId, name?, folder?, …fields?, isDirectOffered?, kind?, agentId? })
                                               -> { connection, isAgentTold, agentMessage }
      what is absent stays. with a secret { password }: the password replaced. kind and agentId are not changed
      (said, they must be what they are; another is refused, -1): another connection is made
  connectionRemove({ connectionId, isDeep? })  -> {}         refused while a drive names it (-8 connectionInUse,
                                                             data.driveList: [{ driveId, name }]) unless isDeep: its
                                                             drives, and their links, go with it
  connectionCheck({ connectionId })            -> { isReached, message, detail, shareList? }
      its agent asks its server now, with a session of its own. detail: '' when reached, else as the table
      above. smb: shareList: [{ name }], the disks the account sees (left out where the host does not list them:
      message then says so)
  connectionLook({ connectionId, share?, path? })   -> { entryList: [{ name, isDir }], path, isMore }
      the folders and files of a folder of it, before a drive is made (2000 at most: isMore). smb: share names the
      share looked into (-1 shareNeeded without it: connectionCheck lists them)
  connectionFolderSet({ folderList })          -> { folderList }     the folders made by hand, written whole
  connectionMigrate({ isDryRun? })             -> { connectionList, driveList: [{ driveId, name, location, connectionId }],
                                                    skippedList: [{ driveId, name, location, why }], isDryRun }
      the places of the version before taken up (below); spaceGet does the same by itself
drives (file access points)
  driveCreate({ name, access, agentId?, setting? })   -> { drive, isAgentTold, agentMessage }
      agentId: needed for { kind: local }; a drive that names a connection is of the agent of the connection
      (another agent said: -8 agentDiffer). -3 connectionMissing; -1 for a kind that is not the connection's
  driveSet({ driveId, name?, setting?, access?, agentId? })   -> { drive, isAgentTold, agentMessage }
      setting: a patch (its keys replaced: isEditable, isDisabled). isAgentTold false: the agent was away; the
      row is written all the same, and the agent takes it up when it connects. it works on a drive that is
      turned off: that is how it is turned on again
  driveRemove({ driveId })                     -> {}         its links too; nothing of the disk is touched.
                                                             in use or turned off alike
  driveCheck({ driveId })                      -> { isReached, message, isWritable }       its root looked at by its agent now
a drive turned off (setting.isDisabled)
      every api below that names it (reading, changing, as the source or the target of entryCopy, uploadBegin
      and uploadEnd, driveCheck, directAccessGet) answers -8 driveDisabled before any agent is asked, and so
      does every api a public link of it asks (linkCall: linkGet too). its agent is told to let go of it
      (driveUnbind; an agent that connects is not handed it) and is told of it again when it is turned on.
      spaceGet lists it with state.state disabled and direct null. kept as they are: its row, its setting, its
      bookmarks, its public links (linkList, linkCreate, linkSet, linkRevoke, linkRemove answer as ever; the
      links open their folders again once it is on), an upload begun (uploadEnd is asked again once it is on).
      A JOB ALREADY RUNNING IS NOT STOPPED: a copy, a move, a delete, an upload being taken or a file being
      brought ends as it would (jobGet, jobList and jobCancel answer as ever: cancel it to stop it); nothing
      new is begun. THE GATE IS THE PROVIDER'S: a phone that asks the share itself (direct mode) was handed its
      access before, and stops when its page reads the space again (the page drops direct mode of a drive
      whose setting says isDisabled)
reading (a link asks these too, for its folder)
  dirList({ driveId, path?, cursor?, limit?, sort?, isReverse?, isHiddenShown? })
                                               -> { entryList: [Entry], cursor, total, path }
      folders first, then by sort: name (the default) | time | size | kind; limit 1000 unless said (5000 at most);
      names that begin with a dot and what a disk keeps for itself (@Recycle, .@__thumb, $RECYCLE.BIN,
      System Volume Information, Thumbs.db, desktop.ini) are left out unless isHiddenShown
  entryGet({ driveId, path })                  -> { entry }       -3 when nothing is there
  dirCount({ driveId, path?, nameList })       -> { countByName: { name: count | -1 } }
      how many things each folder named holds (40 folders at most; -1: not read)
  fileUrlGet({ driveId, pathList, isRefreshed? })
                                               -> { byPath: { path: { url, downloadUrl, expireMs, size, mtimeMs, name } | { jobId, size } | { code, message, data } } }
      url shows the file in a page; downloadUrl saves it (the same bytes, answered as an attachment with its name)
      a file up to bring.inline_size_max (16 MB) is in the bucket when the call answers; a larger one is a job
      (bring) whose result carries the url. 20 paths at most. isRefreshed: uploaded again whatever the bucket holds
  thumbGet({ driveId, pathList, px? })         -> { byPath: { path: { url, expireMs } | { code, message } } }
      a small jpeg of each picture (its longer side px: 256 unless said, 512 at most); 24 paths at most
  textGet({ driveId, path })                   -> { text, entry, encoding, isBomKept, lineEnding }
      a file that is text (UTF-8, or UTF-16 with its mark) up to text.size_max (2 MB): -8 notText, -10 textSizeMax
  fileSearch({ driveId, path?, query, limit? }) -> { hitList: [{ path, entry }], isMore, isPartial }
      the names below a folder holding the text, any case; the agent walks for 8 s at most (isPartial: it stopped)
changing (a drive that is in use and editable: setting.isEditable; refused otherwise, -8 driveReadOnly)
  folderCreate({ driveId, path })              -> { entry }       the folders above it that are missing too; -8 targetExists
  textWrite({ driveId, path, text, base?, isForced?, isNew? })   -> { entry }
      the file written whole. base: { mtimeMs, size } of the file as the page read it: another file on the disk
      answers -2 fileChanged with data.entry, unless isForced. isNew: -8 targetExists when something is there
  entryRename({ driveId, path, nameNew })      -> { entry, path }     -8 targetExists
  entryCopy({ itemList: [{ driveId, path }], to: { driveId, path }, isMove?, onExist? })   -> { jobId }
      into the folder `to`; every drive named is of ONE agent (-8 agentDiffer). onExist: refuse (the default:
      that thing is not done, and said in failList) | rename (a name with a number) | replace (files alone)
  entryDelete({ driveId, pathList })           -> { jobId }       a folder with everything in it; nothing is kept
  uploadBegin({ driveId, path, name, size })   -> { uploadId, url, method, headerByName }
      path: the folder. the page puts the bytes at url (upload.size_max: 5 GB)
  uploadEnd({ driveId, uploadId, onExist? })   -> { jobId }       the agent takes the bytes to the drive (take)
jobs
  jobGet({ jobIdList })                        -> { jobList: [Job] }      a job not found is left out
  jobList()                                    -> { jobList: [Job] }      those of the last day, the newest first
  jobCancel({ jobId })                         -> {}
bookmarks
  bookmarkGet()                                -> { itemList: [Bookmark], version }
  bookmarkSet({ itemList, versionBase })       -> { version }     -2 bookmarkChanged with data: { itemList, version }
direct mode
  directAccessGet({ driveId, publicKey })      -> { sealed: { key, iv, data }, algorithm }
      what a phone needs to ask the share itself, sealed for publicKey (file-remote-direct.md);
      -8 directNotOffered (the connection does not offer it, or the drive is no smb drive)
public links of a folder
  linkList({ driveId?, path? })                -> { linkList: [Link], describe }     of the space, a drive, or one folder
  linkCreate({ driveId, path, permissionList, expire, note? })    -> { link }
  linkSet({ driveId, linkId, permissionList?, expire?, note? })   -> { link }
  linkRevoke({ driveId, linkId })  linkRemove({ driveId, linkId })
      permissions: read (the folder: its files, and the names of its folders), deep (the folders below it too).
      a link carries key ({serviceId}.{token}): the shared page is opened at ?link={key}
answered to anybody (POST /public/api/call)
  linkCall({ token, api, params })             an api asked by a link, for the folder of the link:
      linkGet {}  -> { link: { name, isDeep, timeExpireMs, note: '' }, isAgentOnline }
      dirList, entryGet, dirCount, fileUrlGet, thumbGet, textGet, jobGet (the jobs the link began),
      fileSearch (a deep link alone): no driveId is given, and a path is of the folder of the link.
      a link that is not deep is refused every path below its folder (-8 linkNotDeep).
      a link of a drive that is turned off is refused everything (-8 driveDisabled) until it is on again
  agentConnect({ agentId, timeMs, nonce, sign })
      -> { serviceId, agentId, name, region, tableName, bucketName, queueUrl, credential, driveList, connectionList,
           heartbeatSec, timeMs }       connectionList: the rows of its connections (never a secret)

Agent     { agentId, name, timeCreatedMs, isOnline, timeSeenMs, state }
Connection  { connectionId, agentId, name, folder, kind, …the fields of its kind, isDirectOffered, timeCreatedMs,
              state: { state: ready | secretNeeded | unreached | unknown | notSupported, message, timeMs }, hasSecret }
            state     what its agent last said of it; unknown while the agent is away, or never tried. right after
                      connectionCreate / connectionSet: what the agent knows without asking the server (unknown,
                      secretNeeded, notSupported); the look at the server follows within seconds (connectionCheck asks now)
            hasSecret whether its agent keeps a password of it (false while the agent is away)
Drive     { driveId, name, agentId, access, setting, timeCreatedMs, isAgentOnline, isEditable, state, direct }
            access   as its row; an smb drive of a connection also says location: the name of its connection
                     (what the version before read there)
            setting  every key said: { isEditable, isDisabled }
            state    { state: ready | unreached | unknown, message } as its agent last said;
                     { state: disabled, message: '' } while it is turned off, whatever its agent says
            direct   null | { kind: smb, host, port, share, path, user, domain, isOffered }
                     where the share is on its own network, from the row of its smb connection: what a phone
                     probes (a link is never given it; null while the drive is turned off, and for every other kind)
            isEditable   what setting.isEditable says, also while it is turned off
Location  { name, host, port, user, domain, isDirectOffered, hasPassword }
Entry     { name, isDir, size, mtimeMs }           size 0 of a folder
Bookmark  { id, kind (folder | place), name, parentId ('' at the top), rank?, driveId?, path? }
            rank: a lexorank, given the first time a person orders it
Link      { linkId, token, key, target: { driveId, path }, permissionList, timeExpireMs, note, state, stateHistory }
```

## Refusals

| code | `data.reason` | when |
| --- | --- | --- |
| `-1` | | a parameter is missing or wrong (`nameBad`: a name with `/ \ : * ? " < > |`, or a path that leaves the drive) |
| `-2` | `fileChanged`, `bookmarkChanged` | what is written over is not what the page read; `data` carries what is there now |
| `-3` | `driveMissing`, `entryMissing`, `agentMissing`, `connectionMissing`, `linkMissing`, `jobMissing` | nothing is there |
| `-4` | `agentAway`, `agentTimeout` | the agent did not answer; nothing is done later |
| `-4` | `agentOutdated` | a connection is asked of an agent of a version that keeps none: it is updated first |
| `-4` | `driveUnreached` | the agent answers, the folder of the drive does not (`message` says what the disk said). For a drive of a connection `data.detail` says why (`secretNeeded`, `accountRefused`, `hostUnreached`, `notSupported`, …: *a connection*) |
| `-8` | `connectionInUse` | a connection that a drive names is removed without `isDeep` (`data.driveList`) |
| `-8` | `driveDisabled` | the drive is turned off (`setting.isDisabled`): to every api that reads it, changes it or asks its agent for it, and to every public link of it (whoever holds the link is told the folder is not shared now). Said before `driveReadOnly`, and before any agent is asked |
| `-8` | `driveReadOnly` | the drive is not editable |
| `-8` | `accessReadOnly` | the agent may not write where the drive lies (a `local` drive of an agent installed read only, an account of a place that may only read) |
| `-8` | `targetExists` | something lies at that path already (`data.path`) |
| `-8` | `notText`, `directNotOffered`, `agentDiffer`, `linkNotDeep`, `linkApiNotAllowed`, `opNotAllowed` | as each api says |
| `-10` | `data.limit` | a limit of the space or of a call (`driveCountMax`, `textSizeMax`, `uploadSizeMax`, …) |

## The version before: network places

Until this version an agent knew **network places** by their names (smb alone: a host and an account, kept at the agent) and a drive named one: `access: { kind: smb, location, share, path }`. A place is now an smb connection, and what was of a place is **answered still, for a transition** (an agent or a page of the version before must not break); it goes when no agent and no page of that version is left:

| of the version before | answered now |
| --- | --- |
| `agentCall locationList`, `locationSet`, `locationRemove` | by an agent of this version over its smb connections (a place is the connection of that name). `locationSet` makes or changes the connection, and the provider gives it its row; `locationRemove` is refused while a drive names it (`-8 locationUsed`) |
| `access.location` in what a page sends (`driveCreate`, `driveSet`) | taken: the smb connection of that agent and name, where it has a row; else kept as it is |
| `access.location` in a drive as answered | said for every smb drive of a connection: the name of its connection |
| `state.locationList` of an agent | said by an agent of this version: its smb connections |
| a task whose access names `location` | answered by an agent of this version: the smb connection of that name |

**Taken up, once**, by whichever part is updated:

- **An agent of this version reading a file of the version before** turns each place into a connection of kind smb (`connectionId` made then, its name and its password kept) and says them in its state (`isTold: false`). It keeps the places in its file beside them, so an agent of the version before started on the file again still finds them.
- **A provider of this version meeting such an agent** (when the space is read, when the agent connects, or by `connectionMigrate`) writes the row of each connection the agent made itself, under the id the agent made, and makes every drive that named the place name the connection: `access: { kind: smb, connectionId, location, share, path }` (`location` stays beside it: the name the place had, for an agent of the version before). Asked again, it finds nothing to do. An agent that made its connections anew under other ids (it was replaced by the version before for a while) is known by the names: no second row; the agent takes the id of the row and keeps its password.
- **Until the agent is updated** nothing is rewritten: a drive names its place, the task carries it as it is, and `direct` is read from `state.locationList`, as before. No connection is made for such an agent (`-4 agentOutdated`).

| deployed | the drives of the version before |
| --- | --- |
| the agent alone (a provider of the version before) | work as before: the agent answers the place by its name, and says its places. Checked: `test.py migrate` (the agent's side), and the provider and the tests of the version before run against the agent of this version |
| the provider alone (an agent of the version before) | work as before: nothing is rewritten, the place is passed through. Checked: `test.py migrate`, and the agent of the version before run against the provider of this version |
| both | taken up at the first read of the space: the drives name the connection, the password stays at the agent. Checked: `test.py migrate` |
