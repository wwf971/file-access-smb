# what a page reads and changes of a drive through the agent, each thing answered within a
# call (what takes longer is a job: agent_job.py). design: ../doc/file-remote-agent.md
#
#   FileDesk(agent)
#     dir_list, entry_get, dir_count, search         a folder, a thing, counts, names found below a folder
#     text_get, text_write                           a file as text: its encoding, mark and line endings kept
#     folder_create, entry_rename
#     stage                                          the bytes of files brought to the bucket (a large one: a job)
#     thumb_stage                                    small pictures of pictures
#     drive_check
#
# every method takes (access, driveId, …): the access a task carries (agent_access.access_make).

import gzip
import io
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, wait

from agent_access import is_temp_name, os_error_raise, rel_join, rel_name, rel_parent, smb_detail_of
from agent_error import CODE_BAD, CODE_NOT_FOUND, CODE_NOT_READY, CODE_REFUSED, AgentError
from file_protocol import (
    CODE_CONFLICT,
    CODE_LIMIT,
    DETAIL_ACCOUNT_REFUSED,
    DETAIL_FAILED,
    JOB_BRING,
    REASON_ACCESS_READ_ONLY,
    REASON_DRIVE_UNREACHED,
    REASON_ENTRY_MISSING,
    REASON_FILE_CHANGED,
    REASON_NOT_DIR,
    REASON_NOT_FILE,
    REASON_NOT_TEXT,
    REASON_TARGET_EXISTS,
    REASON_TEXT_GONE,
    SORT_NAME,
    content_type_of,
    entry_build,
    entry_sort,
    file_key,
    name_ext,
    name_is_hidden,
    text_hash,
    thumb_key,
)

# a list asked a page at a time is kept this long, so its pages are of one reading of the folder
LIST_KEEP_SEC = 30
LIST_KEEP_MAX = 16
DIR_COUNT_WORKER = 8
STAGE_WORKER = 6
# how long the files of one fileStage are waited for: under what the provider waits for the agent
STAGE_WAIT_SEC = 17
SEARCH_BUDGET_SEC = 8
# a picture larger than this is not made small (its bytes are read whole)
THUMB_SOURCE_SIZE_MAX = 60 * 1024 * 1024
THUMB_EXT_LIST = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]
# what the bucket holds is remembered this long (the bucket removes it after a day)
UPLOADED_KEEP_SEC = 20 * 3600
GZIP_MAGIC = b"\x1f\x8b"
BOM_UTF8 = b"\xef\xbb\xbf"
BOM_UTF16_LIST = [(b"\xff\xfe", "utf-16-le"), (b"\xfe\xff", "utf-16-be")]
# what a text without a mark that is no UTF-8 is tried as, in this order
ENCODING_TRY_LIST = ["gb18030", "shift_jis", "big5"]


def detail_of(error):
    """why a drive was not reached, from what a library raised in the middle of a request (data.detail).
    an account is said refused only where the server refused the logon itself."""
    detail = smb_detail_of(error)
    return DETAIL_FAILED if detail == DETAIL_ACCOUNT_REFUSED and type(error).__name__ != "LogonFailure" else detail


def text_decode(data):
    """bytes -> (text, encoding, is_bom_kept), or None for what is no text."""
    if data.startswith(BOM_UTF8):
        try:
            return data[3:].decode("utf-8"), "utf-8", True
        except UnicodeDecodeError:
            return None
    for mark, encoding in BOM_UTF16_LIST:
        if data.startswith(mark):
            try:
                return data[2:].decode(encoding), encoding, True
            except UnicodeDecodeError:
                return None
    if b"\x00" in data[:65536]:
        return None
    try:
        return data.decode("utf-8"), "utf-8", False
    except UnicodeDecodeError:
        pass
    for encoding in ENCODING_TRY_LIST:
        try:
            return data.decode(encoding), encoding, False
        except UnicodeDecodeError:
            continue
    return None


def text_encode(text, encoding, is_bom_kept, line_ending):
    """the text of a page (lines ended by \\n) -> the bytes of the file, as the file was written."""
    text = text.replace("\r\n", "\n")
    if line_ending == "crlf":
        text = text.replace("\n", "\r\n")
    try:
        data = text.encode(encoding)
    except UnicodeEncodeError:
        # what was typed has a character the old encoding has not: the file becomes UTF-8
        return text.encode("utf-8")
    if is_bom_kept:
        data = (BOM_UTF8 if encoding == "utf-8" else next(mark for mark, name in BOM_UTF16_LIST if name == encoding)) + data
    return data


def line_ending_of(text):
    return "crlf" if text.count("\r\n") * 2 > text.count("\n") else "lf"


class FileDesk:
    def __init__(self, agent):
        self.agent = agent
        self.lock = threading.Lock()
        # (driveId, path, isHiddenShown) -> (time, [Entry])
        self.list_by_key = {}
        # key of the bucket -> when it was uploaded
        self.uploaded_by_key = {}
        # key of the bucket -> the id of the job bringing it now
        self.bring_by_key = {}
        self.pool_stage = ThreadPoolExecutor(max_workers=STAGE_WORKER, thread_name_prefix="stage")
        self.pool_count = ThreadPoolExecutor(max_workers=DIR_COUNT_WORKER, thread_name_prefix="count")

    def close(self):
        self.pool_stage.shutdown(wait=False)
        self.pool_count.shutdown(wait=False)

    # ---------------------------------------------------------------- reading

    def listing(self, access, rel):
        """one folder as the disk answers it; what the disk refuses said as the agent says it."""
        try:
            return access.list(rel)
        except AgentError:
            raise
        except OSError as error:
            if getattr(error, "errno", None) is not None and self.stat(access, rel) is not None and not self.stat(access, rel)["isDir"]:
                raise AgentError(CODE_BAD, f"{rel or 'the drive'} is a file, not a folder", {"reason": REASON_NOT_DIR}) from None
            os_error_raise(error, rel or "the folder of the drive")
        except Exception as error:  # noqa: BLE001  what the smb library raises when the share is away
            raise AgentError(CODE_NOT_READY, f"{rel or 'the folder of the drive'} was not listed: {type(error).__name__}: {error}", {"reason": REASON_DRIVE_UNREACHED, "detail": detail_of(error)}) from None

    def stat(self, access, rel):
        try:
            return access.stat(rel)
        except AgentError:
            raise
        except OSError as error:
            os_error_raise(error, rel or "the folder of the drive")
        except Exception as error:  # noqa: BLE001
            raise AgentError(CODE_NOT_READY, f"{rel or 'the folder of the drive'} was not reached: {type(error).__name__}: {error}", {"reason": REASON_DRIVE_UNREACHED, "detail": detail_of(error)}) from None

    def stat_need(self, access, rel):
        found = self.stat(access, rel)
        if found is None:
            raise AgentError(CODE_NOT_FOUND, f"{rel or 'the folder of the drive'} is not there", {"reason": REASON_ENTRY_MISSING})
        return found

    def dir_list(self, access, drive_id, path, offset=0, limit=1000, sort=SORT_NAME, is_reverse=False, is_hidden_shown=False):
        """a folder, a page at a time. its first page reads the disk; the pages after it are of
        that reading, kept a short while."""
        key = (drive_id, path, bool(is_hidden_shown))
        now = time.time()
        with self.lock:
            kept = self.list_by_key.get(key)
        if offset > 0 and kept and now - kept[0] < LIST_KEEP_SEC:
            entry_list = kept[1]
        else:
            entry_list = [entry for entry in self.listing(access, path) if not is_temp_name(entry["name"]) and (is_hidden_shown or not name_is_hidden(entry["name"]))]
            with self.lock:
                self.list_by_key[key] = (now, entry_list)
                for old in sorted(self.list_by_key, key=lambda one: self.list_by_key[one][0])[:-LIST_KEEP_MAX]:
                    del self.list_by_key[old]
        sorted_list = entry_sort(entry_list, sort, is_reverse)
        return {"entryList": sorted_list[offset:offset + limit], "total": len(sorted_list), "path": path}

    def list_forget(self, drive_id):
        with self.lock:
            for key in [key for key in self.list_by_key if key[0] == drive_id]:
                del self.list_by_key[key]

    def list_forget_all(self):
        with self.lock:
            self.list_by_key = {}

    def entry_get(self, access, path):
        found = self.stat_need(access, path)
        return {"entry": entry_build(rel_name(path), found["isDir"], found["size"], found["mtimeMs"])}

    def dir_count(self, access, path, name_list):
        """how many things each folder named holds (what a list leaves out not counted); -1: not read."""
        def count(name):
            try:
                return len([entry for entry in access.list(rel_join(path, name)) if not is_temp_name(entry["name"]) and not name_is_hidden(entry["name"])])
            except Exception:  # noqa: BLE001
                return -1

        future_by_name = {name: self.pool_count.submit(count, name) for name in dict.fromkeys(name_list)}
        wait(list(future_by_name.values()), timeout=STAGE_WAIT_SEC)
        return {"countByName": {name: (future.result() if future.done() else -1) for name, future in future_by_name.items()}}

    def search(self, access, path, query, limit=100, is_deep=True):
        """the names below a folder that hold the text, any case, folder after folder for a few
        seconds at most (isPartial: it stopped before every folder was read)."""
        needle = unicodedata.normalize("NFC", query).lower()
        time_end = time.monotonic() + SEARCH_BUDGET_SEC
        hit_list, is_more, is_partial = [], False, False
        folder_list = [path]
        self.stat_need(access, path)
        while folder_list:
            if time.monotonic() > time_end:
                is_partial = True
                break
            folder = folder_list.pop(0)
            try:
                entry_list = access.list(folder)
            except Exception:  # noqa: BLE001  a folder that is not read is passed
                continue
            for entry in entry_sort(entry_list):
                if is_temp_name(entry["name"]) or name_is_hidden(entry["name"]):
                    continue
                rel = rel_join(folder, entry["name"])
                if needle in unicodedata.normalize("NFC", entry["name"]).lower():
                    if len(hit_list) >= limit:
                        is_more = True
                        break
                    hit_list.append({"path": rel, "entry": entry})
                if entry["isDir"] and is_deep:
                    folder_list.append(rel)
            if is_more:
                break
        return {"hitList": hit_list, "isMore": is_more, "isPartial": is_partial}

    # ------------------------------------------------------------------- text

    def file_need(self, access, path):
        found = self.stat_need(access, path)
        if found["isDir"]:
            raise AgentError(CODE_BAD, f"{path} is a folder, not a file", {"reason": REASON_NOT_FILE})
        return found

    def text_get(self, access, path, size_max):
        found = self.file_need(access, path)
        if found["size"] > size_max:
            raise AgentError(CODE_LIMIT, f"{rel_name(path)} is {found['size']} bytes: a text is shown up to {size_max}", {"limit": "textSizeMax", "size": found["size"]})
        try:
            data = access.read(path)
        except OSError as error:
            os_error_raise(error, path)
        decoded = text_decode(data)
        if decoded is None:
            raise AgentError(CODE_REFUSED, f"{rel_name(path)} is no text", {"reason": REASON_NOT_TEXT})
        text, encoding, is_bom_kept = decoded
        return {
            "text": text.replace("\r\n", "\n"), "entry": entry_build(rel_name(path), False, found["size"], found["mtimeMs"]),
            "encoding": encoding, "isBomKept": is_bom_kept, "lineEnding": line_ending_of(text),
        }

    def writable_need(self, access):
        why = access.writable_why()
        if why:
            raise AgentError(CODE_REFUSED, why, {"reason": REASON_ACCESS_READ_ONLY})

    def text_write(self, access, drive_id, path, text_key, text_hash_asked, base=None, is_forced=False, is_new=False):
        """a file written whole. the text is read from the bucket (never from the task) and is the one
        the provider signed. a file that is there keeps its encoding, its mark and its line endings."""
        self.writable_need(access)
        found = self.stat(access, path)
        if found is not None and found["isDir"]:
            raise AgentError(CODE_REFUSED, f"a folder lies at {path}", {"reason": REASON_TARGET_EXISTS, "path": path})
        if found is not None and is_new:
            raise AgentError(CODE_REFUSED, f"something is at {path} already", {"reason": REASON_TARGET_EXISTS, "path": path})
        if found is not None and base and not is_forced and (int(base.get("mtimeMs") or 0) != found["mtimeMs"] or int(base.get("size") or 0) != found["size"]):
            raise AgentError(CODE_CONFLICT, f"{rel_name(path)} was changed since it was read", {"reason": REASON_FILE_CHANGED, "entry": entry_build(rel_name(path), False, found["size"], found["mtimeMs"])})
        data = self.agent.cloud.bucket.get(text_key)
        if data is None:
            raise AgentError(CODE_REFUSED, "the text of the write is no longer in the bucket: whoever asked gave up", {"reason": REASON_TEXT_GONE})
        text = (gzip.decompress(data) if data[:2] == GZIP_MAGIC else data).decode("utf-8")
        if text_hash(text) != text_hash_asked:
            raise AgentError(CODE_REFUSED, "the text in the bucket is not the one that was signed", {"reason": REASON_TEXT_GONE})
        encoding, is_bom_kept, line_ending = "utf-8", False, "lf"
        if found is not None:
            decoded = text_decode(access.read(path))
            if decoded is None:
                raise AgentError(CODE_REFUSED, f"{rel_name(path)} on the disk is no text: it is not written over from a page", {"reason": REASON_NOT_TEXT})
            encoding, is_bom_kept, line_ending = decoded[1], decoded[2], line_ending_of(decoded[0])
        try:
            if rel_parent(path):
                access.mkdir(rel_parent(path))
            access.write(path, text_encode(text, encoding, is_bom_kept, line_ending))
        except OSError as error:
            os_error_raise(error, path)
        self.list_forget(drive_id)
        return self.entry_get(access, path)

    # ---------------------------------------------------------- small changes

    def folder_create(self, access, drive_id, path):
        self.writable_need(access)
        if self.stat(access, path) is not None:
            raise AgentError(CODE_REFUSED, f"something is at {path} already", {"reason": REASON_TARGET_EXISTS, "path": path})
        try:
            access.mkdir(path)
        except OSError as error:
            os_error_raise(error, path)
        self.list_forget(drive_id)
        return self.entry_get(access, path)

    def entry_rename(self, access, drive_id, path, name_new):
        self.writable_need(access)
        path_new = rel_join(rel_parent(path), name_new)
        try:
            access.rename(path, path_new)
        except OSError as error:
            os_error_raise(error, path)
        self.list_forget(drive_id)
        return dict(self.entry_get(access, path_new), path=path_new)

    def drive_check(self, access):
        """the root of a drive looked at now -> { isReached, message, isWritable }."""
        try:
            found = access.stat("")
        except AgentError as error:
            return {"isReached": False, "message": error.message, "isWritable": False}
        except Exception as error:  # noqa: BLE001
            return {"isReached": False, "message": f"{type(error).__name__}: {error}", "isWritable": False}
        if found is None or not found["isDir"]:
            return {"isReached": False, "message": "there is no such folder" if found is None else "it is a file, not a folder", "isWritable": False}
        why = access.writable_why()
        return {"isReached": True, "message": why, "isWritable": not why}

    # ------------------------------------------------- bytes on their way to a page

    def uploaded_is(self, key):
        """whether the bucket holds a key: what this agent uploaded lately, else asked of the bucket."""
        with self.lock:
            found = self.uploaded_by_key.get(key)
        if found and time.time() - found < UPLOADED_KEEP_SEC:
            return True
        try:
            is_there = self.agent.cloud.bucket.head(key) is not None
        except Exception:  # noqa: BLE001
            is_there = False
        if is_there:
            self.uploaded_mark(key)
        return is_there

    def uploaded_mark(self, key):
        with self.lock:
            self.uploaded_by_key[key] = time.time()
            if len(self.uploaded_by_key) > 20000:
                for old in sorted(self.uploaded_by_key, key=self.uploaded_by_key.get)[:5000]:
                    del self.uploaded_by_key[old]

    def stage(self, access, drive_id, path_list, is_refreshed=False, inline_size_max=0, job_id_by_path=None, link_id=""):
        """the bytes of each file brought to the bucket -> { byPath }. a file up to inline_size_max
        within this call (one not there in time says so, and is there when asked again); a larger
        one as a job (bring) with the id the provider chose."""
        agent_id = self.agent.config.agent_id
        job_id_by_path = job_id_by_path or {}

        def one(path):
            found = self.file_need(access, path)
            name = rel_name(path)
            key = file_key(agent_id, drive_id, path, found["mtimeMs"], found["size"])
            answer = {"key": key, "size": found["size"], "mtimeMs": found["mtimeMs"], "name": name}
            if not is_refreshed and self.uploaded_is(key):
                return answer
            if found["size"] > inline_size_max:
                with self.lock:
                    job_id = self.bring_by_key.get(key)
                if job_id and self.agent.job.is_running(job_id):
                    return {"jobId": job_id, "size": found["size"]}
                job_id = job_id_by_path.get(path)
                if not job_id:
                    raise AgentError(CODE_BAD, "a large file is brought as a job: its id is missing")
                with self.lock:
                    self.bring_by_key[key] = job_id
                self.agent.job.start(JOB_BRING, job_id, drive_id, lambda job: self.bring_run(job, access, path, found, key), {"current": path, "byteTotal": found["size"], "itemTotal": 1, "linkId": link_id or None})
                return {"jobId": job_id, "size": found["size"]}
            stream = access.open_read(path)
            try:
                self.agent.cloud.bucket.stream_put(key, stream, content_type_of(name))
            finally:
                stream.close()
            self.uploaded_mark(key)
            return answer

        def safe(path):
            try:
                return one(path)
            except AgentError as error:
                return {"code": error.code, "message": error.message, "data": error.data}
            except OSError as error:
                try:
                    os_error_raise(error, path)
                except AgentError as said:
                    return {"code": said.code, "message": said.message, "data": said.data}
            except Exception as error:  # noqa: BLE001
                return {"code": -1, "message": f"{type(error).__name__}: {error}", "data": None}

        future_by_path = {path: self.pool_stage.submit(safe, path) for path in path_list}
        wait(list(future_by_path.values()), timeout=STAGE_WAIT_SEC)
        slow = {"code": CODE_NOT_READY, "message": "the file is still on its way from home: ask again in a moment", "data": {"reason": "stageSlow"}}
        return {"byPath": {path: (future.result() if future.done() else slow) for path, future in future_by_path.items()}}

    def bring_run(self, job, access, path, found, key):
        """a large file carried to the bucket in parts, saying how far it is."""
        stream = access.open_read(path)
        try:
            self.agent.cloud.bucket.stream_put(key, CancelStream(stream, job), content_type_of(rel_name(path)), progress=job.byte_add)
        finally:
            stream.close()
        self.uploaded_mark(key)
        return {"key": key, "size": found["size"], "mtimeMs": found["mtimeMs"], "name": rel_name(path)}

    # ------------------------------------------------------------ small pictures

    def thumb_capability(self):
        try:
            import PIL  # noqa: F401
        except ImportError:
            return {"isSupported": False, "why": "the agent was installed without the library pillow"}
        return {"isSupported": True, "why": ""}

    def thumb_stage(self, access, drive_id, path_list, px):
        """a small jpeg of each picture, put in the bucket -> { byPath: { path: { key } | refusal } }.
        made once per state of the picture: kept on the disk of the agent."""
        capability = self.thumb_capability()
        if not capability["isSupported"]:
            raise AgentError(CODE_NOT_READY, capability["why"], {"reason": "thumbMissing"})
        agent_id = self.agent.config.agent_id

        def one(path):
            if name_ext(rel_name(path)) not in THUMB_EXT_LIST:
                raise AgentError(CODE_BAD, "no small picture is made of this kind of file", {"reason": "thumbKind"})
            found = self.file_need(access, path)
            key = thumb_key(agent_id, drive_id, path, found["mtimeMs"], found["size"], px)
            if self.uploaded_is(key):
                return {"key": key}
            path_kept = self.agent.config.dir_thumb / key.rsplit("/", 1)[-1]
            if path_kept.is_file():
                data = path_kept.read_bytes()
            else:
                if found["size"] > THUMB_SOURCE_SIZE_MAX:
                    raise AgentError(CODE_LIMIT, "the picture is too large to make a small one of", {"limit": "thumbSourceSizeMax"})
                data = thumb_make(access.read(path), px)
                path_part = path_kept.with_suffix(".part")
                path_part.write_bytes(data)
                path_part.replace(path_kept)
            self.agent.cloud.bucket.put(key, data, "image/jpeg")
            self.uploaded_mark(key)
            return {"key": key}

        def safe(path):
            try:
                return one(path)
            except AgentError as error:
                return {"code": error.code, "message": error.message}
            except Exception as error:  # noqa: BLE001  a picture the library does not read
                return {"code": -1, "message": f"{type(error).__name__}: {error}"}

        future_by_path = {path: self.pool_stage.submit(safe, path) for path in path_list}
        wait(list(future_by_path.values()), timeout=STAGE_WAIT_SEC)
        slow = {"code": CODE_NOT_READY, "message": "the small picture is still being made: ask again in a moment"}
        return {"byPath": {path: (future.result() if future.done() else slow) for path, future in future_by_path.items()}}

    def thumb_clean(self, age_sec=7 * 86400):
        """small pictures not made again for a week are removed from the disk of the agent."""
        now = time.time()
        for path in self.agent.config.dir_thumb.glob("*.jpg"):
            try:
                if now - path.stat().st_mtime > age_sec:
                    path.unlink()
            except OSError:
                pass


def thumb_make(data, px):
    """the bytes of a picture -> the bytes of a jpeg whose longer side is px, turned as its camera says."""
    from PIL import Image, ImageOps

    image = Image.open(io.BytesIO(data))
    # a jpeg is read at a smaller scale at once: much faster for a photo
    image.draft("RGB", (px * 2, px * 2))
    image = ImageOps.exif_transpose(image)
    image.thumbnail((px, px))
    if image.mode not in ("RGB", "L"):
        ground = Image.new("RGB", image.size, (255, 255, 255))
        image = image.convert("RGBA")
        ground.paste(image, mask=image.split()[-1])
        image = ground
    out = io.BytesIO()
    image.save(out, "JPEG", quality=80, optimize=True)
    return out.getvalue()


class CancelStream:
    """a stream that stops being read when its job is cancelled."""

    def __init__(self, stream, job):
        self.stream = stream
        self.job = job

    def read(self, size=-1):
        if self.job.is_cancelled():
            raise AgentError(CODE_REFUSED, "cancelled", {"reason": "cancelled"})
        return self.stream.read(size)
