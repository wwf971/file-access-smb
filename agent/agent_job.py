# the jobs of the agent: what takes longer than a call waits. a page is answered the id of
# a job at once, and reads how far it is in the row the agent writes (a#{agentId} / job#{jobId}).
# design: ../doc/file-remote-data.md#a-job, ../doc/file-remote-agent.md#jobs
#
#   JobManager(agent)
#     start(kind, job_id, drive_id, run, more)   a job begun in a thread of its own. run(job) does the work and
#                                                returns its result; what it raises fails the job
#     cancel(job_id)                             heard between two files, and between two parts of a large one
#     copy_run, delete_run, take_run             the work of copy / move, delete, take (bring: agent_file.py)
#
#   Job   what run is handed: byte_add(n), item_add(n), current_set(path), is_cancelled(), fail_add(path, error)
#         the row is written when its state changes, and at most once a second in between.

import threading
import time

from agent_access import os_error_raise, rel_join, rel_name
from agent_error import CODE_NOT_FOUND, CODE_REFUSED, AgentError
from file_protocol import (
    JOB_CANCELLED,
    JOB_DONE,
    JOB_FAILED,
    JOB_FAIL_LIST_MAX,
    JOB_PATH_LIST_MAX,
    JOB_RUNNING,
    JOB_STATE_END_LIST,
    ON_EXIST_RENAME,
    ON_EXIST_REPLACE,
    REASON_ENTRY_MISSING,
    REASON_TARGET_EXISTS,
    REASON_UPLOAD_GONE,
    entry_build,
    job_row_build,
    name_numbered,
)

ROW_WRITE_SEC = 1.0
# how many jobs that change a disk run at once; the rest wait their turn
CHANGE_JOB_MAX = 3
NUMBER_MAX = 1000
ENDED_KEEP = 200


def time_ms():
    return int(time.time() * 1000)


class Cancelled(Exception):
    pass


class Job:
    def __init__(self, manager, row):
        self.manager = manager
        self.row = row
        self.lock = threading.Lock()
        self.cancel_event = threading.Event()
        self.time_written = 0.0
        self.fail_count = 0

    @property
    def job_id(self):
        return self.row["jobId"]

    def is_cancelled(self):
        return self.cancel_event.is_set() or self.manager.agent.stop_event.is_set()

    def cancel_check(self):
        if self.is_cancelled():
            raise Cancelled()

    def write(self, is_forced=False):
        now = time.monotonic()
        with self.lock:
            if not is_forced and now - self.time_written < ROW_WRITE_SEC:
                return
            self.time_written = now
            row = dict(self.row)
        try:
            self.manager.agent.cloud.table.put(row)
        except Exception as error:  # noqa: BLE001  said again at the next step
            self.manager.agent.log(f"the row of the job {self.job_id} was not written: {type(error).__name__}: {error}")

    def set(self, **patch):
        with self.lock:
            self.row.update(patch)

    def byte_add(self, count):
        with self.lock:
            self.row["byteDone"] += int(count)
        self.write()

    def item_add(self, count=1):
        with self.lock:
            self.row["itemDone"] += int(count)
        self.write()

    def current_set(self, path):
        self.set(current=path)
        self.write()

    def fail_add(self, path, error):
        """a thing that could not be done, said in the result: its path, why, and the reason where the
        agent names one (targetExists: a page may ask again with another onExist)."""
        if isinstance(error, AgentError):
            message, reason = error.message, (error.data or {}).get("reason") or ""
        else:
            message, reason = (str(error) if isinstance(error, str) else f"{type(error).__name__}: {error}"), ""
        with self.lock:
            self.fail_count += 1
            result = self.row.get("result") or {}
            fail_list = result.setdefault("failList", [])
            if len(fail_list) < JOB_FAIL_LIST_MAX:
                fail_list.append({"path": path, "message": message, "reason": reason})
            self.row["result"] = result


class JobManager:
    def __init__(self, agent):
        self.agent = agent
        self.lock = threading.Lock()
        self.job_by_id = {}
        self.change_gate = threading.Semaphore(CHANGE_JOB_MAX)

    def is_running(self, job_id):
        with self.lock:
            job = self.job_by_id.get(job_id)
        return job is not None and job.row["state"] not in JOB_STATE_END_LIST

    def count(self):
        with self.lock:
            state_list = [job.row["state"] for job in self.job_by_id.values()]
        return {"running": state_list.count(JOB_RUNNING), "waiting": state_list.count("waiting")}

    def start(self, kind, job_id, drive_id, run, more=None, is_change=False):
        """a job begun: its row written (waiting), its thread started -> the job."""
        row = job_row_build(self.agent.config.agent_id, job_id, kind, drive_id, time_ms(), {key: value for key, value in (more or {}).items() if value is not None})
        job = Job(self, row)
        with self.lock:
            self.job_by_id[job_id] = job
            ended_list = [one for one in self.job_by_id.values() if one.row["state"] in JOB_STATE_END_LIST]
            for old in sorted(ended_list, key=lambda one: one.row["timeEndMs"])[:-ENDED_KEEP]:
                self.job_by_id.pop(old.job_id, None)
        job.write(is_forced=True)
        threading.Thread(target=self.run, args=(job, run, is_change), name=f"job-{kind}", daemon=True).start()
        return job

    def run(self, job, run, is_change):
        gate = self.change_gate if is_change else None
        if gate is not None:
            gate.acquire()
        try:
            job.cancel_check()
            job.set(state=JOB_RUNNING)
            job.write(is_forced=True)
            result = run(job)
            with job.lock:
                kept = job.row.get("result") or {}
                job.row["result"] = dict(kept, **(result or {}))
                job.row["state"] = JOB_DONE
        except Cancelled:
            job.set(state=JOB_CANCELLED, message="cancelled")
        except AgentError as error:
            if (error.data or {}).get("reason") == "cancelled":
                job.set(state=JOB_CANCELLED, message="cancelled")
            else:
                job.set(state=JOB_FAILED, message=error.message)
        except OSError as error:
            try:
                os_error_raise(error, job.row.get("current") or "the file")
            except AgentError as said:
                job.set(state=JOB_FAILED, message=said.message)
        except Exception as error:  # noqa: BLE001
            job.set(state=JOB_FAILED, message=f"{type(error).__name__}: {error}")
        finally:
            if gate is not None:
                gate.release()
        if job.row["state"] == JOB_DONE and job.fail_count:
            job.set(message=f"{job.fail_count} thing(s) could not be done")
        job.set(timeEndMs=time_ms(), current="")
        job.write(is_forced=True)
        self.agent.state_changed()

    def cancel(self, job_id):
        with self.lock:
            job = self.job_by_id.get(job_id)
        if job is None:
            raise AgentError(CODE_NOT_FOUND, "the agent has no such job (it ended, or the agent was started again since)", {"reason": "jobMissing"})
        job.cancel_event.set()
        return {}

    def stop(self):
        with self.lock:
            for job in self.job_by_id.values():
                job.cancel_event.set()

    # ------------------------------------------------------------ copy and move

    def name_free(self, access, folder, name, on_exist, is_dir):
        """the name a thing takes in a folder -> (name, is_there): its own while it is free; where
        it is taken: a numbered one (rename), its own (replace: a file over a file, a folder into a
        folder), or a refusal (-8 targetExists)."""
        found = access.stat(rel_join(folder, name))
        if found is None:
            return name, False
        if on_exist == ON_EXIST_REPLACE and found["isDir"] == is_dir:
            return name, True
        if on_exist == ON_EXIST_RENAME:
            for number in range(2, NUMBER_MAX):
                numbered = name_numbered(name, number)
                if access.stat(rel_join(folder, numbered)) is None:
                    return numbered, False
        raise AgentError(CODE_REFUSED, f"something is at {rel_join(folder, name)} already", {"reason": REASON_TARGET_EXISTS, "path": rel_join(folder, name)})

    def tree_measure(self, job, access, path, found):
        """how many things and bytes a thing is, with everything below it."""
        if not found["isDir"]:
            return 1, found["size"]
        item_count, byte_count = 1, 0
        folder_list = [path]
        while folder_list:
            job.cancel_check()
            folder = folder_list.pop()
            for entry in access.list(folder):
                item_count += 1
                if entry["isDir"]:
                    folder_list.append(rel_join(folder, entry["name"]))
                else:
                    byte_count += entry["size"]
        return item_count, byte_count

    def tree_copy(self, job, access_src, path_src, found, access_dst, path_dst):
        """a file, or a folder with everything below it, copied. a thing that cannot be copied is
        said (failList) and the rest goes on."""
        job.cancel_check()
        job.current_set(path_src)
        if not found["isDir"]:
            byte_before = job.row["byteDone"]
            access_src.copy_file(path_src, access_dst, path_dst, progress=job.byte_add, is_cancelled=job.is_cancelled)
            # a copy the server did itself says nothing while it goes: counted when it is done
            if job.row["byteDone"] == byte_before:
                job.byte_add(found["size"])
            job.item_add()
            return
        access_dst.mkdir(path_dst)
        job.item_add()
        for entry in access_src.list(path_src):
            child_src, child_dst = rel_join(path_src, entry["name"]), rel_join(path_dst, entry["name"])
            try:
                self.tree_copy(job, access_src, child_src, entry, access_dst, child_dst)
            except Cancelled:
                raise
            except AgentError as error:
                if (error.data or {}).get("reason") == "cancelled":
                    raise Cancelled() from None
                job.fail_add(child_src, error)
            except Exception as error:  # noqa: BLE001
                job.fail_add(child_src, error)

    def tree_remove(self, job, access, path, found, is_counted=True):
        """a file, or a folder with everything below it, removed -> whether all of it went."""
        job.cancel_check()
        if not found["isDir"]:
            access.remove(path)
            if is_counted:
                job.item_add()
            return True
        is_all = True
        for entry in access.list(path):
            child = rel_join(path, entry["name"])
            try:
                is_all = self.tree_remove(job, access, child, entry, is_counted) and is_all
            except Cancelled:
                raise
            except Exception as error:  # noqa: BLE001
                is_all = False
                job.fail_add(child, error)
        if is_all:
            access.rmdir(path)
            if is_counted:
                job.item_add()
        return is_all

    def copy_run(self, job, item_list, access_dst, folder_dst, is_move, on_exist):
        """things copied or moved into a folder. item_list: [(access, path)]. a move on one disk is
        a rename; any other move is a copy, then the removal of what was copied whole."""
        path_new_list = []
        plan_list = []
        for access_src, path_src in item_list:
            job.cancel_check()
            found = access_src.stat(path_src)
            if found is None:
                job.fail_add(path_src, "it is not there")
                continue
            is_rename = is_move and access_src.is_same_volume(access_dst)
            item_count, byte_count = (1, 0) if is_rename else self.tree_measure(job, access_src, path_src, found)
            plan_list.append((access_src, path_src, found, is_rename, item_count))
            job.set(itemTotal=job.row["itemTotal"] + item_count, byteTotal=job.row["byteTotal"] + byte_count)
        job.write(is_forced=True)
        for access_src, path_src, found, is_rename, item_count in plan_list:
            job.cancel_check()
            job.current_set(path_src)
            try:
                name, is_there = self.name_free(access_dst, folder_dst, rel_name(path_src), on_exist, found["isDir"])
                path_dst = rel_join(folder_dst, name)
                if is_rename:
                    if is_there:
                        # replaced: what lies there goes first (a file), or the things are moved into it (a folder)
                        if found["isDir"]:
                            raise AgentError(CODE_REFUSED, f"a folder lies at {path_dst} already: moved into another name, or copied", {"reason": REASON_TARGET_EXISTS, "path": path_dst})
                        access_dst.remove(path_dst)
                    access_src.rename_to(path_src, access_dst, path_dst)
                    job.item_add()
                else:
                    fail_before = job.fail_count
                    self.tree_copy(job, access_src, path_src, found, access_dst, path_dst)
                    if is_move:
                        if job.fail_count == fail_before:
                            self.tree_remove(job, access_src, path_src, found, is_counted=False)
                        else:
                            job.fail_add(path_src, "not everything of it was copied: it stays where it was")
                if len(path_new_list) < JOB_PATH_LIST_MAX:
                    path_new_list.append(path_dst)
            except Cancelled:
                raise
            except AgentError as error:
                if (error.data or {}).get("reason") == "cancelled":
                    raise Cancelled() from None
                job.fail_add(path_src, error)
            except OSError as error:
                try:
                    os_error_raise(error, path_src)
                except AgentError as said:
                    job.fail_add(path_src, said)
            except Exception as error:  # noqa: BLE001
                job.fail_add(path_src, error)
        if plan_list and not path_new_list:
            raise AgentError(CODE_REFUSED, (job.row.get("result") or {}).get("failList", [{}])[0].get("message") or "nothing was done")
        return {"pathList": path_new_list}

    # ------------------------------------------------------------------ delete

    def delete_run(self, job, access, path_list):
        job.set(itemTotal=len(path_list))
        done_count = 0
        for path in path_list:
            job.cancel_check()
            job.current_set(path)
            try:
                found = access.stat(path)
                if found is None:
                    raise AgentError(CODE_NOT_FOUND, "it is not there", {"reason": REASON_ENTRY_MISSING})
                if self.tree_remove(job, access, path, found, is_counted=False):
                    done_count += 1
                job.item_add()
            except Cancelled:
                raise
            except AgentError as error:
                job.fail_add(path, error)
            except OSError as error:
                try:
                    os_error_raise(error, path)
                except AgentError as said:
                    job.fail_add(path, said)
            except Exception as error:  # noqa: BLE001
                job.fail_add(path, error)
        if path_list and not done_count:
            raise AgentError(CODE_REFUSED, (job.row.get("result") or {}).get("failList", [{}])[0].get("message") or "nothing was deleted")
        return {}

    # -------------------------------------------------------------------- take

    def take_run(self, job, access, folder, name, upload_key_text, size, on_exist):
        """a file a page uploaded taken from the bucket to the drive, then removed from the bucket."""
        bucket = self.agent.cloud.bucket
        job.set(itemTotal=1, byteTotal=int(size), current=rel_join(folder, name))
        name_final, is_there = self.name_free(access, folder, name, on_exist, False)
        path = rel_join(folder, name_final)
        part_iter = bucket.stream_get(upload_key_text)
        if part_iter is None:
            raise AgentError(CODE_REFUSED, "the bytes of the upload are not in the bucket", {"reason": REASON_UPLOAD_GONE})

        def parts():
            for part in part_iter:
                job.cancel_check()
                yield part

        if folder:
            access.mkdir(folder)
        access.write_stream(path, parts(), progress=job.byte_add, size=int(size))
        job.item_add()
        try:
            bucket.delete(upload_key_text)
        except Exception:  # noqa: BLE001  the bucket removes it after a day
            pass
        found = access.stat(path) or {"size": size, "mtimeMs": time_ms(), "isDir": False}
        return {"entry": entry_build(name_final, False, found["size"], found["mtimeMs"]), "path": path}
