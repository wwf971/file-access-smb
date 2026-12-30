# the logic of file-remote on the side of the provider: ONE SPACE, everything an account has
# here (its agents, its drives, its bookmarks, its public links), over the table, the bucket
# and a platform adapter (the queue and the credential of an agent). it knows no platform:
# on aws the adapter is file_platform_aws.py, in memory ../file_store_local.py.
# design: @doc/file-remote-backend.md; the rows and the apis: @doc/file-remote-data.md.
#
# START READING HERE: Space. its parts, in the order of the file:
#
#   the space        create, remove, space_get
#   connections      connection_create / set / remove / check / look, connection_folder_set: how an agent
#                    reaches a storage (smb, ftp, webdav, nfs). THE ROW IS THE TRUTH OF EVERYTHING BUT THE
#                    SECRET, which the agent alone keeps: the provider tells the agent of a connection made,
#                    changed or removed, and hands it all of them when it connects. connection_migrate: the
#                    network places of the version before taken up as connections
#   agents           agent_create / set / remove, agent_call (management), agent_ask (one op asked
#                    of an agent through its queue, its result read from the row it writes)
#   drives           drive_create / set / remove / check; a drive is asked of its agent every time:
#                    drive_ask hands the access of the drive with every task, so an agent keeps
#                    nothing of a drive it could get wrong. a drive turned off (setting.isDisabled)
#                    is asked nothing: drive_use_get is the gate of everything that reads, changes
#                    or looks at a drive, for a page and for a link alike (-8 driveDisabled)
#   reading          dir_list, entry_get, dir_count, file_url_get, thumb_get, text_get, file_search
#   changing         folder_create, text_write, entry_rename, entry_copy, entry_delete, upload_begin /
#                    upload_end: a drive that is editable alone (drive_editable_get is the gate)
#   jobs             job_get, job_list, job_cancel: the rows the agent writes, read without asking it
#   bookmarks        bookmark_get, bookmark_set (whole, with a version)
#   direct mode      direct_access_get: the access of a share sealed by the agent for a key of a phone
#   public links     link_list / create / set / revoke / remove; link_call: what whoever holds a link
#                    asks, for the folder of the link and nothing above it
#   an agent connects   agent_connect

import gzip
import json
import time

from file_protocol import (
    ACCESS_LOCAL,
    ACCESS_SMB,
    AGENT_AWAY_SEC,
    CONNECTION_COUNT_MAX_DEFAULT,
    CONNECTION_FIELD_BY_KIND,
    CONNECTION_FOLDER_COUNT_MAX,
    CONNECTION_FOLDER_DEPTH_MAX,
    CONNECTION_KIND_LIST,
    CONNECTION_NAME_LENGTH_MAX,
    CONNECTION_PORT_DEFAULT_BY_KIND,
    CONNECTION_UNKNOWN,
    FTP_SECURITY_LIST,
    FTP_SECURITY_NONE,
    NFS_VERSION_LIST,
    CODE_CONFLICT,
    CODE_FAILURE,
    CODE_LIMIT,
    CODE_NOT_FOUND,
    CODE_NOT_READY,
    CODE_REFUSED,
    DRIVE_DISABLED,
    DRIVE_UNKNOWN,
    INLINE_SIZE_MAX_DEFAULT,
    JOB_BRING,
    JOB_DONE,
    ON_EXIST_LIST,
    ON_EXIST_REFUSE,
    OP_CONNECTION_CHECK,
    OP_CONNECTION_LOOK,
    OP_CONNECTION_REMOVE,
    OP_CONNECTION_SET,
    OP_DIR_COUNT,
    OP_DIR_LIST,
    OP_DIRECT_ACCESS,
    OP_DRIVE_BIND,
    OP_DRIVE_CHECK,
    OP_DRIVE_UNBIND,
    OP_ENTRY_COPY,
    OP_ENTRY_DELETE,
    OP_ENTRY_GET,
    OP_ENTRY_RENAME,
    OP_FILE_SEARCH,
    OP_FILE_STAGE,
    OP_FOLDER_CREATE,
    OP_JOB_CANCEL,
    OP_MANAGE_LIST,
    OP_TEXT_GET,
    OP_TEXT_WRITE,
    OP_THUMB_STAGE,
    OP_UPLOAD_TAKE,
    REASON_AGENT_AWAY,
    REASON_AGENT_DIFFER,
    REASON_AGENT_OUTDATED,
    REASON_AGENT_TIMEOUT,
    REASON_CONNECTION_IN_USE,
    REASON_CONNECTION_MISSING,
    REASON_DIRECT_NOT_OFFERED,
    REASON_DRIVE_DISABLED,
    REASON_DRIVE_MISSING,
    REASON_DRIVE_READ_ONLY,
    REASON_JOB_MISSING,
    REASON_NAME_BAD,
    REASON_SIGN_WRONG,
    REASON_UPLOAD_GONE,
    SK_AGENT_PREFIX,
    SK_BOOKMARK,
    SK_CONN_PREFIX,
    SK_DRIVE_PREFIX,
    SK_JOB_PREFIX,
    SK_SPACE,
    SK_STATE,
    SORT_LIST,
    SORT_NAME,
    TEXT_SIZE_MAX_DEFAULT,
    THUMB_PX_DEFAULT,
    THUMB_PX_MAX,
    connect_verify,
    connection_public,
    content_type_of,
    drive_setting_default_get,
    id_make,
    job_id_make,
    job_id_read,
    job_public,
    join_token_build,
    name_why,
    path_is_within,
    path_join,
    path_name,
    path_norm,
    pk_agent,
    pk_space,
    secret_make,
    sk_agent,
    sk_conn,
    sk_drive,
    sk_job,
    sk_task,
    task_build,
    text_hash,
    upload_key,
    write_key,
)
from public_link_util import PK_TOKEN, SK_LINK, LinkBook, LinkRefusal, token_hash

# every space there is, one row each: what clear_all walks (a table is never scanned)
PK_SPACE_LIST = "space-list"
SK_UPLOAD_PREFIX = "upload#"

PERMISSION_READ = "read"
PERMISSION_DEEP = "deep"
# what a public link of a folder may give: its own files always; the folders below it where its owner says so
LINK_PERMISSION_LIST = [
    {"id": PERMISSION_READ, "label": "This folder", "says": "the files of the folder, and the names of the folders in it"},
    {"id": PERMISSION_DEEP, "label": "Its subfolders too", "says": "every folder below it, all the way down"},
]
# what a public link asks (link_call): reading alone
LINK_API_LIST = ["linkGet", "dirList", "entryGet", "dirCount", "fileUrlGet", "thumbGet", "textGet", "fileSearch", "jobGet"]

REASON_OP_NOT_ALLOWED = "opNotAllowed"
REASON_DRIVE_BOUND = "driveBound"
REASON_LINK_UNKNOWN = "linkUnknown"
REASON_LINK_UNAVAILABLE = "linkUnavailable"
REASON_LINK_API = "linkApiNotAllowed"
REASON_LINK_NOT_DEEP = "linkNotDeep"
REASON_BOOKMARK_CHANGED = "bookmarkChanged"

NAME_LENGTH_MAX = 80
HOST_LENGTH_MAX = 255
PATH_LENGTH_MAX = 2000
QUERY_LENGTH_MAX = 200
RESULT_POLL_SEC = 0.15
DIR_LIST_LIMIT_DEFAULT = 1000
SEARCH_LIMIT_DEFAULT = 100
FILE_URL_COUNT_MAX = 20
THUMB_COUNT_MAX = 24
DIR_COUNT_NAME_MAX = 40
COPY_ITEM_COUNT_MAX = 500
JOB_GET_COUNT_MAX = 50
JOB_LIST_MAX = 100
UPLOAD_KEEP_SEC = 86400
BOOKMARK_COUNT_MAX = 2000
BOOKMARK_KIND_LIST = ["folder", "place"]
GZIP_MAGIC = b"\x1f\x8b"
SETTING_TYPE_BY_KEY = {"isEditable": bool, "isDisabled": bool}


class SpaceError(Exception):
    def __init__(self, code, message, data=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


class LinkDb:
    """the table as public_link_util.LinkBook asks it (query answers every row of a prefix)."""

    def __init__(self, table):
        self.table = table

    def get(self, pk, sk):
        return self.table.get(pk, sk)

    def query(self, pk, sk_prefix):
        return self.table.query_all(pk, sk_prefix)

    def batch_put(self, row_list):
        self.table.batch_put(row_list)

    def batch_delete(self, key_list):
        self.table.batch_delete(key_list)


def row_plain(row):
    """a row without its keys: what an answer carries of it."""
    return {key: value for key, value in (row or {}).items() if key not in ("pk", "sk", "expireAt")}


class Space:
    def __init__(self, table, bucket, platform, config, service_id, owner_id="", time_ms=None, time_text=None, time_ms_get=None, sleep=None):
        self.table = table
        self.bucket = bucket
        self.platform = platform
        self.config = config
        self.service_id = service_id
        self.owner_id = owner_id
        # the clock of the waits and of who is away: the real one (a call may wait many seconds)
        self.time_ms_get = time_ms_get or (lambda: int(time.time() * 1000))
        self.time_ms = int(time_ms if time_ms is not None else self.time_ms_get())
        self.time_text = time_text or (lambda ms: str(ms or ""))
        self.sleep = sleep or time.sleep
        self.pk = pk_space(service_id)

    def limit(self, key):
        return int(self.config["limit"][key])

    def wait(self, key):
        return float(self.config["wait"][key])

    # ============================================================== the space

    def create(self, name=""):
        self.table.batch_put([
            {"pk": self.pk, "sk": SK_SPACE, "serviceId": self.service_id, "ownerId": self.owner_id, "name": name or "", "timeCreatedMs": self.time_ms},
            {"pk": PK_SPACE_LIST, "sk": self.service_id, "serviceId": self.service_id, "ownerId": self.owner_id},
        ])

    def remove(self):
        """everything of the space: its agents (queues, rows, what waits in the bucket), its drives,
        its links, its bookmarks, itself -> how many drives and agents went. nothing on a disk at
        home is touched."""
        drive_list = self.drive_row_list()
        agent_list = self.agent_row_list()
        for agent in agent_list:
            self.agent_purge(agent)
        # the row of the token of each link lies outside the partition of the space
        token_key_list = [(f"{PK_TOKEN}{token_hash(row['token'])}", "token") for row in self.table.query_all(self.pk, SK_LINK) if row.get("token")]
        self.table.batch_delete(token_key_list + [(row["pk"], row["sk"]) for row in self.table.query_all(self.pk)] + [(PK_SPACE_LIST, self.service_id)])
        return len(drive_list) + len(agent_list)

    def space_get(self):
        state_by_agent = {}
        agent_list = []
        for row in self.agent_row_list():
            state = self.agent_state_get(row["agentId"])
            state_by_agent[row["agentId"]] = state
            agent_list.append(self.agent_public(row, state))
        drive_row_list, connection_row_list = self.drive_row_list(), self.connection_row_list()
        # the places of the version before, taken up as connections where their agent says them now
        if self.migrate_is_wanted(drive_row_list, connection_row_list, state_by_agent):
            self.connection_migrate()
            drive_row_list, connection_row_list = self.drive_row_list(), self.connection_row_list()
        connection_by_id = {row["connectionId"]: row for row in connection_row_list}
        drive_list = [self.drive_public(row, state_by_agent.get(row.get("agentId")), connection_by_id=connection_by_id) for row in drive_row_list]
        drive_list.sort(key=lambda drive: (drive["timeCreatedMs"], drive["driveId"]))
        connection_list = [self.connection_answer(row, state_by_agent.get(row.get("agentId"))) for row in connection_row_list]
        connection_list.sort(key=lambda connection: (connection["timeCreatedMs"], connection["connectionId"]))
        space_row = self.table.get(self.pk, SK_SPACE) or {}
        return {
            "agentList": agent_list, "driveList": drive_list, "connectionList": connection_list, "connectionFolderList": list(space_row.get("connectionFolderList") or []),
            "limit": dict(self.config["limit"], connectionCountMax=self.connection_count_max()), "timeMs": self.time_ms_get(),
        }

    # ================================================================= agents

    def agent_row_list(self):
        return self.table.query_all(self.pk, SK_AGENT_PREFIX)

    def agent_row_get(self, agent_id):
        row = self.table.get(self.pk, sk_agent(agent_id)) if isinstance(agent_id, str) and agent_id else None
        if row is None:
            raise SpaceError(CODE_NOT_FOUND, f"no agent {agent_id}", {"reason": "agentMissing"})
        return row

    def agent_state_get(self, agent_id):
        return self.table.get(pk_agent(agent_id), SK_STATE)

    def state_is_online(self, state):
        return bool(state) and self.time_ms_get() - int(state.get("timeMs") or 0) < AGENT_AWAY_SEC * 1000

    def agent_public(self, row, state):
        return {
            "agentId": row["agentId"], "name": row.get("name") or "", "timeCreatedMs": int(row.get("timeCreatedMs") or 0),
            "isOnline": self.state_is_online(state), "timeSeenMs": int((state or {}).get("timeMs") or 0),
            "state": row_plain(state) if state else None,
        }

    def join_token_get(self, row):
        return join_token_build(self.config.get("apiUrl") or "", self.service_id, row["agentId"], row["secret"])

    def agent_create(self, name):
        name = self.name_arg(name, "name")
        if len(self.agent_row_list()) >= self.limit("agentCountMax"):
            raise SpaceError(CODE_LIMIT, f"the space holds as many agents as it may ({self.limit('agentCountMax')})", {"limit": "agentCountMax"})
        agent_id = id_make()
        # the queue first: an agent that has a row has a queue
        queue_url = self.platform.queue_make(agent_id)
        row = {"pk": self.pk, "sk": sk_agent(agent_id), "agentId": agent_id, "name": name, "secret": secret_make(), "queueUrl": queue_url, "timeCreatedMs": self.time_ms}
        self.table.put(row)
        return {"agent": self.agent_public(row, None), "joinToken": self.join_token_get(row)}

    def agent_set(self, agent_id, name):
        row = self.agent_row_get(agent_id)
        row["name"] = self.name_arg(name, "name")
        self.table.update(self.pk, row["sk"], {"name": row["name"]})
        return {"agent": self.agent_public(row, self.agent_state_get(agent_id))}

    def agent_join_token_get(self, agent_id):
        return {"joinToken": self.join_token_get(self.agent_row_get(agent_id))}

    def agent_remove(self, agent_id):
        row = self.agent_row_get(agent_id)
        bound_list = [drive["name"] for drive in self.drive_row_list() if drive.get("agentId") == agent_id]
        if bound_list:
            raise SpaceError(CODE_REFUSED, f"the agent still has drives bound to it ({', '.join(bound_list)}): bind them to another agent, or remove them, first", {"reason": REASON_DRIVE_BOUND})
        # its connections go with it: their secrets were its own
        self.table.batch_delete([(self.pk, one["sk"]) for one in self.connection_row_list() if one.get("agentId") == agent_id])
        self.agent_purge(row)
        return {}

    def agent_purge(self, row):
        """the queue of an agent, what it said of itself, the results and the jobs it wrote, what
        waits in the bucket for it, its row."""
        if row.get("queueUrl"):
            self.platform.queue_remove(row["queueUrl"])
        pk = pk_agent(row["agentId"])
        self.table.batch_delete([(one["pk"], one["sk"]) for one in self.table.query_all(pk)])
        self.bucket.delete_prefix(f"stage/{row['agentId']}/")
        self.table.delete(self.pk, row["sk"])

    def agent_call(self, agent_id, op, params, secret=None):
        """a management op of an agent asked by a page. what the call carries that is kept
        nowhere (secret: a password) is laid over its parameters on the way to the queue."""
        if op not in OP_MANAGE_LIST:
            raise SpaceError(CODE_REFUSED, f"a page asks an agent these ops: {', '.join(OP_MANAGE_LIST)}", {"reason": REASON_OP_NOT_ALLOWED})
        if params is not None and not isinstance(params, dict):
            raise SpaceError(CODE_FAILURE, "params is a mapping")
        params = dict(params or {}, **(secret or {}))
        if op == "locationRemove":
            # the version before: a place is the smb connection of that name
            named = next((one for one in self.connection_row_list() if one.get("agentId") == agent_id and one.get("kind") == ACCESS_SMB and one.get("name") == params.get("name")), None)
            used_list = [
                drive["name"] for drive in self.drive_row_list() if drive.get("agentId") == agent_id
                and ((drive.get("access") or {}).get("location") == params.get("name") or (named is not None and (drive.get("access") or {}).get("connectionId") == named["connectionId"]))
            ]
            if used_list:
                raise SpaceError(CODE_REFUSED, f"the place is named by drives ({', '.join(used_list)}): remove them, or have them name another place, first", {"reason": "locationUsed"})
        data = self.agent_data(self.agent_row_get(agent_id), op, params, self.wait("agentSec"))
        if op == "locationSet" and isinstance(data.get("connection"), dict):
            # an agent that keeps connections answered: the place it set is a connection, and has its row
            self.connection_adopt(agent_id, data["connection"])
        if op == "locationRemove" and data.get("connectionId"):
            self.table.delete(self.pk, sk_conn(data["connectionId"]))
        return data

    # ------------------------------------------------------- asking an agent

    def agent_ask(self, agent_row, op, params, wait_sec):
        """one op asked of an agent and waited for -> what it answered { code, message, data }.
        refused at once while the agent is away. an answer too long for a row lies in the bucket
        (dataKey): read there, and removed."""
        agent_id = agent_row["agentId"]
        self.agent_online_check(agent_row)
        task = task_build(agent_row["secret"], agent_id, op, params, self.time_ms_get())
        self.platform.queue_get(agent_row["queueUrl"]).send(task)
        time_end = time.time() + float(wait_sec)
        while True:
            row = self.table.get(pk_agent(agent_id), sk_task(task["taskId"]))
            if row is not None:
                data = row.get("data")
                if row.get("dataKey"):
                    found = self.bucket.get(row["dataKey"])
                    if found is None:
                        raise SpaceError(CODE_FAILURE, "the answer of the agent is no longer in the bucket")
                    data = json.loads(gzip.decompress(found).decode("utf-8") if found[:2] == GZIP_MAGIC else found.decode("utf-8"))
                    self.bucket.delete(row["dataKey"])
                return {"code": int(row.get("code") or 0), "message": row.get("message") or "", "data": data}
            if time.time() >= time_end:
                raise SpaceError(CODE_NOT_READY, f"the agent {agent_row.get('name') or agent_id} did not answer in {wait_sec:g} s", {"reason": REASON_AGENT_TIMEOUT, "agentId": agent_id, "op": op})
            self.sleep(RESULT_POLL_SEC)

    def agent_online_check(self, agent_row):
        """an agent that has not said how it is for a while is away: asked nothing (-4 agentAway)."""
        agent_id = agent_row["agentId"]
        if not self.state_is_online(self.agent_state_get(agent_id)):
            raise SpaceError(CODE_NOT_READY, f"the agent {agent_row.get('name') or agent_id} is away: it has not said how it is for a while", {"reason": REASON_AGENT_AWAY, "agentId": agent_id})

    def agent_data(self, agent_row, op, params, wait_sec):
        """as agent_ask, and what the agent refused is the refusal of the call."""
        answer = self.agent_ask(agent_row, op, params, wait_sec)
        if answer["code"] != 0:
            raise SpaceError(answer["code"], answer["message"] or f"the agent refused {op}", answer.get("data"))
        return answer["data"] if isinstance(answer.get("data"), dict) else {}

    def agent_tell(self, agent_id, step_list):
        """an agent told what changed, step after step, each waited for briefly -> (is_told,
        message). an agent that is away, slow or refusing does not stop the call: what was
        written stands, and the agent settles at its next connect."""
        try:
            agent_row = self.agent_row_get(agent_id)
            for op, params in step_list:
                self.agent_data(agent_row, op, params, self.wait("tellSec"))
        except SpaceError as error:
            return False, error.message
        return True, ""

    # ============================================================ connections
    #
    # a connection is how an agent reaches a storage: an address and an account (file_protocol:
    # CONNECTION_FIELD_BY_KIND). its row is the truth of everything but its secret; the agent keeps a
    # copy with the secret, which no row, no answer and no log holds. a drive of a kind that is not
    # local names its connection (access.connectionId).

    def connection_row_list(self):
        return self.table.query_all(self.pk, SK_CONN_PREFIX)

    def connection_row_get(self, connection_id):
        row = self.table.get(self.pk, sk_conn(connection_id)) if isinstance(connection_id, str) and connection_id else None
        if row is None:
            raise SpaceError(CODE_NOT_FOUND, f"no connection {connection_id}", {"reason": REASON_CONNECTION_MISSING})
        return row

    def connection_count_max(self):
        return int(self.config["limit"].get("connectionCountMax") or CONNECTION_COUNT_MAX_DEFAULT)

    def connection_answer(self, row, agent_state, said=None):
        """a connection as a page reads it: its row, and what its agent last said of it (state:
        unknown while the agent is away, or never tried). said: what the agent answered just now."""
        found = connection_public(row)
        if said is None and self.state_is_online(agent_state):
            said = next((one for one in (agent_state or {}).get("connectionList") or [] if one.get("connectionId") == row["connectionId"]), None)
        said = said if isinstance(said, dict) else {}
        found["state"] = {"state": said.get("state") or CONNECTION_UNKNOWN, "message": said.get("message") or "", "timeMs": int(said.get("timeMs") or 0)}
        found["hasSecret"] = bool(said.get("hasSecret"))
        return found

    def connection_name_arg(self, value):
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > CONNECTION_NAME_LENGTH_MAX:
            raise SpaceError(CODE_FAILURE, f"the name of a connection is a text, not empty, of at most {CONNECTION_NAME_LENGTH_MAX} characters")
        return value.strip()

    def connection_folder_arg(self, value):
        """the virtual folder a connection lies in: '' (the top) or names joined by /."""
        if value is None:
            return ""
        folder = path_norm(value) if isinstance(value, str) else None
        if folder is None:
            raise SpaceError(CODE_FAILURE, "folder is the folder the connection lies in: '' or names joined by /")
        part_list = folder.split("/") if folder else []
        if len(part_list) > CONNECTION_FOLDER_DEPTH_MAX:
            raise SpaceError(CODE_LIMIT, f"a folder of connections is {CONNECTION_FOLDER_DEPTH_MAX} deep at most", {"limit": "connectionFolderDepthMax"})
        for part in part_list:
            why = name_why(part) or (f"a name is {CONNECTION_NAME_LENGTH_MAX} characters at most" if len(part) > CONNECTION_NAME_LENGTH_MAX else "")
            if why:
                raise SpaceError(CODE_FAILURE, f"{part}: {why}", {"reason": REASON_NAME_BAD})
        return folder

    def connection_field_build(self, kind, patch, base=None):
        """the fields of a connection of a kind, checked: those of patch, else those it had, else
        the defaults. a field of another kind is refused."""
        key_list = CONNECTION_FIELD_BY_KIND[kind]
        patch = {key: value for key, value in (patch or {}).items() if value is not None}
        for key in patch:
            if key not in key_list:
                raise SpaceError(CODE_FAILURE, f"a connection of kind {kind} has no {key}: its fields are {', '.join(key_list)}")
        value = {key: patch[key] if key in patch else (base or {}).get(key) for key in key_list}

        def text(key, is_needed=False, length_max=HOST_LENGTH_MAX):
            found = value.get(key)
            found = "" if found is None else found
            if not isinstance(found, str) or len(found.strip()) > length_max or (is_needed and not found.strip()):
                raise SpaceError(CODE_FAILURE, f"{key} of a connection of kind {kind} is a text{', not empty,' if is_needed else ''} of at most {length_max} characters")
            return found.strip()

        if "host" in key_list:
            value["host"] = text("host", True)
            if any(char in value["host"] for char in "/\\ \t@"):
                raise SpaceError(CODE_FAILURE, "host is the name or the address of the server alone (192.168.1.10, nas.local): no scheme, no path, no account")
        if "port" in key_list:
            port = value.get("port") if value.get("port") is not None else CONNECTION_PORT_DEFAULT_BY_KIND[kind]
            if not isinstance(port, int) or isinstance(port, bool) or not 0 < port < 65536:
                raise SpaceError(CODE_FAILURE, "port is a number from 1 to 65535")
            value["port"] = port
        if "user" in key_list:
            value["user"] = text("user")
        if "domain" in key_list:
            value["domain"] = text("domain")
        if "security" in key_list:
            value["security"] = value.get("security") or FTP_SECURITY_NONE
            if value["security"] not in FTP_SECURITY_LIST:
                raise SpaceError(CODE_FAILURE, f"security is one of {', '.join(FTP_SECURITY_LIST)}")
        if "url" in key_list:
            url = text("url", True, PATH_LENGTH_MAX)
            scheme, _sep, rest = url.partition("://")
            if scheme not in ("http", "https") or not rest.split("/", 1)[0] or "@" in rest.split("/", 1)[0] or any(char in url for char in " \t\r\n"):
                raise SpaceError(CODE_FAILURE, "url is the address of the folder that is the root of the connection: http://… or https://…, without an account in it")
            value["url"] = url
        if "export" in key_list:
            export = text("export", True, PATH_LENGTH_MAX)
            if not export.startswith("/") or path_norm(export) is None:
                raise SpaceError(CODE_FAILURE, "export is the folder the server exports, from its root (/volume1/data)")
            value["export"] = "/" + path_norm(export)
        if "version" in key_list:
            version = value.get("version") if value.get("version") is not None else NFS_VERSION_LIST[0]
            if isinstance(version, bool) or version not in NFS_VERSION_LIST:
                raise SpaceError(CODE_FAILURE, f"version is one of {', '.join(str(one) for one in NFS_VERSION_LIST)}")
            value["version"] = version
        return value

    def agent_connection_check(self, agent_row, agent_state):
        """an agent of the version before keeps no connection: it is not asked one (-4 agentOutdated).
        an agent that is away is not known: what is written for it waits for it."""
        if self.state_is_online(agent_state) and not isinstance(agent_state.get("connectionList"), list):
            raise SpaceError(CODE_NOT_READY, f"the agent {agent_row.get('name') or agent_row['agentId']} is of a version that keeps no connection ({agent_state.get('version') or 'unknown'}): it is updated first", {"reason": REASON_AGENT_OUTDATED, "agentId": agent_row["agentId"]})

    def connection_tell(self, row, secret=None):
        """the agent of a connection told of it as it is now -> (is_told, message, what the agent says
        of it). a password of the call rides in the task and is kept by the agent alone. an agent that
        is away takes the connection up when it connects: WITHOUT the password, which is typed again."""
        params = {"connection": connection_public(row)}
        password = (secret or {}).get("password") if isinstance(secret, dict) else None
        if password is not None:
            params["secret"] = {"password": str(password)}
        try:
            data = self.agent_data(self.agent_row_get(row["agentId"]), OP_CONNECTION_SET, params, self.wait("tellSec"))
        except SpaceError as error:
            more = ". the password did not reach the agent: it is typed again when the agent is there" if password is not None else ""
            return False, f"{error.message}{more}", None
        return True, "", data.get("connection")

    def connection_create(self, agent_id, name, kind, folder=None, field=None, is_direct_offered=None, secret=None):
        name = self.connection_name_arg(name)
        agent_row = self.agent_row_get(agent_id)
        if kind not in CONNECTION_KIND_LIST:
            raise SpaceError(CODE_FAILURE, f"kind is one of {', '.join(CONNECTION_KIND_LIST)} (a folder of the machine of an agent needs no connection)")
        value = self.connection_field_build(kind, field)
        folder = self.connection_folder_arg(folder)
        if len(self.connection_row_list()) >= self.connection_count_max():
            raise SpaceError(CODE_LIMIT, f"the space holds as many connections as it may ({self.connection_count_max()})", {"limit": "connectionCountMax"})
        self.agent_connection_check(agent_row, self.agent_state_get(agent_id))
        connection_id = id_make()
        row = dict(
            {"pk": self.pk, "sk": sk_conn(connection_id), "connectionId": connection_id, "agentId": agent_id, "name": name, "folder": folder, "kind": kind},
            **value, isDirectOffered=kind == ACCESS_SMB and is_direct_offered is not False, timeCreatedMs=self.time_ms,
        )
        self.table.put(row)
        is_told, message, said = self.connection_tell(row, secret)
        return {"connection": self.connection_answer(row, self.agent_state_get(agent_id), said), "isAgentTold": is_told, "agentMessage": message}

    def connection_set(self, connection_id, name=None, folder=None, field=None, is_direct_offered=None, secret=None, kind=None, agent_id=None):
        """a connection changed: its name, its folder, the fields of its kind, whether it offers direct
        mode; with a secret, its password replaced. its kind and its agent are what it is: another
        connection is made for another."""
        row = self.connection_row_get(connection_id)
        if kind is not None and kind != row.get("kind"):
            raise SpaceError(CODE_FAILURE, f"the kind of a connection is not changed (it is {row.get('kind')}): another connection is made")
        if agent_id is not None and agent_id != row.get("agentId"):
            raise SpaceError(CODE_FAILURE, "the agent of a connection is not changed (its password is kept by that agent alone): another connection is made")
        if name is not None:
            row["name"] = self.connection_name_arg(name)
        if folder is not None:
            row["folder"] = self.connection_folder_arg(folder)
        if any(value is not None for value in (field or {}).values()):
            row.update(self.connection_field_build(row["kind"], field, row))
        if is_direct_offered is not None:
            row["isDirectOffered"] = bool(is_direct_offered) and row["kind"] == ACCESS_SMB
        self.table.put(row)
        is_told, message, said = self.connection_tell(row, secret)
        return {"connection": self.connection_answer(row, self.agent_state_get(row["agentId"]), said), "isAgentTold": is_told, "agentMessage": message}

    def connection_drive_list(self, connection_id):
        return [drive for drive in self.drive_row_list() if (drive.get("access") or {}).get("connectionId") == connection_id]

    def connection_remove(self, connection_id, is_deep=False):
        """a connection removed. refused while a drive names it (-8 connectionInUse, data.driveList),
        unless is_deep: its drives, and their links, go with it. nothing on a disk is touched."""
        row = self.connection_row_get(connection_id)
        drive_list = self.connection_drive_list(connection_id)
        if drive_list and not is_deep:
            raise SpaceError(
                CODE_REFUSED, f"the connection {row.get('name')} is named by {len(drive_list)} file access point(s) ({', '.join(drive.get('name') or drive['driveId'] for drive in drive_list)}): they are removed first, or with it",
                {"reason": REASON_CONNECTION_IN_USE, "driveList": [{"driveId": drive["driveId"], "name": drive.get("name") or ""} for drive in drive_list]},
            )
        for drive in drive_list:
            self.drive_remove(drive["driveId"])
        self.table.delete(self.pk, row["sk"])
        self.agent_tell(row["agentId"], [(OP_CONNECTION_REMOVE, {"connectionId": connection_id})])
        return {}

    def connection_ask(self, connection_id, op, params, wait_sec):
        """an op asked of the agent of a connection. the row goes with it: an agent that missed the
        connection takes it up before it answers."""
        row = self.connection_row_get(connection_id)
        agent_row = self.agent_row_get(row["agentId"])
        self.agent_connection_check(agent_row, self.agent_state_get(row["agentId"]))
        return self.agent_data(agent_row, op, dict(params, connectionId=connection_id, connection=connection_public(row)), wait_sec)

    def connection_check(self, connection_id):
        """its agent asks its server now -> { isReached, message, detail, shareList? }."""
        return self.connection_ask(connection_id, OP_CONNECTION_CHECK, {}, self.wait("agentSec"))

    def connection_look(self, connection_id, share=None, path=None):
        """the folders below a folder of a connection, before a drive is made of one."""
        if share is not None and not isinstance(share, str):
            raise SpaceError(CODE_FAILURE, "share is the name of a share of an smb connection")
        found = self.connection_ask(connection_id, OP_CONNECTION_LOOK, {"share": (share or "").strip("/\\ "), "path": self.path_arg(path)}, self.wait("listSec"))
        return {"entryList": found.get("entryList") or [], "path": found.get("path") or "", "isMore": bool(found.get("isMore"))}

    def connection_folder_set(self, folder_list):
        """the folders of connections made by hand, written whole (a folder also exists while a
        connection lies in it: those need no entry here)."""
        if not isinstance(folder_list, list) or len(folder_list) > CONNECTION_FOLDER_COUNT_MAX:
            raise SpaceError(CODE_FAILURE, f"folderList is a list of at most {CONNECTION_FOLDER_COUNT_MAX} folders")
        clean_list = sorted({self.connection_folder_arg(folder) for folder in folder_list if folder not in ("", None)})
        self.table.update(self.pk, SK_SPACE, {"connectionFolderList": clean_list})
        return {"folderList": clean_list}

    # ----------------------------------------- the places of the version before
    #
    # until this version an agent knew network places by their names (smb alone) and a drive named
    # one (access.location). an agent of this version turns its places into connections itself and
    # says them (state.connectionList, isTold false); the provider takes them up here: a row each,
    # and every drive that named the place names the connection. an agent of the version before
    # says no connection: its drives are left as they are, and work as before.

    def connection_adopt(self, agent_id, said):
        """a connection an agent made itself (from a place of the version before) given its row ->
        (the row, whether it was made now). one of that agent, kind and name that has a row already
        IS that row (the agent takes its id when it is told)."""
        if not isinstance(said, dict) or said.get("kind") not in CONNECTION_KIND_LIST or not said.get("connectionId"):
            return None, False
        row_list = self.connection_row_list()
        known = self.connection_known_find(row_list, agent_id, said)
        try:
            value = self.connection_field_build(said["kind"], {key: said.get(key) for key in CONNECTION_FIELD_BY_KIND[said["kind"]]})
            name = self.connection_name_arg(said.get("name"))
        except SpaceError:
            return None, False
        if known is not None:
            patch = dict(value, isDirectOffered=bool(said.get("isDirectOffered")) and said["kind"] == ACCESS_SMB)
            if any(known.get(key) != found for key, found in patch.items()):
                known.update(patch)
                self.table.put(known)
            return known, False
        if len(row_list) >= self.connection_count_max():
            return None, False
        row = dict(
            {"pk": self.pk, "sk": sk_conn(said["connectionId"]), "connectionId": said["connectionId"], "agentId": agent_id, "name": name, "folder": "", "kind": said["kind"]},
            **value, isDirectOffered=bool(said.get("isDirectOffered")) and said["kind"] == ACCESS_SMB, timeCreatedMs=int(said.get("timeCreatedMs") or self.time_ms),
        )
        self.table.put(row)
        return row, True

    @staticmethod
    def connection_known_find(row_list, agent_id, said):
        """the row of a connection an agent says: the one of its id, else the one of that agent, kind and name."""
        known = next((row for row in row_list if row["connectionId"] == said.get("connectionId")), None)
        if known is None:
            known = next((row for row in row_list if row.get("agentId") == agent_id and row.get("kind") == said.get("kind") and row.get("name") == said.get("name")), None)
        return known

    @staticmethod
    def drive_is_of_place(drive):
        """whether a drive still names a place of the version before, and no connection."""
        access = drive.get("access") or {}
        return access.get("kind") == ACCESS_SMB and bool(access.get("location")) and not access.get("connectionId")

    def migrate_is_wanted(self, drive_row_list, connection_row_list, state_by_agent):
        """whether something of the version before can be taken up now: an agent that says its
        connections has one the provider has no row of, or a drive of it still names a place."""
        id_set = {row["connectionId"] for row in connection_row_list}
        for agent_id, state in state_by_agent.items():
            said_list = (state or {}).get("connectionList")
            if not isinstance(said_list, list):
                continue
            if any(not one.get("isTold", True) and one.get("connectionId") not in id_set for one in said_list):
                return True
            name_set = {one.get("name") for one in said_list if one.get("kind") == ACCESS_SMB}
            if any(drive.get("agentId") == agent_id and self.drive_is_of_place(drive) and drive["access"]["location"] in name_set for drive in drive_row_list):
                return True
        return False

    def connection_migrate(self, is_dry_run=False, agent_id=None, is_told=True):
        """the places of the version before taken up, for every agent (or one) that says its
        connections: each connection it made itself gets its row, and each drive that named the
        place names the connection (its access keeps the name of the place beside it, for an agent
        of the version before). done once; asked again, it finds nothing to do.
        -> { connectionList: [the rows made], driveList: [{ driveId, name, location, connectionId }],
             skippedList: [{ driveId, name, location, why }], isDryRun }"""
        made_list, changed_list, skipped_list = [], [], []
        drive_row_list = self.drive_row_list()
        for agent in self.agent_row_list():
            if agent_id is not None and agent["agentId"] != agent_id:
                continue
            one_id = agent["agentId"]
            place_drive_list = [drive for drive in drive_row_list if drive.get("agentId") == one_id and self.drive_is_of_place(drive)]
            state = self.agent_state_get(one_id)
            said_list = (state or {}).get("connectionList")
            if not isinstance(said_list, list):
                why = "its agent never said how it is" if not state else f"its agent is of a version that keeps no connection ({state.get('version') or 'unknown'}): the drive works as before, and is taken up when the agent is updated"
                skipped_list.extend({"driveId": drive["driveId"], "name": drive.get("name") or "", "location": drive["access"]["location"], "why": why} for drive in place_drive_list)
                continue
            tell_list = []
            row_by_said = {}
            for said in said_list:
                if said.get("isTold", True) and not any(drive["access"]["location"] == said.get("name") for drive in place_drive_list if said.get("kind") == ACCESS_SMB):
                    continue
                if is_dry_run:
                    known = self.connection_known_find(self.connection_row_list(), one_id, said)
                    row, is_made = (known, False) if known is not None else (dict(connection_public(dict(said, agentId=one_id))), True)
                else:
                    row, is_made = self.connection_adopt(one_id, said)
                if row is None:
                    continue
                row_by_said[said.get("connectionId")] = row
                if is_made:
                    made_list.append(connection_public(row))
                if is_made or not said.get("isTold", True):
                    tell_list.append((OP_CONNECTION_SET, {"connection": connection_public(row)}))
            for drive in place_drive_list:
                location = drive["access"]["location"]
                said = next((one for one in said_list if one.get("kind") == ACCESS_SMB and one.get("name") == location), None)
                row = row_by_said.get(said.get("connectionId")) if said else None
                if row is None:
                    skipped_list.append({"driveId": drive["driveId"], "name": drive.get("name") or "", "location": location, "why": f"its agent says no connection named {location}"})
                    continue
                changed_list.append({"driveId": drive["driveId"], "name": drive.get("name") or "", "location": location, "connectionId": row["connectionId"]})
                if not is_dry_run:
                    drive["access"] = {"kind": ACCESS_SMB, "connectionId": row["connectionId"], "location": location, "share": drive["access"].get("share") or "", "path": drive["access"].get("path") or ""}
                    self.table.put(drive)
                    if not self.drive_is_disabled(drive):
                        tell_list.append(self.drive_tell_step(drive))
            if tell_list and is_told and not is_dry_run:
                self.agent_tell(one_id, tell_list)
        return {"connectionList": made_list, "driveList": changed_list, "skippedList": skipped_list, "isDryRun": bool(is_dry_run)}

    # ================================================================= drives

    def drive_row_list(self):
        return self.table.query_all(self.pk, SK_DRIVE_PREFIX)

    def drive_row_get(self, drive_id):
        row = self.table.get(self.pk, sk_drive(drive_id)) if isinstance(drive_id, str) and drive_id else None
        if row is None:
            raise SpaceError(CODE_NOT_FOUND, f"no drive {drive_id}", {"reason": REASON_DRIVE_MISSING})
        return row

    @staticmethod
    def drive_bind_get(row):
        """a drive as its agent is told of it."""
        return {"driveId": row["driveId"], "name": row.get("name") or "", "access": row.get("access") or {}, "setting": row.get("setting") or {}}

    @staticmethod
    def drive_is_editable(row):
        return bool((row.get("setting") or {}).get("isEditable"))

    @staticmethod
    def drive_is_disabled(row):
        """turned off by its owner: kept, listed, and asked nothing until it is turned on again."""
        return bool((row.get("setting") or {}).get("isDisabled"))

    @staticmethod
    def drive_setting_get(row):
        """the setting of a drive, every key said (a row written before a key was there lacks it)."""
        return dict(drive_setting_default_get(), **(row.get("setting") or {}))

    def drive_public(self, row, agent_state=None, is_link=False, connection_by_id=None):
        """a drive as a page reads it. direct: where its share is on its own network (what a phone
        probes), from the smb connection it names; never for a link. connection_by_id: the rows of
        the connections, where whoever asks read them all."""
        access = dict(row.get("access") or {})
        connection = None
        if access.get("connectionId") and not is_link:
            connection = connection_by_id.get(access["connectionId"]) if connection_by_id is not None else self.table.get(self.pk, sk_conn(access["connectionId"]))
        if connection is not None and access.get("kind") == ACCESS_SMB:
            # the version before read the name of a place here: answered still, as the name of the connection
            access["location"] = connection.get("name") or ""
        is_disabled = self.drive_is_disabled(row)
        state = {"state": DRIVE_DISABLED if is_disabled else DRIVE_UNKNOWN, "message": ""}
        for one in (agent_state or {}).get("driveList") or []:
            if one.get("driveId") == row["driveId"] and not is_disabled:
                state = {"state": one.get("state") or DRIVE_UNKNOWN, "message": one.get("message") or ""}
        # a drive turned off is probed by no phone: it says nothing of where its share is
        direct = None
        if connection is not None and access.get("kind") == ACCESS_SMB and not is_disabled:
            direct = {
                "kind": ACCESS_SMB, "host": connection.get("host") or "", "port": int(connection.get("port") or 445), "share": access.get("share") or "",
                "path": access.get("path") or "", "user": connection.get("user") or "", "domain": connection.get("domain") or "",
                "isOffered": bool(connection.get("isDirectOffered")),
            }
        elif self.drive_is_of_place(row) and not is_disabled:
            # a drive of the version before: where its share is, from what its agent says of the place
            for location in (agent_state or {}).get("locationList") or []:
                if location.get("name") == access.get("location"):
                    direct = {
                        "kind": ACCESS_SMB, "host": location.get("host") or "", "port": int(location.get("port") or 445), "share": access.get("share") or "",
                        "path": access.get("path") or "", "user": location.get("user") or "", "domain": location.get("domain") or "",
                        "isOffered": bool(location.get("isDirectOffered")),
                    }
        found = {
            "driveId": row["driveId"], "name": row.get("name") or "", "setting": self.drive_setting_get(row), "timeCreatedMs": int(row.get("timeCreatedMs") or 0),
            "isAgentOnline": self.state_is_online(agent_state), "isEditable": self.drive_is_editable(row) and not is_link, "state": state,
        }
        if not is_link:
            found.update({"agentId": row.get("agentId") or "", "access": access, "direct": direct})
        return found

    def drive_agent_state(self, row):
        return self.agent_state_get(row.get("agentId")) if row.get("agentId") else None

    def drive_create(self, name, agent_id, access, setting=None):
        name = self.name_arg(name, "name")
        access, agent_id = self.access_arg(access, agent_id)
        self.agent_row_get(agent_id)
        if len(self.drive_row_list()) >= self.limit("driveCountMax"):
            raise SpaceError(CODE_LIMIT, f"the space holds as many drives as it may ({self.limit('driveCountMax')})", {"limit": "driveCountMax"})
        drive_id = id_make()
        row = {
            "pk": self.pk, "sk": sk_drive(drive_id), "driveId": drive_id, "name": name, "agentId": agent_id, "access": access,
            "setting": self.setting_patch(drive_setting_default_get(), setting), "timeCreatedMs": self.time_ms,
        }
        self.table.put(row)
        is_told, message = self.agent_tell(agent_id, [self.drive_tell_step(row)])
        return {"drive": self.drive_public(row, self.drive_agent_state(row)), "isAgentTold": is_told, "agentMessage": message}

    def drive_tell_step(self, row):
        """what the agent of a drive is told when its row changed: the drive as it is bound now; a
        drive turned off is unbound, so its agent no longer looks at its folder."""
        if self.drive_is_disabled(row):
            return (OP_DRIVE_UNBIND, {"driveId": row["driveId"]})
        return (OP_DRIVE_BIND, {"drive": self.drive_bind_get(row)})

    def drive_set(self, drive_id, name=None, setting=None, access=None, agent_id=None):
        row = self.drive_row_get(drive_id)
        agent_before = row.get("agentId")
        if name is not None:
            row["name"] = self.name_arg(name, "name")
        if setting is not None:
            row["setting"] = self.setting_patch(row.get("setting") or drive_setting_default_get(), setting)
        if agent_id is not None and agent_id != agent_before:
            self.agent_row_get(agent_id)
        if access is not None:
            # the agent that is said; else the agent of the connection the access names; else the one it was of
            is_of_connection = isinstance(access, dict) and bool(access.get("connectionId"))
            row["access"], row["agentId"] = self.access_arg(access, agent_id if agent_id is not None else (None if is_of_connection else agent_before))
        elif agent_id is not None and agent_id != agent_before:
            # a connection is of one agent: a drive that names one does not go to another agent
            row["access"], row["agentId"] = self.access_arg(row.get("access"), agent_id)
        self.table.put(row)
        if row["agentId"] != agent_before and agent_before:
            self.agent_tell(agent_before, [(OP_DRIVE_UNBIND, {"driveId": drive_id})])
        is_told, message = self.agent_tell(row["agentId"], [self.drive_tell_step(row)])
        return {"drive": self.drive_public(row, self.drive_agent_state(row)), "isAgentTold": is_told, "agentMessage": message}

    def drive_remove(self, drive_id):
        row = self.drive_row_get(drive_id)
        self.link_book.remove_where(self.pk, drive_id, lambda link: True)
        self.table.delete(self.pk, row["sk"])
        if row.get("agentId"):
            self.agent_tell(row["agentId"], [(OP_DRIVE_UNBIND, {"driveId": drive_id})])
        return {}

    def drive_check(self, drive_id):
        return self.drive_ask(self.drive_use_get(drive_id), OP_DRIVE_CHECK, {}, self.wait("agentSec"))

    def drive_use_check(self, row):
        """a drive turned off is asked nothing (-8 driveDisabled), before any agent is."""
        if self.drive_is_disabled(row):
            raise SpaceError(CODE_REFUSED, f"the drive {row.get('name') or row['driveId']} is turned off: nothing of it is read or changed until it is turned on again", {"reason": REASON_DRIVE_DISABLED, "driveId": row["driveId"]})
        return row

    def drive_use_get(self, drive_id):
        """the drive, when it is in use: what every api that reads it, changes it or asks its agent
        for it takes it by. turned off: refused (-8 driveDisabled)."""
        return self.drive_use_check(self.drive_row_get(drive_id))

    def drive_editable_get(self, drive_id):
        """the drive, when it may be changed from a page; refused otherwise (-8 driveDisabled when
        it is turned off, -8 driveReadOnly when it is not editable)."""
        row = self.drive_use_get(drive_id)
        if not self.drive_is_editable(row):
            raise SpaceError(CODE_REFUSED, f"the drive {row.get('name') or drive_id} is read only: its owner makes it editable in Manage", {"reason": REASON_DRIVE_READ_ONLY, "driveId": drive_id})
        return row

    def drive_ask(self, row, op, params, wait_sec):
        """an op asked of the agent of a drive. the access of the drive goes with the task: the
        provider is the truth of what a drive is, the agent keeps nothing of it."""
        agent_row = self.agent_row_get(row.get("agentId"))
        return self.agent_data_healed(agent_row, op, dict(params, driveId=row["driveId"], access=row.get("access") or {}), wait_sec)

    def agent_data_healed(self, agent_row, op, params, wait_sec):
        """as agent_data; an agent that says it holds no such connection (it was away when the
        connection was made) is told of it, and asked again, once. the secret is not there to tell:
        a connection with an account then answers -4 driveUnreached, detail secretNeeded."""
        try:
            return self.agent_data(agent_row, op, params, wait_sec)
        except SpaceError as error:
            data = error.data if isinstance(error.data, dict) else {}
            row = self.table.get(self.pk, sk_conn(data.get("connectionId") or "")) if data.get("reason") == REASON_CONNECTION_MISSING else None
            if row is None or row.get("agentId") != agent_row["agentId"]:
                raise
        self.agent_data(agent_row, OP_CONNECTION_SET, {"connection": connection_public(row)}, self.wait("tellSec"))
        return self.agent_data(agent_row, op, params, wait_sec)

    # ================================================================ reading

    def dir_list(self, drive_id, path="", cursor=None, limit=None, sort=None, is_reverse=False, is_hidden_shown=False, drive_row=None):
        row = drive_row or self.drive_use_get(drive_id)
        offset = self.cursor_read(cursor)
        limit = self.limit_arg(limit, DIR_LIST_LIMIT_DEFAULT, self.limit("listLimitMax"))
        sort = sort or SORT_NAME
        if sort not in SORT_LIST:
            raise SpaceError(CODE_FAILURE, f"sort is one of {', '.join(SORT_LIST)}")
        data = self.drive_ask(row, OP_DIR_LIST, {
            "path": self.path_arg(path), "offset": offset, "limit": limit, "sort": sort, "isReverse": bool(is_reverse), "isHiddenShown": bool(is_hidden_shown),
        }, self.wait("listSec"))
        entry_list = data.get("entryList") or []
        total = int(data.get("total") or 0)
        end = offset + len(entry_list)
        return {"entryList": entry_list, "cursor": str(end) if end < total else None, "total": total, "path": data.get("path") or ""}

    def entry_get(self, drive_id, path, drive_row=None):
        row = drive_row or self.drive_use_get(drive_id)
        return self.drive_ask(row, OP_ENTRY_GET, {"path": self.path_arg(path)}, self.wait("agentSec"))

    def dir_count(self, drive_id, path, name_list, drive_row=None):
        row = drive_row or self.drive_use_get(drive_id)
        if not isinstance(name_list, list) or any(not isinstance(name, str) for name in name_list) or len(name_list) > DIR_COUNT_NAME_MAX:
            raise SpaceError(CODE_FAILURE, f"nameList is a list of at most {DIR_COUNT_NAME_MAX} names")
        return self.drive_ask(row, OP_DIR_COUNT, {"path": self.path_arg(path), "nameList": name_list}, self.wait("listSec"))

    def url_answer(self, key, name, size=0, mtime_ms=0):
        """the two signed addresses of bytes in the bucket: one a page shows (inline), one it saves."""
        expire_sec = int(self.config["url"]["expireSec"])
        content_type = content_type_of(name)
        return {
            "url": self.bucket.url_get(key, expire_sec, name, content_type),
            "downloadUrl": self.bucket.url_get(key, expire_sec, name, content_type, is_attachment=True),
            "expireMs": self.time_ms_get() + expire_sec * 1000, "size": int(size or 0), "mtimeMs": int(mtime_ms or 0), "name": name,
        }

    def file_url_get(self, drive_id, path_list, is_refreshed=False, drive_row=None, link_id=""):
        """an address a page reads the bytes of each file from. the agent uploads them: a file up to
        bring.inlineSizeMax within the call; a larger one as a job (bring), whose id is made here."""
        row = drive_row or self.drive_use_get(drive_id)
        path_list = self.path_list_arg(path_list, FILE_URL_COUNT_MAX)
        data = self.drive_ask(row, OP_FILE_STAGE, {
            "pathList": path_list, "isRefreshed": bool(is_refreshed), "inlineSizeMax": int(self.config["bring"].get("inlineSizeMax") or INLINE_SIZE_MAX_DEFAULT),
            "jobIdByPath": {path: job_id_make(row["agentId"]) for path in path_list}, "linkId": link_id or "",
        }, self.wait("stageSec"))
        by_path = {}
        for path, found in (data.get("byPath") or {}).items():
            if isinstance(found, dict) and found.get("key"):
                by_path[path] = self.url_answer(found["key"], found.get("name") or path_name(path), found.get("size"), found.get("mtimeMs"))
            else:
                by_path[path] = found
        return {"byPath": by_path}

    def thumb_get(self, drive_id, path_list, px=None, drive_row=None):
        row = drive_row or self.drive_use_get(drive_id)
        path_list = self.path_list_arg(path_list, THUMB_COUNT_MAX)
        px = THUMB_PX_DEFAULT if px is None else px
        if not isinstance(px, int) or isinstance(px, bool) or px < 32 or px > THUMB_PX_MAX:
            raise SpaceError(CODE_FAILURE, f"px is a number from 32 to {THUMB_PX_MAX}")
        data = self.drive_ask(row, OP_THUMB_STAGE, {"pathList": path_list, "px": px}, self.wait("stageSec"))
        expire_sec = int(self.config["url"]["expireSec"])
        by_path = {}
        for path, found in (data.get("byPath") or {}).items():
            if isinstance(found, dict) and found.get("key"):
                by_path[path] = {"url": self.bucket.url_get(found["key"], expire_sec, None, "image/jpeg"), "expireMs": self.time_ms_get() + expire_sec * 1000}
            else:
                by_path[path] = found
        return {"byPath": by_path}

    def text_size_max(self):
        return int(self.config["text"].get("sizeMax") or TEXT_SIZE_MAX_DEFAULT)

    def text_get(self, drive_id, path, drive_row=None):
        row = drive_row or self.drive_use_get(drive_id)
        return self.drive_ask(row, OP_TEXT_GET, {"path": self.path_arg(path, is_root_allowed=False), "sizeMax": self.text_size_max()}, self.wait("agentSec"))

    def file_search(self, drive_id, path, query, limit=None, drive_row=None, is_deep=True):
        row = drive_row or self.drive_use_get(drive_id)
        if not isinstance(query, str) or not query.strip() or len(query) > QUERY_LENGTH_MAX:
            raise SpaceError(CODE_FAILURE, f"query is a text, not empty, of at most {QUERY_LENGTH_MAX} characters")
        limit = self.limit_arg(limit, SEARCH_LIMIT_DEFAULT, self.limit("searchLimitMax"))
        return self.drive_ask(row, OP_FILE_SEARCH, {"path": self.path_arg(path), "query": query.strip(), "limit": limit, "isDeep": bool(is_deep)}, self.wait("searchSec"))

    # =============================================================== changing

    def folder_create(self, drive_id, path):
        row = self.drive_editable_get(drive_id)
        return self.drive_ask(row, OP_FOLDER_CREATE, {"path": self.path_new_arg(path)}, self.wait("agentSec"))

    def text_write(self, drive_id, path, text, base=None, is_forced=False, is_new=False):
        """a file written whole by the agent of its drive. the text goes through the bucket (a queue
        takes 256 KB), named by its key and its sha256; removed however the call ended, so a write
        that was given up is never done later."""
        row = self.drive_editable_get(drive_id)
        path = self.path_new_arg(path)
        if not isinstance(text, str):
            raise SpaceError(CODE_FAILURE, "text is the whole text of the file")
        data = text.encode("utf-8")
        if len(data) > self.text_size_max():
            raise SpaceError(CODE_LIMIT, f"a text a page writes is {self.text_size_max()} bytes at most (this one: {len(data)})", {"limit": "textSizeMax"})
        if base is not None and (not isinstance(base, dict) or not all(isinstance(base.get(key), int) for key in ("mtimeMs", "size"))):
            raise SpaceError(CODE_FAILURE, "base is { mtimeMs, size } of the file as it was read")
        agent_row = self.agent_row_get(row.get("agentId"))
        self.agent_online_check(agent_row)
        key = write_key(agent_row["agentId"], id_make(16))
        self.bucket.put(key, gzip.compress(data), "text/plain; charset=utf-8", "gzip")
        try:
            return self.drive_ask(row, OP_TEXT_WRITE, {
                "path": path, "textKey": key, "textHash": text_hash(text), "base": base, "isForced": bool(is_forced), "isNew": bool(is_new),
            }, self.wait("agentSec"))
        finally:
            self.bucket.delete(key)

    def entry_rename(self, drive_id, path, name_new):
        row = self.drive_editable_get(drive_id)
        why = name_why(name_new)
        if why:
            raise SpaceError(CODE_FAILURE, why, {"reason": REASON_NAME_BAD})
        return self.drive_ask(row, OP_ENTRY_RENAME, {"path": self.path_arg(path, is_root_allowed=False), "nameNew": name_new}, self.wait("agentSec"))

    def on_exist_arg(self, on_exist):
        on_exist = on_exist or ON_EXIST_REFUSE
        if on_exist not in ON_EXIST_LIST:
            raise SpaceError(CODE_FAILURE, f"onExist is one of {', '.join(ON_EXIST_LIST)}")
        return on_exist

    def entry_copy(self, item_list, to, is_move=False, on_exist=None):
        """things copied or moved into a folder, by ONE agent (it reaches every drive named): a job."""
        if not isinstance(item_list, list) or not item_list or len(item_list) > COPY_ITEM_COUNT_MAX or any(not isinstance(item, dict) for item in item_list):
            raise SpaceError(CODE_FAILURE, f"itemList is a list of {{ driveId, path }}, {COPY_ITEM_COUNT_MAX} at most")
        if not isinstance(to, dict):
            raise SpaceError(CODE_FAILURE, "to is { driveId, path }: the folder they go into")
        to_row = self.drive_editable_get(to.get("driveId"))
        to_path = self.path_arg(to.get("path"))
        row_by_id = {to_row["driveId"]: to_row}
        item_clean_list = []
        for item in item_list:
            drive_id = item.get("driveId")
            if drive_id not in row_by_id:
                row_by_id[drive_id] = self.drive_editable_get(drive_id) if is_move else self.drive_use_get(drive_id)
            elif is_move:
                self.drive_editable_get(drive_id)
            path = self.path_arg(item.get("path"), is_root_allowed=False)
            if drive_id == to_row["driveId"] and path_is_within(to_path, path):
                raise SpaceError(CODE_FAILURE, f"{path} does not go into itself")
            item_clean_list.append({"driveId": drive_id, "access": row_by_id[drive_id].get("access") or {}, "path": path})
        if len({row.get("agentId") for row in row_by_id.values()}) != 1:
            raise SpaceError(CODE_REFUSED, "the drives named are of more than one agent: none of them reaches both", {"reason": REASON_AGENT_DIFFER})
        agent_row = self.agent_row_get(to_row["agentId"])
        job_id = job_id_make(agent_row["agentId"])
        self.agent_data_healed(agent_row, OP_ENTRY_COPY, {
            "jobId": job_id, "itemList": item_clean_list, "to": {"driveId": to_row["driveId"], "access": to_row.get("access") or {}, "path": to_path},
            "isMove": bool(is_move), "onExist": self.on_exist_arg(on_exist),
        }, self.wait("agentSec"))
        return {"jobId": job_id}

    def entry_delete(self, drive_id, path_list):
        row = self.drive_editable_get(drive_id)
        path_list = self.path_list_arg(path_list, COPY_ITEM_COUNT_MAX, is_root_allowed=False)
        job_id = job_id_make(row["agentId"])
        self.drive_ask(row, OP_ENTRY_DELETE, {"jobId": job_id, "pathList": path_list}, self.wait("agentSec"))
        return {"jobId": job_id}

    def upload_begin(self, drive_id, path, name, size):
        """an address a page puts the bytes of a file at. what the upload is of is kept in a row until
        uploadEnd (a day at most)."""
        row = self.drive_editable_get(drive_id)
        path = self.path_arg(path)
        why = name_why(name)
        if why:
            raise SpaceError(CODE_FAILURE, why, {"reason": REASON_NAME_BAD})
        size_max = int(self.config["upload"]["sizeMax"])
        if not isinstance(size, int) or isinstance(size, bool) or size < 0:
            raise SpaceError(CODE_FAILURE, "size is how many bytes the file has")
        if size > size_max:
            raise SpaceError(CODE_LIMIT, f"a file uploaded is {size_max} bytes at most (this one: {size})", {"limit": "uploadSizeMax"})
        self.agent_online_check(self.agent_row_get(row.get("agentId")))
        upload_id = id_make(16)
        key = upload_key(row["agentId"], upload_id)
        self.table.put({
            "pk": self.pk, "sk": f"{SK_UPLOAD_PREFIX}{upload_id}", "uploadId": upload_id, "driveId": drive_id, "path": path, "name": name, "size": size, "key": key,
            "timeMs": self.time_ms, "expireAt": self.time_ms // 1000 + UPLOAD_KEEP_SEC,
        })
        return dict(self.bucket.put_url_get(key, int(self.config["url"]["expireSec"])), uploadId=upload_id)

    def upload_end(self, drive_id, upload_id, on_exist=None):
        """the bytes are in the bucket: the agent takes them to the drive (a job, take)."""
        upload = self.table.get(self.pk, f"{SK_UPLOAD_PREFIX}{upload_id}") if isinstance(upload_id, str) and upload_id else None
        if upload is None or upload.get("driveId") != drive_id:
            raise SpaceError(CODE_NOT_FOUND, "no such upload: it was ended already, or never begun", {"reason": "uploadMissing"})
        row = self.drive_editable_get(drive_id)
        head = self.bucket.head(upload["key"])
        if head is None:
            raise SpaceError(CODE_REFUSED, "the bytes of the upload are not in the bucket: they were not sent, or a day has passed", {"reason": REASON_UPLOAD_GONE})
        job_id = job_id_make(row["agentId"])
        self.drive_ask(row, OP_UPLOAD_TAKE, {
            "jobId": job_id, "path": upload["path"], "name": upload["name"], "uploadKey": upload["key"], "size": int(head["size"]), "onExist": self.on_exist_arg(on_exist),
        }, self.wait("agentSec"))
        self.table.delete(self.pk, upload["sk"])
        return {"jobId": job_id}

    # ================================================================== jobs

    def agent_id_set(self):
        return {row["agentId"] for row in self.agent_row_list()}

    def job_answer(self, row):
        """a job as a page reads it. a file brought: its result carries the addresses of its bytes."""
        job = job_public(row)
        result = job.get("result")
        if row.get("kind") == JOB_BRING and row.get("state") == JOB_DONE and isinstance(result, dict) and result.get("key"):
            job["result"] = self.url_answer(result["key"], result.get("name") or "", result.get("size"), result.get("mtimeMs"))
        return job

    def job_get(self, job_id_list, link_id=None):
        """jobs by their ids, as their agents last wrote them. a job that is none, or of an agent of
        another space, is left out. link_id: the jobs a link began alone."""
        if not isinstance(job_id_list, list) or len(job_id_list) > JOB_GET_COUNT_MAX:
            raise SpaceError(CODE_FAILURE, f"jobIdList is a list of at most {JOB_GET_COUNT_MAX} ids")
        agent_id_set = self.agent_id_set()
        key_list = []
        for job_id in job_id_list:
            read = job_id_read(job_id)
            if read and read[0] in agent_id_set:
                key_list.append((pk_agent(read[0]), sk_job(job_id)))
        row_by_key = self.table.batch_get(key_list) if key_list else {}
        job_list = []
        for key in key_list:
            row = row_by_key.get(key)
            if row is not None and (link_id is None or row.get("linkId") == link_id):
                job_list.append(self.job_answer(row))
        return {"jobList": job_list}

    def job_list(self):
        row_list = []
        for agent_id in self.agent_id_set():
            row_list.extend(row for row in self.table.query_all(pk_agent(agent_id), SK_JOB_PREFIX) if not row.get("linkId"))
        row_list.sort(key=lambda row: int(row.get("timeStartMs") or 0), reverse=True)
        return {"jobList": [self.job_answer(row) for row in row_list[:JOB_LIST_MAX]]}

    def job_cancel(self, job_id):
        read = job_id_read(job_id)
        if not read or read[0] not in self.agent_id_set():
            raise SpaceError(CODE_NOT_FOUND, "no such job", {"reason": REASON_JOB_MISSING})
        self.agent_data(self.agent_row_get(read[0]), OP_JOB_CANCEL, {"jobId": job_id}, self.wait("tellSec"))
        return {}

    # ============================================================== bookmarks

    def bookmark_get(self):
        row = self.table.get(self.pk, SK_BOOKMARK) or {}
        return {"itemList": row.get("itemList") or [], "version": int(row.get("version") or 0)}

    def bookmark_set(self, item_list, version_base):
        """the bookmarks written whole. versionBase: the version they were read at; another one in
        the table is refused (-2 bookmarkChanged) with what is there now."""
        now = self.bookmark_get()
        if version_base != now["version"]:
            raise SpaceError(CODE_CONFLICT, "the bookmarks were changed elsewhere since they were read", dict(now, reason=REASON_BOOKMARK_CHANGED))
        if not isinstance(item_list, list) or len(item_list) > BOOKMARK_COUNT_MAX:
            raise SpaceError(CODE_FAILURE, f"itemList is a list of at most {BOOKMARK_COUNT_MAX} bookmarks")
        clean_list, id_set = [], set()
        for item in item_list:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not item["id"] or item["id"] in id_set or item.get("kind") not in BOOKMARK_KIND_LIST:
                raise SpaceError(CODE_FAILURE, "a bookmark is { id, kind (folder | place), name, parentId, rank?, driveId?, path? }, its id its own")
            id_set.add(item["id"])
            clean = {"id": item["id"], "kind": item["kind"], "name": str(item.get("name") or "")[:NAME_LENGTH_MAX], "parentId": str(item.get("parentId") or "")}
            if isinstance(item.get("rank"), str) and item["rank"]:
                clean["rank"] = item["rank"][:200]
            if item["kind"] == "place":
                clean["driveId"] = str(item.get("driveId") or "")
                clean["path"] = self.path_arg(item.get("path"))
            clean_list.append(clean)
        # a bookmark lies in a folder that is there (else at the top)
        folder_id_set = {item["id"] for item in clean_list if item["kind"] == "folder"}
        for item in clean_list:
            if item["parentId"] not in folder_id_set or item["parentId"] == item["id"]:
                item["parentId"] = ""
        version = now["version"] + 1
        self.table.put({"pk": self.pk, "sk": SK_BOOKMARK, "itemList": clean_list, "version": version, "timeMs": self.time_ms})
        return {"version": version}

    # ============================================================ direct mode

    def direct_access_get(self, drive_id, public_key):
        """what a phone needs to ask the share of a drive itself, sealed by the agent for a key of
        the phone: nothing here can read it."""
        row = self.drive_use_get(drive_id)
        if (row.get("access") or {}).get("kind") != ACCESS_SMB:
            raise SpaceError(CODE_REFUSED, "a phone asks a share itself by smb requests alone: a drive of another kind is not asked directly", {"reason": REASON_DIRECT_NOT_OFFERED})
        if not isinstance(public_key, str) or not 100 < len(public_key) < 2000:
            raise SpaceError(CODE_FAILURE, "publicKey is the public half of a key of the device (base64 of its spki)")
        return self.drive_ask(row, OP_DIRECT_ACCESS, {"publicKey": public_key}, self.wait("agentSec"))

    # =========================================================== public links

    @property
    def link_book(self):
        return LinkBook(LinkDb(self.table), LINK_PERMISSION_LIST, id_make, self.time_ms_get, self.limit("linkCountMax"))

    def link_answer(self, row):
        """a link as its owner reads it: key is what its address carries (the instance and the token)."""
        return dict(self.link_book.link_public(row, self.time_text), key=f"{self.service_id}.{row['token']}", timeExpireMs=int(row.get("timeExpireMs") or 0))

    def link_list(self, drive_id=None, path=None):
        """the links of the space, of one drive, or of one folder of it, the newest first."""
        if drive_id:
            self.drive_row_get(drive_id)
        # every link of the space lies below one prefix, the newest of each drive first
        row_list = self.link_book.row_list(self.pk, drive_id) if drive_id else list(reversed(self.table.query_all(self.pk, SK_LINK)))
        if drive_id and path is not None:
            path = self.path_arg(path)
            row_list = [row for row in row_list if (row.get("target") or {}).get("path", "") == path]
        return {"linkList": [self.link_answer(row) for row in row_list], "describe": self.link_book.describe()}

    @staticmethod
    def link_permission_arg(permission_list):
        """what a link gives, as asked: reading is always among it."""
        if permission_list is None:
            return None
        if not isinstance(permission_list, list):
            raise SpaceError(CODE_FAILURE, f"permissionList is a list of {PERMISSION_READ} and {PERMISSION_DEEP}")
        return list(dict.fromkeys([PERMISSION_READ] + permission_list))

    def link_create(self, drive_id, path, permission_list, expire, note=""):
        self.drive_row_get(drive_id)
        row = self.link_book.create(self.pk, drive_id, {"driveId": drive_id, "path": self.path_arg(path)}, self.link_permission_arg(permission_list) or [PERMISSION_READ], expire, note or "")
        return {"link": self.link_answer(row)}

    def link_set(self, drive_id, link_id, permission_list=None, expire=None, note=None):
        return {"link": self.link_answer(self.link_book.set(self.pk, drive_id, link_id, self.link_permission_arg(permission_list), expire, note))}

    def link_revoke(self, drive_id, link_id):
        return {"link": self.link_answer(self.link_book.revoke(self.pk, drive_id, link_id))}

    def link_remove(self, drive_id, link_id):
        self.link_book.remove(self.pk, drive_id, link_id)
        return {"linkId": link_id}

    def link_call(self, token, api_name, params):
        """an api asked by whoever holds a public link, for the folder of the link and nothing
        above it: a path asked is of that folder. a link that is not deep reads its own folder
        alone (-8 linkNotDeep below it). reading only."""
        book = self.link_book
        row = book.open(token)
        # a link is of the space it was issued in
        if row.get("pk") != self.pk:
            raise LinkRefusal(CODE_REFUSED, "this link is none: it was removed, or its address is mistyped", {"reason": REASON_LINK_UNKNOWN})
        book.permission_check(row, PERMISSION_READ)
        target = row.get("target") or {}
        drive_id = target.get("driveId") or ""
        drive_row = self.table.get(self.pk, sk_drive(drive_id))
        if drive_row is None:
            raise LinkRefusal(CODE_REFUSED, "the drive this link opened a folder of is removed", {"reason": REASON_LINK_UNAVAILABLE})
        # a drive turned off shares nothing: the link is kept, and opens its folder again when the drive is turned on
        if self.drive_is_disabled(drive_row):
            raise LinkRefusal(CODE_REFUSED, "this folder is not shared now: its owner turned the drive off", {"reason": REASON_DRIVE_DISABLED})
        if api_name not in LINK_API_LIST:
            raise SpaceError(CODE_REFUSED, f"a link asks: {', '.join(LINK_API_LIST)}", {"reason": REASON_LINK_API})
        if params is not None and not isinstance(params, dict):
            raise SpaceError(CODE_FAILURE, "params is a mapping")
        params = dict(params or {})
        root = target.get("path") or ""
        is_deep = PERMISSION_DEEP in (row.get("permissionList") or [])
        link_id = row.get("linkId") or ""

        def inner(path, is_folder_read=False):
            """a path of the link -> the path of the drive. is_folder_read: what is asked reads what a
            folder holds (not deep: its own folder alone); else a thing lying in a folder is read
            (not deep: one directly in its folder)."""
            path = self.path_arg(path)
            depth = len(path.split("/")) if path else 0
            if not is_deep and depth > (0 if is_folder_read else 1):
                raise SpaceError(CODE_REFUSED, "this link opens the folder alone, not the folders in it", {"reason": REASON_LINK_NOT_DEEP})
            return path_join(root, path)

        if api_name == "linkGet":
            return {
                "link": dict(book.link_visitor(row, self.time_text), name=path_name(root) or drive_row.get("name") or "", isDeep=is_deep, note="", timeExpireMs=int(row.get("timeExpireMs") or 0)),
                "isAgentOnline": self.state_is_online(self.drive_agent_state(drive_row)),
            }
        if api_name == "dirList":
            found = self.dir_list(drive_id, inner(params.get("path"), True), params.get("cursor"), params.get("limit"), params.get("sort"), bool(params.get("isReverse")), False, drive_row)
            return dict(found, path=self.path_arg(params.get("path")))
        if api_name == "entryGet":
            return self.entry_get(drive_id, inner(params.get("path")), drive_row)
        if api_name == "dirCount":
            return self.dir_count(drive_id, inner(params.get("path"), True) if is_deep else self.link_not_deep(), params.get("nameList"), drive_row)
        if api_name == "textGet":
            return self.text_get(drive_id, inner(params.get("path")), drive_row)
        if api_name == "fileSearch":
            found = self.file_search(drive_id, inner(params.get("path"), True), params.get("query"), params.get("limit"), drive_row, is_deep)
            base = inner(params.get("path"), True)
            return dict(found, hitList=[dict(hit, path=self.path_strip(hit.get("path") or "", root)) for hit in found.get("hitList") or []], base=self.path_strip(base, root))
        if api_name == "jobGet":
            return self.job_get(params.get("jobIdList"), link_id)
        path_list = params.get("pathList")
        if not isinstance(path_list, list):
            raise SpaceError(CODE_FAILURE, "pathList is a list of paths")
        # a path the link does not open is refused by itself: the others are answered
        inner_by_path, by_path = {}, {}
        for path in path_list:
            try:
                inner_by_path[path] = inner(path)
            except SpaceError as error:
                by_path[str(path)] = {"code": error.code, "message": error.message, "data": error.data}
        if inner_by_path:
            if api_name == "thumbGet":
                found = self.thumb_get(drive_id, list(inner_by_path.values()), params.get("px"), drive_row)
            else:
                found = self.file_url_get(drive_id, list(inner_by_path.values()), False, drive_row, link_id)
            by_path.update({path: found["byPath"].get(inner_path) for path, inner_path in inner_by_path.items() if inner_path in found["byPath"]})
        return {"byPath": by_path}

    @staticmethod
    def link_not_deep():
        raise SpaceError(CODE_REFUSED, "this link opens the folder alone, not the folders in it", {"reason": REASON_LINK_NOT_DEEP})

    @staticmethod
    def path_strip(path, root):
        return path[len(root) + 1:] if root and path.startswith(root + "/") else ("" if path == root else path)

    # ========================================================= an agent connects

    def agent_connect(self, params):
        """an agent asks where everything is, signed with its secret. an agent that is not
        of this space and a signature that does not hold are one answer."""
        params = params if isinstance(params, dict) else {}
        agent_id = params.get("agentId")
        row = self.table.get(self.pk, sk_agent(agent_id)) if isinstance(agent_id, str) and agent_id else None
        said = connect_verify(row["secret"], params, self.time_ms_get()) if row is not None else "it is no agent of this space"
        if said:
            raise SpaceError(CODE_REFUSED, "the agent is not let in: it is none of this space, its signature is wrong, or its clock is far off", {"reason": REASON_SIGN_WRONG})
        # the places of the version before, where this agent says its connections already
        try:
            self.connection_migrate(agent_id=agent_id, is_told=False)
        except SpaceError:
            pass
        # a drive turned off is bound to no agent: nothing looks at its folder
        drive_list = [drive for drive in self.drive_row_list() if drive.get("agentId") == agent_id and not self.drive_is_disabled(drive)]
        place = self.platform.place_get()
        return {
            "serviceId": self.service_id, "agentId": agent_id, "name": row.get("name") or "",
            "region": place["region"], "tableName": place["tableName"], "bucketName": place["bucketName"], "queueUrl": row["queueUrl"],
            "credential": self.platform.credential_issue(agent_id, row["queueUrl"]),
            "driveList": [self.drive_bind_get(drive) for drive in drive_list],
            # its connections, as their rows say them (never a secret: the agent keeps those). an agent of
            # the version before reads none of this
            "connectionList": [connection_public(row) for row in self.connection_row_list() if row.get("agentId") == agent_id],
            "heartbeatSec": int(self.config.get("heartbeatSec") or 60), "timeMs": self.time_ms_get(),
        }

    # ================================================================ arguments

    def name_arg(self, value, key):
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > NAME_LENGTH_MAX:
            raise SpaceError(CODE_FAILURE, f"{key} is a text, not empty, of at most {NAME_LENGTH_MAX} characters")
        return value.strip()

    def limit_arg(self, value, default, limit_max):
        if value is None:
            return min(default, limit_max)
        if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > limit_max:
            raise SpaceError(CODE_FAILURE, f"limit is a number from 1 to {limit_max}")
        return value

    @staticmethod
    def cursor_read(cursor):
        if cursor in (None, ""):
            return 0
        try:
            offset = int(cursor)
        except (TypeError, ValueError):
            offset = -1
        if offset < 0:
            raise SpaceError(CODE_FAILURE, "cursor is what the page before answered")
        return offset

    def path_arg(self, path, is_root_allowed=True):
        """a path of a drive as asked: names joined by /; one that leaves the drive is refused."""
        if path is None:
            path = ""
        if not isinstance(path, str) or len(path) > PATH_LENGTH_MAX:
            raise SpaceError(CODE_FAILURE, f"path is a text of at most {PATH_LENGTH_MAX} characters")
        found = path_norm(path)
        if found is None:
            raise SpaceError(CODE_FAILURE, "a path never leaves its drive", {"reason": REASON_NAME_BAD})
        if not found and not is_root_allowed:
            raise SpaceError(CODE_FAILURE, "path names a file or a folder of the drive, not the drive itself")
        return found

    def path_new_arg(self, path):
        """the path of something made: every name of it one a disk takes."""
        path = self.path_arg(path, is_root_allowed=False)
        for part in path.split("/"):
            why = name_why(part)
            if why:
                raise SpaceError(CODE_FAILURE, f"{part}: {why}", {"reason": REASON_NAME_BAD})
        return path

    def path_list_arg(self, path_list, count_max, is_root_allowed=False):
        if not isinstance(path_list, list) or not path_list or len(path_list) > count_max:
            raise SpaceError(CODE_FAILURE, f"pathList is a list of paths, {count_max} at most")
        return list(dict.fromkeys(self.path_arg(path, is_root_allowed) for path in path_list))

    def access_arg(self, value, agent_id=None):
        """how an agent reaches a drive, as a row keeps it: never a password -> (access, the agent
        that reaches it). a drive that names a connection is of the agent of the connection."""
        kind_list = [kind for kind in CONNECTION_KIND_LIST]
        says = f"access is {{ kind: {' | '.join(kind_list)}, connectionId, share (smb), path }} or {{ kind: {ACCESS_LOCAL}, path }}"
        if not isinstance(value, dict):
            raise SpaceError(CODE_FAILURE, says)
        path = value.get("path", "")
        if path is None:
            path = ""
        if not isinstance(path, str) or len(path) > PATH_LENGTH_MAX:
            raise SpaceError(CODE_FAILURE, f"access.path is a text of at most {PATH_LENGTH_MAX} characters")
        kind = value.get("kind")
        if kind == ACCESS_LOCAL:
            if not path.strip().startswith("/"):
                raise SpaceError(CODE_FAILURE, "access.path is the folder of the machine of the agent, from its root (/home/…)")
            if not agent_id:
                raise SpaceError(CODE_FAILURE, "a folder of a machine names the agent of that machine (agentId)")
            return {"kind": ACCESS_LOCAL, "path": path.strip()}, agent_id
        connection_id, location = value.get("connectionId"), value.get("location")
        connection = None
        if connection_id:
            connection = self.connection_row_get(connection_id)
        elif kind == ACCESS_SMB and isinstance(location, str) and location.strip():
            # the version before: a place named by its name. the smb connection of that name of the agent, where it has its row
            connection = next((row for row in self.connection_row_list() if row.get("agentId") == agent_id and row.get("kind") == ACCESS_SMB and row.get("name") == location.strip()), None)
            if connection is None and not agent_id:
                raise SpaceError(CODE_FAILURE, "a place named by its name names the agent that knows it (agentId)")
        else:
            raise SpaceError(CODE_FAILURE, says)
        if connection is not None:
            kind = kind or connection.get("kind")
            if kind != connection.get("kind"):
                raise SpaceError(CODE_FAILURE, f"the connection {connection.get('name')} is of kind {connection.get('kind')}, not {kind}")
            if agent_id and agent_id != connection.get("agentId"):
                raise SpaceError(CODE_REFUSED, f"the connection {connection.get('name')} is of another agent: a drive is of the agent of its connection", {"reason": REASON_AGENT_DIFFER})
        found = path_norm(path)
        if found is None:
            raise SpaceError(CODE_FAILURE, "access.path is a folder below what the connection reaches: names joined by /", {"reason": REASON_NAME_BAD})
        access = {"kind": kind}
        if connection is not None:
            access["connectionId"] = connection["connectionId"]
        else:
            access["location"] = location.strip()
        if kind == ACCESS_SMB:
            share = value.get("share")
            if not isinstance(share, str) or not share.strip("/\\ ") or any(char in share.strip("/\\ ") for char in "/\\"):
                raise SpaceError(CODE_FAILURE, "access.share is the name of a share of the connection")
            access["share"] = share.strip("/\\ ")
        access["path"] = found
        return access, (connection.get("agentId") if connection is not None else agent_id)

    def setting_patch(self, setting, patch):
        """a setting with the keys of a patch replaced, checked."""
        if patch is None:
            return setting
        if not isinstance(patch, dict):
            raise SpaceError(CODE_FAILURE, "setting is a mapping")
        for key, value in patch.items():
            type_asked = SETTING_TYPE_BY_KEY.get(key)
            if type_asked is None:
                raise SpaceError(CODE_FAILURE, f"setting has no key {key}: {', '.join(SETTING_TYPE_BY_KEY)}")
            if not isinstance(value, type_asked):
                raise SpaceError(CODE_FAILURE, f"setting.{key} is of another type")
        return dict(setting, **patch)


def space_all_remove(table, bucket, platform, config):
    """every space there is, removed (the template is being terminated) -> how many."""
    count = 0
    for row in table.query_all(PK_SPACE_LIST):
        Space(table, bucket, platform, config, row["serviceId"], row.get("ownerId") or "").remove()
        count += 1
    return count
