# file-remote on this machine, without aws: the backend service subsystem of
# @aws_oa/_doc_page_service in memory with the template "file-remote" registered, the
# provider behind it on a table, a bucket and queues in memory, and agents of this
# process. for a look at the portals (../package, served as a doc page: launch-dev
# file-remote) and for developing against the real answers.
#
#   python3 local_serve.py [--port 45281] [--seed]
#
#   --seed   the local account holds a space with one agent ("this-machine"), two drives of a
#            sample folder written into a temporary place (sample_drive.py): "Sample drive" (the
#            whole folder, editable) and "Pictures (read only)" (its folder pictures), two bookmarks,
#            and a public link of the folder pictures (its key is printed)
#
# THE AGENT IS REAL: ../agent (agent_loop.agent_memory_start), in this process, handed the
# table, its queue and the bucket themselves. an agent made in the portal Manage is started
# here too, as if somebody had installed it with its join token. it reaches folders of this
# machine, and connections made in the page: smb (when this python has smbprotocol), ftp, webdav,
# nfs (when this machine has the library libnfs).
#
# everything is in memory (the sample folder: in a temporary place) and gone when this stops.
# nobody signs in: every request is the local account (the status of the subsystem says
# auth.kind "none", so a page asks for no session).
#
#   GET, PUT /__object/content/{key}     an object of the bucket: what a signed address of s3 answers and takes

import argparse
import shutil
import signal
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import quote

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

from config_gen import config_load  # noqa: E402
from file_store_local import agent_real_start, path_local_add, provider_local_make, template_local_build  # noqa: E402
from sample_drive import drive_write  # noqa: E402

PORT_DEFAULT = 45281
BUCKET_NAME = "content"
AGENT_NAME = "this-machine"
WATCH_INTERVAL_SEC = 0.5


def bucket_local_make(url_base):
    """the bucket in memory, answered and taken by the http server of this machine as a bucket of
    aws_utils.remote_local_util is (its name in the address, put_signed for a PUT)."""
    from aws_utils.remote_local_util import OBJECT_ROUTE
    from file_cloud import BucketMemory

    class BucketLocal(BucketMemory):
        name = BUCKET_NAME

        def url_get(self, key, expire_sec=3600, file_name=None, content_type=None, is_attachment=False):
            self.url_seq = getattr(self, "url_seq", 0) + 1
            return f"{self.url_base}/{quote(key)}?v={self.url_seq}" + (f"&name={quote(file_name or 'file')}" if is_attachment else "")

        def put_url_get(self, key, expire_sec=3600, content_type="application/octet-stream"):
            return {"url": f"{self.url_base}/{quote(key)}", "method": "PUT", "headerByName": {"Content-Type": content_type}}

        def put_signed(self, key, data, content_type):
            self.put(key, data, content_type or "application/octet-stream")
            return 200

    return BucketLocal(f"{url_base}{OBJECT_ROUTE}{BUCKET_NAME}")


class AgentHost:
    """the agents of this process: one per agent row of the table, started when the row
    appears (the seed, or the portal Manage) and stopped when it is gone."""

    def __init__(self, resource, dir_home):
        self.resource = resource
        self.dir_home = Path(dir_home)
        self.agent_by_id = {}
        self.lock = threading.Lock()
        # set when this process stops: no agent is started again after that
        self.is_stopped = threading.Event()

    def agent_row_list(self):
        table = self.resource["table"]
        with table.lock:
            return [dict(row) for (_pk, sk), row in table.row_by_key.items() if sk.startswith("agent#") and row.get("secret")]

    def ensure(self, row):
        """the agent of a row, started when it is not."""
        with self.lock:
            if self.is_stopped.is_set():
                return None
            if row["agentId"] in self.agent_by_id:
                return self.agent_by_id[row["agentId"]]
            agent = agent_real_start(self.resource, row, self.dir_home / f"agent-{row['agentId']}", label=f"{row.get('name') or 'an agent'} (in the process of local_serve.py)")
            print(f"the agent {row.get('name')} ({row['agentId']}) is a real agent of this process")
            self.agent_by_id[row["agentId"]] = agent
            return agent

    def watch(self):
        while not self.is_stopped.is_set():
            row_list = self.agent_row_list()
            for row in row_list:
                try:
                    self.ensure(row)
                except Exception as error:  # noqa: BLE001
                    print(f"the agent {row.get('agentId')} was not started: {type(error).__name__}: {error}")
            with self.lock:
                gone_list = [agent_id for agent_id in self.agent_by_id if agent_id not in {row["agentId"] for row in row_list}]
                for agent_id in gone_list:
                    self.agent_stop(self.agent_by_id.pop(agent_id))
            time.sleep(WATCH_INTERVAL_SEC)

    def agent_stop(self, agent):
        try:
            agent.stop()
        except Exception as error:  # noqa: BLE001
            print(f"an agent did not stop cleanly: {type(error).__name__}: {error}")

    def stop(self):
        self.is_stopped.set()
        with self.lock:
            for agent in self.agent_by_id.values():
                self.agent_stop(agent)
            self.agent_by_id.clear()


def seed(subsystem, claims, template_name, host, dir_drive):
    """the space of the local account: an agent, two drives of the sample folder, bookmarks, a link."""

    def ask(method, path, args):
        _status, answer = subsystem.request(method, path, args if method == "GET" else {}, args if method == "POST" else {}, claims, {})
        if answer["code"] != 0:
            raise SystemExit(f"{method} {path} {args.get('api') or ''} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]

    service_id = ask("POST", "/instance/create", {"templateName": template_name})["instance"]["serviceId"]

    def api(api_name, **params):
        return ask("POST", "/api/call", {"target": {"serviceId": service_id}, "api": api_name, "params": params})

    agent_id = api("agentCreate", name=AGENT_NAME)["agent"]["agentId"]
    host.ensure(next(row for row in host.agent_row_list() if row["agentId"] == agent_id))
    # the agent says how it is before it is asked anything
    time_end = time.time() + 15
    while not next(one for one in api("spaceGet")["agentList"] if one["agentId"] == agent_id)["isOnline"]:
        if time.time() > time_end:
            raise SystemExit("the agent did not say how it is within 15 s")
        time.sleep(0.1)
    made = api("driveCreate", name="Sample drive", agentId=agent_id, access={"kind": "local", "path": str(dir_drive)}, setting={"isEditable": True})
    if not made["isAgentTold"]:
        raise SystemExit(f"the agent was not told of the drive: {made.get('agentMessage')}")
    drive_id = made["drive"]["driveId"]
    picture_id = api("driveCreate", name="Pictures (read only)", agentId=agent_id, access={"kind": "local", "path": str(dir_drive / "pictures")})["drive"]["driveId"]
    api("bookmarkSet", versionBase=0, itemList=[
        {"id": "b1", "kind": "folder", "name": "Work", "parentId": ""},
        {"id": "b2", "kind": "place", "name": "documents", "parentId": "b1", "driveId": drive_id, "path": "documents"},
        {"id": "b3", "kind": "place", "name": "trip", "parentId": "", "driveId": picture_id, "path": "trip"},
    ])
    link = api("linkCreate", driveId=drive_id, path="pictures", permissionList=["read", "deep"], expire="none", note="seeded: the pictures, with their folders")["link"]
    link_flat = api("linkCreate", driveId=drive_id, path="documents", permissionList=["read"], expire={"durationSec": 86400}, note="seeded: the documents alone, for a day")["link"]
    count = api("dirList", driveId=drive_id)["total"]
    print(f"seeded the space {service_id}: the agent {AGENT_NAME} ({agent_id}), the drives Sample drive ({drive_id}, editable, {count} things at its root, at {dir_drive}) and Pictures ({picture_id}, read only)")
    print(f"  public links: ?link={link['key']} (pictures, its folders too)   ?link={link_flat['key']} (documents alone)")


def main():
    parser = argparse.ArgumentParser(description="file-remote on this machine, in memory, with agents of this process")
    parser.add_argument("--port", type=int, default=PORT_DEFAULT)
    parser.add_argument("--seed", action="store_true", help="the local account holds a space with an agent and drives of a sample folder")
    args = parser.parse_args()

    config = config_load()
    path_local_add(config)
    from aws_utils.remote_local_util import USER_ID_LOCAL, ThreadRunner, claims_local_build, local_serve, sub_module_load

    url_base = f"http://127.0.0.1:{args.port}"
    provider, resource = provider_local_make(config, api_url=url_base)
    resource["bucket"] = bucket_local_make(url_base)
    subsystem_local = sub_module_load(DIR_AWS_OA / "_doc_page_service", "service_store_local")
    runner = ThreadRunner()
    subsystem, _db = subsystem_local.subsystem_local_make(runner=runner)
    runner.service = subsystem
    template_name, template, use = template_local_build(config)
    subsystem_local.template_register_local(subsystem, template_name, provider.handle, template, use)
    claims = claims_local_build(USER_ID_LOCAL, [])

    dir_home = Path(tempfile.mkdtemp(prefix="file-remote-local-"))
    # stopped by a signal (launch-dev, kill), it still stops its agents and removes its temporary folder
    signal.signal(signal.SIGTERM, lambda _signum, _frame: sys.exit(0))
    host = AgentHost(resource, dir_home)
    try:
        if args.seed:
            seed(subsystem, claims, template_name, host, drive_write(dir_home / "drive"))
        else:
            print("no space yet: the page makes one (or run with --seed)")
        threading.Thread(target=host.watch, daemon=True).start()
        print(f"a doc page names this backend by {url_base} (the backend type remote-service.subsystem) and relies on the template {template_name}")
        local_serve(subsystem, claims, args.port, [resource["bucket"]], "file-remote on this machine (the backend service subsystem, the template file-remote, agents of this process)")
    finally:
        host.stop()
        shutil.rmtree(dir_home, ignore_errors=True)


if __name__ == "__main__":
    main()
