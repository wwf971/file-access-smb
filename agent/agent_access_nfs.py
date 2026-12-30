# a folder of an export of an nfs server, asked FROM USER SPACE with the library libnfs of the
# system (nothing is mounted: no root, no kernel client). the interface of agent_access.py;
# design: ../doc/file-remote-agent.md#how-it-reaches-files
#
#   NfsAccess(connection, path)     connection: { host, export (the folder the server exports), version (3 | 4) }
#   nfs_check(connection)           the export mounted now, in a context of its own: raises -4 driveUnreached
#   nfs_forget(connection)          the context kept of it let go
#   nfs_capability()                { isSupported, why }: whether the library is on this machine
#
# THE LIBRARY IS OPTIONAL. it is the shared library libnfs (debian, ubuntu: the package libnfs-utils
# brings it; the image of the agent installs it), loaded with ctypes when an nfs connection is first
# asked: no module of python, nothing compiled. a machine without it runs the agent all the same, and
# says capability.nfs.isSupported false with why.
#
# who asks: nfs has no account. the server sees the uid and gid of the process of the agent (AUTH_SYS)
# and the address of its machine; a server that takes only ports below 1024 (the export option
# "secure", the default of many) refuses an agent that is not root: the export is given "insecure".
#
# ONE CONTEXT PER EXPORT, asked one request after another (a context of libnfs is of one thread at a
# time); a file read is a handle of the context, read part by part between the other requests. a
# context that failed is let go and made anew, and what was asked is asked again, once (nfs 4 keeps
# a lease per client that ends when nothing was asked for a while: the next request finds it ended).
# every context says a client name of its own to an nfs 4 server: two that said the same would end
# each other's lease.

import ctypes
import ctypes.util
import errno
import os
import re
import secrets
import socket
import stat as stat_module
import threading

from agent_access import AccessBase, is_case_rename, rel_join, rel_name, rel_parent, rel_part_list, temp_name_of, unreached_error
from agent_error import CODE_BAD, CODE_NOT_FOUND, CODE_REFUSED, AgentError
from file_protocol import (
    ACCESS_NFS,
    DETAIL_FAILED,
    DETAIL_HOST_UNREACHED,
    DETAIL_NOT_SUPPORTED,
    DETAIL_ROOT_MISSING,
    REASON_ENTRY_MISSING,
    REASON_TARGET_EXISTS,
    entry_build,
)

NFS_TIMEOUT_MS = 12000
CONNECT_TIMEOUT_SEC = 6
PORT_NFS = 2049
PORT_PORTMAP = 111
PART_SIZE_MAX = 1024 * 1024
# the type of a thing as readdir says it (NF3DIR)
TYPE_DIR = 2
# what a server refuses of one thing: said with its errno. anything else is the connection that failed
ERRNO_REFUSAL_LIST = (errno.ENOENT, errno.ENOTDIR, errno.EISDIR, errno.EACCES, errno.EPERM, errno.EEXIST, errno.ENOTEMPTY, errno.EROFS, errno.ENOSPC, errno.EDQUOT, errno.ENAMETOOLONG, errno.EFBIG, errno.EINVAL)
LIBRARY_NAME_LIST = ["libnfs.so.16", "libnfs.so.14", "libnfs.so.13", "libnfs.so", "libnfs.dylib", "/opt/homebrew/lib/libnfs.dylib", "/usr/local/lib/libnfs.dylib"]
WHY_MISSING = "the machine of the agent has no library libnfs (debian, ubuntu: apt install libnfs-utils; the image of the agent is built with it)"

LIBRARY_LOCK = threading.Lock()
LIBRARY = {"isTried": False, "lib": None, "why": WHY_MISSING, "isNewOrder": False}
MOUNT_LOCK = threading.Lock()
MOUNT_BY_KEY = {}


class NfsRefusal(OSError):
    """what a server refused of one thing, with the errno the rest of the agent reads."""


class Stat64(ctypes.Structure):
    _fields_ = [(name, ctypes.c_uint64) for name in (
        "dev", "ino", "mode", "nlink", "uid", "gid", "rdev", "size", "blksize", "blocks",
        "atime", "mtime", "ctime", "atime_nsec", "mtime_nsec", "ctime_nsec", "used",
    )]


class Timeval(ctypes.Structure):
    _fields_ = [("sec", ctypes.c_long), ("usec", ctypes.c_long)]


class Dirent(ctypes.Structure):
    pass


# the head of struct nfsdirent (nfsc/libnfs.h): what is read of it lies before anything a version added
Dirent._fields_ = [
    ("next", ctypes.POINTER(Dirent)), ("name", ctypes.c_char_p), ("inode", ctypes.c_uint64), ("type", ctypes.c_uint32), ("mode", ctypes.c_uint32),
    ("size", ctypes.c_uint64), ("atime", Timeval), ("mtime", Timeval), ("ctime", Timeval),
]


def library_version_of(name):
    """the number in the name of the shared library (libnfs.so.14, libnfs.16.dylib), or 0."""
    found = re.search(r"libnfs\.so\.(\d+)|libnfs\.(\d+)[\d.]*\.dylib", os.path.basename(os.path.realpath(name)) if os.path.isabs(name) else name)
    return int(found.group(1) or found.group(2)) if found else 0


def library_get():
    """the library, loaded once -> { lib, why, isNewOrder }. lib None: it is not on this machine."""
    with LIBRARY_LOCK:
        if LIBRARY["isTried"]:
            return LIBRARY
        LIBRARY["isTried"] = True
        found = ctypes.util.find_library("nfs")
        for name in ([found] if found else []) + LIBRARY_NAME_LIST:
            try:
                lib = ctypes.CDLL(name)
            except OSError:
                continue
            version = library_version_of(name)
            if not version:
                LIBRARY["why"] = f"the library libnfs of this machine ({name}) does not say its version: it is not used"
                continue
            pointer, text, integer = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int
            for function, result, argument_list in (
                ("nfs_init_context", pointer, []), ("nfs_destroy_context", None, [pointer]), ("nfs_get_error", text, [pointer]),
                ("nfs_set_version", integer, [pointer, integer]), ("nfs_set_timeout", None, [pointer, integer]),
                ("nfs_mount", integer, [pointer, text, text]),
                ("nfs_stat64", integer, [pointer, text, ctypes.POINTER(Stat64)]),
                ("nfs_open", integer, [pointer, text, integer, ctypes.POINTER(pointer)]), ("nfs_creat", integer, [pointer, text, integer, ctypes.POINTER(pointer)]),
                ("nfs_close", integer, [pointer, pointer]), ("nfs_fsync", integer, [pointer, pointer]),
                ("nfs_mkdir", integer, [pointer, text]), ("nfs_rmdir", integer, [pointer, text]), ("nfs_unlink", integer, [pointer, text]),
                ("nfs_rename", integer, [pointer, text, text]),
                ("nfs_opendir", integer, [pointer, text, ctypes.POINTER(pointer)]), ("nfs_readdir", ctypes.POINTER(Dirent), [pointer, pointer]),
                ("nfs_closedir", None, [pointer, pointer]),
                ("nfs_get_readmax", ctypes.c_uint64, [pointer]), ("nfs_get_writemax", ctypes.c_uint64, [pointer]),
            ):
                getattr(lib, function).restype = result
                getattr(lib, function).argtypes = argument_list
            # libnfs 6 (libnfs.so.16) says the buffer before the count and the offset; the versions before, after them
            is_new_order = version >= 16
            if is_new_order:
                order = [pointer, pointer, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint64]
            else:
                order = [pointer, pointer, ctypes.c_uint64, ctypes.c_uint64, ctypes.c_void_p]
            for function in ("nfs_pread", "nfs_pwrite"):
                getattr(lib, function).restype = integer
                getattr(lib, function).argtypes = order
            if hasattr(lib, "nfs4_set_client_name"):
                lib.nfs4_set_client_name.restype = None
                lib.nfs4_set_client_name.argtypes = [pointer, text]
            LIBRARY.update({"lib": lib, "why": "", "isNewOrder": is_new_order, "name": name})
            break
        return LIBRARY


def nfs_capability():
    found = library_get()
    return {"isSupported": found["lib"] is not None, "why": "" if found["lib"] is not None else found["why"]}


def host_reach_check(host, version):
    """whether anything answers at the host, before the library waits for it much longer."""
    port = PORT_NFS if int(version) == 4 else PORT_PORTMAP
    try:
        socket.create_connection((str(host), port), timeout=CONNECT_TIMEOUT_SEC).close()
    except OSError as error:
        raise unreached_error(f"nfs://{host} was not reached (port {port}): {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None


class NfsMount:
    """one export mounted in a context of the library, asked one request after another."""

    def __init__(self, host, export, version):
        found = library_get()
        if found["lib"] is None:
            raise unreached_error(found["why"], DETAIL_NOT_SUPPORTED)
        self.lib = found["lib"]
        self.is_new_order = found["isNewOrder"]
        self.host, self.export, self.version = str(host), str(export), int(version or 3)
        self.where = f"nfs://{self.host}{self.export}"
        self.lock = threading.RLock()
        self.handle_count = 0
        self.is_dead = False
        host_reach_check(self.host, self.version)
        self.context = self.lib.nfs_init_context()
        if not self.context:
            raise unreached_error("the library libnfs made no context", DETAIL_FAILED)
        self.lib.nfs_set_version(self.context, self.version)
        self.lib.nfs_set_timeout(self.context, NFS_TIMEOUT_MS)
        # kept as long as the context: the name this client says to an nfs 4 server, its own
        self.client_name = ctypes.create_string_buffer(f"file-remote-agent {os.getpid()} {secrets.token_hex(8)}".encode("ascii"))
        if self.version == 4 and hasattr(self.lib, "nfs4_set_client_name"):
            self.lib.nfs4_set_client_name(self.context, self.client_name)
        code = self.lib.nfs_mount(self.context, self.host.encode("utf-8"), self.export.encode("utf-8"))
        if code != 0:
            said = self.error_text()
            self.lib.nfs_destroy_context(self.context)
            self.context = None
            if -code == errno.ENOENT:
                raise unreached_error(f"{self.where}: the server exports no such folder ({said})", DETAIL_ROOT_MISSING)
            if -code in (errno.EACCES, errno.EPERM):
                raise unreached_error(f"{self.where}: the server does not give this folder to this machine (no such export, an export not given to its address, or one that takes only ports below 1024: the export option insecure) ({said})", DETAIL_FAILED)
            raise unreached_error(f"{self.where} was not mounted: {said}", DETAIL_HOST_UNREACHED if -code in (errno.ETIMEDOUT, errno.ECONNREFUSED, errno.EHOSTUNREACH, errno.ENETUNREACH, errno.EIO) else DETAIL_FAILED)
        self.read_max = max(4096, min(int(self.lib.nfs_get_readmax(self.context)) or PART_SIZE_MAX, PART_SIZE_MAX))
        self.write_max = max(4096, min(int(self.lib.nfs_get_writemax(self.context)) or PART_SIZE_MAX, PART_SIZE_MAX))

    def error_text(self):
        try:
            return (self.lib.nfs_get_error(self.context) or b"").decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            return ""

    def failed(self, code, what):
        """what a request answered below zero, as the rest of the agent reads it. a refusal of one thing
        is said with its errno; anything else is the connection that failed: the context is let go."""
        number = -int(code)
        said = self.error_text()
        if number in ERRNO_REFUSAL_LIST:
            return NfsRefusal(number, f"{what}: {os.strerror(number)} ({said})")
        self.kill()
        error = unreached_error(f"{self.where} stopped answering: {what}: {said or os.strerror(number)}", DETAIL_HOST_UNREACHED if number in (errno.ETIMEDOUT, errno.ECONNRESET, errno.EPIPE, errno.EIO) else DETAIL_FAILED)
        # asked again of a new context, unless the server may have done it and its answer was lost
        error.is_again = number != errno.ETIMEDOUT
        return error

    def alive_need(self):
        if self.is_dead or not self.context:
            raise unreached_error(f"{self.where}: the connection was let go while it was read: ask again", DETAIL_FAILED)

    def kill(self):
        """taken out of use: what asks next makes a new one. its context goes when no file is read of it."""
        with self.lock:
            self.is_dead = True
            with MOUNT_LOCK:
                for key in [key for key, mount in MOUNT_BY_KEY.items() if mount is self]:
                    del MOUNT_BY_KEY[key]
            self.destroy_when_free()

    def destroy_when_free(self):
        if self.is_dead and self.handle_count <= 0 and self.context:
            self.lib.nfs_destroy_context(self.context)
            self.context = None

    def pread(self, handle, offset, size):
        buffer = ctypes.create_string_buffer(size)
        if self.is_new_order:
            count = self.lib.nfs_pread(self.context, handle, buffer, size, offset)
        else:
            count = self.lib.nfs_pread(self.context, handle, offset, size, buffer)
        return count, buffer

    def pwrite(self, handle, offset, data):
        if self.is_new_order:
            return self.lib.nfs_pwrite(self.context, handle, data, len(data), offset)
        return self.lib.nfs_pwrite(self.context, handle, offset, len(data), data)


def mount_key(connection):
    return (str(connection.get("host") or ""), str(connection.get("export") or ""), int(connection.get("version") or 3))


def mount_get(connection):
    key = mount_key(connection)
    with MOUNT_LOCK:
        found = MOUNT_BY_KEY.get(key)
    if found is not None:
        return found
    made = NfsMount(*key)
    with MOUNT_LOCK:
        kept = MOUNT_BY_KEY.setdefault(key, made)
    if kept is not made:
        made.kill()
    return kept


def nfs_forget(connection):
    with MOUNT_LOCK:
        mount_list = [mount for key, mount in MOUNT_BY_KEY.items() if key[:2] == mount_key(connection)[:2]]
    for mount in mount_list:
        mount.kill()


def nfs_check(connection):
    mount = NfsMount(*mount_key(connection))
    try:
        found = Stat64()
        code = mount.lib.nfs_stat64(mount.context, b"/", ctypes.byref(found))
        if code != 0:
            raise unreached_error(f"{mount.where}: its folder is not read: {mount.error_text()}", DETAIL_FAILED)
    finally:
        mount.is_dead = True
        mount.destroy_when_free()
    return {}


class NfsReadStream:
    """the bytes of a file: a handle of the context, read part by part."""

    def __init__(self, mount, handle, offset=0):
        self.mount, self.handle, self.offset = mount, handle, int(offset)
        self.is_ended = False

    def read(self, size=-1):
        part_list = []
        left = size if size is not None and size >= 0 else None
        while not self.is_ended and (left is None or left > 0):
            want = self.mount.read_max if left is None else min(left, self.mount.read_max)
            with self.mount.lock:
                self.mount.alive_need()
                count, buffer = self.mount.pread(self.handle, self.offset, want)
                if count < 0:
                    raise self.mount.failed(count, "a file read")
            if count == 0:
                self.is_ended = True
                break
            part_list.append(buffer.raw[:count])
            self.offset += count
            if left is not None:
                left -= count
        return b"".join(part_list)

    def close(self):
        with self.mount.lock:
            if self.handle is None:
                return
            if self.mount.context:
                self.mount.lib.nfs_close(self.mount.context, self.handle)
            self.handle = None
            self.mount.handle_count -= 1
            self.mount.destroy_when_free()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()


class NfsAccess(AccessBase):
    kind = ACCESS_NFS

    def __init__(self, connection, path=""):
        self.connection = connection
        self.key = mount_key(connection)
        if not self.key[1].startswith("/"):
            raise AgentError(CODE_BAD, "the export of an nfs connection is the folder the server exports, from its root (/volume1/data)")
        self.path_list = rel_part_list(path)

    def describe(self):
        return {"kind": ACCESS_NFS, "connectionId": self.connection.get("connectionId") or "", "host": self.key[0], "export": self.key[1], "version": self.key[2], "path": "/".join(self.path_list)}

    def full(self, rel=""):
        return ("/" + "/".join(self.path_list + rel_part_list(rel))).encode("utf-8")

    def is_same_volume(self, other):
        return isinstance(other, NfsAccess) and other.key == self.key

    def writable_why(self):
        """what the export allows is known only when it is asked: a refusal is said by the change itself."""
        return ""

    def ask(self, call):
        """one thing asked of the context of the export, alone in it -> what call(mount) answers. a
        context that failed (a lease that ended, a connection that broke) is made anew and the thing
        asked again, once."""
        for attempt in (0, 1):
            mount = mount_get(self.connection)
            try:
                with mount.lock:
                    mount.alive_need()
                    return call(mount)
            except AgentError as error:
                if attempt or not getattr(error, "is_again", False):
                    raise

    # ------------------------------------------------------------------ read

    def stat(self, rel=""):
        path = self.full(rel)

        def run(mount):
            found = Stat64()
            code = mount.lib.nfs_stat64(mount.context, path, ctypes.byref(found))
            if code != 0:
                if -code in (errno.ENOENT, errno.ENOTDIR):
                    return None
                raise mount.failed(code, rel or "the folder of the drive")
            is_dir = stat_module.S_ISDIR(found.mode)
            return {"size": 0 if is_dir else int(found.size), "mtimeMs": int(found.mtime) * 1000 + int(found.mtime_nsec) // 1000000, "isDir": is_dir}

        return self.ask(run)

    def list(self, rel=""):
        path = self.full(rel)

        def run(mount):
            folder = ctypes.c_void_p()
            code = mount.lib.nfs_opendir(mount.context, path, ctypes.byref(folder))
            if code != 0:
                raise mount.failed(code, rel or "the folder of the drive")
            result = []
            try:
                while True:
                    found = mount.lib.nfs_readdir(mount.context, folder)
                    if not found:
                        break
                    entry = found.contents
                    name = (entry.name or b"").decode("utf-8", "replace")
                    if name in ("", ".", ".."):
                        continue
                    is_dir = entry.type == TYPE_DIR or stat_module.S_ISDIR(entry.mode)
                    result.append(entry_build(name, is_dir, entry.size, int(entry.mtime.sec) * 1000 + int(entry.mtime.usec) // 1000))
            finally:
                mount.lib.nfs_closedir(mount.context, folder)
            return result

        return self.ask(run)

    def open_read(self, rel, offset=0):
        path = self.full(rel)

        def run(mount):
            handle = ctypes.c_void_p()
            code = mount.lib.nfs_open(mount.context, path, os.O_RDONLY, ctypes.byref(handle))
            if code != 0:
                raise mount.failed(code, rel)
            mount.handle_count += 1
            return NfsReadStream(mount, handle, offset)

        return self.ask(run)

    # ----------------------------------------------------------------- write

    def simple(self, function, rel, *path_list):
        def run(mount):
            code = getattr(mount.lib, function)(mount.context, *path_list)
            if code != 0:
                raise mount.failed(code, rel)

        self.ask(run)

    def mkdir(self, rel):
        part_list = rel_part_list(rel)

        def run(mount):
            for count in range(1, len(part_list) + 1):
                code = mount.lib.nfs_mkdir(mount.context, self.full("/".join(part_list[:count])))
                if code != 0 and -code != errno.EEXIST:
                    raise mount.failed(code, rel)

        self.ask(run)
        found = self.stat(rel)
        if found is None or not found["isDir"]:
            raise NfsRefusal(errno.EEXIST, f"{rel}: a file lies there")

    def rename(self, rel_old, rel_new):
        if self.stat(rel_old) is None:
            raise AgentError(CODE_NOT_FOUND, f"{rel_old} is not there", {"reason": REASON_ENTRY_MISSING})
        is_case = is_case_rename(rel_old, rel_new)
        if not is_case and self.stat(rel_new) is not None:
            raise AgentError(CODE_REFUSED, f"something is at {rel_new} already", {"reason": REASON_TARGET_EXISTS, "path": rel_new})
        self.simple("nfs_rename", rel_old, self.full(rel_old), self.full(rel_new))

    def rename_to(self, rel, access_dst, rel_dst):
        """a thing moved to a place of another drive of the same export (is_same_volume): one rename."""
        self.simple("nfs_rename", rel, self.full(rel), access_dst.full(rel_dst))

    def write_stream(self, rel, part_iter, progress=None, size=None):
        path = self.full(rel)
        temp = self.full(rel_join(rel_parent(rel), temp_name_of(rel_name(rel))))

        def begin(mount):
            handle = ctypes.c_void_p()
            code = mount.lib.nfs_creat(mount.context, temp, 0o644, ctypes.byref(handle))
            if code != 0:
                raise mount.failed(code, rel)
            # made, then opened again to be written: what creat hands back is not open for writing with nfs 4
            mount.lib.nfs_close(mount.context, handle)
            handle = ctypes.c_void_p()
            code = mount.lib.nfs_open(mount.context, temp, os.O_WRONLY, ctypes.byref(handle))
            if code != 0:
                said = mount.failed(code, rel)
                if mount.context:
                    mount.lib.nfs_unlink(mount.context, temp)
                raise said
            mount.handle_count += 1
            return mount, handle

        mount, handle = self.ask(begin)
        is_written = False
        try:
            offset = 0
            # what the parts raise (the file they come from, a job cancelled) passes as it is
            for part in part_iter:
                view = bytes(part)
                for start in range(0, len(view), mount.write_max):
                    piece = view[start:start + mount.write_max]
                    with mount.lock:
                        mount.alive_need()
                        done = 0
                        while done < len(piece):
                            count = mount.pwrite(handle, offset + done, piece[done:])
                            if count <= 0:
                                raise mount.failed(count or -errno.EIO, rel)
                            done += count
                    offset += len(piece)
                if progress:
                    progress(len(part))
            with mount.lock:
                mount.alive_need()
                code = mount.lib.nfs_fsync(mount.context, handle)
                if code != 0:
                    raise mount.failed(code, rel)
            is_written = True
        finally:
            with mount.lock:
                if mount.context:
                    mount.lib.nfs_close(mount.context, handle)
                mount.handle_count -= 1
                if not is_written and mount.context and not mount.is_dead:
                    mount.lib.nfs_unlink(mount.context, temp)
                mount.destroy_when_free()
        try:
            self.simple("nfs_rename", rel, temp, path)
        except BaseException:
            try:
                self.simple("nfs_unlink", rel, temp)
            except Exception:  # noqa: BLE001
                pass
            raise

    def remove(self, rel):
        self.simple("nfs_unlink", rel, self.full(rel))

    def rmdir(self, rel):
        self.simple("nfs_rmdir", rel, self.full(rel))
