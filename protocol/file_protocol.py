# what the two sides of file-remote agree on: the provider on aws (../backend_aws) and the
# local agent (../agent). the rows of the one table and their keys, the keys of the bucket,
# a task and its signature, a job, the names of the ops of an agent, paths and names.
# design: ../doc/file-remote-data.md.
#
# standalone: the standard library only. zipped into the lambda at the top level, and sent
# to the machine of an agent beside its code.
#
# START READING HERE: the table.
#
#   pk                  sk                        what                                     written by
#   s#{serviceId}       space                     the space of an account (one instance)   provider
#   s#{serviceId}       agent#{agentId}           an agent: its name, its secret, its queue provider
#   s#{serviceId}       conn#{connectionId}       a connection: how an agent reaches a storage provider
#                                                 (an address, an account; NEVER its password)
#   s#{serviceId}       drive#{driveId}           a drive (a file access point): its name, agent, access, setting provider
#   s#{serviceId}       bookmark                  the bookmarks of the account, whole      provider
#   s#{serviceId}       link#{driveId}#{linkId}   a public link of a folder (LinkBook)     provider
#   lt#{sha256}         token                     the link of a token (LinkBook)           provider
#   a#{agentId}         state                     what the agent last said of itself       agent
#   a#{agentId}         task#{taskId}             the result of a task, until it expires   agent
#   a#{agentId}         job#{jobId}               a job and how far it is (a day)          agent
#
# no row is of a file: a drive is asked of its agent every time.
#
# the bucket (everything below stage/ is removed by the bucket after a day):
#   stage/{agentId}/file/{digest}-{mtimeMs}-{size}/{name}   the bytes of a file on their way to a page   agent
#   stage/{agentId}/thumb/{digest}-{mtimeMs}-{size}-{px}.jpg   a small picture of a picture             agent
#   stage/{agentId}/write/{writeId}        the text of a file on its way to the agent (gzip)          provider
#   stage/{agentId}/upload/{uploadId}      the bytes of a file a page uploads                         the page
#   stage/{agentId}/result/{taskId}        the answer of a task too long for a row (gzip json)        agent
#
# an agent may write the partition a#{its id} and the objects below stage/{its id}/, and
# nothing else (the session policy of its credential).

import base64
import hashlib
import hmac
import json
import secrets
import string
import unicodedata

PROTOCOL_VERSION = 1

ID_CHARS = string.digits + string.ascii_lowercase
ID_LENGTH = 12
SECRET_LENGTH = 40

# the table has no index (file_cloud.py reads these)
INDEX_LIST = []
GSI_INCLUDE_LIST = []

SK_SPACE = "space"
SK_STATE = "state"
SK_BOOKMARK = "bookmark"
SK_AGENT_PREFIX = "agent#"
SK_DRIVE_PREFIX = "drive#"
SK_CONN_PREFIX = "conn#"
SK_TASK_PREFIX = "task#"
SK_JOB_PREFIX = "job#"

# how an agent reaches the folder of a drive (drive.access.kind). every kind but local goes through a
# CONNECTION (connectionId): how the agent reaches a storage, kept as a row without its password
ACCESS_SMB = "smb"        # a folder of a share of a host, asked by smb requests (nothing mounted)
ACCESS_FTP = "ftp"        # a folder of an ftp server (plain, or explicit tls)
ACCESS_WEBDAV = "webdav"  # a folder below the address of a webdav server (http or https)
ACCESS_NFS = "nfs"        # a folder of an export of an nfs server, asked from user space (nothing mounted)
ACCESS_LOCAL = "local"    # a folder of the machine of the agent: no connection
ACCESS_KIND_LIST = [ACCESS_SMB, ACCESS_FTP, ACCESS_WEBDAV, ACCESS_NFS, ACCESS_LOCAL]

# ---- a connection: how an agent reaches a storage (doc/file-remote-data.md#a-connection) ----
#   kind smb      host, port (445), user, domain                   secret: password    a drive names: share, path
#   kind ftp      host, port (21), user, security (none | tls)     secret: password    a drive names: path
#   kind webdav   url (http:// or https://, the folder that is its root), user   secret: password   a drive names: path
#   kind nfs      host, export (the folder the server exports), version (3 | 4)  no account         a drive names: path
CONNECTION_KIND_LIST = [ACCESS_SMB, ACCESS_FTP, ACCESS_WEBDAV, ACCESS_NFS]
FTP_SECURITY_NONE = "none"
FTP_SECURITY_TLS = "tls"    # explicit tls (AUTH TLS on the port of ftp), the data protected too
FTP_SECURITY_LIST = [FTP_SECURITY_NONE, FTP_SECURITY_TLS]
NFS_VERSION_LIST = [3, 4]
CONNECTION_PORT_DEFAULT_BY_KIND = {ACCESS_SMB: 445, ACCESS_FTP: 21}
# the fields of a connection, by kind, in the order they are said (the secret is none of them)
CONNECTION_FIELD_BY_KIND = {
    ACCESS_SMB: ["host", "port", "user", "domain"],
    ACCESS_FTP: ["host", "port", "user", "security"],
    ACCESS_WEBDAV: ["url", "user"],
    ACCESS_NFS: ["host", "export", "version"],
}
CONNECTION_FIELD_LIST = ["host", "port", "user", "domain", "security", "url", "export", "version"]
CONNECTION_NAME_LENGTH_MAX = 64
CONNECTION_FOLDER_DEPTH_MAX = 5
CONNECTION_COUNT_MAX_DEFAULT = 100
CONNECTION_FOLDER_COUNT_MAX = 200

# what an agent last said of a connection (connection.state.state)
CONNECTION_READY = "ready"
CONNECTION_SECRET_NEEDED = "secretNeeded"     # it has an account and the agent holds no password of it
CONNECTION_UNREACHED = "unreached"            # the host does not answer, the account is refused, …: message says what
CONNECTION_UNKNOWN = "unknown"                # the agent is away, or never tried
CONNECTION_NOT_SUPPORTED = "notSupported"     # the machine of the agent lacks what this kind needs (capability.{kind}.why)

# why a connection is not reached (detail of connectionCheck, data.detail of -4 driveUnreached)
DETAIL_SECRET_NEEDED = "secretNeeded"
DETAIL_ACCOUNT_REFUSED = "accountRefused"     # the server refused the account or its password
DETAIL_HOST_UNREACHED = "hostUnreached"       # nothing answers at that address
DETAIL_NOT_SUPPORTED = "notSupported"
DETAIL_ROOT_MISSING = "rootMissing"           # the server answers, the folder named does not (a share, an export, the folder of a url)
DETAIL_SECURITY_REFUSED = "securityRefused"   # the server does not take the security asked (ftp: tls)
DETAIL_FAILED = "failed"                      # anything else: message says what the server said

# how the machine of an agent is seen by an agent that runs in a container
HOST_MODE_NONE = "none"   # not at all: no local drive
HOST_MODE_RO = "ro"       # read only
HOST_MODE_RW = "rw"       # read and written
HOST_MODE_LIST = [HOST_MODE_NONE, HOST_MODE_RO, HOST_MODE_RW]

DRIVE_READY = "ready"
DRIVE_UNREACHED = "unreached"
DRIVE_UNKNOWN = "unknown"
DRIVE_DISABLED = "disabled"   # turned off by its owner (setting.isDisabled): said by the provider, never by an agent

SORT_NAME = "name"
SORT_TIME = "time"
SORT_SIZE = "size"
SORT_KIND = "kind"
SORT_LIST = [SORT_NAME, SORT_TIME, SORT_SIZE, SORT_KIND]

# ---- a job: what an agent does that takes time (doc/file-remote-data.md#a-job) ----
JOB_BRING = "bring"      # a file of a drive brought to the bucket, for a page to read
JOB_TAKE = "take"        # a file a page uploaded taken from the bucket to a drive
JOB_COPY = "copy"
JOB_MOVE = "move"
JOB_DELETE = "delete"
JOB_KIND_LIST = [JOB_BRING, JOB_TAKE, JOB_COPY, JOB_MOVE, JOB_DELETE]
JOB_WAITING = "waiting"
JOB_RUNNING = "running"
JOB_DONE = "done"
JOB_FAILED = "failed"
JOB_CANCELLED = "cancelled"
JOB_STATE_END_LIST = [JOB_DONE, JOB_FAILED, JOB_CANCELLED]
JOB_KEEP_SEC = 86400
# how many things a job could not do its row lists (its message counts all of them)
JOB_FAIL_LIST_MAX = 100
JOB_PATH_LIST_MAX = 200

ON_EXIST_REFUSE = "refuse"     # that thing is not done, and said in failList
ON_EXIST_RENAME = "rename"     # a name with a number: "name (2).txt"
ON_EXIST_REPLACE = "replace"   # a file over a file; a folder into a folder
ON_EXIST_LIST = [ON_EXIST_REFUSE, ON_EXIST_RENAME, ON_EXIST_REPLACE]

# what a name of a file or a folder may not hold: what no disk takes
NAME_CHAR_FORBIDDEN = '/\\:*?"<>|'
# what a list leaves out unless asked: names that begin with a dot, and what a disk keeps for itself
NAME_HIDDEN_LIST = ["@recycle", "@recently-snapshot", "#recycle", ".@__thumb", "$recycle.bin", "system volume information", "thumbs.db", "desktop.ini"]

REASON_AGENT_AWAY = "agentAway"
REASON_AGENT_TIMEOUT = "agentTimeout"
REASON_AGENT_OUTDATED = "agentOutdated"
REASON_SIGN_WRONG = "signWrong"
REASON_DRIVE_MISSING = "driveMissing"
REASON_DRIVE_UNREACHED = "driveUnreached"   # the agent answers, the folder of the drive does not
REASON_DRIVE_READ_ONLY = "driveReadOnly"    # the drive is not editable: nothing of it is changed
REASON_DRIVE_DISABLED = "driveDisabled"     # the drive is turned off: nothing of it is read or changed, by a page or by a link
REASON_ACCESS_READ_ONLY = "accessReadOnly"  # the agent may not write where the drive lies
REASON_ENTRY_MISSING = "entryMissing"
REASON_TARGET_EXISTS = "targetExists"
REASON_NAME_BAD = "nameBad"
REASON_NOT_TEXT = "notText"                 # the file is no text a page shows and writes
REASON_NOT_FILE = "notFile"                 # a folder where a file is asked
REASON_NOT_DIR = "notDir"
REASON_FILE_CHANGED = "fileChanged"         # the file on the disk is not the one the page read (base)
REASON_TEXT_GONE = "textGone"               # the text of a write is no longer in the bucket: whoever asked gave up
REASON_UPLOAD_GONE = "uploadGone"           # the bytes of an upload are not in the bucket
REASON_DIRECT_NOT_OFFERED = "directNotOffered"
REASON_AGENT_DIFFER = "agentDiffer"         # a copy names drives of more than one agent
REASON_JOB_MISSING = "jobMissing"
REASON_LOCATION_UNKNOWN = "locationUnknown"
REASON_LOCATION_USED = "locationUsed"
REASON_CONNECTION_MISSING = "connectionMissing"
REASON_CONNECTION_IN_USE = "connectionInUse"   # a drive names the connection (data.driveList)

# ---- the ops of an agent: asked by a task of the provider, or at its local api ----
# of the agent itself
OP_AGENT_INFO = "agentInfo"            # {}                                    -> the state the agent says of itself
OP_SETTING_SET = "settingSet"          # { label?, heartbeatSec? }
OP_CREDENTIAL_REFRESH = "credentialRefresh"   # {}  the drives bound to it changed: connect again
# its connections: the copy the agent keeps of the rows of the provider, WITH their secrets (kept nowhere else)
OP_CONNECTION_SET = "connectionSet"        # { connection, secret? }           -> { connection }
                                           #   connection: the row (no secret). secret { password }: replaced; absent: the one kept stays
OP_CONNECTION_REMOVE = "connectionRemove"  # { connectionId }
OP_CONNECTION_CHECK = "connectionCheck"    # { connectionId, connection? }     -> { isReached, message, detail, shareList? }
OP_CONNECTION_LOOK = "connectionLook"      # { connectionId, connection?, share?, path? } -> { entryList: [{ name, isDir }], path, isMore }
                                           #   connection (the row): taken up first when said, so an agent that missed it answers
# THE VERSION BEFORE (kept answered for a transition): a network place was an smb connection known by its name.
# a new agent answers them over its connections of kind smb
OP_LOCATION_LIST = "locationList"      # {}                                    -> { locationList: [Location] }
OP_LOCATION_SET = "locationSet"        # { name, host, port?, user, password?, domain?, isDirectOffered? } -> { location, connection }
OP_LOCATION_REMOVE = "locationRemove"  # { name }                              -> { connectionId }
# looking around before a drive is chosen: a folder of the machine ({ kind: local }); connectionLook for a connection
OP_LOOK_LIST = "lookList"              # { access, path? }                     -> { entryList: [{ name, isDir }], path }
# drives
OP_DRIVE_BIND = "driveBind"            # { drive: { driveId, name, access, setting } }   bound, or its binding changed
OP_DRIVE_UNBIND = "driveUnbind"        # { driveId }
OP_DRIVE_CHECK = "driveCheck"          # { driveId }                           -> { isReached, message, isWritable }
# reading
OP_DIR_LIST = "dirList"                # { driveId, path, offset, limit, sort, isReverse, isHiddenShown } -> { entryList, total, path }
OP_ENTRY_GET = "entryGet"              # { driveId, path }                     -> { entry }
OP_DIR_COUNT = "dirCount"              # { driveId, path, nameList }           -> { countByName }
OP_FILE_STAGE = "fileStage"            # { driveId, pathList, isRefreshed, inlineSizeMax, jobIdByPath, linkId? }
                                       #   -> { byPath: { path: { key, size, mtimeMs, name } | { jobId, size } | { code, message, data } } }
                                       #   a file larger than inlineSizeMax is a job (bring) with the id the provider chose
OP_THUMB_STAGE = "thumbStage"          # { driveId, pathList, px }             -> { byPath: { path: { key } | { code, message } } }
OP_TEXT_GET = "textGet"                # { driveId, path, sizeMax }            -> { text, entry, encoding, isBomKept, lineEnding }
OP_FILE_SEARCH = "fileSearch"          # { driveId, path, query, limit, isDeep } -> { hitList: [{ path, entry }], isMore, isPartial }
# changing (a drive that is editable; the provider is the gate)
OP_FOLDER_CREATE = "folderCreate"      # { driveId, path }                     -> { entry }
OP_TEXT_WRITE = "textWrite"            # { driveId, path, textKey, textHash, base?, isForced?, isNew? } -> { entry }
                                       #   the text never rides in a task (a queue takes 256 KB): the provider puts it in
                                       #   the bucket (write_key), the task names it and says its sha256
OP_ENTRY_RENAME = "entryRename"        # { driveId, path, nameNew }            -> { entry, path }
OP_ENTRY_COPY = "entryCopy"            # { jobId, itemList: [{ driveId, path }], to: { driveId, path }, isMove, onExist } -> { jobId }
OP_ENTRY_DELETE = "entryDelete"        # { jobId, driveId, pathList }          -> { jobId }
OP_UPLOAD_TAKE = "uploadTake"          # { jobId, driveId, path, name, uploadKey, size, onExist } -> { jobId }
OP_JOB_CANCEL = "jobCancel"            # { jobId }
# direct mode: what a phone needs to ask a share itself, sealed for a key of the phone
OP_DIRECT_ACCESS = "directAccess"      # { driveId, publicKey }                -> { sealed: { key, iv, data }, algorithm }

# what changes a drive while whoever asked waits for it: not done when it waited too long in the queue
OP_WRITE_LIST = [OP_FOLDER_CREATE, OP_TEXT_WRITE, OP_ENTRY_RENAME, OP_ENTRY_COPY, OP_ENTRY_DELETE, OP_UPLOAD_TAKE]
# how long such a task may have waited in the queue (ms)
WRITE_AGE_MAX_MS = 120 * 1000

# what the provider lets a page ask an agent directly (agentCall): management alone. a connection is
# made, changed and removed through the apis of the provider (its row is the truth), never here
OP_MANAGE_LIST = [OP_AGENT_INFO, OP_SETTING_SET, OP_LOCATION_LIST, OP_LOCATION_SET, OP_LOCATION_REMOVE, OP_LOOK_LIST, OP_CONNECTION_CHECK, OP_CONNECTION_LOOK]
OP_LIST = OP_MANAGE_LIST + [
    OP_CONNECTION_SET, OP_CONNECTION_REMOVE,
    OP_CREDENTIAL_REFRESH, OP_DRIVE_BIND, OP_DRIVE_UNBIND, OP_DRIVE_CHECK,
    OP_DIR_LIST, OP_ENTRY_GET, OP_DIR_COUNT, OP_FILE_STAGE, OP_THUMB_STAGE, OP_TEXT_GET, OP_FILE_SEARCH,
    OP_FOLDER_CREATE, OP_TEXT_WRITE, OP_ENTRY_RENAME, OP_ENTRY_COPY, OP_ENTRY_DELETE, OP_UPLOAD_TAKE, OP_JOB_CANCEL,
    OP_DIRECT_ACCESS,
]

SEAL_ALGORITHM = "RSA-OAEP-256+A256GCM"

CODE_OK = 0
CODE_FAILURE = -1
CODE_CONFLICT = -2
CODE_NOT_FOUND = -3
CODE_NOT_READY = -4
CODE_REFUSED = -8
CODE_LIMIT = -10

# how old the last word of an agent may be before it is away
AGENT_AWAY_SEC = 150
HEARTBEAT_SEC_DEFAULT = 60
# a signed message older or newer than this is refused
SIGN_TIME_SLACK_MS = 5 * 60 * 1000
# how long the result of a task is kept
RESULT_KEEP_SEC = 3600
# the answer of a task longer than this (bytes of its json) is put in the bucket, and the row names it
RESULT_ROW_SIZE_MAX = 200 * 1024

TEXT_SIZE_MAX_DEFAULT = 2 * 1024 * 1024
INLINE_SIZE_MAX_DEFAULT = 16 * 1024 * 1024
THUMB_PX_DEFAULT = 256
THUMB_PX_MAX = 512


# ------------------------------------------------------------------- ids, keys

def id_make(length=ID_LENGTH):
    """an id (id-format.md): random 0-9 a-z, nothing said in it."""
    return "".join(secrets.choice(ID_CHARS) for _ in range(length))


def secret_make():
    return "".join(secrets.choice(ID_CHARS) for _ in range(SECRET_LENGTH))


def pk_space(service_id):
    return f"s#{service_id}"


def pk_agent(agent_id):
    return f"a#{agent_id}"


def sk_agent(agent_id):
    return f"{SK_AGENT_PREFIX}{agent_id}"


def sk_drive(drive_id):
    return f"{SK_DRIVE_PREFIX}{drive_id}"


def sk_conn(connection_id):
    return f"{SK_CONN_PREFIX}{connection_id}"


def sk_task(task_id):
    return f"{SK_TASK_PREFIX}{task_id}"


def sk_job(job_id):
    return f"{SK_JOB_PREFIX}{job_id}"


def job_id_make(agent_id):
    """the id of a job says whose it is: {agentId}.{id}. the provider reads its row without asking."""
    return f"{agent_id}.{id_make(14)}"


def job_id_read(job_id):
    """(agentId, the id itself) of a job id, or None for a text that is none."""
    text = str(job_id or "")
    agent_id, dot, rest = text.partition(".")
    if not dot or not agent_id or not rest or any(char not in ID_CHARS for char in agent_id + rest):
        return None
    return agent_id, rest


# ---------------------------------------------------------------------- paths
#
# a path of a drive is relative to its root, names joined by "/", no "/" at either end:
# "folder/file.txt"; the root itself is "".

def text_key(text):
    """how a name is compared and sorted: its NFC form in lowercase."""
    return unicodedata.normalize("NFC", str(text or "")).lower()


def path_norm(path):
    """a path as it is asked: "/" between names, none at either end, no "." or empty name.
    None for a path that leaves the drive ("..") or holds what no name holds."""
    part_list = [part for part in str(path or "").replace("\\", "/").split("/") if part not in ("", ".")]
    if any(part == ".." or "\x00" in part for part in part_list):
        return None
    return "/".join(part_list)


def path_join(*part_list):
    return "/".join(part for part in part_list if part)


def path_parent(path):
    return path.rsplit("/", 1)[0] if "/" in path else ""


def path_name(path):
    return path.rsplit("/", 1)[-1]


def path_is_within(inner, path):
    """whether inner is path itself or lies below it."""
    return path == "" or inner == path or inner.startswith(path + "/")


def name_ext(name):
    """".txt" of "a.txt", "" of a name without one (a name starting with a dot has none)."""
    index = name.rfind(".")
    return name[index:].lower() if index > 0 else ""


def name_why(name):
    """'' when a name may be given to a file or a folder, else why not."""
    text = str(name or "")
    if not text.strip():
        return "a name is not empty"
    if text in (".", ".."):
        return "this name is kept by every disk"
    found = [char for char in NAME_CHAR_FORBIDDEN if char in text]
    if found:
        return f"a name holds none of {' '.join(NAME_CHAR_FORBIDDEN)} (it holds {''.join(found)})"
    if text != text.strip() or text.endswith("."):
        return "a name does not begin or end with a space, nor end with a dot"
    if len(text.encode("utf-8")) > 255:
        return "a name is 255 bytes at most"
    return ""


def name_is_hidden(name):
    """what a list leaves out unless asked."""
    text = str(name or "")
    return text.startswith(".") or text.lower() in NAME_HIDDEN_LIST


def name_numbered(name, number):
    """"a.txt" -> "a (2).txt": the name a copy takes where its own is taken."""
    ext = name_ext(name)
    stem = name[: len(name) - len(ext)] if ext else name
    return f"{stem} ({number}){ext}"


def entry_build(name, is_dir, size, mtime_ms):
    return {"name": name, "isDir": bool(is_dir), "size": 0 if is_dir else int(size or 0), "mtimeMs": int(mtime_ms or 0)}


def entry_sort(entry_list, sort=SORT_NAME, is_reverse=False):
    """folders first, then by sort; equal ones by name. is_reverse turns the order within each half."""
    def key(entry):
        if sort == SORT_TIME:
            return (entry["mtimeMs"], text_key(entry["name"]))
        if sort == SORT_SIZE:
            return (entry["size"], text_key(entry["name"]))
        if sort == SORT_KIND:
            return (name_ext(entry["name"]), text_key(entry["name"]))
        return (text_key(entry["name"]),)

    dir_list = sorted((entry for entry in entry_list if entry["isDir"]), key=key, reverse=is_reverse)
    file_list = sorted((entry for entry in entry_list if not entry["isDir"]), key=key, reverse=is_reverse)
    return dir_list + file_list


# ---------------------------------------------------------------------- the bucket

def path_digest(drive_id, path):
    return hashlib.sha1(f"{drive_id}\n{path}".encode("utf-8")).hexdigest()


def stage_prefix(agent_id):
    return f"stage/{agent_id}/"


def file_key(agent_id, drive_id, path, mtime_ms, size):
    """where the bytes of a file wait for a page. the key says which state of the file it is:
    a file that changed is staged again, one that did not is not uploaded twice. its last
    part is a name without what an address cannot hold (the real name is signed into the address)."""
    ext = name_ext(path_name(path))
    safe = "file" + (ext if ext.replace(".", "").isalnum() and len(ext) <= 12 else "")
    return f"stage/{agent_id}/file/{path_digest(drive_id, path)}-{int(mtime_ms)}-{int(size)}/{safe}"


def thumb_key(agent_id, drive_id, path, mtime_ms, size, px):
    return f"stage/{agent_id}/thumb/{path_digest(drive_id, path)}-{int(mtime_ms)}-{int(size)}-{int(px)}.jpg"


def write_key(agent_id, write_id):
    """where the text of a file waits for the agent that writes it (gzip): put by the provider,
    removed by it when the write was answered."""
    return f"stage/{agent_id}/write/{write_id}"


def upload_key(agent_id, upload_id):
    """where a page puts the bytes of a file it uploads."""
    return f"stage/{agent_id}/upload/{upload_id}"


def result_key(agent_id, task_id):
    return f"stage/{agent_id}/result/{task_id}"


def text_hash(text):
    """the sha256 of a text as a write names it (textHash): what the agent compares with what
    it read from the bucket, so it writes the text the provider signed and no other."""
    return hashlib.sha256(str(text).encode("utf-8")).hexdigest()


CONTENT_TYPE_BY_EXT = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
    ".svg": "image/svg+xml", ".bmp": "image/bmp", ".avif": "image/avif", ".ico": "image/x-icon",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".flac": "audio/flac", ".aac": "audio/aac", ".opus": "audio/ogg",
    ".pdf": "application/pdf", ".json": "application/json", ".zip": "application/zip",
    ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8",
    ".html": "text/plain; charset=utf-8", ".htm": "text/plain; charset=utf-8", ".xml": "text/plain; charset=utf-8", ".js": "text/plain; charset=utf-8",
}


def content_type_of(name):
    """what the bytes of a file are answered as. a page of html or a script is answered as text:
    a signed address of the bucket never runs what a disk at home holds."""
    return CONTENT_TYPE_BY_EXT.get(name_ext(name), "application/octet-stream")


# ----------------------------------------------------------------------- rows

def job_row_build(agent_id, job_id, kind, drive_id, time_ms, more=None):
    """the row of a job as it begins. job_id: the whole id ({agentId}.{id})."""
    row = {
        "pk": pk_agent(agent_id), "sk": sk_job(job_id), "jobId": job_id, "kind": kind, "state": JOB_WAITING, "message": "",
        "driveId": drive_id, "itemTotal": 0, "itemDone": 0, "byteTotal": 0, "byteDone": 0, "current": "",
        "timeStartMs": int(time_ms), "timeEndMs": 0, "result": None, "expireAt": int(time_ms) // 1000 + JOB_KEEP_SEC,
    }
    row.update(more or {})
    return row


JOB_PUBLIC_KEY_LIST = ["jobId", "kind", "state", "message", "driveId", "itemTotal", "itemDone", "byteTotal", "byteDone", "current", "timeStartMs", "timeEndMs", "result"]


def job_public(row):
    return {key: row.get(key) for key in JOB_PUBLIC_KEY_LIST}


def connection_public(connection):
    """a connection without anything secret, its fields those of its kind: what a row keeps, what
    the provider tells an agent, what an agent says in its state."""
    kind = connection.get("kind")
    found = {"connectionId": connection.get("connectionId") or "", "agentId": connection.get("agentId") or "", "name": connection.get("name") or "",
             "folder": connection.get("folder") or "", "kind": kind}
    for key in CONNECTION_FIELD_BY_KIND.get(kind) or []:
        found[key] = connection.get(key)
    found["isDirectOffered"] = bool(connection.get("isDirectOffered")) and kind == ACCESS_SMB
    found["timeCreatedMs"] = int(connection.get("timeCreatedMs") or 0)
    return found


def connection_secret_is_needed(connection):
    """whether a connection has an account, and so a password an agent must hold to use it."""
    return connection.get("kind") in (ACCESS_SMB, ACCESS_FTP, ACCESS_WEBDAV) and bool(str(connection.get("user") or ""))


def drive_setting_default_get():
    """the setting of a new drive: in use, and read only until its owner makes it editable."""
    return {"isEditable": False, "isDisabled": False}


# ----------------------------------------------------------------- signatures
#
# a task (provider -> agent) and a connect request (agent -> provider) carry an hmac-sha256 of
# what they say, with the secret only the provider and that agent hold.

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sign_make(secret, value):
    return hmac.new(str(secret).encode("utf-8"), canonical(value).encode("utf-8"), hashlib.sha256).hexdigest()


def task_build(secret, agent_id, op, params, time_ms, task_id=None):
    """a task as it goes into the queue of an agent."""
    task = {"version": PROTOCOL_VERSION, "taskId": task_id or id_make(16), "agentId": agent_id, "op": op, "params": params or {}, "timeMs": int(time_ms)}
    task["sign"] = sign_make(secret, task)
    return task


def task_verify(secret, task, agent_id):
    """None when the task is one the provider signed for this agent, else what is wrong."""
    if not isinstance(task, dict) or task.get("agentId") != agent_id or not isinstance(task.get("op"), str):
        return "not a task of this agent"
    body = {key: value for key, value in task.items() if key != "sign"}
    if not hmac.compare_digest(sign_make(secret, body), str(task.get("sign") or "")):
        return "its signature is wrong"
    return None


def connect_build(secret, agent_id, time_ms):
    """the parameters of the public api agentConnect."""
    params = {"agentId": agent_id, "timeMs": int(time_ms), "nonce": id_make(16)}
    params["sign"] = sign_make(secret, {"connect": params})
    return params


def connect_verify(secret, params, time_ms):
    body = {key: params.get(key) for key in ("agentId", "timeMs", "nonce")}
    if not hmac.compare_digest(sign_make(secret, {"connect": body}), str(params.get("sign") or "")):
        return "its signature is wrong"
    if abs(int(time_ms) - int(params.get("timeMs") or 0)) > SIGN_TIME_SLACK_MS:
        return "its time is too far from now"
    return None


def result_row_build(agent_id, task_id, code, message, data, time_ms, data_key=None):
    """the row of the result of a task. data_key: where its data lies in the bucket instead (gzip
    json), when it is too long for a row."""
    row = {
        "pk": pk_agent(agent_id), "sk": sk_task(task_id), "taskId": task_id, "code": int(code), "message": message or "",
        "data": None if data_key else data, "timeMs": int(time_ms), "expireAt": int(time_ms) // 1000 + RESULT_KEEP_SEC,
    }
    if data_key:
        row["dataKey"] = data_key
    return row


def version_is_before(version, floor):
    """whether a version of the agent (1.0.0) is older than another. a version that is no dotted
    number (a stand-in, an agent that never said one) is not said to be older."""
    try:
        return tuple(int(part) for part in str(version).split(".")) < tuple(int(part) for part in str(floor).split("."))
    except ValueError:
        return False


# ------------------------------------------------------------------ join token
#
# what an agent is installed with: where the backend is asked, which space it is of, who it
# is, its secret. one text, handed by the page that made the agent.

def join_token_build(api_url, service_id, agent_id, secret):
    text = canonical({"apiUrl": api_url, "serviceId": service_id, "agentId": agent_id, "secret": secret})
    return base64.urlsafe_b64encode(text.encode("utf-8")).decode("ascii").rstrip("=")


def join_token_read(token):
    """{ apiUrl, serviceId, agentId, secret }, or None for a text that is no join token."""
    try:
        text = str(token or "").strip()
        found = json.loads(base64.urlsafe_b64decode(text + "=" * (-len(text) % 4)).decode("utf-8"))
    except Exception:  # noqa: BLE001
        return None
    if not isinstance(found, dict) or not all(isinstance(found.get(key), str) and found.get(key) for key in ("apiUrl", "serviceId", "agentId", "secret")):
        return None
    return found
