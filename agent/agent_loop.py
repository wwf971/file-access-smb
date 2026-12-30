# the local agent of file-remote: one process at home that asks storages of its network (smb,
# ftp, webdav, nfs: each from user space, nothing mounted) and reads folders of its machine, and
# does what the provider asks through its queue. design: ../doc/file-remote-agent.md
#
# START READING HERE: Agent.op_run(op, params). EVERY op of the agent is named in ONE table
# (Agent.OP_TABLE: op -> method), and is asked two ways and done the same way for both:
#   a task of the provider      taken from the queue of the agent, its signature checked
#                               (file_protocol.task_verify), its result written as a row
#                               (a#{agentId} / task#{taskId}; an answer too long for a row: in the bucket)
#   the local api               agent_http.py, on the loopback address
#
# THE AGENT KEEPS NOTHING OF A DRIVE. every task that names a drive carries its access
# ({ kind: smb | ftp | webdav | nfs, connectionId, share?, path } | { kind: local, path }): the
# provider is the truth of what a drive is. the agent remembers the drives bound to it only to say
# whether each is reached.
#
# IT KEEPS ITS CONNECTIONS (agent_connection.py): the copy of the rows of the provider, and THE SECRET
# OF EACH, WHICH IS KEPT NOWHERE ELSE. the provider tells it of a connection made, changed or removed
# (connectionSet, connectionRemove) and hands it all of them when it connects (connection_settle).
# THE VERSION BEFORE knew network places by their names: a file of it is taken up (agent_config.py),
# a task naming a place (access.location) is answered, and locationList / locationSet / locationRemove
# are answered over the smb connections.
#
# what runs while the agent runs (Agent.start):
#   the task loop      queue.receive (long polling) -> a pool of workers, so a list never waits
#                      behind another task; what takes long is a job with a thread of its own (agent_job.py)
#   the beat           every few seconds: the cloud connected (again before its credential ends);
#                      every heartbeatSec, and whenever something changed: the state row of the
#                      agent (a#{agentId} / state); every few minutes: the drives looked at
#
#   agent_memory_start(dir_data, agent_id, secret, table, queue, bucket)    an agent on a table, a
#       queue and a bucket in memory, its threads started: the tests, a whole stack on one machine

import gzip
import json
import platform
import socket
import sys
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor

from agent_access import access_make, os_error_raise, rel_name, unreached_error
from agent_cloud import CloudAws, CloudMemory
from agent_config import AGENT_KEY_LIST, AGENT_VERSION, AgentConfig, connection_from_location
from agent_connection import capability_all, connection_access, connection_check, connection_forget, connection_of, connection_state_fixed, password_of
from agent_direct import seal
from agent_error import CODE_BAD, CODE_NOT_FOUND, CODE_REFUSED, AgentError, answer_error, answer_ok
from agent_file import FileDesk
from agent_job import JobManager
from file_protocol import (
    ACCESS_SMB,
    CODE_FAILURE,
    CONNECTION_KIND_LIST,
    CONNECTION_READY,
    CONNECTION_UNKNOWN,
    CONNECTION_UNREACHED,
    DETAIL_ACCOUNT_REFUSED,
    DETAIL_SECRET_NEEDED,
    DRIVE_READY,
    DRIVE_UNREACHED,
    HOST_MODE_NONE,
    HOST_MODE_RW,
    JOB_COPY,
    JOB_DELETE,
    JOB_MOVE,
    JOB_TAKE,
    OP_AGENT_INFO,
    OP_CONNECTION_CHECK,
    OP_CONNECTION_LOOK,
    OP_CONNECTION_REMOVE,
    OP_CONNECTION_SET,
    OP_CREDENTIAL_REFRESH,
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
    OP_LOCATION_LIST,
    OP_LOCATION_REMOVE,
    OP_LOCATION_SET,
    OP_LOOK_LIST,
    OP_SETTING_SET,
    OP_TEXT_GET,
    OP_TEXT_WRITE,
    OP_THUMB_STAGE,
    OP_UPLOAD_TAKE,
    OP_WRITE_LIST,
    REASON_CONNECTION_MISSING,
    REASON_DIRECT_NOT_OFFERED,
    REASON_LOCATION_UNKNOWN,
    REASON_LOCATION_USED,
    RESULT_ROW_SIZE_MAX,
    SEAL_ALGORITHM,
    SK_STATE,
    SORT_NAME,
    TEXT_SIZE_MAX_DEFAULT,
    THUMB_PX_DEFAULT,
    WRITE_AGE_MAX_MS,
    connection_public,
    connection_secret_is_needed,
    join_token_read,
    path_norm,
    pk_agent,
    result_key,
    result_row_build,
    task_verify,
)

# an op of the local api alone: no task asks it
OP_JOIN = "join"

TASK_WORKER = 16
BEAT_SEC = 5
DRIVE_CHECK_SEC = 300
THUMB_CLEAN_SEC = 6 * 3600
LOOK_ENTRY_MAX = 2000
# a task is not answered when it waited this long: whoever asked is gone
TASK_STALE_MS = 5 * 60 * 1000
LOCATION_NAME_MAX = 40
HEARTBEAT_SEC_MIN = 10


def time_ms():
    return int(time.time() * 1000)


class Agent:
    def __init__(self, config, cloud=None):
        self.config = config
        self.cloud = cloud if cloud is not None else CloudAws(config)
        self.file = FileDesk(self)
        self.job = JobManager(self)
        self.stop_event = threading.Event()
        self.state_event = threading.Event()
        self.thread_list = []
        self.pool = None
        self.http = None
        self.time_started_ms = time_ms()
        # driveId -> { state, message }: what the last look at each drive said
        self.drive_state_by_id = {}
        self.drive_lock = threading.Lock()
        self.time_drive_check = 0.0
        # connectionId -> { state, message, detail, timeMs }: what the last look at each connection said
        self.connection_state_by_id = {}
        # the connections looked at at the next round whatever was said of them (made, changed)
        self.connection_look_set = set()
        self.connection_lock = threading.Lock()
        self.time_connection_check = 0.0
        if config.location_migrated_list:
            self.log(f"the places of the version before are connections now: {', '.join(config.location_migrated_list)}")

    # =================================================================== ops

    def op_run(self, op, params=None):
        """one op done -> { code, message, data }. never raises."""
        method_name = self.OP_TABLE.get(op)
        if method_name is None:
            return answer_error(CODE_BAD, f"the agent has no op {op}")
        try:
            return answer_ok(getattr(self, method_name)(params if isinstance(params, dict) else {}))
        except AgentError as error:
            return answer_error(error.code, error.message, error.data)
        except OSError as error:
            try:
                os_error_raise(error, str((params or {}).get("path") or "the folder of the drive"))
            except AgentError as said:
                return answer_error(said.code, said.message, said.data)
        except Exception as error:  # noqa: BLE001
            traceback.print_exc()
            return answer_error(CODE_FAILURE, f"{type(error).__name__}: {error}")

    OP_TABLE = {
        # the agent itself
        OP_AGENT_INFO: "op_agent_info",
        OP_SETTING_SET: "op_setting_set",
        OP_CREDENTIAL_REFRESH: "op_credential_refresh",
        OP_JOIN: "op_join",
        # its connections (told by the provider), and the places of the version before over them
        OP_CONNECTION_SET: "op_connection_set",
        OP_CONNECTION_REMOVE: "op_connection_remove",
        OP_CONNECTION_CHECK: "op_connection_check",
        OP_CONNECTION_LOOK: "op_connection_look",
        OP_LOCATION_LIST: "op_location_list",
        OP_LOCATION_SET: "op_location_set",
        OP_LOCATION_REMOVE: "op_location_remove",
        # looking around
        OP_LOOK_LIST: "op_look_list",
        # drives
        OP_DRIVE_BIND: "op_drive_bind",
        OP_DRIVE_UNBIND: "op_drive_unbind",
        OP_DRIVE_CHECK: "op_drive_check",
        # reading
        OP_DIR_LIST: "op_dir_list",
        OP_ENTRY_GET: "op_entry_get",
        OP_DIR_COUNT: "op_dir_count",
        OP_FILE_STAGE: "op_file_stage",
        OP_THUMB_STAGE: "op_thumb_stage",
        OP_TEXT_GET: "op_text_get",
        OP_FILE_SEARCH: "op_file_search",
        # changing
        OP_FOLDER_CREATE: "op_folder_create",
        OP_TEXT_WRITE: "op_text_write",
        OP_ENTRY_RENAME: "op_entry_rename",
        OP_ENTRY_COPY: "op_entry_copy",
        OP_ENTRY_DELETE: "op_entry_delete",
        OP_UPLOAD_TAKE: "op_upload_take",
        OP_JOB_CANCEL: "op_job_cancel",
        # direct mode
        OP_DIRECT_ACCESS: "op_direct_access",
    }

    # ------------------------------------------------------- the agent itself

    def state_build(self):
        """what the agent says of itself: the answer of agentInfo, and its state row."""
        value = self.config.value
        with self.drive_lock:
            drive_state = dict(self.drive_state_by_id)
        return {
            "timeMs": time_ms(), "version": AGENT_VERSION, "label": value.get("label") or "",
            "agentId": self.config.agent_id, "timeStartedMs": self.time_started_ms,
            "host": {"name": socket.gethostname(), "platform": f"{platform.system()} {platform.machine()}", "python": platform.python_version()},
            "runMode": self.config.run_mode, "hostMode": self.config.host_mode,
            "cloud": {"isConnected": bool(self.cloud.is_connected), "message": self.cloud.message},
            "capability": dict(capability_all(), local=self.local_capability(), thumb=self.file.thumb_capability()),
            "connectionList": [self.connection_said(one) for one in value["connectionList"]],
            # the version before: the smb connections as the places they were (a provider of it reads where a share is here)
            "locationList": [self.location_public(one) for one in value["connectionList"] if one.get("kind") == ACCESS_SMB],
            "driveList": [dict({"driveId": drive["driveId"]}, **(drive_state.get(drive["driveId"]) or {"state": "unknown", "message": ""})) for drive in value["driveList"]],
            "jobCount": self.job.count(),
        }

    def local_capability(self):
        mode = self.config.host_mode
        if mode == HOST_MODE_NONE:
            return {"isSupported": False, "isWritable": False, "why": "the agent was installed without sight of its machine"}
        return {"isSupported": True, "isWritable": mode == HOST_MODE_RW, "why": "" if mode == HOST_MODE_RW else "the agent sees its machine read only"}

    def op_agent_info(self, params):
        return self.state_build()

    def op_setting_set(self, params):
        if "label" in params:
            self.config.set("label", str(params["label"] or "")[:80])
        if "heartbeatSec" in params:
            self.config.set("heartbeatSec", max(HEARTBEAT_SEC_MIN, int(params["heartbeatSec"])))
        self.state_changed()
        return self.state_build()

    def op_credential_refresh(self, params):
        self.connect_now()
        return {}

    def op_join(self, params):
        """the agent given the space it is of (its join token): who it is, where the backend is asked."""
        found = join_token_read(params.get("token"))
        if found is None:
            raise AgentError(CODE_BAD, "that is no join token: copy it whole from the page that made the agent")
        if self.cloud.is_memory:
            raise AgentError(CODE_BAD, "an agent of a stack in memory joins nothing")
        self.config.set("agent", {key: found[key] for key in AGENT_KEY_LIST})
        # the token is kept whatever happens now: a backend away is asked again by the beat
        try:
            self.connect_now()
        except AgentError as error:
            return {"agentId": self.config.agent_id, "isConnected": False, "message": error.message}
        return {"agentId": self.config.agent_id, "isConnected": True, "message": ""}

    # ----------------------------------------------------------- connections

    def connection_said(self, connection):
        """a connection as the agent says it: its row, whether a secret is kept (never the secret),
        whether the provider told of it, and what the last look at it said."""
        with self.connection_lock:
            looked = dict(self.connection_state_by_id.get(connection.get("connectionId")) or {})
        fixed = connection_state_fixed(connection)
        if fixed is not None:
            looked = {"state": fixed["state"], "message": fixed["message"], "timeMs": looked.get("timeMs") or 0}
        said = connection_public(dict(connection, agentId=connection.get("agentId") or self.config.agent_id))
        said.update({
            "hasSecret": password_of(connection) is not None, "isTold": bool(connection.get("isTold", True)),
            "state": looked.get("state") or CONNECTION_UNKNOWN, "message": looked.get("message") or "", "timeMs": int(looked.get("timeMs") or 0),
        })
        return said

    def connection_of_drive(self, drive):
        """the connection a drive bound here names, or None (a folder of the machine, one it does not hold)."""
        access = drive.get("access") or {}
        return self.config.connection_get(access.get("connectionId")) or (self.config.connection_by_location(access.get("location")) if access.get("kind") == ACCESS_SMB else None)

    def connection_need(self, connection_id):
        connection = self.config.connection_get(connection_id)
        if connection is None:
            raise AgentError(CODE_NOT_FOUND, f"the agent holds no connection {connection_id}: it was not told of it yet", {"reason": REASON_CONNECTION_MISSING, "connectionId": connection_id})
        return connection

    def connection_take(self, given, secret=None):
        """a connection as the provider says it, taken into the copy of the agent: its fields
        replaced, its secret kept unless one is given -> the entry kept. a connection the agent
        made itself from a place of the version before (isTold false) and the provider now names
        by another id is that one: it keeps its secret under the id of the provider."""
        if not isinstance(given, dict) or not given.get("connectionId") or given.get("kind") not in CONNECTION_KIND_LIST:
            raise AgentError(CODE_BAD, "connection is { connectionId, name, kind (smb | ftp | webdav | nfs), …the fields of its kind }")
        entry = dict(connection_public(given), isTold=True)
        with self.config.lock:
            known = self.config.connection_get(entry["connectionId"])
            if known is None:
                known = next((one for one in self.config.value["connectionList"] if not one.get("isTold", True) and one.get("kind") == entry["kind"] and one.get("name") == entry["name"]), None)
            if isinstance(secret, dict) and secret.get("password") is not None:
                entry["secret"] = {"password": str(secret["password"])}
            elif known is not None and known.get("secret"):
                entry["secret"] = dict(known["secret"])
            if known == entry:
                return entry
            kept = [one for one in self.config.value["connectionList"] if one is not known and one.get("connectionId") != entry["connectionId"]]
            self.config.set("connectionList", kept + [entry])
        # a session made with what it said before is made again
        connection_forget(known or entry)
        with self.connection_lock:
            self.connection_state_by_id.pop(entry["connectionId"], None)
            self.connection_look_set.add(entry["connectionId"])
        self.file.list_forget_all()
        self.drive_check_soon()
        return entry

    def connection_drop(self, connection_id):
        known = self.config.connection_get(connection_id)
        if known is None:
            return False
        self.config.list_item_remove("connectionList", "connectionId", connection_id)
        connection_forget(known)
        with self.connection_lock:
            self.connection_state_by_id.pop(connection_id, None)
        self.drive_check_soon()
        return True

    def connection_settle(self, connection_list):
        """the connections brought to what the provider says this agent has. one the provider told
        of before and no longer names is dropped; one the agent made itself from a place of the
        version before (isTold false) stays until the provider names it."""
        id_set = set()
        for given in connection_list:
            try:
                id_set.add(self.connection_take(given)["connectionId"])
            except AgentError as error:
                self.log(f"a connection of the provider was not taken up: {error.message}")
        for known in list(self.config.value["connectionList"]):
            if known.get("isTold", True) and known.get("connectionId") not in id_set:
                self.connection_drop(known.get("connectionId"))

    def connection_state_set(self, connection_id, found):
        """what a look at a connection said, kept -> whether it changed."""
        state = {
            "state": CONNECTION_READY if found["isReached"] else CONNECTION_UNREACHED, "message": "" if found["isReached"] else found.get("message") or "",
            "detail": found.get("detail") or "", "timeMs": time_ms(),
        }
        with self.connection_lock:
            before = self.connection_state_by_id.get(connection_id) or {}
            self.connection_state_by_id[connection_id] = state
        return (before.get("state"), before.get("message")) != (state["state"], state["message"])

    def connection_look_all(self, is_all=True):
        """the connections looked at: whether the server of each answers and takes its account.
        is_all false: those made or changed since the last round alone. one whose account was
        refused is not asked again by itself (a server locks an account that keeps failing): it is
        asked when it is set again, or checked by its owner."""
        with self.connection_lock:
            forced_set, self.connection_look_set = self.connection_look_set, set()
        is_changed = False
        for connection in list(self.config.value["connectionList"]):
            if self.stop_event.is_set():
                return
            connection_id = connection.get("connectionId")
            if connection_state_fixed(connection) is not None or (not is_all and connection_id not in forced_set):
                continue
            with self.connection_lock:
                detail = (self.connection_state_by_id.get(connection_id) or {}).get("detail")
            if detail == DETAIL_ACCOUNT_REFUSED and connection_id not in forced_set:
                continue
            is_changed = self.connection_state_set(connection_id, connection_check(connection)) or is_changed
        if is_changed or forced_set:
            self.state_changed()

    def op_connection_set(self, params):
        entry = self.connection_take(params.get("connection"), params.get("secret"))
        self.state_changed()
        return {"connection": self.connection_said(entry)}

    def op_connection_remove(self, params):
        self.connection_drop(params.get("connectionId"))
        self.state_changed()
        return {}

    def connection_of_params(self, params):
        """the connection an op names; the row of the provider, where the op carries it, is taken up first."""
        if isinstance(params.get("connection"), dict):
            return self.connection_take(params["connection"])
        return self.connection_need(params.get("connectionId"))

    def op_connection_check(self, params):
        """the server of a connection asked now -> { isReached, message, detail, shareList? }."""
        connection = self.connection_of_params(params)
        found = connection_check(connection)
        if self.connection_state_set(connection["connectionId"], found):
            self.drive_check_soon()
        self.state_changed()
        return found

    def op_connection_look(self, params):
        """the folders and files of one folder of a connection (smb: of one of its shares), before
        a drive is made of it: folders first, by name."""
        connection = self.connection_of_params(params)
        path = path_norm(params.get("path"))
        if path is None:
            raise AgentError(CODE_BAD, "a path never leaves the folder it is of")
        if connection.get("kind") == ACCESS_SMB and not str(params.get("share") or "").strip("/\\ "):
            raise AgentError(CODE_BAD, "an smb connection is looked into one share at a time: share names it (connectionCheck lists them)", {"reason": "shareNeeded"})
        access = connection_access(connection, params.get("share"), "")
        found = self.file.dir_list(access, "", path, 0, LOOK_ENTRY_MAX, SORT_NAME, False, False)
        return {"entryList": [{"name": entry["name"], "isDir": entry["isDir"]} for entry in found["entryList"]], "path": path, "isMore": found["total"] > LOOK_ENTRY_MAX}

    # ------------------------------- network places (the version before)

    def location_public(self, connection):
        """an smb connection as the place the version before knew: without its password."""
        return {
            "name": connection.get("name") or "", "host": connection.get("host") or "", "port": int(connection.get("port") or 445), "user": connection.get("user") or "",
            "domain": connection.get("domain") or "", "isDirectOffered": bool(connection.get("isDirectOffered")), "hasPassword": bool(password_of(connection)),
        }

    def op_location_list(self, params):
        return {"locationList": [self.location_public(one) for one in self.config.value["connectionList"] if one.get("kind") == ACCESS_SMB]}

    def op_location_set(self, params):
        """a place of the version before set: the smb connection of that name changed, or one made
        (isTold false: the provider takes it up from what this answers, or from the state)."""
        name = str(params.get("name") or "").strip()
        if not name or len(name) > LOCATION_NAME_MAX:
            raise AgentError(CODE_BAD, f"a place has a name of 1 to {LOCATION_NAME_MAX} characters")
        if not str(params.get("host") or "").strip():
            raise AgentError(CODE_BAD, "a place names its host")
        with self.config.lock:
            known = self.config.connection_by_location(name)
            entry = dict(known) if known is not None else connection_from_location({"name": name}, time_ms())
            entry.update({
                "agentId": self.config.agent_id, "host": str(params["host"]).strip(), "port": int(params.get("port") or 445), "user": str(params.get("user") or ""),
                "domain": str(params.get("domain") or ""),
                "isDirectOffered": bool(params["isDirectOffered"]) if "isDirectOffered" in params else bool((known or {}).get("isDirectOffered", True)),
            })
            # a place set again without a password keeps the one it had
            if params.get("password") is not None:
                entry["secret"] = {"password": str(params["password"])}
            self.config.list_item_set("connectionList", "connectionId", entry)
        connection_forget(entry)
        with self.connection_lock:
            self.connection_state_by_id.pop(entry["connectionId"], None)
            self.connection_look_set.add(entry["connectionId"])
        self.file.list_forget_all()
        self.drive_check_soon()
        self.state_changed()
        return {"location": self.location_public(entry), "connection": self.connection_said(entry)}

    def op_location_remove(self, params):
        name = params.get("name")
        known = self.config.connection_by_location(name)
        if known is None:
            raise AgentError(CODE_NOT_FOUND, f"the agent knows no network place named {name}", {"reason": REASON_LOCATION_UNKNOWN})
        used = [
            drive.get("name") or drive["driveId"] for drive in self.config.value["driveList"]
            if (drive.get("access") or {}).get("location") == name or (drive.get("access") or {}).get("connectionId") == known["connectionId"]
        ]
        if used:
            raise AgentError(CODE_REFUSED, f"the place is named by the drive {used[0]}: remove that first", {"reason": REASON_LOCATION_USED})
        self.connection_drop(known["connectionId"])
        self.state_changed()
        return {"connectionId": known["connectionId"]}

    # ---------------------------------------------------------- looking around

    def op_look_list(self, params):
        """the folders and files of one folder named by an access, before a drive is chosen (a folder
        of the machine: { kind: local }): folders first, by name."""
        access = access_make(params.get("access"), self.config)
        path = path_norm(params.get("path"))
        if path is None:
            raise AgentError(CODE_BAD, "a path never leaves the folder it is of")
        found = self.file.dir_list(access, "", path, 0, LOOK_ENTRY_MAX, SORT_NAME, False, False)
        return {"entryList": [{"name": entry["name"], "isDir": entry["isDir"]} for entry in found["entryList"]], "path": path, "isMore": found["total"] > LOOK_ENTRY_MAX, "access": access.describe()}

    # ----------------------------------------------------------------- drives

    def op_drive_bind(self, params):
        drive = params.get("drive")
        if not isinstance(drive, dict) or not drive.get("driveId"):
            raise AgentError(CODE_BAD, "drive is { driveId, name, access, setting }")
        self.config.list_item_set("driveList", "driveId", {key: drive.get(key) for key in ("driveId", "name", "access", "setting")})
        self.file.list_forget(drive["driveId"])
        self.drive_look(drive)
        self.state_changed()
        return {}

    def op_drive_unbind(self, params):
        self.config.list_item_remove("driveList", "driveId", params.get("driveId"))
        with self.drive_lock:
            self.drive_state_by_id.pop(params.get("driveId"), None)
        self.state_changed()
        return {}

    def drive_look(self, drive):
        """one drive looked at: whether its folder is reached. a drive of a connection whose account
        was refused is not asked: its server is not told the wrong password again by a look."""
        connection = self.connection_of_drive(drive)
        with self.connection_lock:
            said = dict(self.connection_state_by_id.get((connection or {}).get("connectionId")) or {})
        try:
            if said.get("detail") == DETAIL_ACCOUNT_REFUSED:
                found = {"isReached": False, "message": said.get("message") or ""}
            else:
                found = self.file.drive_check(access_make(drive.get("access"), self.config))
        except AgentError as error:
            found = {"isReached": False, "message": error.message}
        state = {"state": DRIVE_READY if found["isReached"] else DRIVE_UNREACHED, "message": "" if found["isReached"] else found.get("message") or ""}
        with self.drive_lock:
            is_changed = self.drive_state_by_id.get(drive["driveId"]) != state
            self.drive_state_by_id[drive["driveId"]] = state
        return is_changed

    def drive_look_all(self):
        is_changed = False
        for drive in list(self.config.value["driveList"]):
            if self.stop_event.is_set():
                return
            is_changed = self.drive_look(drive) or is_changed
        if is_changed:
            self.state_changed()

    def drive_check_soon(self):
        self.time_drive_check = 0.0

    def drive_settle(self, drive_list):
        """the drives brought to what the provider says is bound here."""
        clean_list = [{key: drive.get(key) for key in ("driveId", "name", "access", "setting")} for drive in drive_list if isinstance(drive, dict) and drive.get("driveId")]
        self.config.set("driveList", clean_list)
        id_set = {drive["driveId"] for drive in clean_list}
        with self.drive_lock:
            for drive_id in [one for one in self.drive_state_by_id if one not in id_set]:
                del self.drive_state_by_id[drive_id]
        self.drive_check_soon()

    def access_of(self, params):
        return access_make(params.get("access"), self.config)

    @staticmethod
    def path_of(params, key="path"):
        path = path_norm(params.get(key))
        if path is None:
            raise AgentError(CODE_BAD, "a path never leaves its drive")
        return path

    def op_drive_check(self, params):
        return self.file.drive_check(self.access_of(params))

    # ---------------------------------------------------------------- reading

    def op_dir_list(self, params):
        return self.file.dir_list(
            self.access_of(params), params.get("driveId") or "", self.path_of(params), int(params.get("offset") or 0), int(params.get("limit") or 1000),
            params.get("sort") or SORT_NAME, bool(params.get("isReverse")), bool(params.get("isHiddenShown")),
        )

    def op_entry_get(self, params):
        return self.file.entry_get(self.access_of(params), self.path_of(params))

    def op_dir_count(self, params):
        return self.file.dir_count(self.access_of(params), self.path_of(params), [str(name) for name in params.get("nameList") or []])

    def op_file_stage(self, params):
        return self.file.stage(
            self.access_of(params), params.get("driveId") or "", [self.path_of({"path": path}) for path in params.get("pathList") or []],
            bool(params.get("isRefreshed")), int(params.get("inlineSizeMax") or 0), params.get("jobIdByPath") or {}, params.get("linkId") or "",
        )

    def op_thumb_stage(self, params):
        return self.file.thumb_stage(self.access_of(params), params.get("driveId") or "", [self.path_of({"path": path}) for path in params.get("pathList") or []], int(params.get("px") or THUMB_PX_DEFAULT))

    def op_text_get(self, params):
        return self.file.text_get(self.access_of(params), self.path_of(params), int(params.get("sizeMax") or TEXT_SIZE_MAX_DEFAULT))

    def op_file_search(self, params):
        return self.file.search(self.access_of(params), self.path_of(params), str(params.get("query") or ""), int(params.get("limit") or 100), params.get("isDeep", True) is not False)

    # --------------------------------------------------------------- changing

    def op_folder_create(self, params):
        return self.file.folder_create(self.access_of(params), params.get("driveId") or "", self.path_of(params))

    def op_text_write(self, params):
        return self.file.text_write(
            self.access_of(params), params.get("driveId") or "", self.path_of(params), params.get("textKey"), params.get("textHash"),
            params.get("base"), bool(params.get("isForced")), bool(params.get("isNew")),
        )

    def op_entry_rename(self, params):
        return self.file.entry_rename(self.access_of(params), params.get("driveId") or "", self.path_of(params), str(params.get("nameNew") or ""))

    def job_id_of(self, params):
        job_id = str(params.get("jobId") or "")
        if not job_id.startswith(f"{self.config.agent_id}."):
            raise AgentError(CODE_BAD, "a job is given the id the provider chose for it")
        return job_id

    def op_entry_copy(self, params):
        """things copied or moved into a folder: a job, answered at once."""
        to = params.get("to") or {}
        access_dst = access_make(to.get("access"), self.config)
        self.file.writable_need(access_dst)
        folder_dst = self.path_of(to)
        if not access_dst.is_dir(folder_dst):
            raise AgentError(CODE_NOT_FOUND, f"there is no folder {folder_dst or 'at the root of the drive'}", {"reason": "entryMissing"})
        is_move = bool(params.get("isMove"))
        item_list, drive_id_set = [], {to.get("driveId")}
        for item in params.get("itemList") or []:
            access_src = access_make(item.get("access"), self.config)
            if is_move:
                self.file.writable_need(access_src)
            item_list.append((access_src, self.path_of(item)))
            drive_id_set.add(item.get("driveId"))
        job_id = self.job_id_of(params)

        def run(job):
            try:
                return self.job.copy_run(job, item_list, access_dst, folder_dst, is_move, params.get("onExist") or "refuse")
            finally:
                for drive_id in drive_id_set:
                    self.file.list_forget(drive_id)

        self.job.start(JOB_MOVE if is_move else JOB_COPY, job_id, to.get("driveId") or "", run, is_change=True)
        return {"jobId": job_id}

    def op_entry_delete(self, params):
        access = self.access_of(params)
        self.file.writable_need(access)
        path_list = [self.path_of({"path": path}) for path in params.get("pathList") or []]
        if any(not path for path in path_list):
            raise AgentError(CODE_BAD, "the drive itself is not deleted")
        job_id = self.job_id_of(params)
        drive_id = params.get("driveId") or ""

        def run(job):
            try:
                return self.job.delete_run(job, access, path_list)
            finally:
                self.file.list_forget(drive_id)

        self.job.start(JOB_DELETE, job_id, drive_id, run, is_change=True)
        return {"jobId": job_id}

    def op_upload_take(self, params):
        access = self.access_of(params)
        self.file.writable_need(access)
        folder = self.path_of(params)
        if not access.is_dir(folder):
            raise AgentError(CODE_NOT_FOUND, f"there is no folder {folder or 'at the root of the drive'}", {"reason": "entryMissing"})
        job_id = self.job_id_of(params)
        drive_id = params.get("driveId") or ""
        name = rel_name(str(params.get("name") or ""))

        def run(job):
            try:
                return self.job.take_run(job, access, folder, name, params.get("uploadKey"), int(params.get("size") or 0), params.get("onExist") or "refuse")
            finally:
                self.file.list_forget(drive_id)

        self.job.start(JOB_TAKE, job_id, drive_id, run, is_change=True)
        return {"jobId": job_id}

    def op_job_cancel(self, params):
        return self.job.cancel(str(params.get("jobId") or ""))

    # ------------------------------------------------------------ direct mode

    def op_direct_access(self, params):
        """what a phone needs to ask the share of a drive itself, sealed for the key it made.
        refused unless the connection of the drive is an smb one that offers direct mode."""
        access = params.get("access") or {}
        if access.get("kind") != ACCESS_SMB:
            raise AgentError(CODE_REFUSED, "direct mode is of smb drives alone", {"reason": REASON_DIRECT_NOT_OFFERED})
        try:
            connection = connection_of(access, self.config)
        except AgentError as error:
            if (error.data or {}).get("reason") == REASON_CONNECTION_MISSING:
                raise
            connection = None
        if connection is None or not connection.get("isDirectOffered", True):
            raise AgentError(CODE_REFUSED, "direct mode is not offered for the connection of this drive", {"reason": REASON_DIRECT_NOT_OFFERED})
        if connection_secret_is_needed(connection) and password_of(connection) is None:
            raise unreached_error(f"the agent holds no password of the account {connection.get('user')}: type it again", DETAIL_SECRET_NEEDED)
        sealed = seal(params.get("publicKey"), {
            "host": connection.get("host") or "", "port": int(connection.get("port") or 445), "share": access.get("share") or "", "path": access.get("path") or "",
            "user": connection.get("user") or "", "password": password_of(connection) or "", "domain": connection.get("domain") or "",
        })
        return {"sealed": sealed, "algorithm": SEAL_ALGORITHM}

    # ============================================================== the cloud

    def connect_now(self):
        try:
            data = self.cloud.connect()
        except Exception as error:  # noqa: BLE001  CloudError
            raise AgentError(-4, str(error), {"reason": "cloudUnreachable"}) from None
        self.connected(data)

    def connected(self, data):
        """what agentConnect answered taken up: its connections, the drives bound here. a provider
        of the version before says no connection: those the agent keeps stay as they are."""
        if not data:
            return
        if isinstance(data.get("connectionList"), list):
            self.connection_settle(data["connectionList"])
        if isinstance(data.get("driveList"), list):
            self.drive_settle(data["driveList"])
        self.log(f"connected: {len(self.config.value['connectionList'])} connection(s), {len(self.config.value['driveList'])} drive(s) bound")
        self.state_changed()

    # ========================================================== what runs

    def log(self, message):
        print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}", flush=True)

    def state_changed(self):
        self.state_event.set()

    def state_write(self):
        if not self.cloud.is_connected or not self.config.agent_id:
            return
        try:
            self.cloud.table.put(dict(self.state_build(), pk=pk_agent(self.config.agent_id), sk=SK_STATE))
        except Exception as error:  # noqa: BLE001  said again at the next beat
            self.log(f"state not written: {type(error).__name__}: {error}")

    def start(self, is_http=False):
        self.pool = ThreadPoolExecutor(max_workers=TASK_WORKER, thread_name_prefix="task")
        if is_http:
            from agent_http import http_start

            self.http = http_start(self)
        for name, target in (("beat", self.beat_loop), ("task", self.task_loop), ("drive", self.drive_loop)):
            thread = threading.Thread(target=target, name=name, daemon=True)
            thread.start()
            self.thread_list.append(thread)
        return self

    def stop(self):
        self.stop_event.set()
        self.state_event.set()
        self.job.stop()
        for thread in self.thread_list:
            thread.join(self.cloud.receive_wait_sec + 5)
        if self.pool is not None:
            self.pool.shutdown(wait=False)
        if self.http is not None:
            self.http.shutdown()
        self.file.close()

    def beat_loop(self):
        time_state = 0.0
        while not self.stop_event.is_set():
            try:
                self.connected(self.cloud.ensure())
                now = time.time()
                if self.state_event.is_set() or now - time_state >= int(self.config.value.get("heartbeatSec") or 60):
                    self.state_event.clear()
                    time_state = now
                    self.state_write()
            except Exception:  # noqa: BLE001  the beat goes on whatever one round met
                traceback.print_exc()
            self.state_event.wait(BEAT_SEC)

    def drive_loop(self):
        """the connections and the drives looked at now and then (a server that is away does not
        hold the beat), and the small pictures that are old removed."""
        time_clean = 0.0
        while not self.stop_event.is_set():
            now = time.time()
            try:
                if now - self.time_connection_check >= DRIVE_CHECK_SEC:
                    self.time_connection_check = now
                    self.connection_look_all()
                elif self.connection_look_set:
                    self.connection_look_all(is_all=False)
                if now - self.time_drive_check >= DRIVE_CHECK_SEC:
                    self.time_drive_check = now
                    self.drive_look_all()
                if now - time_clean >= THUMB_CLEAN_SEC:
                    time_clean = now
                    self.file.thumb_clean()
            except Exception:  # noqa: BLE001
                traceback.print_exc()
            self.stop_event.wait(2)

    def task_loop(self):
        while not self.stop_event.is_set():
            if not self.cloud.is_connected:
                self.stop_event.wait(1)
                continue
            try:
                queue = self.cloud.queue
                found_list = queue.receive(wait_sec=self.cloud.receive_wait_sec, count_max=10)
            except Exception as error:  # noqa: BLE001  a credential that ended, a network that is away
                self.log(f"the queue was not asked: {type(error).__name__}: {error}")
                self.stop_event.wait(3)
                continue
            for handle, task in found_list:
                # a task is taken once: one that is done twice (a copy started twice) is worse than one that is lost
                try:
                    queue.delete(handle)
                except Exception:  # noqa: BLE001
                    pass
                self.pool.submit(self.task_do, task)

    def task_do(self, task):
        """one task of the queue: checked, done, its result written."""
        why = task_verify(self.config.secret, task, self.config.agent_id)
        if why:
            self.log(f"a task was refused: {why}")
            return
        op, task_id = task["op"], str(task.get("taskId") or "")
        age_ms = time_ms() - int(task.get("timeMs") or 0)
        if age_ms > TASK_STALE_MS:
            return
        if op in OP_WRITE_LIST and age_ms > WRITE_AGE_MAX_MS:
            self.log(f"a task {op} was not done: it waited {age_ms // 1000} s in the queue, and whoever asked is gone")
            return
        answer = self.op_run(op, task.get("params"))
        if not task_id:
            return
        try:
            self.result_write(task_id, answer)
        except Exception as error:  # noqa: BLE001
            self.log(f"the result of the task {op} was not written: {type(error).__name__}: {error}")

    def result_write(self, task_id, answer):
        """the result of a task as a row; data too long for a row lies in the bucket, named by the row."""
        agent_id = self.config.agent_id
        data = answer.get("data")
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":")) if data is not None else ""
        data_key = None
        if len(text.encode("utf-8")) > RESULT_ROW_SIZE_MAX:
            data_key = result_key(agent_id, task_id)
            self.cloud.bucket.put(data_key, gzip.compress(text.encode("utf-8")), "application/json", "gzip")
        self.cloud.table.put(result_row_build(agent_id, task_id, answer["code"], answer.get("message"), data, time_ms(), data_key))


def agent_memory_start(dir_data, agent_id, secret, table, queue, bucket, label="", host_mode=HOST_MODE_RW):
    """an agent on a table, a queue and a bucket in memory, started."""
    config = AgentConfig(dir_data, host_mode=host_mode)
    config.value["agent"].update({"agentId": agent_id, "secret": secret})
    if label:
        config.value["label"] = label
    config.save()
    return Agent(config, CloudMemory(table, queue, bucket)).start()


if __name__ == "__main__":
    sys.exit("run agent_main.py")
