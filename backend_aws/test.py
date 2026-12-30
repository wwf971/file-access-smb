# the test of the provider of file-remote and of its agent on this machine, without aws.
#
#   ../.venv/bin/python test.py            the default: every item
#   python3 test.py script     the script (backend/file_service.py) behind the frame of a provider, on a table,
#                              a bucket and queues in memory, with A REAL AGENT of this process (../agent) on
#                              a sample folder written into a temporary place: what is declared; a space made;
#                              an agent made, away, online, asked a management op; a place of the version
#                              before set (locationSet: an smb connection, its password kept in no row); drives
#                              made (one editable, one read only); a folder listed (a page at a
#                              time, sorted, hidden names), a thing, counts, a search; a text read in its
#                              encoding and written keeping it (a file changed since it was read, forced, a
#                              new one); a folder made, a rename; the bytes of files (a small one at once, a
#                              large one as a job), small pictures; an upload taken; copy, move and delete as
#                              jobs (a name taken: refused, renamed, replaced), a job cancelled; a drive read
#                              only refuses every change; a drive turned off (every api that reads it, changes it
#                              or asks its agent for it, and every link of it, refused; a job that ran ends; on
#                              again); bookmarks with their version; direct mode (sealed,
#                              opened here; a place that does not offer it; a local drive); public links (the
#                              folder alone, its folders too, paths that leave it, revoked, ended, an api a
#                              link may not ask, the jobs of a link); CONNECTIONS (made of every kind with
#                              what is refused of each, the password in the secret of the call and in no row,
#                              no answer and no line of a log; checked, looked into, changed, their folders;
#                              a webdav connection asked whole through a small webdav server of this process
#                              (sample_webdav.py): a drive of it listed, read, written, uploaded to, copied to
#                              a folder of the machine and back, deleted; a wrong password, a server that is
#                              down, a password that is missing, an agent of the version before, an agent that
#                              is away, an agent that missed a connection; removed while a drive names it, and
#                              with its drives); an agent connecting (a wrong signature,
#                              an old time); an agent that does not answer; everything removed, nothing left
#   python3 test.py migrate    the network places of the version before taken up as connections, in each order
#                              of a deployment: a provider of this version with an agent of the version before
#                              (its drives work as before, a place passed through); the agent updated (its
#                              places become connections, their passwords kept; a task naming a place is still
#                              answered; a provider that says no connection drops none); the provider taking
#                              them up (a row each, every drive naming its connection, once); an agent of the
#                              version before started on the file again, then updated again
#   python3 test.py policy     the session policy of the credential of an agent, and what a provider on aws
#                              hands sts
#   python3 test.py subsystem  the same script registered at the backend service subsystem of this machine
#                              (@aws_oa/_doc_page_service in memory): a space is one per account, another
#                              account reaches nothing of it, a call as a page and as anybody (a link, an agent)
#   python3 test.py --clean    nothing to clean: no item makes anything on aws
#
# the deployed backend is checked by check_deploy.py.

import argparse
import base64
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

from aws_utils import TestFail, check, check_count, step  # noqa: E402
from config_gen import config_load  # noqa: E402
from file_store_local import agent_real_start, path_local_add, provider_local_make, template_local_build  # noqa: E402
from sample_drive import FILE_BY_PATH, drive_write, png_build  # noqa: E402
from sample_webdav import webdav_start  # noqa: E402

USER_ID = "local0000000user"
USER_ID_OTHER = "local0000other00"
SERVICE_ID = "space0000001"
SERVICE_ID_OTHER = "space0000002"
ROLE_PRODUCT = "product-file-remote"
API_URL = "https://subsystem.invalid"
URL_BASE = "http://bucket.invalid/object"
PASSWORD = "the-password-of-the-nas-4711"
PASSWORD_DAV = "the-password-of-the-dav-2087"
PASSWORD_WRONG = "a-password-that-is-wrong-5521"
PASSWORD_AWAY = "a-password-for-an-agent-away-9340"
# no answer of any call carries one of these (SpaceCase.event looks at every answer)
SECRET_LIST = [PASSWORD, PASSWORD_DAV, PASSWORD_WRONG, PASSWORD_AWAY]
CONNECTION_KEY_LIST = ["connectionId", "agentId", "name", "folder", "kind", "isDirectOffered", "timeCreatedMs", "state", "hasSecret"]
API_NAME_LIST = sorted([
    "spaceGet", "agentCreate", "agentSet", "agentJoinTokenGet", "agentRemove", "agentCall",
    "connectionCreate", "connectionSet", "connectionRemove", "connectionCheck", "connectionLook", "connectionFolderSet", "connectionMigrate",
    "driveCreate", "driveSet", "driveRemove", "driveCheck",
    "dirList", "entryGet", "dirCount", "fileUrlGet", "thumbGet", "textGet", "fileSearch",
    "folderCreate", "textWrite", "entryRename", "entryCopy", "entryDelete", "uploadBegin", "uploadEnd",
    "jobGet", "jobList", "jobCancel", "bookmarkGet", "bookmarkSet", "directAccessGet",
    "linkList", "linkCreate", "linkSet", "linkRevoke", "linkRemove", "linkCall", "agentConnect",
])
JOB_WAIT_SEC = 30


class Clock:
    """the clock of who is away and of when a link ends: the real one, moved on by a test."""

    def __init__(self):
        self.offset_ms = 0

    def get(self):
        return int(time.time() * 1000) + self.offset_ms


class SpaceCase:
    """one instance (a space) as the subsystem hands it to the provider, and the calls on it."""

    def __init__(self, provider, service_id=SERVICE_ID, user_id=USER_ID):
        self.provider = provider
        self.user_id = user_id
        self.service_id = service_id
        self.answer_count = 0
        self.instance = {
            "serviceId": service_id, "name": "Space", "kind": "app", "isEnabled": True, "config": {},
            "template": {"templateId": "t0", "name": "file-remote"}, "owner": {"userId": user_id, "userName": "ada"},
            "dependencyList": [], "timeCreated": 1796600000000,
        }

    def caller(self, kind="page"):
        user = {"userId": self.user_id, "userName": "ada", "roleList": [ROLE_PRODUCT]} if kind == "page" else None
        return {"kind": kind, "user": user, "serviceId": "", "clientInstanceId": "", "chain": []}

    def event(self, op, **more):
        answer = self.provider.handle(dict({"kind": "service", "op": op, "instance": self.instance, "caller": self.caller(), "timeZone": "+09"}, **more))
        if set(answer) - {"code", "message", "data"}:
            raise TestFail(f"an answer has another key than code, message, data: {sorted(answer)}")
        text = json.dumps(answer, ensure_ascii=False)
        if any(secret in text for secret in SECRET_LIST):
            raise TestFail(f"an answer of {more.get('api') or op} carries a password")
        self.answer_count += 1
        return answer

    def hook(self, hook):
        return self.event("hook", hook=hook)

    def call(self, api, params=None, caller_kind="page", secret=None):
        more = {"api": api, "params": params or {}, "caller": self.caller(caller_kind)}
        if secret:
            more["secret"] = secret
        return self.event("api", **more)

    def data(self, api, params=None, caller_kind="page", secret=None):
        answer = self.call(api, params, caller_kind, secret)
        if answer["code"] != 0:
            raise TestFail(f"{api} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]

    def link_data(self, token, api, params=None):
        return self.data("linkCall", {"token": token, "api": api, "params": params or {}}, "public")

    def link_call(self, token, api, params=None):
        return self.call("linkCall", {"token": token, "api": api, "params": params or {}}, "public")

    def job_wait(self, job_id, link_token=None):
        """a job read until it ends -> the job."""
        time_end = time.time() + JOB_WAIT_SEC
        while True:
            found = (self.link_data(link_token, "jobGet", {"jobIdList": [job_id]}) if link_token else self.data("jobGet", {"jobIdList": [job_id]}))["jobList"]
            if found and found[0]["state"] in ("done", "failed", "cancelled"):
                return found[0]
            if time.time() > time_end:
                raise TestFail(f"the job {job_id} did not end within {JOB_WAIT_SEC} s: {found}")
            time.sleep(0.05)


def refused(answer, code, reason=None):
    return answer["code"] == code and (reason is None or (answer.get("data") or {}).get("reason") == reason)


def agent_row_get(resource, service_id, agent_id):
    from file_protocol import pk_space, sk_agent

    return resource["table"].get(pk_space(service_id), sk_agent(agent_id))


def online_wait(space, agent_id):
    time_end = time.time() + 15
    while not next(one for one in space.data("spaceGet")["agentList"] if one["agentId"] == agent_id)["isOnline"]:
        if time.time() > time_end:
            raise TestFail("the agent did not say how it is within 15 s")
        time.sleep(0.05)


def address_bytes(resource, url):
    """the bytes a signed address of the bucket in memory answers."""
    key = url[len(URL_BASE) + 1:].split("?", 1)[0]
    return resource["bucket"].get(key)


def name_list_of(found):
    return [entry["name"] for entry in found["entryList"]]


def rows_text(table):
    """every row of the table as one text: what a password is looked for in."""
    return json.dumps([row for row in table.row_by_key.values()], ensure_ascii=False)


def port_closed_get():
    """a port of this machine nothing listens at."""
    import socket

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def wait_for(found, what, wait_sec=15):
    """a thing that happens a moment later (an agent writes its state) waited for -> what found answers."""
    time_end = time.time() + wait_sec
    while True:
        value = found()
        if value:
            return value
        if time.time() > time_end:
            raise TestFail(f"{what} did not happen within {wait_sec} s")
        time.sleep(0.05)


# ------------------------------------------------------------------- script


def test_script():
    import file_protocol as protocol

    clock = Clock()
    provider, resource = provider_local_make(config_load(), config_patch={"bring": {"inlineSizeMax": 64 * 1024}}, api_url=API_URL, bucket_url_base=URL_BASE)
    resource["timeMsGet"] = clock.get
    table, bucket, platform = resource["table"], resource["bucket"], resource["platform"]
    space = SpaceCase(provider)
    dir_home = Path(tempfile.mkdtemp(prefix="file-remote-test-"))
    dir_drive = drive_write(dir_home / "drive")
    agent = None
    try:
        step("what the script declares")
        expose = provider.handle({"kind": "service", "op": "expose"})["data"]["expose"]
        api_by_name = {one["name"]: one for one in expose["apiList"]}
        check(expose["instance"]["mode"] == "single", "a space is one per account (instance.mode single)")
        check(sorted(api_by_name) == API_NAME_LIST, f"the {len(API_NAME_LIST)} apis of the data document are declared, and no other")
        check(all(api_by_name[name]["callerKindList"] == ["public"] for name in ("linkCall", "agentConnect")), "linkCall and agentConnect are answered to anybody, and to no page")
        check(all("public" not in api_by_name[name]["callerKindList"] for name in API_NAME_LIST if name not in ("linkCall", "agentConnect")), "no other api is answered to anybody")

        step("a space made")
        check(space.hook("onCreate")["code"] == 0, "onCreate is answered")
        check(table.get(protocol.pk_space(SERVICE_ID), protocol.SK_SPACE)["ownerId"] == USER_ID, "the row of the space says whose it is")
        found = space.data("spaceGet")
        check(found["agentList"] == [] and found["driveList"] == [] and isinstance(found["timeMs"], int), "a new space holds no agent and no drive")

        step("an agent made, away, then online")
        made = space.data("agentCreate", {"name": "raspi"})
        agent_id = made["agent"]["agentId"]
        token = protocol.join_token_read(made["joinToken"])
        row = agent_row_get(resource, SERVICE_ID, agent_id)
        check(token == {"apiUrl": API_URL, "serviceId": SERVICE_ID, "agentId": agent_id, "secret": row["secret"]}, "the join token says where the backend is asked, the space, the agent and its secret")
        check(made["agent"]["isOnline"] is False and "secret" not in made["agent"], "a new agent is away, and an answer never carries its secret")
        check(refused(space.call("agentCall", {"agentId": agent_id, "op": "agentInfo"}), -4, "agentAway"), "an agent that is away is asked nothing (-4 agentAway)")
        agent = agent_real_start(resource, row, dir_home / "agent", label="the agent of the test")
        log_list = []
        agent.log = log_list.append
        online_wait(space, agent_id)
        info = space.data("agentCall", {"agentId": agent_id, "op": "agentInfo"})
        check(info["agentId"] == agent_id and info["hostMode"] == "rw" and info["capability"]["local"]["isWritable"], "the agent says who it is and that it writes its machine")
        capability = info["capability"]
        check(sorted(capability) == ["ftp", "local", "nfs", "smb", "thumb", "webdav"] and capability["ftp"] == {"isSupported": True, "why": ""} and capability["webdav"]["isSupported"]
              and isinstance(capability["nfs"]["isSupported"], bool) and (capability["nfs"]["isSupported"] or "libnfs" in capability["nfs"]["why"]),
              f"it says which kinds of connection its machine takes (nfs here: {'yes' if capability['nfs']['isSupported'] else 'no, and why'})")
        check(refused(space.call("agentCall", {"agentId": agent_id, "op": "dirList"}), -8, "opNotAllowed"), "a page asks an agent management alone (-8 opNotAllowed)")

        step("a place of the version before (locationSet): an smb connection, its password kept by the agent alone")
        placed = space.data("agentCall", {"agentId": agent_id, "op": "locationSet", "params": {"name": "nas", "host": "192.0.2.4", "user": "ada"}}, secret={"password": PASSWORD})
        check(placed["location"] == {"name": "nas", "host": "192.0.2.4", "port": 445, "user": "ada", "domain": "", "isDirectOffered": True, "hasPassword": True}, "a place is answered without its password, direct mode offered unless said")
        check(PASSWORD not in rows_text(table), "no row of the table holds the password")
        place_row_list = table.query_all(protocol.pk_space(SERVICE_ID), protocol.SK_CONN_PREFIX)
        check(len(place_row_list) == 1 and place_row_list[0]["kind"] == "smb" and place_row_list[0]["name"] == "nas" and place_row_list[0]["agentId"] == agent_id and place_row_list[0]["isDirectOffered"] is True
              and place_row_list[0]["connectionId"] == agent.config.connection_by_location("nas")["connectionId"], "the place is a connection of kind smb: the provider gave it its row, under the id its agent made")
        nas_connection_id = place_row_list[0]["connectionId"]
        space.data("agentCall", {"agentId": agent_id, "op": "locationSet", "params": {"name": "nas", "host": "192.0.2.4", "user": "ada", "isDirectOffered": False}})
        check(agent.config.connection_by_location("nas")["secret"] == {"password": PASSWORD}, "a place set again without a password keeps the one it had")
        check(table.get(protocol.pk_space(SERVICE_ID), protocol.sk_conn(nas_connection_id))["isDirectOffered"] is False and len(table.query_all(protocol.pk_space(SERVICE_ID), protocol.SK_CONN_PREFIX)) == 1, "and its row is changed, not made twice")
        listed = space.data("agentCall", {"agentId": agent_id, "op": "locationList"})["locationList"]
        check(len(listed) == 1 and listed[0]["isDirectOffered"] is False and "password" not in listed[0], "the places are listed without their passwords")
        looked = space.data("agentCall", {"agentId": agent_id, "op": "lookList", "params": {"access": {"kind": "local", "path": str(dir_drive)}, "path": "pictures"}})
        check([one["name"] for one in looked["entryList"]] == ["trip", "blue.png", "green.png", "red.png", "wide.png"], "a folder is looked at before a drive is chosen: folders first, by name")

        step("drives made: one editable, one read only")
        made = space.data("driveCreate", {"name": "Home", "agentId": agent_id, "access": {"kind": "local", "path": str(dir_drive)}, "setting": {"isEditable": True}})
        drive_id = made["drive"]["driveId"]
        check(made["isAgentTold"] and made["drive"]["isEditable"] and made["drive"]["direct"] is None, "a drive is made, its agent told; a folder of a machine is never direct")
        picture_id = space.data("driveCreate", {"name": "Pictures", "agentId": agent_id, "access": {"kind": "local", "path": str(dir_drive / "pictures")}})["drive"]["driveId"]
        check(refused(space.call("driveCreate", {"name": "x", "agentId": agent_id, "access": {"kind": "smb", "location": "nas", "share": "a/b", "path": ""}}), -1), "an access whose share is no name of a share is refused")
        check(refused(space.call("driveCreate", {"name": "x", "agentId": agent_id, "access": {"kind": "local", "path": "relative"}}), -1), "a folder of a machine is named from its root")
        made = space.data("driveCreate", {"name": "Nas", "agentId": agent_id, "access": {"kind": "smb", "location": "nas", "share": "media", "path": "data"}})
        nas_id = made["drive"]["driveId"]
        check(table.get(protocol.pk_space(SERVICE_ID), protocol.sk_drive(nas_id))["access"] == {"kind": "smb", "connectionId": nas_connection_id, "share": "media", "path": "data"}
              and made["drive"]["access"] == {"kind": "smb", "connectionId": nas_connection_id, "share": "media", "path": "data", "location": "nas"},
              "a drive made by the name of a place (the version before) names its connection; the name of the place is still answered (access.location)")
        drive_by_id = {drive["driveId"]: drive for drive in space.data("spaceGet")["driveList"]}
        check(drive_by_id[nas_id]["direct"] == {"kind": "smb", "host": "192.0.2.4", "port": 445, "share": "media", "path": "data", "user": "ada", "domain": "", "isOffered": False},
              "an smb drive says where its share is on its own network, and whether its connection offers direct mode")
        check(space.data("driveCheck", {"driveId": drive_id}) == {"isReached": True, "message": "", "isWritable": True}, "the folder of a drive is looked at by its agent")

        step("a folder listed")
        found = space.data("dirList", {"driveId": drive_id})
        check(name_list_of(found) == ["documents", "empty", "music", "pictures", "data.json", "legacy-gbk.txt", "notes.md", "readme.txt", "windows.txt"] and found["total"] == 9 and found["cursor"] is None,
              "folders first, then files, by name; hidden names and what a disk keeps for itself left out")
        found = space.data("dirList", {"driveId": drive_id, "isHiddenShown": True})
        check(".hidden-file" in name_list_of(found) and "@Recycle" in name_list_of(found), "hidden names are listed when asked")
        page = space.data("dirList", {"driveId": drive_id, "limit": 4})
        rest = space.data("dirList", {"driveId": drive_id, "limit": 4, "cursor": page["cursor"]})
        last = space.data("dirList", {"driveId": drive_id, "limit": 4, "cursor": rest["cursor"]})
        check(name_list_of(page) + name_list_of(rest) + name_list_of(last) == ["documents", "empty", "music", "pictures", "data.json", "legacy-gbk.txt", "notes.md", "readme.txt", "windows.txt"] and last["cursor"] is None,
              "a folder is listed a page at a time")
        by_size = space.data("dirList", {"driveId": drive_id, "sort": "size", "isReverse": True})
        size_list = [entry["size"] for entry in by_size["entryList"] if not entry["isDir"]]
        check(size_list == sorted(size_list, reverse=True) and by_size["entryList"][0]["isDir"], "sorted by size, the largest first, folders still first")
        check(refused(space.call("dirList", {"driveId": drive_id, "path": "../x"}), -1, "nameBad"), "a path never leaves its drive")
        check(refused(space.call("dirList", {"driveId": drive_id, "path": "nope"}), -3, "entryMissing"), "a folder that is not there is said so")
        check(refused(space.call("dirList", {"driveId": "nope"}), -3, "driveMissing"), "a drive that is none is said so")
        check(space.data("entryGet", {"driveId": drive_id, "path": "documents/report.pdf"})["entry"]["size"] == len(FILE_BY_PATH["documents/report.pdf"]), "a thing is answered with its size")
        check(space.data("dirCount", {"driveId": drive_id, "path": "", "nameList": ["documents", "pictures", "empty", "nope"]})["countByName"] == {"documents": 3, "pictures": 5, "empty": 0, "nope": -1},
              "how many things folders hold; one that is not read: -1")
        hit = space.data("fileSearch", {"driveId": drive_id, "path": "", "query": "PLAN"})
        check([one["path"] for one in hit["hitList"]] == ["documents/plan.txt", "documents/archive/old-plan.txt"] and not hit["isMore"] and not hit["isPartial"], "names are found below a folder, any case")

        step("a text read in its encoding, and written keeping it")
        text = space.data("textGet", {"driveId": drive_id, "path": "legacy-gbk.txt"})
        check(text["text"].startswith("这是一个") and text["encoding"] == "gb18030", "a text in an older encoding is read")
        text = space.data("textGet", {"driveId": drive_id, "path": "windows.txt"})
        check(text["text"] == "written on Windows\nwith its line endings\n" and text["isBomKept"] and text["lineEnding"] == "crlf", "a page never sees the mark or the line endings of Windows")
        check(refused(space.call("textGet", {"driveId": drive_id, "path": "pictures/red.png"}), -8, "notText"), "a picture is no text (-8 notText)")
        base = {"mtimeMs": text["entry"]["mtimeMs"], "size": text["entry"]["size"]}
        object_count = len(bucket.object_by_key)
        written = space.data("textWrite", {"driveId": drive_id, "path": "windows.txt", "text": "changed\nlines\n", "base": base})
        check((dir_drive / "windows.txt").read_bytes() == b"\xef\xbb\xbf" + b"changed\r\nlines\r\n", "the file keeps its mark and its line endings")
        check(len(bucket.object_by_key) == object_count, "the text of a write is removed from the bucket when it is answered")
        answer = space.call("textWrite", {"driveId": drive_id, "path": "windows.txt", "text": "again", "base": base})
        check(refused(answer, -2, "fileChanged") and answer["data"]["entry"]["size"] == written["entry"]["size"], "a file changed since it was read is not written over (-2 fileChanged, the file as it is now)")
        space.data("textWrite", {"driveId": drive_id, "path": "windows.txt", "text": "forced\n", "base": base, "isForced": True})
        check((dir_drive / "windows.txt").read_bytes() == b"\xef\xbb\xbf" + b"forced\r\n", "forced, it is written")
        space.data("textWrite", {"driveId": drive_id, "path": "legacy-gbk.txt", "text": "旧编码\n"})
        check((dir_drive / "legacy-gbk.txt").read_bytes() == "旧编码\n".encode("gb18030"), "a text in an older encoding is written back in it")
        space.data("textWrite", {"driveId": drive_id, "path": "new/sub/a.txt", "text": "hello\n", "isNew": True})
        check((dir_drive / "new/sub/a.txt").read_bytes() == b"hello\n", "a new text is made, with the folders of its path")
        check(refused(space.call("textWrite", {"driveId": drive_id, "path": "new/sub/a.txt", "text": "x", "isNew": True}), -8, "targetExists"), "a new text where something lies is refused (-8 targetExists)")
        check(refused(space.call("textWrite", {"driveId": drive_id, "path": "a:b.txt", "text": "x"}), -1, "nameBad"), "a name no disk takes is refused")

        step("a folder made, a rename")
        check(space.data("folderCreate", {"driveId": drive_id, "path": "new/deep/er"})["entry"]["isDir"], "a folder is made with the folders above it")
        check(refused(space.call("folderCreate", {"driveId": drive_id, "path": "new/deep"}), -8, "targetExists"), "a folder where something lies is refused")
        renamed = space.data("entryRename", {"driveId": drive_id, "path": "new/sub/a.txt", "nameNew": "b.txt"})
        check(renamed["path"] == "new/sub/b.txt" and (dir_drive / "new/sub/b.txt").is_file(), "a file is renamed where it lies")
        check(refused(space.call("entryRename", {"driveId": drive_id, "path": "new/sub/b.txt", "nameNew": "../x"}), -1, "nameBad"), "a new name holds no /")

        step("the bytes of files")
        found = space.data("fileUrlGet", {"driveId": drive_id, "pathList": ["pictures/red.png", "documents", "nope.bin"]})["byPath"]
        red = found["pictures/red.png"]
        check(address_bytes(resource, red["url"]) == FILE_BY_PATH["pictures/red.png"] and red["downloadUrl"].endswith("&download=1") and red["name"] == "red.png", "a small file is in the bucket when the call answers: an address to show it, one to save it")
        check(found["documents"]["code"] == -1 and found["nope.bin"]["code"] == -3, "a folder and a file that is not there are refused each by itself")
        (dir_drive / "big.bin").write_bytes(b"0123456789abcdef" * 8192)
        found = space.data("fileUrlGet", {"driveId": drive_id, "pathList": ["big.bin"]})["byPath"]["big.bin"]
        check(set(found) == {"jobId", "size"} and found["size"] == 131072, "a large file is a job")
        job = space.job_wait(found["jobId"])
        check(job["kind"] == "bring" and job["state"] == "done" and job["byteDone"] == 131072 and address_bytes(resource, job["result"]["url"]) == b"0123456789abcdef" * 8192, "the job ends with the addresses of its bytes")
        check("url" in space.data("fileUrlGet", {"driveId": drive_id, "pathList": ["big.bin"]})["byPath"]["big.bin"], "asked again, what the bucket holds is answered at once")
        thumb = space.data("thumbGet", {"driveId": drive_id, "pathList": ["pictures/wide.png", "readme.txt"]})["byPath"]
        check(address_bytes(resource, thumb["pictures/wide.png"]["url"])[:3] == b"\xff\xd8\xff" and thumb["readme.txt"]["code"] == -1, "a small jpeg is made of a picture, and of nothing else")

        step("an upload taken to the drive")
        begun = space.data("uploadBegin", {"driveId": drive_id, "path": "new", "name": "up.bin", "size": 5})
        check(begun["method"] == "PUT" and begun["uploadId"], "an upload is begun with an address to put the bytes at")
        check(refused(space.call("uploadEnd", {"driveId": drive_id, "uploadId": begun["uploadId"]}), -8, "uploadGone"), "an upload whose bytes were not sent is refused (-8 uploadGone)")
        bucket.put(begun["url"][len(URL_BASE) + 1:], b"12345", "application/octet-stream")
        job = space.job_wait(space.data("uploadEnd", {"driveId": drive_id, "uploadId": begun["uploadId"]})["jobId"])
        check(job["kind"] == "take" and job["state"] == "done" and (dir_drive / "new/up.bin").read_bytes() == b"12345" and job["result"]["path"] == "new/up.bin", "the agent takes the bytes to the drive")
        check(bucket.get(begun["url"][len(URL_BASE) + 1:]) is None, "and removes them from the bucket")
        check(refused(space.call("uploadBegin", {"driveId": drive_id, "path": "new", "name": "huge.bin", "size": 6 * 1024 ** 3}), -10), "a file larger than an upload takes is refused (-10)")

        step("copy, move and delete as jobs")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "pictures"}, {"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": drive_id, "path": "new"}})["jobId"])
        check(job["state"] == "done" and job["result"]["pathList"] == ["new/pictures", "new/readme.txt"] and job["itemDone"] == job["itemTotal"] == 9 and (dir_drive / "new/pictures/trip/day-1.png").is_file(),
              "a folder is copied with everything below it, counted as it goes")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": drive_id, "path": "new"}})["jobId"])
        check(job["state"] == "failed" and job["result"]["failList"][0]["reason"] == "targetExists", "a name that is taken is refused, and said with its reason")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": drive_id, "path": "new"}, "onExist": "rename"})["jobId"])
        check(job["result"]["pathList"] == ["new/readme (2).txt"], "or the copy takes a name with a number")
        (dir_drive / "readme.txt").write_bytes(b"newer\n")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": drive_id, "path": "new"}, "onExist": "replace"})["jobId"])
        check(job["state"] == "done" and (dir_drive / "new/readme.txt").read_bytes() == b"newer\n", "or it replaces the file")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "new/pictures/trip"}], "to": {"driveId": drive_id, "path": "empty"}, "isMove": True})["jobId"])
        check(job["kind"] == "move" and job["state"] == "done" and (dir_drive / "empty/trip/day-2.png").is_file() and not (dir_drive / "new/pictures/trip").exists(), "a move on one disk is a rename")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": picture_id, "path": "red.png"}], "to": {"driveId": drive_id, "path": "empty"}})["jobId"])
        check(job["state"] == "done" and (dir_drive / "empty/red.png").is_file(), "a thing is copied from one drive to another of the same agent")
        check(refused(space.call("entryCopy", {"itemList": [{"driveId": drive_id, "path": "new"}], "to": {"driveId": drive_id, "path": "new/deep"}}), -1), "a folder does not go into itself")
        check(refused(space.call("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": picture_id, "path": ""}}), -8, "driveReadOnly"), "nothing is copied into a drive that is read only")
        check(refused(space.call("entryCopy", {"itemList": [{"driveId": picture_id, "path": "red.png"}], "to": {"driveId": drive_id, "path": "empty"}, "isMove": True}), -8, "driveReadOnly"), "nothing is moved out of one")
        job = space.job_wait(space.data("entryDelete", {"driveId": drive_id, "pathList": ["new/pictures", "new/up.bin", "nothere"]})["jobId"])
        check(job["state"] == "done" and [one["path"] for one in job["result"]["failList"]] == ["nothere"] and not (dir_drive / "new/pictures").exists() and not (dir_drive / "new/up.bin").exists(),
              "a folder is deleted with everything in it; what was not there is said")
        check(refused(space.call("entryDelete", {"driveId": drive_id, "pathList": [""]}), -1), "the drive itself is not deleted")
        listed = space.data("jobList")["jobList"]
        check(len(listed) >= 8 and listed[0]["timeStartMs"] >= listed[-1]["timeStartMs"], "the jobs of the space are listed, the newest first")
        check(refused(space.call("jobCancel", {"jobId": "other0000000.abc"}), -3, "jobMissing"), "a job of no agent of the space is none")
        check(space.data("jobGet", {"jobIdList": ["other0000000.abc", "nonsense"]})["jobList"] == [], "a job that is none is left out")

        step("a drive read only refuses every change")
        for api, params in (
            ("folderCreate", {"path": "x"}), ("textWrite", {"path": "x.txt", "text": "x"}), ("entryRename", {"path": "red.png", "nameNew": "r.png"}),
            ("entryDelete", {"pathList": ["red.png"]}), ("uploadBegin", {"path": "", "name": "a", "size": 1}),
        ):
            check(refused(space.call(api, dict(params, driveId=picture_id)), -8, "driveReadOnly"), f"{api} is refused (-8 driveReadOnly)")
        check((dir_drive / "pictures/red.png").is_file(), "and nothing of it changed")
        space.data("driveSet", {"driveId": picture_id, "setting": {"isEditable": True}, "name": "Pictures of the family"})
        check(space.data("folderCreate", {"driveId": picture_id, "path": "made"})["entry"]["isDir"], "made editable, it is changed")
        space.data("driveSet", {"driveId": picture_id, "setting": {"isEditable": False}})

        step("a drive turned off: asked nothing, by a page or by a link, until it is turned on again")
        kept = space.data("linkCreate", {"driveId": drive_id, "path": "pictures", "permissionList": ["deep"], "expire": "none"})["link"]
        begun = space.data("uploadBegin", {"driveId": drive_id, "path": "new", "name": "later.bin", "size": 3})
        bucket.put(begun["url"][len(URL_BASE) + 1:], b"abc", "application/octet-stream")
        running = space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "documents"}], "to": {"driveId": drive_id, "path": "empty"}})["jobId"]
        off = space.data("driveSet", {"driveId": drive_id, "setting": {"isDisabled": True}})
        check(off["isAgentTold"] and off["drive"]["setting"] == {"isEditable": True, "isDisabled": True} and off["drive"]["state"] == {"state": "disabled", "message": ""},
              "a drive is turned off by its setting (isDisabled): its state says disabled")
        check(drive_id not in [one["driveId"] for one in agent.config.value["driveList"]], "its agent is told to let go of it: it no longer looks at its folder")
        job = space.job_wait(running)
        check(job["state"] == "done" and (dir_drive / "empty/documents/plan.txt").is_file(), "a job that ran when it was turned off ends as it would: nothing new is begun")
        space.data("driveSet", {"driveId": picture_id, "setting": {"isEditable": True}})
        task_count = len(table.query_all(protocol.pk_agent(agent_id), protocol.sk_task("")))
        for api, params in (
            ("dirList", {"driveId": drive_id}), ("entryGet", {"driveId": drive_id, "path": "readme.txt"}), ("dirCount", {"driveId": drive_id, "path": "", "nameList": ["documents"]}),
            ("fileUrlGet", {"driveId": drive_id, "pathList": ["readme.txt"]}), ("thumbGet", {"driveId": drive_id, "pathList": ["pictures/red.png"]}), ("textGet", {"driveId": drive_id, "path": "readme.txt"}),
            ("fileSearch", {"driveId": drive_id, "query": "plan"}), ("folderCreate", {"driveId": drive_id, "path": "off"}), ("textWrite", {"driveId": drive_id, "path": "off.txt", "text": "x"}),
            ("entryRename", {"driveId": drive_id, "path": "readme.txt", "nameNew": "r.txt"}), ("entryDelete", {"driveId": drive_id, "pathList": ["readme.txt"]}),
            ("uploadBegin", {"driveId": drive_id, "path": "", "name": "a", "size": 1}), ("uploadEnd", {"driveId": drive_id, "uploadId": begun["uploadId"]}),
            ("entryCopy", {"itemList": [{"driveId": picture_id, "path": "red.png"}], "to": {"driveId": drive_id, "path": "empty"}}),
            ("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": picture_id, "path": ""}}),
            ("entryCopy", {"itemList": [{"driveId": drive_id, "path": "readme.txt"}], "to": {"driveId": picture_id, "path": ""}, "isMove": True}),
            ("driveCheck", {"driveId": drive_id}), ("directAccessGet", {"driveId": drive_id, "publicKey": "k" * 400}),
        ):
            what = f"{api}{' (out of it)' if api == 'entryCopy' and params['to']['driveId'] != drive_id else ''}"
            check(refused(space.call(api, params), -8, "driveDisabled"), f"{what} is refused (-8 driveDisabled)")
        check(len(table.query_all(protocol.pk_agent(agent_id), protocol.sk_task(""))) == task_count and (dir_drive / "readme.txt").is_file() and not (dir_drive / "off").exists(),
              "its agent was asked nothing, and nothing of it changed")
        space.data("driveSet", {"driveId": picture_id, "setting": {"isEditable": False}})
        for api, params in (
            ("linkGet", {}), ("dirList", {}), ("entryGet", {"path": "red.png"}), ("dirCount", {"path": "", "nameList": ["trip"]}), ("fileUrlGet", {"pathList": ["red.png"]}),
            ("thumbGet", {"pathList": ["red.png"]}), ("textGet", {"path": "red.png"}), ("fileSearch", {"query": "day"}), ("jobGet", {"jobIdList": []}),
        ):
            check(refused(space.link_call(kept["token"], api, params), -8, "driveDisabled"), f"a link of it asking {api} is told the folder is not shared now (-8 driveDisabled)")
        listed = space.data("linkList", {"driveId": drive_id})["linkList"]
        check(kept["linkId"] in [one["linkId"] for one in listed] and all(one["state"] == "active" for one in listed), "its links are kept as they are")
        found = {one["driveId"]: one for one in space.data("spaceGet")["driveList"]}[drive_id]
        check(found["state"]["state"] == "disabled" and found["setting"]["isDisabled"] is True and found["isEditable"] is True, "the space lists it, turned off, with its setting as it was")
        check(space.data("driveSet", {"driveId": drive_id, "name": "Home, off"})["drive"]["name"] == "Home, off" and space.data("jobList")["jobList"][0]["jobId"] == running,
              "it is still renamed, and the jobs of the space are still read")
        check(refused(space.call("driveSet", {"driveId": drive_id, "setting": {"isDisabled": "yes"}}), -1), "isDisabled is true or false")
        share_off = space.data("driveCreate", {"name": "Share, off", "agentId": agent_id, "access": {"kind": "smb", "location": "nas", "share": "media", "path": ""}, "setting": {"isDisabled": True}})["drive"]
        by_id = {one["driveId"]: one for one in space.data("spaceGet")["driveList"]}
        check(share_off["direct"] is None and share_off["state"]["state"] == "disabled" and by_id[share_off["driveId"]]["direct"] is None and by_id[nas_id]["direct"]["share"] == "media",
              "a share turned off says nothing of where it is (no phone probes it); a drive may be made turned off")
        check(share_off["driveId"] not in [one["driveId"] for one in agent.config.value["driveList"]], "and its agent is not told of it")
        connected = space.data("agentConnect", protocol.connect_build(row["secret"], agent_id, clock.get()), "public")
        check(sorted(drive["driveId"] for drive in connected["driveList"]) == sorted([picture_id, nas_id]), "an agent that connects is not handed the drives turned off")
        space.data("linkCreate", {"driveId": share_off["driveId"], "path": "", "expire": "none"})
        check(space.data("driveRemove", {"driveId": share_off["driveId"]}) == {} and len(space.data("linkList")["linkList"]) == 1, "a drive turned off is removed, with its links")
        on = space.data("driveSet", {"driveId": drive_id, "setting": {"isDisabled": False}, "name": "Home"})
        check(on["drive"]["setting"] == {"isEditable": True, "isDisabled": False} and drive_id in [one["driveId"] for one in agent.config.value["driveList"]], "turned on again, its agent is told of it again")
        check("readme.txt" in name_list_of(space.data("dirList", {"driveId": drive_id})) and "red.png" in name_list_of(space.link_data(kept["token"], "dirList")), "it is read again, by a page and by its links")
        job = space.job_wait(space.data("uploadEnd", {"driveId": drive_id, "uploadId": begun["uploadId"]})["jobId"])
        check(job["state"] == "done" and (dir_drive / "new/later.bin").read_bytes() == b"abc", "an upload begun before it was turned off is taken once it is on")
        space.data("linkRemove", {"driveId": drive_id, "linkId": kept["linkId"]})

        step("bookmarks")
        check(space.data("bookmarkGet") == {"itemList": [], "version": 0}, "a new space has no bookmark")
        item_list = [
            {"id": "f1", "kind": "folder", "name": "Work", "parentId": ""},
            {"id": "p1", "kind": "place", "name": "documents", "parentId": "f1", "driveId": drive_id, "path": "documents", "rank": "a0"},
            {"id": "p2", "kind": "place", "name": "lost", "parentId": "gone", "driveId": drive_id, "path": ""},
        ]
        check(space.data("bookmarkSet", {"itemList": item_list, "versionBase": 0}) == {"version": 1}, "the bookmarks are written whole, their version one more")
        kept = space.data("bookmarkGet")
        check(kept["itemList"][1] == item_list[1] and kept["itemList"][2]["parentId"] == "", "a bookmark keeps its folder and its rank; one whose folder is none lies at the top")
        answer = space.call("bookmarkSet", {"itemList": [], "versionBase": 0})
        check(refused(answer, -2, "bookmarkChanged") and answer["data"]["version"] == 1, "written from an older version, they are refused with what is there now")

        step("direct mode: the access of a share sealed for a key of the phone")
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode("ascii")
        check(refused(space.call("directAccessGet", {"driveId": nas_id, "publicKey": public_key}), -8, "directNotOffered"), "a place that does not offer direct mode hands nothing over (-8 directNotOffered)")
        check(refused(space.call("directAccessGet", {"driveId": drive_id, "publicKey": public_key}), -8, "directNotOffered"), "a folder of a machine is never asked directly")
        space.data("agentCall", {"agentId": agent_id, "op": "locationSet", "params": {"name": "nas", "host": "192.0.2.4", "user": "ada", "isDirectOffered": True}})
        row_count = len(table.row_by_key)
        answer = space.data("directAccessGet", {"driveId": nas_id, "publicKey": public_key})
        sealed = answer["sealed"]
        check(PASSWORD not in json.dumps(answer) and answer["algorithm"] == protocol.SEAL_ALGORITHM, "what is answered does not read")
        key_plain = key.decrypt(base64.b64decode(sealed["key"]), padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
        access = json.loads(AESGCM(key_plain).decrypt(base64.b64decode(sealed["iv"]), base64.b64decode(sealed["data"]), None))
        check(access == {"host": "192.0.2.4", "port": 445, "share": "media", "path": "data", "user": "ada", "password": PASSWORD, "domain": ""}, "the key of the phone opens it: the host, the share, the folder, the account")
        check(PASSWORD not in json.dumps([row for row in table.row_by_key.values()], ensure_ascii=False) and len(table.row_by_key) == row_count + 1, "the row of the result holds the sealed bytes alone")

        step("public links of a folder")
        deep = space.data("linkCreate", {"driveId": drive_id, "path": "pictures", "permissionList": ["deep"], "expire": "none", "note": "the pictures"})["link"]
        flat = space.data("linkCreate", {"driveId": drive_id, "path": "documents", "expire": {"durationSec": 3600}})["link"]
        check(deep["permissionList"] == ["read", "deep"] and flat["permissionList"] == ["read"] and deep["key"] == f"{SERVICE_ID}.{deep['token']}" and flat["timeExpireMs"] > clock.get(), "a link gives read always, deep where asked; its key is the space and its token")
        check(len(space.data("linkList")["linkList"]) == 2 and [one["linkId"] for one in space.data("linkList", {"driveId": drive_id, "path": "documents"})["linkList"]] == [flat["linkId"]], "the links of the space, and those of one folder")
        got = space.link_data(deep["token"], "linkGet")
        check(got["link"]["name"] == "pictures" and got["link"]["isDeep"] and got["isAgentOnline"] and "target" not in got["link"], "whoever holds a link reads what it opens, nothing of the drive")
        check(name_list_of(space.link_data(deep["token"], "dirList")) == ["made", "trip", "blue.png", "green.png", "red.png", "wide.png"], "the folder of the link is its root")
        check(name_list_of(space.link_data(deep["token"], "dirList", {"path": "trip"})) == ["day-1.png", "day-2.png"], "a deep link reads the folders below it")
        check(refused(space.link_call(deep["token"], "dirList", {"path": "../documents"}), -1, "nameBad"), "no path leaves the folder of a link")
        found = space.link_data(deep["token"], "fileUrlGet", {"pathList": ["trip/day-1.png", "../readme.txt"]})["byPath"]
        check(address_bytes(resource, found["trip/day-1.png"]["url"]) == FILE_BY_PATH["pictures/trip/day-1.png"] and found["../readme.txt"]["code"] == -1, "the bytes of its files are read; a path that leaves it is refused by itself")
        check([one["path"] for one in space.link_data(deep["token"], "fileSearch", {"query": "day"})["hitList"]] == ["trip/day-1.png", "trip/day-2.png"], "a search answers paths of the link")
        check(name_list_of(space.link_data(flat["token"], "dirList")) == ["archive", "plan.txt", "report.pdf"], "a link of the folder alone lists it, the names of its folders too")
        check(refused(space.link_call(flat["token"], "dirList", {"path": "archive"}), -8, "linkNotDeep"), "and reads no folder below it (-8 linkNotDeep)")
        found = space.link_data(flat["token"], "fileUrlGet", {"pathList": ["plan.txt", "archive/old-plan.txt"]})["byPath"]
        check("url" in found["plan.txt"] and found["archive/old-plan.txt"]["data"]["reason"] == "linkNotDeep", "its own files are read, those of its folders are not")
        check(space.link_data(flat["token"], "textGet", {"path": "plan.txt"})["text"] == "the plan of this year\n", "a text is read by a link")
        for api in ("folderCreate", "textWrite", "entryDelete", "spaceGet", "directAccessGet"):
            check(refused(space.link_call(deep["token"], api, {"path": "x"}), -8, "linkApiNotAllowed"), f"a link never asks {api}")
        (dir_drive / "pictures/large.bin").write_bytes(b"x" * 100000)
        found = space.link_data(deep["token"], "fileUrlGet", {"pathList": ["large.bin"]})["byPath"]["large.bin"]
        job = space.job_wait(found["jobId"], deep["token"])
        check(job["state"] == "done" and "url" in job["result"], "a link watches the job of a large file it asked for")
        check(space.link_data(flat["token"], "jobGet", {"jobIdList": [found["jobId"]]})["jobList"] == [], "another link does not")
        check(all(one["jobId"] != found["jobId"] for one in space.data("jobList")["jobList"]), "and the owner's list of jobs does not show it")
        space.data("linkRevoke", {"driveId": drive_id, "linkId": deep["linkId"]})
        check(refused(space.link_call(deep["token"], "dirList"), -8, "linkRevoked"), "a revoked link is refused at once")
        clock.offset_ms += 3601 * 1000
        check(refused(space.link_call(flat["token"], "dirList"), -8, "linkExpired"), "a link whose time has passed is refused")
        clock.offset_ms -= 3601 * 1000
        check(refused(space.link_call("x" * 24, "dirList"), -8, "linkUnknown"), "a token of no link is refused")
        space.data("linkRemove", {"driveId": drive_id, "linkId": deep["linkId"]})

        step("connections: made, with what is refused of each kind")
        pk = protocol.pk_space(SERVICE_ID)
        dir_dav = dir_home / "dav"
        (dir_dav / "films").mkdir(parents=True)
        (dir_dav / "note.txt").write_bytes(b"from the server\n")
        (dir_dav / "films/a.bin").write_bytes(b"x" * 10)
        (dir_dav / "shot.png").write_bytes(png_build(64, 48, (200, 30, 30)))
        dav_server, dav_url = webdav_start(dir_dav, "ada", PASSWORD_DAV)
        made = space.data("connectionCreate", {"agentId": agent_id, "name": " Dav at home ", "kind": "webdav", "url": dav_url, "user": "ada", "folder": "home/nas/"}, secret={"password": PASSWORD_DAV})
        dav, dav_id = made["connection"], made["connection"]["connectionId"]
        check(made["isAgentTold"] and made["agentMessage"] == "" and sorted(dav) == sorted(CONNECTION_KEY_LIST + ["url", "user"]) and dav["name"] == "Dav at home" and dav["folder"] == "home/nas" and dav["kind"] == "webdav"
              and dav["url"] == dav_url and dav["agentId"] == agent_id and dav["isDirectOffered"] is False and dav["hasSecret"] is True and sorted(dav["state"]) == ["message", "state", "timeMs"],
              "a webdav connection is made: its row with the fields of its kind, what its agent says of it (state), and that a password is kept (hasSecret)")
        dav_row = table.get(pk, protocol.sk_conn(dav_id))
        check(sorted(dav_row) == sorted(["pk", "sk", "connectionId", "agentId", "name", "folder", "kind", "url", "user", "isDirectOffered", "timeCreatedMs"]) and PASSWORD_DAV not in rows_text(table),
              "its row holds no secret, and no row of the table holds the password")
        kept = agent.config.connection_get(dav_id)
        check(kept["secret"] == {"password": PASSWORD_DAV} and kept["isTold"] is True and PASSWORD_DAV in agent.config.path.read_text(encoding="utf-8") and agent.config.path.stat().st_mode & 0o777 == 0o600,
              "the agent keeps the password, in its file that its owner alone reads")
        for what, params in (
            ("a kind that is none", {"kind": "local"}), ("a field of another kind", {"kind": "webdav", "url": dav_url, "host": "nas"}), ("an address that is no http address", {"kind": "webdav", "url": "ftp://nas/x"}),
            ("an account inside the address", {"kind": "webdav", "url": "http://ada:pw@nas/x"}), ("an smb connection without a host", {"kind": "smb", "user": "ada"}), ("a host with a path", {"kind": "smb", "host": "nas/share"}),
            ("a port that is a text", {"kind": "smb", "host": "nas", "port": "445"}), ("a port that is none", {"kind": "ftp", "host": "nas", "port": 70000}), ("a security that is none", {"kind": "ftp", "host": "nas", "security": "ssl"}),
            ("an export that is no folder from the root", {"kind": "nfs", "host": "nas", "export": "volume1"}), ("a version of nfs that is none", {"kind": "nfs", "host": "nas", "export": "/v", "version": 5}),
            ("a name that is empty", {"kind": "ftp", "host": "nas", "name": " "}), ("a name of 65 characters", {"kind": "ftp", "host": "nas", "name": "n" * 65}),
            ("a password among the parameters", {"kind": "ftp", "host": "nas", "password": PASSWORD_WRONG}), ("a folder that leaves the tree", {"kind": "ftp", "host": "nas", "folder": "../x"}),
        ):
            check(refused(space.call("connectionCreate", dict({"agentId": agent_id, "name": "x"}, **params)), -1), f"{what} is refused (-1)")
        check(refused(space.call("connectionCreate", {"agentId": agent_id, "name": "x", "kind": "ftp", "host": "nas", "folder": "a/b/c/d/e/f"}), -10) and refused(space.call("connectionCreate", {"agentId": "nope", "name": "x", "kind": "ftp", "host": "nas"}), -3, "agentMissing"),
              "a folder 6 deep is refused (-10), an agent that is none too (-3 agentMissing)")
        check(len(table.query_all(pk, protocol.SK_CONN_PREFIX)) == 2, "and nothing of what was refused has a row")
        port_closed = port_closed_get()
        ftp = space.data("connectionCreate", {"agentId": agent_id, "name": "Ftp", "kind": "ftp", "host": "127.0.0.1", "port": port_closed, "user": "ada"}, secret={"password": PASSWORD_WRONG})["connection"]
        ftp_default = space.data("connectionCreate", {"agentId": agent_id, "name": "Ftp, anybody", "kind": "ftp", "host": "ftp.invalid"})["connection"]
        check(sorted(ftp) == sorted(CONNECTION_KEY_LIST + ["host", "port", "user", "security"]) and ftp["security"] == "none" and ftp["folder"] == "" and (ftp_default["port"], ftp_default["user"], ftp_default["hasSecret"]) == (21, "", False),
              "an ftp connection: host, port (21 unless said), user (none: anybody), security (none unless said)")
        nfs = space.data("connectionCreate", {"agentId": agent_id, "name": "Nfs", "kind": "nfs", "host": "127.0.0.1", "export": "/volume1/data/"})["connection"]
        check(sorted(nfs) == sorted(CONNECTION_KEY_LIST + ["host", "export", "version"]) and nfs["version"] == 3 and nfs["export"] == "/volume1/data" and nfs["hasSecret"] is False, "an nfs connection: host, export, version (3 unless said); it has no account")
        smb = space.data("connectionCreate", {"agentId": agent_id, "name": "Smb", "kind": "smb", "host": "127.0.0.1", "port": port_closed, "user": "ada", "domain": "HOME"}, secret={"password": PASSWORD_WRONG})["connection"]
        check(sorted(smb) == sorted(CONNECTION_KEY_LIST + ["host", "port", "user", "domain"]) and smb["isDirectOffered"] is True and smb["domain"] == "HOME", "an smb connection: host, port, user, domain; direct mode offered unless said")

        step("connections: checked, looked into, listed with the space")
        check(space.data("connectionCheck", {"connectionId": dav_id}) == {"isReached": True, "message": "", "detail": ""}, "the server of a connection is asked by its agent now (connectionCheck)")
        looked = space.data("connectionLook", {"connectionId": dav_id})
        check(looked == {"entryList": [{"name": "films", "isDir": True}, {"name": "note.txt", "isDir": False}, {"name": "shot.png", "isDir": False}], "path": "", "isMore": False}, "its folder is looked into before a file access point is made (connectionLook): folders first, by name")
        check(name_list_of(space.data("connectionLook", {"connectionId": dav_id, "path": "films"})) == ["a.bin"] and refused(space.call("connectionLook", {"connectionId": dav_id, "path": "../x"}), -1, "nameBad"), "a folder below it too; no path leaves it")
        found = space.call("connectionCheck", {"connectionId": ftp["connectionId"]})
        check(found["code"] == 0 and found["data"]["isReached"] is False and found["data"]["detail"] == "hostUnreached" and found["data"]["message"], "a server that is down is said so (detail hostUnreached), with what was met")
        found = space.data("connectionCheck", {"connectionId": smb["connectionId"]})
        check(found["isReached"] is False and found["detail"] == "hostUnreached" and "shareList" not in found, "an smb host that is down too")
        check(refused(space.call("connectionLook", {"connectionId": smb["connectionId"]}), -1, "shareNeeded"), "an smb connection is looked into one share at a time (-1 shareNeeded)")
        found = space.data("connectionCheck", {"connectionId": nfs["connectionId"]})
        check(found["isReached"] is False and (found["detail"] == "notSupported" and "libnfs" in found["message"] if not capability["nfs"]["isSupported"] else found["detail"] in ("hostUnreached", "failed")),
              f"an nfs connection on this machine: {found['detail']}")
        check(refused(space.call("connectionCheck", {"connectionId": "nope"}), -3, "connectionMissing"), "a connection that is none is said so (-3 connectionMissing)")

        def connection_of(connection_id):
            return next((one for one in space.data("spaceGet")["connectionList"] if one["connectionId"] == connection_id), None)

        wait_for(lambda: connection_of(dav_id)["state"]["state"] == "ready", "the agent saying the webdav connection is ready")
        listed = space.data("spaceGet")
        by_id = {one["connectionId"]: one for one in listed["connectionList"]}
        check([one["name"] for one in listed["connectionList"]] == ["nas", "Dav at home", "Ftp", "Ftp, anybody", "Nfs", "Smb"] and listed["connectionFolderList"] == [] and listed["limit"]["connectionCountMax"] == 100,
              "the space lists its connections, the oldest first, and its limit of them")
        check(by_id[dav_id]["state"]["state"] == "ready" and by_id[dav_id]["state"]["timeMs"] > 0 and by_id[ftp["connectionId"]]["state"]["state"] == "unreached" and by_id[nas_connection_id]["hasSecret"] is True
              and by_id[nfs["connectionId"]]["state"]["state"] == ("notSupported" if not capability["nfs"]["isSupported"] else by_id[nfs["connectionId"]]["state"]["state"]),
              "each with what its agent last said of it: ready, unreached, notSupported")
        said = next(one for one in space.data("agentCall", {"agentId": agent_id, "op": "agentInfo"})["connectionList"] if one["connectionId"] == dav_id)
        check("secret" not in said and said["hasSecret"] is True and said["isTold"] is True and PASSWORD_DAV not in rows_text(table), "the state of the agent says its connections without their secrets (hasSecret)")

        step("connections: changed, their folders")
        changed = space.data("connectionSet", {"connectionId": dav_id, "name": "Dav", "folder": "home", "isDirectOffered": True, "kind": "webdav", "agentId": agent_id})["connection"]
        check((changed["name"], changed["folder"], changed["isDirectOffered"], changed["url"], changed["hasSecret"]) == ("Dav", "home", False, dav_url, True) and agent.config.connection_get(dav_id)["secret"] == {"password": PASSWORD_DAV},
              "a connection is renamed and moved to another folder; what is absent stays, its password too; direct mode is of smb alone")
        check(refused(space.call("connectionSet", {"connectionId": dav_id, "kind": "ftp"}), -1) and refused(space.call("connectionSet", {"connectionId": dav_id, "agentId": "other0000000"}), -1) and refused(space.call("connectionSet", {"connectionId": dav_id, "host": "nas"}), -1),
              "its kind and its agent are not changed, a field of another kind is refused (-1)")
        check(space.data("connectionSet", {"connectionId": ftp["connectionId"], "security": "tls", "port": 990})["connection"]["security"] == "tls" and table.get(pk, protocol.sk_conn(ftp["connectionId"]))["port"] == 990, "the fields of its kind are changed")
        check(space.data("connectionFolderSet", {"folderList": ["home", "home/nas/", "work", "a/b/c/d/e", "home"]}) == {"folderList": ["a/b/c/d/e", "home", "home/nas", "work"]} and space.data("spaceGet")["connectionFolderList"] == ["a/b/c/d/e", "home", "home/nas", "work"],
              "the folders made by hand are written whole, and listed with the space (an empty one exists)")
        check(refused(space.call("connectionFolderSet", {"folderList": ["a/b/c/d/e/f"]}), -10) and refused(space.call("connectionFolderSet", {"folderList": "home"}), -1) and refused(space.call("connectionFolderSet", {"folderList": ["a:b"]}), -1, "nameBad"),
              "a folder 6 deep (-10), a list that is none and a name no tree takes (-1) are refused")
        space.data("connectionFolderSet", {"folderList": ["home"]})

        step("a file access point of a webdav connection: read and changed as any drive")
        other_agent_id = space.data("agentCreate", {"name": "away"})["agent"]["agentId"]
        made = space.data("driveCreate", {"name": "Dav", "access": {"kind": "webdav", "connectionId": dav_id, "path": ""}, "setting": {"isEditable": True}})
        dav_drive_id = made["drive"]["driveId"]
        check(made["isAgentTold"] and made["drive"]["agentId"] == agent_id and made["drive"]["access"] == {"kind": "webdav", "connectionId": dav_id, "path": ""} and made["drive"]["direct"] is None,
              "a drive names its connection and a folder of it; it is of the agent of the connection; a drive that is no smb drive is never direct")
        films_id = space.data("driveCreate", {"name": "Films", "agentId": agent_id, "access": {"connectionId": dav_id, "path": "/films/"}, "setting": {"isEditable": True}})["drive"]
        check(films_id["access"] == {"kind": "webdav", "connectionId": dav_id, "path": "films"}, "another file access point of the same connection, a folder below it; its kind is the connection's")
        films_id = films_id["driveId"]
        check(refused(space.call("driveCreate", {"name": "x", "access": {"kind": "ftp", "connectionId": dav_id, "path": ""}}), -1) and refused(space.call("driveCreate", {"name": "x", "access": {"kind": "webdav", "connectionId": "nope", "path": ""}}), -3, "connectionMissing")
              and refused(space.call("driveCreate", {"name": "x", "agentId": other_agent_id, "access": {"kind": "webdav", "connectionId": dav_id, "path": ""}}), -8, "agentDiffer") and refused(space.call("driveCreate", {"name": "x", "access": {"kind": "webdav", "path": ""}}), -1)
              and refused(space.call("driveCreate", {"name": "x", "access": {"kind": "smb", "connectionId": smb["connectionId"], "path": ""}}), -1) and refused(space.call("driveCreate", {"name": "x", "access": {"kind": "local", "path": "/tmp"}}), -1)
              and refused(space.call("driveSet", {"driveId": dav_drive_id, "agentId": other_agent_id}), -8, "agentDiffer"),
              "refused: a kind that is not the connection's, a connection that is none (-3), an agent that is not the connection's (-8 agentDiffer), no connection named, an smb drive without its share, a folder of a machine without its agent")
        check(space.data("driveCheck", {"driveId": dav_drive_id}) == {"isReached": True, "message": "", "isWritable": True} and name_list_of(space.data("dirList", {"driveId": dav_drive_id})) == ["films", "note.txt", "shot.png"]
              and name_list_of(space.data("dirList", {"driveId": films_id})) == ["a.bin"], "its folder is reached and listed")
        entry = space.data("entryGet", {"driveId": dav_drive_id, "path": "films/a.bin"})["entry"]
        check(entry["size"] == 10 and not entry["isDir"] and abs(entry["mtimeMs"] - clock.get()) < 120000 and space.data("dirCount", {"driveId": dav_drive_id, "nameList": ["films"]})["countByName"] == {"films": 1}
              and [one["path"] for one in space.data("fileSearch", {"driveId": dav_drive_id, "query": "A.B"})["hitList"]] == ["films/a.bin"], "a thing with its size and its time, counts, a search")
        text = space.data("textGet", {"driveId": dav_drive_id, "path": "note.txt"})
        written = space.data("textWrite", {"driveId": dav_drive_id, "path": "note.txt", "text": "changed from a page\n", "base": {"mtimeMs": text["entry"]["mtimeMs"], "size": text["entry"]["size"]}})
        check(text["text"] == "from the server\n" and (dir_dav / "note.txt").read_bytes() == b"changed from a page\n" and written["entry"]["size"] == 20, "a text is read and written")
        space.data("textWrite", {"driveId": dav_drive_id, "path": "made/deep/new.txt", "text": "new\n", "isNew": True})
        check((dir_dav / "made/deep/new.txt").read_bytes() == b"new\n" and refused(space.call("folderCreate", {"driveId": dav_drive_id, "path": "made/deep"}), -8, "targetExists") and not [name for name in __import__("os").listdir(dir_dav / "made/deep") if name.endswith(".tmp")],
              "a new text is made with the folders of its path, through a temporary name that does not stay")
        found = space.data("fileUrlGet", {"driveId": dav_drive_id, "pathList": ["note.txt", "nope.bin"]})["byPath"]
        check(address_bytes(resource, found["note.txt"]["url"]) == b"changed from a page\n" and found["nope.bin"]["code"] == -3, "the bytes of a file come through the bucket")
        (dir_dav / "big.bin").write_bytes(b"0123456789abcdef" * 8192)
        job = space.job_wait(space.data("fileUrlGet", {"driveId": dav_drive_id, "pathList": ["big.bin"]})["byPath"]["big.bin"]["jobId"])
        check(job["state"] == "done" and job["byteDone"] == 131072 and address_bytes(resource, job["result"]["url"]) == b"0123456789abcdef" * 8192, "a large file is brought as a job")
        thumb = space.data("thumbGet", {"driveId": dav_drive_id, "pathList": ["shot.png"]})["byPath"]["shot.png"]
        check(address_bytes(resource, thumb["url"])[:3] == b"\xff\xd8\xff", "a small picture is made of a picture")
        data_up = bytes(range(256)) * 1200
        begun = space.data("uploadBegin", {"driveId": dav_drive_id, "path": "made", "name": "up.bin", "size": len(data_up)})
        bucket.put(begun["url"][len(URL_BASE) + 1:], data_up, "application/octet-stream")
        job = space.job_wait(space.data("uploadEnd", {"driveId": dav_drive_id, "uploadId": begun["uploadId"]})["jobId"])
        check(job["state"] == "done" and (dir_dav / "made/up.bin").read_bytes() == data_up and job["result"]["entry"]["size"] == len(data_up), "an upload is taken to it")
        access_dav = __import__("agent_access").access_make({"kind": "webdav", "connectionId": dav_id, "path": ""}, agent.config)
        check(access_dav.read_range("made/up.bin", 70000, 300) == data_up[70000:70300] and access_dav.read_range("made/up.bin", len(data_up) - 5, 100) == data_up[-5:], "a part of a file is read from an offset on (a range asked of the server)")
        check(space.data("entryRename", {"driveId": dav_drive_id, "path": "made/up.bin", "nameNew": "renamed.bin"})["path"] == "made/renamed.bin" and refused(space.call("entryRename", {"driveId": dav_drive_id, "path": "made/renamed.bin", "nameNew": "deep"}), -8, "targetExists"),
              "a file is renamed; onto a name that is taken: refused")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": dav_drive_id, "path": "made"}, {"driveId": dav_drive_id, "path": "note.txt"}], "to": {"driveId": drive_id, "path": "empty"}})["jobId"])
        check(job["state"] == "done" and (dir_drive / "empty/made/renamed.bin").read_bytes() == data_up and (dir_drive / "empty/note.txt").read_bytes() == b"changed from a page\n", "a folder is copied from it to a folder of the machine (across kinds)")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": drive_id, "path": "pictures"}], "to": {"driveId": dav_drive_id, "path": "made"}})["jobId"])
        check(job["state"] == "done" and (dir_dav / "made/pictures/red.png").read_bytes() == FILE_BY_PATH["pictures/red.png"] and job["itemDone"] == job["itemTotal"], "and from a folder of the machine to it")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": dav_drive_id, "path": "made/renamed.bin"}], "to": {"driveId": films_id, "path": ""}})["jobId"])
        check(job["state"] == "done" and (dir_dav / "films/renamed.bin").read_bytes() == data_up, "a file is copied within the connection, by the server itself")
        job = space.job_wait(space.data("entryCopy", {"itemList": [{"driveId": films_id, "path": "renamed.bin"}], "to": {"driveId": dav_drive_id, "path": ""}, "isMove": True})["jobId"])
        check(job["state"] == "done" and (dir_dav / "renamed.bin").is_file() and not (dir_dav / "films/renamed.bin").exists(), "a move between two file access points of one connection is a rename")
        job = space.job_wait(space.data("entryDelete", {"driveId": dav_drive_id, "pathList": ["made", "renamed.bin", "nothere"]})["jobId"])
        check(job["state"] == "done" and [one["path"] for one in job["result"]["failList"]] == ["nothere"] and not (dir_dav / "made").exists() and not (dir_dav / "renamed.bin").exists(), "a folder is deleted with everything in it")
        check(refused(space.call("directAccessGet", {"driveId": dav_drive_id, "publicKey": public_key}), -8, "directNotOffered"), "a drive that is no smb drive is not asked directly")
        smb_drive = space.data("driveCreate", {"name": "Share", "access": {"kind": "smb", "connectionId": smb["connectionId"], "share": "media", "path": "films"}})["drive"]
        check(smb_drive["direct"] == {"kind": "smb", "host": "127.0.0.1", "port": port_closed, "share": "media", "path": "films", "user": "ada", "domain": "HOME", "isOffered": True} and smb_drive["access"]["location"] == "Smb",
              "an smb drive says where its share is from the row of its connection")
        space.data("connectionSet", {"connectionId": smb["connectionId"], "isDirectOffered": False})
        check({one["driveId"]: one for one in space.data("spaceGet")["driveList"]}[smb_drive["driveId"]]["direct"]["isOffered"] is False and refused(space.call("directAccessGet", {"driveId": smb_drive["driveId"], "publicKey": public_key}), -8, "directNotOffered"),
              "a connection that does not offer direct mode hands nothing over")
        answer = space.call("dirList", {"driveId": smb_drive["driveId"]})
        check(refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "hostUnreached", "a drive whose host is down: -4 driveUnreached, detail hostUnreached")

        step("a wrong password, a password that is missing, an agent that missed a connection")
        told = space.data("connectionSet", {"connectionId": dav_id}, secret={"password": PASSWORD_WRONG})
        found = space.data("connectionCheck", {"connectionId": dav_id})
        check(told["isAgentTold"] and found["isReached"] is False and found["detail"] == "accountRefused", "a password replaced by a wrong one: the account is refused (detail accountRefused)")
        answer = space.call("dirList", {"driveId": dav_drive_id})
        check(refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "accountRefused" and connection_of(dav_id)["state"]["state"] == "unreached", "its drives answer -4 driveUnreached, detail accountRefused; its state says unreached")
        space.data("connectionSet", {"connectionId": dav_id}, secret={"password": PASSWORD_DAV})
        check(space.data("connectionCheck", {"connectionId": dav_id})["isReached"] and name_list_of(space.data("dirList", {"driveId": films_id})) == ["a.bin"], "the right one typed again, it is reached again")
        made = space.data("connectionCreate", {"agentId": agent_id, "name": "Dav, no password", "kind": "webdav", "url": dav_url, "user": "ada"})
        bare_id = made["connection"]["connectionId"]
        check(made["isAgentTold"] and made["connection"]["state"]["state"] == "secretNeeded" and made["connection"]["hasSecret"] is False, "a connection with an account made without a password: its state says secretNeeded at once")
        found = space.data("connectionCheck", {"connectionId": bare_id})
        bare_drive_id = space.data("driveCreate", {"name": "Bare", "access": {"kind": "webdav", "connectionId": bare_id, "path": ""}})["drive"]["driveId"]
        answer = space.call("dirList", {"driveId": bare_drive_id})
        check(found["isReached"] is False and found["detail"] == "secretNeeded" and refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "secretNeeded" and refused(space.call("connectionLook", {"connectionId": bare_id}), -4, "driveUnreached"),
              "it is checked, looked into and read with -4 driveUnreached, detail secretNeeded")
        check(space.data("connectionSet", {"connectionId": bare_id}, secret={"password": PASSWORD_DAV})["connection"]["hasSecret"] is True and name_list_of(space.data("dirList", {"driveId": bare_drive_id}))[0] == "films", "its password typed, it is read")
        agent.config.list_item_remove("connectionList", "connectionId", bare_id)
        answer = space.call("dirList", {"driveId": bare_drive_id})
        check(refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "secretNeeded" and agent.config.connection_get(bare_id)["url"] == dav_url,
              "an agent that missed a connection is told of it when a drive of it is asked: without its password, which is typed again (secretNeeded)")
        space.data("connectionSet", {"connectionId": bare_id}, secret={"password": PASSWORD_DAV})
        open_id = space.data("connectionCreate", {"agentId": agent_id, "name": "Dav, down", "kind": "webdav", "url": f"http://127.0.0.1:{port_closed}/dav"})["connection"]["connectionId"]
        agent.config.list_item_remove("connectionList", "connectionId", open_id)
        found = space.data("connectionCheck", {"connectionId": open_id})
        check(found["detail"] == "hostUnreached" and agent.config.connection_get(open_id) is not None, "a connection checked goes with its row: an agent that missed it takes it up, and asks its server")

        step("an agent of the version before, an agent that is away, the limit")
        old_agent_id = space.data("agentCreate", {"name": "old"})["agent"]["agentId"]
        table.put({"pk": protocol.pk_agent(old_agent_id), "sk": protocol.SK_STATE, "timeMs": clock.get(), "version": "1.0.0", "locationList": [], "driveList": []})
        check(refused(space.call("connectionCreate", {"agentId": old_agent_id, "name": "x", "kind": "ftp", "host": "nas"}), -4, "agentOutdated") and len(table.query_all(pk, protocol.SK_CONN_PREFIX)) == 8,
              "an agent of the version before keeps no connection: none is made for it (-4 agentOutdated)")
        made = space.data("connectionCreate", {"agentId": other_agent_id, "name": "For later", "kind": "ftp", "host": "nas", "user": "ada"}, secret={"password": PASSWORD_AWAY})
        away_id = made["connection"]["connectionId"]
        check(made["isAgentTold"] is False and "password" in made["agentMessage"] and made["connection"]["state"]["state"] == "unknown" and made["connection"]["hasSecret"] is False and PASSWORD_AWAY not in rows_text(table),
              "an agent that is away: the connection has its row, the agent takes it up when it connects; its password is kept nowhere, and typed again")
        connected = space.data("agentConnect", protocol.connect_build(agent_row_get(resource, SERVICE_ID, other_agent_id)["secret"], other_agent_id, clock.get()), "public")
        check([one["connectionId"] for one in connected["connectionList"]] == [away_id] and "secret" not in connected["connectionList"][0] and connected["connectionList"][0]["host"] == "nas", "an agent that connects is handed its connections, without any secret")
        check(space.data("agentRemove", {"agentId": other_agent_id}) == {} and table.get(pk, protocol.sk_conn(away_id)) is None and space.data("agentRemove", {"agentId": old_agent_id}) == {}, "the connections of an agent go with it")
        resource["config"]["limit"]["connectionCountMax"] = 8
        check(refused(space.call("connectionCreate", {"agentId": agent_id, "name": "x", "kind": "ftp", "host": "nas"}), -10), "a space holds a hundred connections at most (-10; here: as many as it has)")
        resource["config"]["limit"]["connectionCountMax"] = 100

        step("a connection removed: refused while a file access point names it, or with them")
        link = space.data("linkCreate", {"driveId": dav_drive_id, "path": "films", "expire": "none"})["link"]
        answer = space.call("connectionRemove", {"connectionId": dav_id})
        check(refused(answer, -8, "connectionInUse") and sorted(one["name"] for one in answer["data"]["driveList"]) == ["Dav", "Films"] and sorted(answer["data"]["driveList"][0]) == ["driveId", "name"] and table.get(pk, protocol.sk_conn(dav_id)) is not None,
              "a connection a drive names is not removed (-8 connectionInUse, the drives said)")
        check(space.data("connectionRemove", {"connectionId": dav_id, "isDeep": True}) == {} and table.get(pk, protocol.sk_conn(dav_id)) is None and refused(space.call("dirList", {"driveId": dav_drive_id}), -3, "driveMissing")
              and refused(space.call("dirList", {"driveId": films_id}), -3, "driveMissing") and refused(space.link_call(link["token"], "dirList"), -8) and (dir_dav / "films/a.bin").is_file(),
              "removed with its drives (isDeep): their rows and their links go, nothing on the disk is touched")
        check(agent.config.connection_get(dav_id) is None and dav_drive_id not in [one["driveId"] for one in agent.config.value["driveList"]] and PASSWORD_DAV in agent.config.path.read_text(encoding="utf-8"),
              "its agent lets go of it and of its password (the other connection of that server keeps its own)")
        for one in (bare_id, open_id, ftp["connectionId"], ftp_default["connectionId"], nfs["connectionId"]):
            if one == bare_id:
                space.data("driveRemove", {"driveId": bare_drive_id})
            space.data("connectionRemove", {"connectionId": one})
        space.data("connectionRemove", {"connectionId": smb["connectionId"], "isDeep": True})
        space.data("connectionFolderSet", {"folderList": []})
        check([one["name"] for one in space.data("spaceGet")["connectionList"]] == ["nas"] and [one["name"] for one in agent.config.value["connectionList"]] == ["nas"] and PASSWORD_DAV not in agent.config.path.read_text(encoding="utf-8"),
              "the connections removed are gone from the space and from the agent, their passwords with them")
        dav_server.shutdown()
        check(not any(secret in line for line in log_list for secret in SECRET_LIST) and not any(secret in rows_text(table) for secret in SECRET_LIST),
              f"no line of the log of the agent ({len(log_list)}) and no row holds a password")

        step("an agent connects")
        check(refused(space.call("agentConnect", protocol.connect_build("wrong-secret", agent_id, clock.get()), "public"), -8, "signWrong"), "a wrong signature is refused")
        check(refused(space.call("agentConnect", protocol.connect_build(row["secret"], agent_id, clock.get() - 10 * 60 * 1000), "public"), -8, "signWrong"), "a time too far from now is refused")
        connected = space.data("agentConnect", protocol.connect_build(row["secret"], agent_id, clock.get()), "public")
        check(sorted(drive["driveId"] for drive in connected["driveList"]) == sorted([drive_id, picture_id, nas_id]) and connected["queueUrl"] == row["queueUrl"], "an agent is answered its queue and the drives bound to it")
        check(platform.credential_ask_list[-1] == {"agentId": agent_id, "queueUrl": row["queueUrl"]}, "and a credential of its own")

        step("an agent that does not answer; a drive whose folder is gone")
        check(refused(space.call("dirList", {"driveId": nas_id}), -4, "driveUnreached"), "a share that does not answer is said so (-4 driveUnreached)")
        agent.stop()
        agent = None
        answer = space.call("dirList", {"driveId": drive_id})
        check(refused(answer, -4, "agentTimeout"), "an agent that stopped is waited for, then -4 agentTimeout")
        clock.offset_ms += 200 * 1000
        check(refused(space.call("dirList", {"driveId": drive_id}), -4, "agentAway"), "once it is away, a call is refused at once (-4 agentAway)")
        check(refused(space.call("textWrite", {"driveId": drive_id, "path": "z.txt", "text": "z"}), -4, "agentAway") and not any("/write/" in key for key in bucket.object_by_key), "a write to an agent that is away puts nothing in the bucket")
        clock.offset_ms -= 200 * 1000

        step("a drive removed, an agent removed, the space removed")
        check(refused(space.call("agentRemove", {"agentId": agent_id}), -8, "driveBound"), "an agent with drives bound to it is not removed")
        for one in (drive_id, picture_id, nas_id):
            space.data("driveRemove", {"driveId": one})
        check(space.data("linkList")["linkList"] == [], "the links of a drive go with it")
        check((dir_drive / "readme.txt").is_file(), "nothing on the disk is touched")
        space.data("agentRemove", {"agentId": agent_id})
        check(platform.queue_by_url == {} and table.query_all(protocol.pk_agent(agent_id)) == [], "an agent removed leaves no queue and no row")
        check(space.hook("onDestroy")["code"] == 0 and table.row_by_key == {}, "the space removed leaves no row")
        check(not any(key.startswith("stage/") for key in bucket.object_by_key), "and nothing in the bucket")
    finally:
        if agent is not None:
            agent.stop()
        shutil.rmtree(dir_home, ignore_errors=True)


# ------------------------------------------------------------------ migrate


def test_migrate():
    import yaml

    import file_protocol as protocol

    provider, resource = provider_local_make(config_load(), config_patch={"wait": {"agentSec": 3, "listSec": 3, "tellSec": 3}}, api_url=API_URL, bucket_url_base=URL_BASE)
    table, platform = resource["table"], resource["platform"]
    space = SpaceCase(provider)
    dir_home = Path(tempfile.mkdtemp(prefix="file-remote-migrate-"))
    agent = None
    port_closed = port_closed_get()
    try:
        step("the version before, as it lies in a table and in a file")
        space.hook("onCreate")
        pk = protocol.pk_space(SERVICE_ID)
        agent_id = space.data("agentCreate", {"name": "raspi5"})["agent"]["agentId"]
        row = agent_row_get(resource, SERVICE_ID, agent_id)
        place = {"name": "nas", "host": "127.0.0.1", "port": port_closed, "user": "ada", "domain": "", "isDirectOffered": True}
        spare = {"name": "spare", "host": "127.0.0.1", "port": port_closed, "user": "", "domain": "", "isDirectOffered": False}
        access_by_name = {name: {"kind": "smb", "location": "nas", "share": share, "path": path} for name, share, path in (("Data", "Data", ""), ("Films", "Media", "films"), ("Photos", "Media", "photos/2026"))}
        drive_id_by_name = {}
        for index, (name, access) in enumerate(access_by_name.items()):
            drive_id_by_name[name] = f"drive000000{index}"
            table.put({"pk": pk, "sk": protocol.sk_drive(drive_id_by_name[name]), "driveId": drive_id_by_name[name], "name": name, "agentId": agent_id, "access": access, "setting": {"isEditable": index == 0}, "timeCreatedMs": 1796600000000 + index})
        state_old = {
            "pk": protocol.pk_agent(agent_id), "sk": protocol.SK_STATE, "timeMs": int(time.time() * 1000), "version": "1.0.0", "label": "", "agentId": agent_id, "runMode": "container", "hostMode": "ro",
            "capability": {"smb": {"isSupported": True, "why": ""}, "local": {"isSupported": True, "isWritable": False, "why": ""}, "thumb": {"isSupported": True, "why": ""}},
            "locationList": [dict(place, hasPassword=True), dict(spare, hasPassword=False)], "driveList": [{"driveId": one, "state": "ready", "message": ""} for one in drive_id_by_name.values()], "jobCount": {"running": 0, "waiting": 0},
        }
        table.put(state_old)
        config_old = {
            "agent": {"apiUrl": API_URL, "serviceId": SERVICE_ID, "agentId": agent_id, "secret": row["secret"]}, "label": "raspi5", "heartbeatSec": 60,
            "locationList": [dict(place, password=PASSWORD), dict(spare, password="")],
            "driveList": [{"driveId": drive_id_by_name[name], "name": name, "access": access, "setting": {"isEditable": False, "isDisabled": False}} for name, access in access_by_name.items()],
        }
        dir_agent = dir_home / "agent"
        dir_agent.mkdir()
        (dir_agent / "agent.yaml").write_text(yaml.safe_dump(config_old, sort_keys=False), encoding="utf-8")
        check(len(table.query_all(pk, protocol.SK_DRIVE_PREFIX)) == 3 and table.query_all(pk, protocol.SK_CONN_PREFIX) == [], "a space of the version before: three drives naming the place nas, no connection")

        step("the provider first: a provider of this version with an agent of the version before")
        found = space.data("spaceGet")
        drive_by_name = {one["name"]: one for one in found["driveList"]}
        check(found["connectionList"] == [] and all(drive_by_name[name]["access"] == access for name, access in access_by_name.items()) and table.query_all(pk, protocol.SK_CONN_PREFIX) == [],
              "the space lists no connection and its drives as they were (access.location): nothing is rewritten while the agent says no connection")
        check(drive_by_name["Films"]["direct"] == {"kind": "smb", "host": "127.0.0.1", "port": port_closed, "share": "Media", "path": "films", "user": "ada", "domain": "", "isOffered": True} and drive_by_name["Films"]["state"]["state"] == "ready",
              "where its share is, is read from what the agent says of the place, as before; its state too")
        check(refused(space.call("dirList", {"driveId": drive_id_by_name["Films"], "path": "x"}), -4, "agentTimeout"), "(nobody answers the queue in this test: the call waits, then -4 agentTimeout)")
        task = platform.queue_get(row["queueUrl"]).body_list[-1]
        check(task["op"] == "dirList" and task["params"]["access"] == access_by_name["Films"] and task["params"]["path"] == "x", "the task its agent is asked carries the access as it was: the place is passed through by its name")
        check(refused(space.call("connectionCreate", {"agentId": agent_id, "name": "x", "kind": "ftp", "host": "nas"}), -4, "agentOutdated"), "no connection is made for an agent of the version before (-4 agentOutdated)")
        dry = space.data("connectionMigrate", {"isDryRun": True})
        check(dry["connectionList"] == [] and dry["driveList"] == [] and [one["name"] for one in dry["skippedList"]] == ["Data", "Films", "Photos"] and "1.0.0" in dry["skippedList"][0]["why"] and space.data("connectionMigrate")["driveList"] == [],
              "connectionMigrate says which drives wait for the agent to be updated, and does nothing")
        connected = space.data("agentConnect", protocol.connect_build(row["secret"], agent_id, int(time.time() * 1000)), "public")
        check(connected["connectionList"] == [] and sorted(one["access"]["location"] for one in connected["driveList"]) == ["nas", "nas", "nas"], "an agent of the version before that connects is handed its drives as before (and a list of connections it does not read)")
        platform.queue_get(row["queueUrl"]).receive(0, 100)

        step("the agent updated: its places become connections")
        agent = agent_real_start(resource, row, dir_agent, label="raspi5")
        kept_list = agent.config.value["connectionList"]
        nas = agent.config.connection_by_location("nas")
        check(sorted(one["name"] for one in kept_list) == ["nas", "spare"] and nas["kind"] == "smb" and (nas["host"], nas["port"], nas["user"], nas["isDirectOffered"]) == ("127.0.0.1", port_closed, "ada", True)
              and nas["secret"] == {"password": PASSWORD} and nas["isTold"] is False and len(nas["connectionId"]) == 12 and "secret" not in agent.config.connection_by_location("spare"),
              "an agent of this version reading the file of the version before: each place is a connection of kind smb, its name and its password kept, an id made then")
        held = yaml.safe_load(agent.config.path.read_text(encoding="utf-8"))
        check(len(held["connectionList"]) == 2 and held["locationList"][0] == dict(place, password=PASSWORD) and agent.config.path.stat().st_mode & 0o777 == 0o600,
              "its file holds the connections, and the places still (for an agent of the version before started on it), readable by its owner alone")
        nas_id = nas["connectionId"]
        check([one["connectionId"] for one in __import__("agent_config").AgentConfig(dir_agent).value["connectionList"]] == [one["connectionId"] for one in kept_list], "read again, the file makes no connection twice")
        wait_for(lambda: isinstance((table.get(protocol.pk_agent(agent_id), protocol.SK_STATE) or {}).get("connectionList"), list), "the agent saying its connections")
        state = table.get(protocol.pk_agent(agent_id), protocol.SK_STATE)
        check([(one["name"], one["hasSecret"], one["isTold"]) for one in state["connectionList"]] == [("nas", True, False), ("spare", False, False)] and "secret" not in state["connectionList"][0]
              and state["locationList"][0] == dict(place, hasPassword=True) and PASSWORD not in rows_text(table),
              "its state says its connections (hasSecret, never a secret), and the places still: a provider of the version before reads where a share is there")

        step("the agent first: an agent of this version asked by a provider of the version before")
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode("ascii")

        def opened(sealed):
            key_plain = key.decrypt(base64.b64decode(sealed["key"]), padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
            return json.loads(AESGCM(key_plain).decrypt(base64.b64decode(sealed["iv"]), base64.b64decode(sealed["data"]), None))

        answer = agent.op_run("directAccess", {"driveId": "d", "access": access_by_name["Films"], "publicKey": public_key})
        check(answer["code"] == 0 and opened(answer["data"]["sealed"]) == {"host": "127.0.0.1", "port": port_closed, "share": "Media", "path": "films", "user": "ada", "password": PASSWORD, "domain": ""},
              "a task whose access names the place by its name is answered: direct mode hands the account of the connection")
        answer = agent.op_run("dirList", {"driveId": "d", "access": access_by_name["Films"], "path": ""})
        check(refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "hostUnreached" and refused(agent.op_run("dirList", {"driveId": "d", "access": dict(access_by_name["Films"], location="nope"), "path": ""}), -3, "locationUnknown"),
              "a list goes to the host of the connection (down here: -4 driveUnreached); a place that is none is said as before (-3 locationUnknown)")
        agent.connected({"driveList": config_old["driveList"], "heartbeatSec": 60})
        check(agent.config.connection_by_location("nas")["secret"] == {"password": PASSWORD} and len(agent.config.value["connectionList"]) == 2, "what a provider of the version before answers a connect (no connection) drops none of them")
        agent.connected({"driveList": config_old["driveList"], "connectionList": []})
        check(agent.config.connection_by_location("nas")["secret"] == {"password": PASSWORD} and len(agent.config.value["connectionList"]) == 2, "nor does a provider of this version that has no row of them yet (they are kept until it names them)")
        listed = agent.op_run("locationList", {})["data"]["locationList"]
        check(listed == [dict(place, hasPassword=True), dict(spare, hasPassword=False)], "locationList is answered over the connections")

        step("both of this version: the provider takes the connections up, once")
        dry = space.data("connectionMigrate", {"isDryRun": True})
        check([one["name"] for one in dry["connectionList"]] == ["nas", "spare"] and [(one["name"], one["location"], one["connectionId"]) for one in dry["driveList"]] == [("Data", "nas", nas_id), ("Films", "nas", nas_id), ("Photos", "nas", nas_id)]
              and dry["skippedList"] == [] and dry["isDryRun"] is True and table.query_all(pk, protocol.SK_CONN_PREFIX) == [], "connectionMigrate, dry: what it would do, and nothing written")
        found = space.data("spaceGet")
        by_name = {one["name"]: one for one in found["connectionList"]}
        check(sorted(by_name) == ["nas", "spare"] and by_name["nas"]["connectionId"] == nas_id and (by_name["nas"]["kind"], by_name["nas"]["host"], by_name["nas"]["port"], by_name["nas"]["user"], by_name["nas"]["domain"], by_name["nas"]["folder"]) == ("smb", "127.0.0.1", port_closed, "ada", "", "")
              and by_name["nas"]["isDirectOffered"] is True and by_name["spare"]["isDirectOffered"] is False and by_name["nas"]["agentId"] == agent_id,
              "the space read: each connection its agent says has its row, under the id the agent made (a place no drive named too)")
        drive_by_name = {one["name"]: one for one in found["driveList"]}
        check(all(table.get(pk, protocol.sk_drive(drive_id_by_name[name]))["access"] == {"kind": "smb", "connectionId": nas_id, "location": "nas", "share": access["share"], "path": access["path"]} for name, access in access_by_name.items())
              and drive_by_name["Photos"]["access"]["connectionId"] == nas_id and drive_by_name["Photos"]["access"]["location"] == "nas" and drive_by_name["Data"]["setting"]["isEditable"] is True,
              "every drive that named the place names the connection (the name of the place stays beside it); its setting is as it was")
        check(drive_by_name["Films"]["direct"] == {"kind": "smb", "host": "127.0.0.1", "port": port_closed, "share": "Media", "path": "films", "user": "ada", "domain": "", "isOffered": True}, "where its share is, is read from the row of the connection now")
        wait_for(lambda: all(one.get("isTold") for one in agent.config.value["connectionList"]), "the agent being told its connections are taken up")
        check(agent.config.connection_get(nas_id)["secret"] == {"password": PASSWORD} and PASSWORD not in rows_text(table) and sorted((one["access"] or {}).get("connectionId") for one in agent.config.value["driveList"]) == [nas_id] * 3,
              "its agent is told: it keeps the password, no row holds it, and its drives name the connection")
        row_before = {key: value for key, value in table.row_by_key.items() if key[1].startswith(("conn#", "drive#"))}
        again = space.data("connectionMigrate")
        space.data("spaceGet")
        check(again == {"connectionList": [], "driveList": [], "skippedList": [], "isDryRun": False} and {key: value for key, value in table.row_by_key.items() if key[1].startswith(("conn#", "drive#"))} == row_before,
              "asked again, nothing is left to do and no row changes")
        sealed = space.data("directAccessGet", {"driveId": drive_id_by_name["Films"], "publicKey": public_key})["sealed"]
        answer = space.call("dirList", {"driveId": drive_id_by_name["Films"]})
        check(opened(sealed)["password"] == PASSWORD and opened(sealed)["share"] == "Media" and refused(answer, -4, "driveUnreached") and answer["data"]["detail"] == "hostUnreached",
              "the drives are asked through the connection: direct mode hands its account, a list goes to its host (down here)")
        connected = space.data("agentConnect", protocol.connect_build(row["secret"], agent_id, int(time.time() * 1000)), "public")
        agent.connected(connected)
        check(sorted(one["name"] for one in connected["connectionList"]) == ["nas", "spare"] and agent.config.connection_get(nas_id)["secret"] == {"password": PASSWORD}, "connecting again, the agent is handed its connections and keeps its passwords")
        check(refused(space.call("agentCall", {"agentId": agent_id, "op": "locationRemove", "params": {"name": "nas"}}), -8, "locationUsed") and space.data("agentCall", {"agentId": agent_id, "op": "locationRemove", "params": {"name": "spare"}}) == {"connectionId": by_name["spare"]["connectionId"]}
              and [one["name"] for one in space.data("spaceGet")["connectionList"]] == ["nas"], "locationRemove is answered still: refused while a drive names the connection, else the connection goes")

        step("an agent of the version before started on the file again, then updated again")
        agent.stop()
        agent = None
        held = yaml.safe_load((dir_agent / "agent.yaml").read_text(encoding="utf-8"))
        check([one["name"] for one in held["locationList"]] == ["nas"] and held["locationList"][0]["password"] == PASSWORD, "the file still says the place with its password: an agent of the version before finds it")
        # what an agent of the version before writes back: the keys it knows
        (dir_agent / "agent.yaml").write_text(yaml.safe_dump({key: held[key] for key in ("agent", "label", "heartbeatSec", "locationList", "driveList")}, sort_keys=False), encoding="utf-8")
        agent = agent_real_start(resource, row, dir_agent, label="raspi5")
        again_id = agent.config.connection_by_location("nas")["connectionId"]
        check(again_id != nas_id and agent.config.connection_by_location("nas")["isTold"] is False, "updated again, the agent makes the connection anew, under another id")
        answer = agent.op_run("dirList", {"driveId": "d", "access": table.get(pk, protocol.sk_drive(drive_id_by_name["Data"]))["access"], "path": ""})
        check(refused(answer, -4, "driveUnreached"), "a drive that names the connection by the id of the provider, and the place beside it, is still answered")
        wait_for(lambda: any(one.get("connectionId") == again_id for one in (table.get(protocol.pk_agent(agent_id), protocol.SK_STATE) or {}).get("connectionList") or []), "the agent saying the connection it made anew")
        space.data("spaceGet")
        wait_for(lambda: agent.config.connection_get(nas_id) is not None, "the agent taking the id of the provider")
        check(agent.config.connection_get(nas_id)["secret"] == {"password": PASSWORD} and [one["connectionId"] for one in agent.config.value["connectionList"]] == [nas_id] and [one["connectionId"] for one in table.query_all(pk, protocol.SK_CONN_PREFIX)] == [nas_id],
              "the provider knows it by its name: no second row; the agent takes the id of the row and keeps the password")
    finally:
        if agent is not None:
            agent.stop()
        shutil.rmtree(dir_home, ignore_errors=True)


# ------------------------------------------------------------------- policy


def test_policy():
    from file_platform_aws import PlatformAws, session_policy_build

    step("the session policy of the credential of an agent")
    policy = session_policy_build("us-east-1", "123456789012", "p--data", "p--content", "arn:aws:sqs:us-east-1:123456789012:p--agent-a1", "a1")
    text = json.dumps(policy)
    statement_list = policy["Statement"]
    check(statement_list[0]["Resource"] == "arn:aws:sqs:us-east-1:123456789012:p--agent-a1", "its own queue alone")
    check(statement_list[1]["Condition"] == {"ForAllValues:StringEquals": {"dynamodb:LeadingKeys": ["a#a1"]}}, "the rows of its own partition alone: never those of a space")
    check(statement_list[2]["Resource"] == "arn:aws:s3:::p--content/stage/a1/*", "the objects below stage/{its id}/ alone")
    check(len(text) < 2048, f"the policy is {len(text)} characters: sts takes 2048")

    step("what a provider on aws hands sts and sqs")

    class Sts:
        def assume_role(self, **params):
            self.params = params

            class Expire:
                def timestamp(self):
                    return 1798400000

            return {"Credentials": {"AccessKeyId": "k", "SecretAccessKey": "s", "SessionToken": "t", "Expiration": Expire()}}

    class Sqs:
        def create_queue(self, **params):
            self.params = params
            return {"QueueUrl": "https://sqs.us-east-1.amazonaws.com/123456789012/p--agent-a1"}

    sts, sqs = Sts(), Sqs()
    platform = PlatformAws(sqs, sts, "us-east-1", "123456789012", "p--data", "p--content", "p--agent-", "arn:aws:iam::123456789012:role/p--agent-role", "p", {"retentionSec": 3600, "visibilitySec": 120})
    url = platform.queue_make("a1")
    check(sqs.params["QueueName"] == "p--agent-a1" and sqs.params["Attributes"]["MessageRetentionPeriod"] == "3600", "the queue of an agent is named after it, and keeps a task an hour")
    credential = platform.credential_issue("a1", url)
    check(sts.params["RoleArn"].endswith("p--agent-role") and sts.params["DurationSeconds"] == 3600 and json.loads(sts.params["Policy"]) == policy, "the role of the agents is assumed for an hour, narrowed by the session policy")
    check(credential == {"accessKeyId": "k", "secretAccessKey": "s", "sessionToken": "t", "expireMs": 1798400000000}, "the credential is answered with when it ends")


# ---------------------------------------------------------------- subsystem


def test_subsystem():
    from aws_utils.remote_local_util import ThreadRunner, claims_local_build, sub_module_load

    config = config_load()
    provider, resource = provider_local_make(config, api_url=API_URL, bucket_url_base=URL_BASE)
    subsystem_local = sub_module_load(DIR_AWS_OA / "_doc_page_service", "service_store_local")
    runner = ThreadRunner()
    subsystem, _db = subsystem_local.subsystem_local_make(runner=runner)
    runner.service = subsystem
    template_name, template, use = template_local_build(config)
    subsystem_local.template_register_local(subsystem, template_name, provider.handle, template, dict(use, audience="member", roleList=[ROLE_PRODUCT]))
    claims = claims_local_build(USER_ID, [ROLE_PRODUCT])
    claims_other = claims_local_build(USER_ID_OTHER, [ROLE_PRODUCT])
    claims_none = claims_local_build("local000norole00", [])

    def ask(claims_one, method, path, args):
        _status, answer = subsystem.request(method, path, args if method == "GET" else {}, args if method == "POST" else {}, claims_one, {})
        return answer

    step("a space is one per account, for who holds the role of the product")
    check(ask(claims_none, "POST", "/instance/create", {"templateName": template_name})["code"] != 0, "an account without the role holds no space")
    made = ask(claims, "POST", "/instance/create", {"templateName": template_name})
    check(made["code"] == 0, "an account with the role makes its space")
    service_id = made["data"]["instance"]["serviceId"]
    check(ask(claims, "POST", "/instance/create", {"templateName": template_name})["code"] != 0, "and no second one")

    step("a call as a page, and another account")
    answer = ask(claims, "POST", "/api/call", {"target": {"templateName": template_name}, "api": "spaceGet", "params": {}})
    check(answer["code"] == 0 and answer["data"]["driveList"] == [], "the account asks its space by the name of the template")
    agent_id = ask(claims, "POST", "/api/call", {"target": {"serviceId": service_id}, "api": "agentCreate", "params": {"name": "raspi"}})["data"]["agent"]["agentId"]
    check(ask(claims_other, "POST", "/api/call", {"target": {"serviceId": service_id}, "api": "spaceGet", "params": {}})["code"] != 0, "another account reaches nothing of it")
    other_id = ask(claims_other, "POST", "/instance/create", {"templateName": template_name})["data"]["instance"]["serviceId"]
    check(ask(claims_other, "POST", "/api/call", {"target": {"serviceId": other_id}, "api": "agentSet", "params": {"agentId": agent_id, "name": "x"}})["code"] == -3, "nor an agent of it through a space of its own")

    step("a call as anybody: a link, an agent")
    import file_protocol as protocol

    row = agent_row_get(resource, service_id, agent_id)
    answer = ask(None, "POST", "/public/api/call", {"serviceId": service_id, "api": "agentConnect", "params": protocol.connect_build(row["secret"], agent_id, int(time.time() * 1000))})
    check(answer["code"] == 0 and answer["data"]["agentId"] == agent_id, "an agent connects at the public door")
    check(ask(None, "POST", "/public/api/call", {"serviceId": service_id, "api": "spaceGet", "params": {}})["code"] != 0, "an api of a page is not answered to anybody")
    answer = ask(None, "POST", "/public/api/call", {"serviceId": service_id, "api": "linkCall", "params": {"token": "x" * 24, "api": "dirList"}})
    check(refused(answer, -8, "linkUnknown"), "a link that is none is refused at the public door")

    step("the space removed with its instance")
    check(ask(claims, "POST", "/instance/delete", {"serviceId": service_id})["code"] == 0, "the instance is deleted")
    check(resource["table"].query_all(protocol.pk_space(service_id)) == [] and resource["platform"].queue_by_url == {}, "nothing of the space is left: no row, no queue")


ITEM_DICT = {"script": test_script, "migrate": test_migrate, "policy": test_policy, "subsystem": test_subsystem}


def main():
    parser = argparse.ArgumentParser(description="test the provider of file-remote and its agent on this machine")
    parser.add_argument("item", nargs="?", choices=sorted(ITEM_DICT), help="one item; absent: every item")
    parser.add_argument("--clean", action="store_true", help="nothing to clean: no item makes anything on aws")
    args = parser.parse_args()
    if args.clean:
        print("nothing to clean: the test makes nothing on aws")
        return 0
    # the modules of the provider and of the protocol, by their top level names
    path_local_add(config_load())
    try:
        for name in ([args.item] if args.item else ["script", "migrate", "policy", "subsystem"]):
            ITEM_DICT[name]()
    except TestFail as error:
        print(f"\nFAILED: {error}")
        return 1
    print(f"\nall {check_count()} checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
