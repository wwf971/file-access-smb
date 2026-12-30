# the one config of the agent that matters to keep (data/agent.yaml), and where everything
# it keeps lies. design: ../doc/file-remote-agent.md#the-config
#
# EVERYTHING THE AGENT KEEPS LIES BESIDE ITS PROGRAM, never under a user folder:
#
#   {dir}/agent/, protocol/      the program
#   {dir}/data/agent.yaml        the config: who it is, its connections WITH THEIR SECRETS, the drives bound to it
#   {dir}/data/api.token         the token of its local api
#   {dir}/data/cache/thumb/      small pictures it made, kept for a while (agent_file.py)
#   {dir}/data/log/
#
# agent.yaml (the keys are those of the wire, camelCase):
#   agent          { apiUrl, serviceId, agentId, secret }   the parts of its join token; empty before it joined
#   label, heartbeatSec
#   connectionList [{ connectionId, name, folder, kind, …the fields of its kind, isDirectOffered, timeCreatedMs,
#                     secret: { password }, isTold }]
#                  its connections: the copy it keeps of the rows of the provider (file_protocol.connection_public),
#                  and THE SECRET OF EACH, WHICH IS KEPT NOWHERE ELSE. secret absent: none was given (a connection
#                  with an account then answers secretNeeded). isTold false: the agent made it itself from a place
#                  of the version before, and the provider has not taken it up yet (it is never dropped until then)
#   locationList   [{ name, host, port, user, password, domain, isDirectOffered }]
#                  THE VERSION BEFORE: the network places. read ONCE, when the file has no connectionList: each
#                  becomes a connection of kind smb (its name and its password kept, an id made then). written
#                  again at every save as the mirror of the smb connections, so an agent of the version before
#                  started on this file still finds its places
#   driveList      [{ driveId, name, access, setting }]   the drives bound to it, as the provider last said.
#                  kept only to say whether each is reached: every task carries the access of its drive
#
# the file is written whole whenever a part of it is set (a temporary file renamed over
# it, readable by its owner alone: it holds the secret of the agent and the passwords of its connections).
#
# how it runs is not kept there, it is said by the environment (script-host/agent-host.sh):
#   FILE_REMOTE_AGENT_DATA        the data folder          (default: ../data beside this folder)
#   FILE_REMOTE_AGENT_HOST_ROOT   in a container: where the root of the machine is seen ("/host"); "" as a process
#   FILE_REMOTE_AGENT_HOST_MODE   how the machine is seen: none | ro | rw (a process: rw unless said)
#   FILE_REMOTE_AGENT_RUN_MODE    container | process (what it says of itself)
#   FILE_REMOTE_AGENT_API_HOST, _PORT   where its local api listens

import copy
import os
import secrets
import threading
import time
from pathlib import Path

import yaml

from file_protocol import ACCESS_SMB, HEARTBEAT_SEC_DEFAULT, HOST_MODE_LIST, HOST_MODE_RW, id_make

DIR_AGENT = Path(__file__).resolve().parent
AGENT_VERSION = "1.1.0"

ENV_DATA = "FILE_REMOTE_AGENT_DATA"
ENV_HOST_ROOT = "FILE_REMOTE_AGENT_HOST_ROOT"
ENV_HOST_MODE = "FILE_REMOTE_AGENT_HOST_MODE"
ENV_RUN_MODE = "FILE_REMOTE_AGENT_RUN_MODE"
ENV_API_HOST = "FILE_REMOTE_AGENT_API_HOST"
ENV_API_PORT = "FILE_REMOTE_AGENT_API_PORT"

API_PORT_DEFAULT = 45285

AGENT_KEY_LIST = ["apiUrl", "serviceId", "agentId", "secret"]


def dir_data_default():
    return Path(os.environ.get(ENV_DATA) or DIR_AGENT.parent / "data")


def config_default():
    return {
        "agent": {key: "" for key in AGENT_KEY_LIST},
        "label": "", "heartbeatSec": HEARTBEAT_SEC_DEFAULT,
        "connectionList": [], "locationList": [], "driveList": [],
    }


def connection_from_location(location, time_ms=0):
    """a network place of the version before as a connection of kind smb: its name and its password
    kept, an id made now. isTold false: the provider has no row of it yet."""
    connection = {
        "connectionId": id_make(), "name": str(location.get("name") or ""), "folder": "", "kind": ACCESS_SMB,
        "host": str(location.get("host") or ""), "port": int(location.get("port") or 445), "user": str(location.get("user") or ""),
        "domain": str(location.get("domain") or ""), "isDirectOffered": bool(location.get("isDirectOffered", True)),
        "timeCreatedMs": int(time_ms), "isTold": False,
    }
    if location.get("password"):
        connection["secret"] = {"password": str(location["password"])}
    return connection


def location_from_connection(connection):
    """an smb connection as the place the version before kept (the mirror written into agent.yaml)."""
    return {
        "name": connection.get("name") or "", "host": connection.get("host") or "", "port": int(connection.get("port") or 445),
        "user": connection.get("user") or "", "password": str((connection.get("secret") or {}).get("password") or ""),
        "domain": connection.get("domain") or "", "isDirectOffered": bool(connection.get("isDirectOffered")),
    }


class AgentConfig:
    """the config, read once and written whole at every change. value is the mapping
    itself: read it under no lock (a change replaces lists, never edits one in place)."""

    def __init__(self, dir_data=None, host_mode=None):
        self.dir_data = Path(dir_data) if dir_data else dir_data_default()
        self.path = self.dir_data / "agent.yaml"
        self.dir_log = self.dir_data / "log"
        self.dir_thumb = self.dir_data / "cache" / "thumb"
        self.path_token = self.dir_data / "api.token"
        self.host_root = os.environ.get(ENV_HOST_ROOT, "").rstrip("/")
        self.host_mode = host_mode or os.environ.get(ENV_HOST_MODE) or HOST_MODE_RW
        if self.host_mode not in HOST_MODE_LIST:
            self.host_mode = HOST_MODE_RW
        self.run_mode = os.environ.get(ENV_RUN_MODE) or "process"
        self.lock = threading.RLock()
        self.dir_log.mkdir(parents=True, exist_ok=True)
        self.dir_thumb.mkdir(parents=True, exist_ok=True)
        self.value = config_default()
        # the places of a file of the version before that were turned into connections just now
        self.location_migrated_list = []
        if self.path.is_file():
            held = yaml.safe_load(self.path.read_text(encoding="utf-8")) or {}
            for key, default in config_default().items():
                found = held.get(key, default)
                self.value[key] = dict(default, **found) if isinstance(default, dict) and isinstance(found, dict) else found
            for key in ("connectionList", "locationList", "driveList"):
                if not isinstance(self.value[key], list):
                    self.value[key] = []
            if "connectionList" not in held and self.value["locationList"]:
                # a file of the version before: its places become connections, once
                now_ms = int(time.time() * 1000)
                self.value["connectionList"] = [connection_from_location(one, now_ms) for one in self.value["locationList"] if isinstance(one, dict) and one.get("name")]
                self.location_migrated_list = [one["name"] for one in self.value["connectionList"]]
                self.save()

    # ------------------------------------------------------------------ read

    @property
    def agent_id(self):
        return self.value["agent"].get("agentId") or ""

    @property
    def secret(self):
        return self.value["agent"].get("secret") or ""

    @property
    def is_joined(self):
        return all(self.value["agent"].get(key) for key in AGENT_KEY_LIST)

    def connection_get(self, connection_id):
        return next((one for one in self.value["connectionList"] if one.get("connectionId") == connection_id), None) if connection_id else None

    def connection_by_location(self, name):
        """the smb connection a place of the version before is now: the one of that name."""
        return next((one for one in self.value["connectionList"] if one.get("kind") == ACCESS_SMB and one.get("name") == name), None) if name else None

    def token_get(self):
        """the token of the local api: made the first time it is asked for."""
        with self.lock:
            if not self.path_token.is_file():
                self.path_token.write_text(secrets.token_hex(24), encoding="utf-8")
                os.chmod(self.path_token, 0o600)
            return self.path_token.read_text(encoding="utf-8").strip()

    # ----------------------------------------------------------------- write

    def save(self):
        with self.lock:
            # the mirror of the smb connections, as the version before kept its places
            self.value["locationList"] = [location_from_connection(one) for one in self.value["connectionList"] if one.get("kind") == ACCESS_SMB]
            path_part = self.path.with_suffix(".yaml.part")
            path_part.write_text(yaml.safe_dump(self.value, sort_keys=False, allow_unicode=True), encoding="utf-8")
            os.chmod(path_part, 0o600)
            os.replace(path_part, self.path)

    def set(self, key, value):
        with self.lock:
            self.value[key] = copy.deepcopy(value)
            self.save()

    def list_item_set(self, key, id_name, item):
        """an item of a list put in the place of the one with its id, or added."""
        with self.lock:
            kept = [one for one in self.value[key] if one.get(id_name) != item.get(id_name)]
            self.value[key] = kept + [copy.deepcopy(item)]
            self.save()

    def list_item_remove(self, key, id_name, id_value):
        with self.lock:
            kept = [one for one in self.value[key] if one.get(id_name) != id_value]
            is_removed = len(kept) != len(self.value[key])
            self.value[key] = kept
            if is_removed:
                self.save()
            return is_removed
