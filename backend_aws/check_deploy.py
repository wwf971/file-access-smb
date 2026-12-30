# the deployed backend of file-remote checked from this machine, as ONE account (the maintenance
# door of the backend service subsystem, as space_manage.py asks it): the provider answers, each
# agent of the space says how it is, each connection is listed with what its agent says of it (and
# asked now where its agent keeps connections), each drive is reached and listed through its agent,
# the bytes of a file come through the bucket; and, where asked, a change is made and undone on one drive.
#
#   python3 check_deploy.py [--user-id U]                  reading alone: nothing of a disk is changed
#   python3 check_deploy.py [--user-id U] --write DRIVE    also, in the root of that drive (it must be editable):
#                                                          a folder made, a text written, read, renamed, copied,
#                                                          uploaded beside it, all of it deleted again
#
# --user-id: the account; absent: space.userId of product.0.yaml of this folder, else its operator.userId.
# exit code 1 when a check fails. run ensure_architect.py and service_register.py first.

import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from aws_utils import TestFail, check, check_count, step  # noqa: E402
from config_gen import config_load, space_user_id_get  # noqa: E402
from space_manage import Door, name_resolve  # noqa: E402

JOB_WAIT_SEC = 120
CHECK_FOLDER = "file-remote-check"


def job_wait(door, job_id):
    time_end = time.time() + JOB_WAIT_SEC
    while True:
        found = door.api("jobGet", {"jobIdList": [job_id]})["jobList"]
        if found and found[0]["state"] in ("done", "failed", "cancelled"):
            return found[0]
        if time.time() > time_end:
            raise TestFail(f"the job {job_id} did not end within {JOB_WAIT_SEC} s")
        time.sleep(1)


def read_check(door, space):
    step("the agents of the space")
    for agent in space["agentList"]:
        state = agent.get("state") or {}
        check(agent["isOnline"], f"the agent {agent['name']} is online (version {state.get('version')}, on {(state.get('host') or {}).get('name')}, sees its machine {state.get('hostMode')})")
    step("the connections of the space")
    agent_by_id = {agent["agentId"]: agent for agent in space["agentList"]}
    connection_list = space.get("connectionList")
    check(isinstance(connection_list, list) and isinstance(space.get("connectionFolderList"), list), f"the space lists its connections ({len(connection_list or [])}) and the folders made by hand ({len(space.get('connectionFolderList') or [])})")
    for connection in connection_list or []:
        state = connection.get("state") or {}
        where = connection.get("url") or f"{connection.get('host')}{connection.get('export') or ''}"
        check(all(key in connection for key in ("connectionId", "agentId", "name", "folder", "kind", "isDirectOffered", "state", "hasSecret")) and "secret" not in connection and "password" not in connection,
              f"the connection {connection['name']} ({connection['kind']} {where}, of the agent {(agent_by_id.get(connection['agentId']) or {}).get('name')}): its agent says {state.get('state')}{' ' + state.get('message') if state.get('message') else ''}; a password is {'kept' if connection.get('hasSecret') else 'not kept'}")
        if (agent_by_id.get(connection["agentId"]) or {}).get("isOnline"):
            found = door.api("connectionCheck", {"connectionId": connection["connectionId"]})
            share_text = f"; it sees the shares {', '.join(one['name'] for one in found['shareList'])}" if found.get("shareList") else ""
            check(found["isReached"], f"  it is reached by its agent now{share_text}{'' if found['isReached'] else ': ' + str(found.get('detail')) + ' ' + str(found.get('message'))}")
    place_list = [drive for drive in space["driveList"] if (drive.get("access") or {}).get("location") and not (drive.get("access") or {}).get("connectionId")]
    for drive in place_list:
        check(True, f"the drive {drive['name']} still names the place {drive['access']['location']} of the version before: taken up once its agent is updated (space_manage.py connection-migrate)")
    for agent in space["agentList"]:
        capability = (agent.get("state") or {}).get("capability") or {}
        if "ftp" in capability:
            check(True, f"the agent {agent['name']} takes connections of kind: {', '.join(kind + ('' if capability[kind].get('isSupported') else ' (no: ' + str(capability[kind].get('why')) + ')') for kind in ('smb', 'ftp', 'webdav', 'nfs') if kind in capability)}")
        elif agent.get("state"):
            check(True, f"the agent {agent['name']} is of a version that keeps no connection ({(agent.get('state') or {}).get('version')}): its drives name places by their names")
    step("the drives of the space")
    for drive in space["driveList"]:
        # a drive turned off is asked nothing: it is said, and left alone
        if (drive.get("setting") or {}).get("isDisabled"):
            check(True, f"the drive {drive['name']} is turned off: not looked at")
            continue
        found = door.api("driveCheck", {"driveId": drive["driveId"]})
        check(found["isReached"], f"the drive {drive['name']} is reached by its agent{'' if found['isReached'] else ': ' + found['message']}")
        time_start = time.time()
        listed = door.api("dirList", {"driveId": drive["driveId"], "limit": 200})
        check(True, f"  its root is listed: {listed['total']} thing(s), in {time.time() - time_start:.1f} s; {'editable' if drive['isEditable'] else 'read only'}; direct mode {'offered' if (drive.get('direct') or {}).get('isOffered') else 'not offered'}")
        file_list = [entry for entry in listed["entryList"] if not entry["isDir"] and 0 < entry["size"] < 4 * 1024 * 1024]
        if file_list:
            entry = min(file_list, key=lambda one: one["size"])
            found = door.api("fileUrlGet", {"driveId": drive["driveId"], "pathList": [entry["name"]]})["byPath"][entry["name"]]
            with urllib.request.urlopen(found["url"], timeout=60) as answer:
                size = len(answer.read())
            check(size == entry["size"], f"  the bytes of {entry['name']} come through the bucket ({size} bytes)")


def write_check(door, drive):
    drive_id = drive["driveId"]
    step(f"a change made and undone in the drive {drive['name']}")
    check(drive["isEditable"], "the drive is editable")
    tag = f"{CHECK_FOLDER}-{int(time.time())}"
    try:
        check(door.api("folderCreate", {"driveId": drive_id, "path": f"{tag}/sub"})["entry"]["isDir"], "a folder is made")
        written = door.api("textWrite", {"driveId": drive_id, "path": f"{tag}/note.txt", "text": "written by check_deploy.py\n第二行\n", "isNew": True})
        read = door.api("textGet", {"driveId": drive_id, "path": f"{tag}/note.txt"})
        check(read["text"] == "written by check_deploy.py\n第二行\n" and read["entry"]["size"] == written["entry"]["size"], "a text is written and read back")
        check(door.api("entryRename", {"driveId": drive_id, "path": f"{tag}/note.txt", "nameNew": "renamed.txt"})["path"] == f"{tag}/renamed.txt", "it is renamed")
        job = job_wait(door, door.api("entryCopy", {"itemList": [{"driveId": drive_id, "path": f"{tag}/renamed.txt"}], "to": {"driveId": drive_id, "path": f"{tag}/sub"}})["jobId"])
        check(job["state"] == "done", f"it is copied into a folder (a job: {job['state']} {job['message']})")
        begun = door.api("uploadBegin", {"driveId": drive_id, "path": tag, "name": "upload.bin", "size": 4096})
        request = urllib.request.Request(begun["url"], method=begun["method"], data=b"\x07" * 4096, headers=begun["headerByName"])
        with urllib.request.urlopen(request, timeout=60) as answer:
            check(answer.status == 200, "the bytes of an upload are put at the signed address")
        job = job_wait(door, door.api("uploadEnd", {"driveId": drive_id, "uploadId": begun["uploadId"]})["jobId"])
        check(job["state"] == "done" and job["result"]["entry"]["size"] == 4096, f"the agent takes them to the drive (a job: {job['state']} {job['message']})")
        check(sorted(entry["name"] for entry in door.api("dirList", {"driveId": drive_id, "path": tag})["entryList"]) == ["renamed.txt", "sub", "upload.bin"], "the folder holds what was made")
    finally:
        job = job_wait(door, door.api("entryDelete", {"driveId": drive_id, "pathList": [tag]})["jobId"])
        check(job["state"] == "done" and not (job.get("result") or {}).get("failList"), f"all of it is deleted again (a job: {job['state']} {job['message']})")
    check(tag not in [entry["name"] for entry in door.api("dirList", {"driveId": drive_id, "limit": 5000})["entryList"]], "the root of the drive is as it was")


def main():
    parser = argparse.ArgumentParser(description="check the deployed backend of file-remote as one account")
    parser.add_argument("--user-id", default="", help="the account; absent: space.userId of product.0.yaml of this folder, else its operator.userId")
    parser.add_argument("--write", default="", metavar="DRIVE", help="also make and undo a change in the root of this drive (an id or a name)")
    args = parser.parse_args()
    user_id = args.user_id or space_user_id_get()
    if not user_id:
        raise SystemExit("which account: --user-id, or space.userId / operator.userId of product.0.yaml of this folder")
    door = Door(config_load(), user_id)
    try:
        step("the provider answers")
        if door.space_find() is None:
            raise TestFail(f"the account {user_id} has no space (space_manage.py space makes one)")
        space = door.api("spaceGet")
        check(isinstance(space["agentList"], list), f"the space of the account {user_id}: {len(space['agentList'])} agent(s), {len(space.get('connectionList') or [])} connection(s), {len(space['driveList'])} drive(s)")
        read_check(door, space)
        if args.write:
            drive_id = name_resolve(space["driveList"], "driveId", args.write, "drive")
            write_check(door, next(drive for drive in space["driveList"] if drive["driveId"] == drive_id))
    except TestFail as error:
        print(f"\nFAILED: {error}")
        return 1
    except SystemExit as error:
        print(f"\nFAILED: {error}")
        return 1
    print(f"\nall {check_count()} checks passed")
    print(json.dumps({"userId": user_id}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
