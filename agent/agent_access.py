# how the agent reaches files: one small interface, five ways. every way but the first asks a
# server from user space: nothing of the machine is mounted, so it works in a plain container
# and without root.
#
#   LocalAccess    a folder of this machine                                          (this file)
#   SmbAccess      a folder of a share of a host, asked by smb requests              (this file)
#   FtpAccess      a folder of an ftp server, plain or explicit tls                  agent_access_ftp.py
#   WebdavAccess   a folder below the address of a webdav server, http or https      agent_access_webdav.py
#   NfsAccess      a folder of an export of an nfs server (the library libnfs)       agent_access_nfs.py
#
# an access is rooted at one folder (the root of a drive); every path given to it is of
# that root, "/" between its names, and never leaves it.
#
#   list(rel) -> [{ name, isDir, size, mtimeMs }]     one folder, WITHOUT a request per file
#   stat(rel) -> { size, mtimeMs, isDir } | None      None: nothing is there
#   open_read(rel, offset=0) -> a stream (read(n), close)   the bytes of a file from offset on, never whole in
#                                                     memory (a range: asked of the server where its protocol has one)
#   read(rel, size_max=None) -> bytes
#   read_range(rel, offset, size) -> bytes            a part of a file
#   describe() -> what it is, without anything secret
#   writable_why() -> '' | why the agent may not write there
#   mkdir(rel)            a folder, and the folders above it that are missing
#   rename(old, new)      refused when something is at new already; a rename that changes only
#                         the case of a name goes through a temporary name
#   write(rel, data)      whole, never half: written to a temporary name beside it, renamed over it
#   write_stream(rel, part_iter, progress=None, size=None)   the same, from parts. size: how many bytes they
#                         are, where whoever asks knows (is_size_wanted: an access that sends it ahead)
#   remove(rel)           a file            rmdir(rel)   an empty folder
#   copy_file(rel_src, access_dst, rel_dst, progress=None, is_cancelled=None)
#                         a file copied; on one share: by the server itself where it can
#   is_same_volume(other) whether a thing of this access is moved to the other by a rename (rename_to)
#
# START READING HERE: access_make(spec, config) turns the access a task carries into one of the five.
#
#   { kind: local, path }                    an absolute path of the machine. in a container the machine
#                                            is seen below config.host_root ("/host")
#   { kind: smb | ftp | webdav | nfs, connectionId, share? (smb), path }
#                                            a folder reached through a CONNECTION the agent keeps (its config:
#                                            connectionList, with its secret): agent_connection.py. a task
#                                            carries no password
#   { kind: smb, location, share, path }     THE VERSION BEFORE: the connection named by the name of a place
#
# what a server refuses is said the way the rest of the agent reads it: an OSError with its errno (nothing
# there, refused, something there already, not empty), or an AgentError -4 driveUnreached whose data.detail
# says why the connection is not reached (unreached_error).

import errno
import os
import secrets
import shutil
import stat as stat_module
import threading
import time

from agent_error import CODE_BAD, CODE_NOT_FOUND, CODE_NOT_READY, CODE_REFUSED, AgentError
from file_protocol import (
    ACCESS_LOCAL,
    ACCESS_SMB,
    CONNECTION_KIND_LIST,
    DETAIL_ACCOUNT_REFUSED,
    DETAIL_FAILED,
    DETAIL_HOST_UNREACHED,
    DETAIL_ROOT_MISSING,
    HOST_MODE_NONE,
    HOST_MODE_RW,
    REASON_ACCESS_READ_ONLY,
    REASON_DRIVE_UNREACHED,
    REASON_ENTRY_MISSING,
    REASON_TARGET_EXISTS,
    entry_build,
)

SMB_TIMEOUT_SEC = 12
# how long an account a server refused is not said to it again
REFUSAL_KEEP_SEC = 20
COPY_PART_SIZE = 4 * 1024 * 1024
ERRNO_MISSING_LIST = (errno.ENOENT, errno.ENOTDIR)
TEMP_MARK = ".file-remote-"
# the attribute of a folder in what a share answers of an entry (MS-FSCC 2.6)
FILE_ATTRIBUTE_DIRECTORY = 0x10


def temp_name_of(name):
    """a name beside a file for a moment: hidden, never one in use."""
    return f".{name[:120]}{TEMP_MARK}{secrets.token_hex(4)}.tmp"


def is_temp_name(name):
    return name.startswith(".") and TEMP_MARK in name and name.endswith(".tmp")


def is_case_rename(rel_old, rel_new):
    """the same path but for the case of its letters."""
    return rel_old != rel_new and rel_old.lower() == rel_new.lower()


def rel_part_list(rel):
    """a path as given -> its names; one that leaves the root is refused."""
    part_list = [part for part in str(rel or "").replace("\\", "/").split("/") if part not in ("", ".")]
    if any(part == ".." or "\x00" in part for part in part_list):
        raise AgentError(CODE_BAD, "a path never leaves the folder it is of")
    return part_list


def rel_join(*part_list):
    return "/".join(part for part in part_list if part)


def rel_parent(rel):
    return rel.rsplit("/", 1)[0] if "/" in rel else ""


def rel_name(rel):
    return rel.rsplit("/", 1)[-1]


def unreached_error(message, detail=DETAIL_FAILED):
    """a connection that is not reached, as every op answers it: -4 driveUnreached, data.detail why."""
    return AgentError(CODE_NOT_READY, message, {"reason": REASON_DRIVE_UNREACHED, "detail": detail})


class RefusalMemory:
    """an account a server refused is not said to it again for a moment: whoever asks meanwhile is
    answered what the server said, and the server hears nothing (a server locks an account that keeps
    failing). forgotten when the connection is set again; a check of the connection always asks."""

    def __init__(self, keep_sec=REFUSAL_KEEP_SEC):
        self.keep_sec = keep_sec
        self.lock = threading.Lock()
        self.found_by_key = {}

    def check(self, key):
        with self.lock:
            found = self.found_by_key.get(key)
        if found is not None and time.monotonic() - found[0] < self.keep_sec:
            raise AgentError(found[1].code, found[1].message, dict(found[1].data or {}))

    def note(self, key, error):
        """an AgentError kept when it says the account was refused -> the error."""
        if (error.data or {}).get("detail") == DETAIL_ACCOUNT_REFUSED:
            with self.lock:
                self.found_by_key[key] = (time.monotonic(), error)
        return error

    def clear(self):
        with self.lock:
            self.found_by_key = {}


def name_wire_check(name):
    """a name that goes into a line of a protocol (ftp, http) holds no line end."""
    if "\r" in name or "\n" in name:
        raise AgentError(CODE_BAD, "a name holds no line end")
    return name


def os_error_raise(error, what):
    """what a disk refused, as the agent says it."""
    code = getattr(error, "errno", None)
    if code in ERRNO_MISSING_LIST:
        raise AgentError(CODE_NOT_FOUND, f"{what} is not there", {"reason": REASON_ENTRY_MISSING}) from None
    if code in (errno.EACCES, errno.EPERM, errno.EROFS):
        raise AgentError(CODE_REFUSED, f"{what}: the disk refuses it ({error.strerror or error})", {"reason": REASON_ACCESS_READ_ONLY}) from None
    if code == errno.EEXIST:
        raise AgentError(CODE_REFUSED, f"something is at {what} already", {"reason": REASON_TARGET_EXISTS}) from None
    if code == errno.ENOTEMPTY:
        raise AgentError(CODE_REFUSED, f"{what} is not empty") from None
    if code == errno.ENOSPC:
        raise AgentError(CODE_REFUSED, f"{what}: the disk is full ({error.strerror or error})", {"reason": "diskFull"}) from None
    raise AgentError(CODE_NOT_READY, f"{what}: {type(error).__name__}: {error}", {"reason": REASON_DRIVE_UNREACHED}) from None


class AccessBase:
    """what every way shares: written whole through a temporary name, copied part by part."""

    # whether write_stream sends how many bytes come ahead of them (webdav): whoever knows says size
    is_size_wanted = False

    def read(self, rel, size_max=None):
        stream = self.open_read(rel)
        try:
            return stream.read() if size_max is None else stream.read(int(size_max))
        finally:
            stream.close()

    def read_range(self, rel, offset, size):
        """size bytes of a file from offset on (fewer where the file ends)."""
        stream = self.open_read(rel, int(offset))
        try:
            part_list, left = [], int(size)
            while left > 0:
                part = stream.read(left)
                if not part:
                    break
                part_list.append(part)
                left -= len(part)
            return b"".join(part_list)
        finally:
            stream.close()

    def write(self, rel, data):
        self.write_stream(rel, [data], size=len(data))

    def copy_file(self, rel_src, access_dst, rel_dst, progress=None, is_cancelled=None):
        """a file copied part by part to another access (or within this one)."""
        stream = self.open_read(rel_src)

        def part_iter():
            while True:
                if is_cancelled is not None and is_cancelled():
                    raise AgentError(CODE_REFUSED, "cancelled", {"reason": "cancelled"})
                part = stream.read(COPY_PART_SIZE)
                if not part:
                    return
                yield part

        size = None
        if access_dst.is_size_wanted:
            found = self.stat(rel_src)
            size = found["size"] if found else None
        try:
            access_dst.write_stream(rel_dst, part_iter(), progress, size=size)
        finally:
            stream.close()

    def is_dir(self, rel=""):
        found = self.stat(rel)
        return bool(found and found["isDir"])


class LocalAccess(AccessBase):
    kind = ACCESS_LOCAL

    def __init__(self, root, shown=None, read_only_why=""):
        """root: the folder as this process reads it. shown: as the machine names it."""
        if not root or not os.path.isabs(str(root)):
            raise AgentError(CODE_BAD, "the path of a folder of the machine is absolute")
        self.root = os.path.normpath(str(root))
        self.shown = shown or self.root
        self.read_only_why = read_only_why

    def describe(self):
        return {"kind": ACCESS_LOCAL, "path": self.shown}

    def full(self, rel):
        return os.path.join(self.root, *rel_part_list(rel))

    def is_same_volume(self, other):
        if not isinstance(other, LocalAccess):
            return False
        try:
            return os.stat(self.root).st_dev == os.stat(other.root).st_dev
        except OSError:
            return False

    def stat(self, rel=""):
        try:
            found = os.stat(self.full(rel))
        except OSError as error:
            if error.errno in ERRNO_MISSING_LIST:
                return None
            raise
        return {"size": found.st_size, "mtimeMs": int(found.st_mtime * 1000), "isDir": stat_module.S_ISDIR(found.st_mode)}

    def list(self, rel=""):
        result = []
        with os.scandir(self.full(rel)) as entry_list:
            for entry in entry_list:
                try:
                    # a link is followed: a folder linked into a drive is read as a folder
                    found = entry.stat()
                except OSError:
                    continue
                result.append(entry_build(entry.name, stat_module.S_ISDIR(found.st_mode), found.st_size, int(found.st_mtime * 1000)))
        return result

    def open_read(self, rel, offset=0):
        file = open(self.full(rel), "rb")
        if offset:
            file.seek(int(offset))
        return file

    # ----------------------------------------------------------------- write

    def writable_why(self):
        if self.read_only_why:
            return self.read_only_why
        if not os.access(self.root, os.W_OK):
            return f"the agent may not write in {self.shown}"
        return ""

    def mkdir(self, rel):
        os.makedirs(self.full(rel), exist_ok=True)

    def rename(self, rel_old, rel_new):
        old, new = self.full(rel_old), self.full(rel_new)
        if not os.path.lexists(old):
            raise AgentError(CODE_NOT_FOUND, f"{rel_old} is not there", {"reason": REASON_ENTRY_MISSING})
        is_same = os.path.lexists(new) and os.path.samefile(old, new)
        if os.path.lexists(new) and not is_same:
            raise AgentError(CODE_REFUSED, f"something is at {rel_new} already", {"reason": REASON_TARGET_EXISTS, "path": rel_new})
        if is_same or is_case_rename(rel_old, rel_new):
            # a disk that ignores case: the name is changed through another one
            temp = os.path.join(os.path.dirname(old), temp_name_of(os.path.basename(old)))
            os.rename(old, temp)
            os.rename(temp, new)
            return
        os.rename(old, new)

    def write_stream(self, rel, part_iter, progress=None, size=None):
        full = self.full(rel)
        temp = os.path.join(os.path.dirname(full), temp_name_of(os.path.basename(full)))
        try:
            with open(temp, "wb") as file:
                for part in part_iter:
                    file.write(part)
                    if progress:
                        progress(len(part))
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp, full)
        except BaseException:
            try:
                os.remove(temp)
            except OSError:
                pass
            raise

    def rename_to(self, rel, access_dst, rel_dst):
        """a thing moved to a place of another drive on the same disk (is_same_volume): one rename."""
        os.rename(self.full(rel), access_dst.full(rel_dst))

    def remove(self, rel):
        os.remove(self.full(rel))

    def rmdir(self, rel):
        os.rmdir(self.full(rel))

    def copy_file(self, rel_src, access_dst, rel_dst, progress=None, is_cancelled=None):
        if isinstance(access_dst, LocalAccess) and progress is None:
            shutil.copyfile(self.full(rel_src), access_dst.full(rel_dst))
            return
        super().copy_file(rel_src, access_dst, rel_dst, progress, is_cancelled)


SMB_LOCK = threading.Lock()
SMB_SESSION_SET = set()
SMB_REFUSAL = RefusalMemory()


class SmbAccess(AccessBase):
    """a folder of a share, asked by smb requests (the library smbprotocol)."""

    kind = ACCESS_SMB

    def __init__(self, host, share, path="", user="", password="", port=445, domain="", location=""):
        if not host or not share:
            raise AgentError(CODE_BAD, "a folder of a share names its host and its share")
        self.host = str(host)
        self.share = str(share).strip("/\\")
        self.path_list = rel_part_list(path)
        self.user = str(user or "")
        self.password = str(password or "")
        self.domain = str(domain or "")
        self.port = int(port or 445)
        self.location = location

    @property
    def account(self):
        """the account as the library takes it: DOMAIN\\user where a domain is said."""
        if not self.user:
            return None
        return f"{self.domain}\\{self.user}" if self.domain else self.user

    @property
    def kwargs(self):
        """what every request of the library is given: which session of the host it is of."""
        return {"username": self.account, "password": self.password or None, "port": self.port, "connection_timeout": SMB_TIMEOUT_SEC}

    def describe(self):
        return {"kind": ACCESS_SMB, "connectionId": getattr(self, "connection_id", ""), "location": self.location, "host": self.host, "share": self.share, "path": "/".join(self.path_list), "user": self.user}

    def is_same_volume(self, other):
        return isinstance(other, SmbAccess) and (other.host.lower(), other.port, other.share.lower(), other.user) == (self.host.lower(), self.port, self.share.lower(), self.user)

    def client(self):
        """the library, with a session of this host: made once, and again after it was lost."""
        try:
            import smbclient
        except ImportError:
            raise AgentError(CODE_NOT_READY, "this agent was installed without smb requests (the library smbprotocol)", {"reason": "smbMissing"}) from None
        key = (self.host, self.port, self.user)
        with SMB_LOCK:
            if key not in SMB_SESSION_SET:
                SMB_REFUSAL.check(key)
                try:
                    smbclient.register_session(self.host, username=self.account, password=self.password or None, port=self.port, connection_timeout=SMB_TIMEOUT_SEC)
                except Exception as error:  # noqa: BLE001  the host is away, or the account is refused
                    raise SMB_REFUSAL.note(key, unreached_error(f"//{self.host}/{self.share} was not reached: {type(error).__name__}: {error}", smb_detail_of(error))) from None
                SMB_SESSION_SET.add(key)
        return smbclient

    def session_drop(self):
        with SMB_LOCK:
            SMB_SESSION_SET.discard((self.host, self.port, self.user))

    def unc(self, rel=""):
        return "\\\\" + "\\".join([self.host, self.share] + self.path_list + rel_part_list(rel))

    def ask(self, call):
        """one request; a session that was lost is made again, once."""
        client = self.client()
        try:
            return call(client)
        except OSError as error:
            if getattr(error, "errno", None) in (errno.ENOENT, errno.ENOTDIR, errno.EACCES, errno.EPERM, errno.EEXIST, errno.ENOTEMPTY, errno.EISDIR, errno.EROFS):
                raise
            self.session_drop()
            try:
                client.reset_connection_cache()
            except Exception:  # noqa: BLE001
                pass
            return call(self.client())

    def stat(self, rel=""):
        try:
            found = self.ask(lambda client: client.stat(self.unc(rel), **self.kwargs))
        except OSError as error:
            if getattr(error, "errno", None) in ERRNO_MISSING_LIST:
                return None
            raise
        return {"size": found.st_size, "mtimeMs": int(found.st_mtime * 1000), "isDir": stat_module.S_ISDIR(found.st_mode)}

    def list(self, rel=""):
        def run(client):
            result = []
            # what the folder answered of each entry (smb_info) is read as it is: entry.stat() of the library
            # asks the share again for every file, and without the account of this access
            for entry in client.scandir(self.unc(rel), **self.kwargs):
                info = entry.smb_info
                is_dir = bool(info.file_attributes & FILE_ATTRIBUTE_DIRECTORY)
                result.append(entry_build(entry.name, is_dir, info.end_of_file, int(info.last_write_time.timestamp() * 1000)))
            return result

        return self.ask(run)

    def open_read(self, rel, offset=0):
        file = self.ask(lambda client: client.open_file(self.unc(rel), mode="rb", share_access="rwd", **self.kwargs))
        if offset:
            file.seek(int(offset))
        return file

    # ----------------------------------------------------------------- write

    def writable_why(self):
        """what the share allows is known only when it is asked: a refusal is said by the change itself."""
        return ""

    def mkdir(self, rel):
        self.ask(lambda client: client.makedirs(self.unc(rel), exist_ok=True, **self.kwargs))

    def rename(self, rel_old, rel_new):
        if self.stat(rel_old) is None:
            raise AgentError(CODE_NOT_FOUND, f"{rel_old} is not there", {"reason": REASON_ENTRY_MISSING})
        is_case = is_case_rename(rel_old, rel_new)
        if not is_case and self.stat(rel_new) is not None:
            raise AgentError(CODE_REFUSED, f"something is at {rel_new} already", {"reason": REASON_TARGET_EXISTS, "path": rel_new})

        def run(client):
            if is_case:
                temp = rel_join(rel_parent(rel_old), temp_name_of(rel_name(rel_old)))
                client.rename(self.unc(rel_old), self.unc(temp), **self.kwargs)
                client.rename(self.unc(temp), self.unc(rel_new), **self.kwargs)
            else:
                client.rename(self.unc(rel_old), self.unc(rel_new), **self.kwargs)

        self.ask(run)

    def write_stream(self, rel, part_iter, progress=None, size=None):
        temp = rel_join(rel_parent(rel), temp_name_of(rel_name(rel)))
        client = self.client()
        try:
            with client.open_file(self.unc(temp), mode="wb", **self.kwargs) as file:
                for part in part_iter:
                    file.write(part)
                    if progress:
                        progress(len(part))
            client.replace(self.unc(temp), self.unc(rel), **self.kwargs)
        except BaseException:
            try:
                client.remove(self.unc(temp), **self.kwargs)
            except Exception:  # noqa: BLE001
                pass
            raise

    def rename_to(self, rel, access_dst, rel_dst):
        """a thing moved to a place of another drive of the same share (is_same_volume): one rename."""
        self.ask(lambda client: client.rename(self.unc(rel), access_dst.unc(rel_dst), **self.kwargs))

    def remove(self, rel):
        self.ask(lambda client: client.remove(self.unc(rel), **self.kwargs))

    def rmdir(self, rel):
        self.ask(lambda client: client.rmdir(self.unc(rel), **self.kwargs))

    def copy_file(self, rel_src, access_dst, rel_dst, progress=None, is_cancelled=None):
        """on one share the server copies the file itself (nothing passes through the agent); a
        server that cannot is copied part by part."""
        if self.is_same_volume(access_dst):
            try:
                self.ask(lambda client: client.copyfile(self.unc(rel_src), access_dst.unc(rel_dst), **self.kwargs))
                return
            except AgentError:
                raise
            except Exception:  # noqa: BLE001  a server without a copy of its own
                pass
        super().copy_file(rel_src, access_dst, rel_dst, progress, is_cancelled)


def smb_detail_of(error):
    """why a session of a host was not made, from what the library raised."""
    name = type(error).__name__
    text = str(error).lower()
    if name in ("LogonFailure", "AccessDenied", "PasswordExpired", "AccountDisabled", "AccountRestriction", "AccountLockedOut") or "logon_failure" in text or "access_denied" in text or "account" in text and "locked" in text:
        return DETAIL_ACCOUNT_REFUSED
    if name in ("BadNetworkName", "ObjectNameNotFound", "ObjectPathNotFound") or "bad_network_name" in text:
        return DETAIL_ROOT_MISSING
    if isinstance(error, (OSError, ValueError, TimeoutError)) or "failed to connect" in text or "timed out" in text or "timeout" in text:
        return DETAIL_HOST_UNREACHED
    return DETAIL_FAILED


def smb_session_forget():
    """every session of the library let go: an account changed, so a session made with the old one is made again."""
    try:
        import smbclient

        smbclient.reset_connection_cache()
    except Exception:  # noqa: BLE001
        pass
    with SMB_LOCK:
        SMB_SESSION_SET.clear()
    SMB_REFUSAL.clear()


def access_make(spec, config):
    """the access a task carries -> one of the five ways."""
    says = "an access is { kind: smb | ftp | webdav | nfs, connectionId, share? (smb), path } or { kind: local, path }"
    if not isinstance(spec, dict):
        raise AgentError(CODE_BAD, says)
    kind = spec.get("kind")
    path = str(spec.get("path") or "")
    if kind == ACCESS_LOCAL:
        if not path.startswith("/"):
            raise AgentError(CODE_BAD, "the path of a folder of the machine is absolute")
        if config.host_mode == HOST_MODE_NONE:
            raise AgentError(CODE_REFUSED, "this agent was installed without sight of its machine: no folder of it is a drive", {"reason": "localNotOffered"})
        read_only_why = "" if config.host_mode == HOST_MODE_RW else "this agent sees its machine read only: it is installed again with --host-mode rw to write there"
        return LocalAccess(config.host_root + os.path.normpath(path) if config.host_root else path, os.path.normpath(path), read_only_why)
    if kind in CONNECTION_KIND_LIST:
        from agent_connection import connection_access, connection_of

        return connection_access(connection_of(spec, config), spec.get("share"), path)
    raise AgentError(CODE_BAD, f"no such kind of access: {kind}. {says}")


def access_reach_check(access):
    """the root of an access looked at once -> None, or why it is not reached."""
    try:
        found = access.stat("")
    except AgentError as error:
        return error.message
    except OSError as error:
        return f"{type(error).__name__}: {error}"
    if found is None:
        return "there is no such folder"
    if not found["isDir"]:
        return "it is a file, not a folder"
    return None
