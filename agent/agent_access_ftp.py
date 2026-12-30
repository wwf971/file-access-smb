# a folder of an ftp server, asked with the standard library (ftplib): plain, or explicit tls
# (AUTH TLS on the port of ftp, the data protected too). passive, UTF-8. the interface of
# agent_access.py; design: ../doc/file-remote-agent.md#how-it-reaches-files
#
#   FtpAccess(connection, password, path)    connection: { host, port (21), user ('' = anonymous), security (none | tls) }
#   ftp_check(connection, password)          a session made now: raises -4 driveUnreached with data.detail
#   ftp_forget(connection)                   the sessions kept of it closed
#
# SESSIONS. an ftp session does one thing at a time, and a file on its way holds it until it ends:
#   - ONE SESSION IS KEPT per connection for what is short (a list, a thing, a folder made, a rename, a
#     removal), asked one after another, made anew when it broke;
#   - a file read or written takes A SESSION OF ITS OWN (four at once per connection), so a large file
#     never stands before a list. one that ended well is kept a minute for the next file.
#
# what a server says of a folder: MLSD where it has it (exact sizes, times in UTC); LIST otherwise,
# read as the unix form or the form of Windows (times to the minute, taken as UTC). a path is of
# the root the server shows ("/").
#
# a certificate is not checked (a disk at home signs its own): tls keeps the password and the bytes
# from whoever listens, it does not prove who the server is.

import calendar
import errno
import ftplib
import re
import ssl
import threading
import time

from agent_access import AccessBase, RefusalMemory, is_case_rename, name_wire_check, rel_join, rel_name, rel_parent, rel_part_list, temp_name_of, unreached_error
from agent_error import CODE_NOT_FOUND, CODE_NOT_READY, CODE_REFUSED, AgentError
from file_protocol import (
    ACCESS_FTP,
    DETAIL_ACCOUNT_REFUSED,
    DETAIL_FAILED,
    DETAIL_HOST_UNREACHED,
    DETAIL_SECURITY_REFUSED,
    FTP_SECURITY_TLS,
    REASON_DRIVE_UNREACHED,
    REASON_ENTRY_MISSING,
    REASON_TARGET_EXISTS,
    entry_build,
)

FTP_TIMEOUT_SEC = 12
# a kept session not used for this long is asked whether it is still there before it is used
IDLE_CHECK_SEC = 20
TRANSFER_MAX = 4
TRANSFER_KEEP_SEC = 60
# a server that takes no more sessions is asked again for this long: a file of ours ends, and its session is free
BUSY_WAIT_SEC = 15
SEND_PART_SIZE = 256 * 1024
MONTH_LIST = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
# -rw-r--r--   1 owner  group      1234 Jan 01 12:00 name      (or a year in the place of the time)
LIST_UNIX = re.compile(r"^([\-dlbcps])[rwxsStT\-]{9}\S*\s+\d+\s+(?:\S+\s+){1,2}?(\d+)\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4}|\d{1,2}:\d{2})\s(.+)$")
# 01-31-24  12:00PM       <DIR>          name
LIST_WINDOWS = re.compile(r"^(\d{2})-(\d{2})-(\d{2,4})\s+(\d{1,2}):(\d{2})\s*([AP]M)?\s+(<DIR>|\d+)\s+(.+)$", re.IGNORECASE)

HOST_LOCK = threading.Lock()
HOST_BY_KEY = {}


class FtpBusy(AgentError):
    """the server takes no more sessions now (421 when it is called): one of ours ends, then it does."""


class FtpRefusal(OSError):
    """what a server refused, with the errno the rest of the agent reads; never a session that broke."""


class PasvPeer:
    """the data connection goes to the host the session is with, whatever address the server says
    (a server behind a router names an address of its own network)."""

    def makepasv(self):
        _host, port = super().makepasv()
        return self.sock.getpeername()[0], port


class FtpPlain(PasvPeer, ftplib.FTP):
    pass


class FtpTls(PasvPeer, ftplib.FTP_TLS):
    def ntransfercmd(self, cmd, rest=None):
        # the data connection goes on with the tls session of the control one: servers ask for it
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


def session_open(host, port, user, password, security):
    """a session made and logged in -> (ftp, has_mlst). raises -4 driveUnreached with data.detail."""
    where = f"ftp://{host}:{port}"
    try:
        if security == FTP_SECURITY_TLS:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
            ftp = FtpTls(context=context, timeout=FTP_TIMEOUT_SEC)
        else:
            ftp = FtpPlain(timeout=FTP_TIMEOUT_SEC)
        ftp.encoding = "utf-8"
        ftp.connect(str(host), int(port))
    except ftplib.error_temp as error:
        raise FtpBusy(CODE_NOT_READY, f"{where} takes no more sessions now: {error}", {"reason": REASON_DRIVE_UNREACHED, "detail": DETAIL_FAILED}) from None
    except (OSError, EOFError, ftplib.Error) as error:
        raise unreached_error(f"{where} was not reached: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None
    try:
        if security == FTP_SECURITY_TLS:
            try:
                ftp.auth()
            except (ftplib.Error, ssl.SSLError) as error:
                raise unreached_error(f"{where} does not take tls: {error}", DETAIL_SECURITY_REFUSED) from None
        try:
            ftp.login(user or "anonymous", password if user else (password or "anonymous@"))
        except ftplib.error_perm as error:
            raise unreached_error(f"{where} refused the account {user or 'anonymous'}: {error}", DETAIL_ACCOUNT_REFUSED) from None
        if security == FTP_SECURITY_TLS:
            ftp.prot_p()
        ftp.set_pasv(True)
        try:
            ftp.sendcmd("OPTS UTF8 ON")
        except ftplib.Error:
            pass
        try:
            feature = ftp.sendcmd("FEAT").upper()
        except ftplib.Error:
            feature = ""
        return ftp, "MLST" in feature
    except AgentError:
        session_close(ftp)
        raise
    except (OSError, EOFError, ftplib.Error) as error:
        session_close(ftp)
        raise unreached_error(f"{where} was not reached: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED if isinstance(error, (OSError, EOFError)) else DETAIL_FAILED) from None


def session_close(ftp):
    try:
        ftp.close()
    except Exception:  # noqa: BLE001
        pass


class FtpHost:
    """the sessions of one connection: the kept one for what is short, and those of the files on their way."""

    def __init__(self, host, port, user, password, security):
        self.host, self.port, self.user, self.password, self.security = host, port, user, password, security
        self.lock = threading.Lock()
        self.ftp = None
        self.has_mlst = False
        self.time_used = 0.0
        self.transfer_gate = threading.BoundedSemaphore(TRANSFER_MAX)
        self.idle_lock = threading.Lock()
        self.idle_list = []
        self.refusal = RefusalMemory()

    def open(self):
        """a session of this connection. an account the server refused is not said to it again for a moment."""
        self.refusal.check("account")
        try:
            return session_open(self.host, self.port, self.user, self.password, self.security)
        except FtpBusy:
            raise
        except AgentError as error:
            raise self.refusal.note("account", error) from None

    def run(self, call):
        """one short thing asked of the kept session -> what call(ftp) answers. a session that broke
        is made anew, and the thing asked again, once."""
        with self.lock:
            if self.ftp is not None and time.monotonic() - self.time_used > IDLE_CHECK_SEC:
                try:
                    self.ftp.voidcmd("NOOP")
                except (OSError, EOFError, ftplib.Error):
                    self.drop()
            for attempt in (0, 1):
                if self.ftp is None:
                    self.ftp, self.has_mlst = self.open()
                try:
                    found = call(self.ftp)
                    self.time_used = time.monotonic()
                    return found
                except (ftplib.error_perm, AgentError, FtpRefusal):
                    self.time_used = time.monotonic()
                    raise
                except (OSError, EOFError, ftplib.Error) as error:
                    self.drop()
                    is_gone = isinstance(error, (OSError, EOFError)) or str(error)[:3] == "421"
                    if attempt or not is_gone:
                        raise unreached_error(f"ftp://{self.host}:{self.port} stopped answering: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED if is_gone else DETAIL_FAILED) from None

    def drop(self):
        if self.ftp is not None:
            session_close(self.ftp)
            self.ftp = None

    def transfer_take(self):
        """a session for one file on its way: one kept from a file before, else a new one."""
        self.transfer_gate.acquire()
        time_end = time.monotonic() + BUSY_WAIT_SEC
        try:
            while True:
                with self.idle_lock:
                    found = self.idle_list.pop() if self.idle_list else None
                if found is None:
                    try:
                        return self.open()[0]
                    except FtpBusy:
                        if time.monotonic() > time_end:
                            raise
                        time.sleep(0.3)
                        continue
                ftp, time_given = found
                if time.monotonic() - time_given < TRANSFER_KEEP_SEC:
                    try:
                        ftp.voidcmd("NOOP")
                        return ftp
                    except (OSError, EOFError, ftplib.Error):
                        pass
                session_close(ftp)
        except BaseException:
            self.transfer_gate.release()
            raise

    def transfer_give(self, ftp, is_clean):
        """the session of a file given back: kept when the file ended well, closed otherwise."""
        try:
            if is_clean:
                with self.idle_lock:
                    if len(self.idle_list) < 1:
                        self.idle_list.append((ftp, time.monotonic()))
                        return
            session_close(ftp)
        finally:
            self.transfer_gate.release()

    def close(self):
        with self.lock:
            self.drop()
        with self.idle_lock:
            for ftp, _time_given in self.idle_list:
                session_close(ftp)
            self.idle_list = []


def host_key(connection, password):
    return (str(connection.get("host") or ""), int(connection.get("port") or 21), str(connection.get("user") or ""), password or "", connection.get("security") or "none")


def host_get(connection, password):
    key = host_key(connection, password)
    with HOST_LOCK:
        if key not in HOST_BY_KEY:
            HOST_BY_KEY[key] = FtpHost(*key)
        return HOST_BY_KEY[key]


def ftp_forget(connection):
    with HOST_LOCK:
        gone_list = [key for key in HOST_BY_KEY if key[:2] == (str(connection.get("host") or ""), int(connection.get("port") or 21))]
        host_list = [HOST_BY_KEY.pop(key) for key in gone_list]
    for host in host_list:
        host.close()


def ftp_check(connection, password):
    ftp, _has_mlst = session_open(*host_key(connection, password))
    try:
        ftp.quit()
    except Exception:  # noqa: BLE001
        session_close(ftp)
    return {}


# ------------------------------------------------------------ what a server says

def perm_error(error, what):
    """what a server refused (a 5xx answer) as the rest of the agent reads it: an OSError with its errno."""
    text = str(error)
    low = text.lower()
    if text[:3] in ("530", "532"):
        return unreached_error(f"the server asks for the account again: {text}", DETAIL_ACCOUNT_REFUSED)
    if text[:3] == "552" or "quota" in low or "no space" in low:
        return FtpRefusal(errno.ENOSPC, text)
    if "not empty" in low:
        return FtpRefusal(errno.ENOTEMPTY, text)
    if "no such" in low or "not found" in low or "not exist" in low or "doesn't exist" in low:
        return FtpRefusal(errno.ENOENT, text)
    if "exist" in low:
        return FtpRefusal(errno.EEXIST, text)
    return FtpRefusal(errno.EACCES, f"{what}: {text}")


def time_of_modify(text):
    """YYYYMMDDHHMMSS(.sss), in UTC -> milliseconds."""
    try:
        found = time.strptime(text[:14], "%Y%m%d%H%M%S")
    except (ValueError, TypeError):
        return 0
    return calendar.timegm(found) * 1000


def fact_entry(name, fact):
    """what MLSD / MLST says of a thing -> an entry, or None for the folder itself and the one above."""
    kind = str(fact.get("type") or "").lower()
    if kind in ("cdir", "pdir") or name in (".", ".."):
        return None
    is_dir = kind == "dir"
    try:
        size = int(fact.get("size") or 0)
    except ValueError:
        size = 0
    return entry_build(name, is_dir, size, time_of_modify(fact.get("modify") or ""))


def list_line_read(line, now=None):
    """one line of LIST -> an entry, or None for a line that is no thing."""
    found = LIST_UNIX.match(line)
    if found:
        kind, size, month, day, clock, name = found.groups()
        if month.lower() not in MONTH_LIST:
            return None
        now = now or time.gmtime()
        month_number = MONTH_LIST.index(month.lower()) + 1
        if ":" in clock:
            hour, minute = (int(part) for part in clock.split(":"))
            year = now.tm_year
            # a time without a year is of the last twelve months
            if (month_number, int(day)) > (now.tm_mon, now.tm_mday + 1):
                year -= 1
        else:
            hour, minute, year = 0, 0, int(clock)
        if kind == "l" and " -> " in name:
            name = name.split(" -> ", 1)[0]
        if name in (".", ".."):
            return None
        try:
            mtime_ms = calendar.timegm((year, month_number, int(day), hour, minute, 0)) * 1000
        except (ValueError, OverflowError):
            mtime_ms = 0
        return entry_build(name, kind == "d", int(size), mtime_ms)
    found = LIST_WINDOWS.match(line)
    if found:
        month, day, year, hour, minute, half, size, name = found.groups()
        year = int(year) + (2000 if int(year) < 70 else 1900 if int(year) < 100 else 0)
        hour = int(hour) % 12 + (12 if (half or "").upper() == "PM" else 0) if half else int(hour)
        if name in (".", ".."):
            return None
        try:
            mtime_ms = calendar.timegm((year, int(month), int(day), hour, int(minute), 0)) * 1000
        except (ValueError, OverflowError):
            mtime_ms = 0
        return entry_build(name, size.upper() == "<DIR>", 0 if size.upper() == "<DIR>" else int(size), mtime_ms)
    return None


class FtpReadStream:
    """the bytes of a file on a session of their own."""

    def __init__(self, host, ftp, conn):
        self.host, self.ftp, self.conn = host, ftp, conn
        self.is_ended = False
        self.is_closed = False

    def read(self, size=-1):
        part_list, left = [], size
        while not self.is_ended and (size is None or size < 0 or left > 0):
            try:
                part = self.conn.recv(min(left, 1024 * 1024) if size is not None and size >= 0 else 1024 * 1024)
            except OSError as error:
                raise unreached_error(f"the file stopped coming: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None
            if not part:
                self.is_ended = True
                break
            part_list.append(part)
            if size is not None and size >= 0:
                left -= len(part)
        return b"".join(part_list)

    def close(self):
        if self.is_closed:
            return
        self.is_closed = True
        is_clean = False
        try:
            self.conn.close()
            if self.is_ended:
                self.ftp.voidresp()
                is_clean = True
        except Exception:  # noqa: BLE001  a file let go half way: its session is closed
            pass
        self.host.transfer_give(self.ftp, is_clean)

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()


class FtpAccess(AccessBase):
    kind = ACCESS_FTP

    def __init__(self, connection, password, path=""):
        self.connection = connection
        self.host = host_get(connection, password)
        self.path_list = rel_part_list(path)

    def describe(self):
        return {"kind": ACCESS_FTP, "connectionId": self.connection.get("connectionId") or "", "host": self.host.host, "port": self.host.port, "path": "/".join(self.path_list), "user": self.host.user, "security": self.host.security}

    def full(self, rel=""):
        return "/" + "/".join(name_wire_check(part) for part in self.path_list + rel_part_list(rel))

    def is_same_volume(self, other):
        return isinstance(other, FtpAccess) and other.host is self.host

    def writable_why(self):
        """what the account may do is known only when it is asked: a refusal is said by the change itself."""
        return ""

    # ------------------------------------------------------------------ read

    def stat_ask(self, ftp, path):
        if path == "/":
            return {"size": 0, "mtimeMs": 0, "isDir": True}
        if self.host.has_mlst:
            try:
                answer = ftp.sendcmd("MLST " + path)
            except ftplib.error_perm:
                return None
            for line in answer.split("\n")[1:]:
                if not line.startswith(" ") or ";" not in line:
                    continue
                fact_text = line.strip().split(" ", 1)[0]
                fact = dict((key.lower(), value) for key, _eq, value in (item.partition("=") for item in fact_text.split(";") if item))
                kind = str(fact.get("type") or "").lower()
                try:
                    size = int(fact.get("size") or 0)
                except ValueError:
                    size = 0
                return {"size": 0 if kind in ("dir", "cdir", "pdir") else size, "mtimeMs": time_of_modify(fact.get("modify") or ""), "isDir": kind in ("dir", "cdir", "pdir")}
            return None
        # a server without MLST: a folder is one that is entered, a file one that has a size
        try:
            ftp.cwd(path)
            return {"size": 0, "mtimeMs": 0, "isDir": True}
        except ftplib.error_perm:
            pass
        try:
            ftp.voidcmd("TYPE I")
            size = ftp.size(path)
        except ftplib.error_perm:
            return None
        if size is None:
            return None
        try:
            mtime_ms = time_of_modify(ftp.sendcmd("MDTM " + path)[4:].strip())
        except ftplib.error_perm:
            mtime_ms = 0
        return {"size": int(size), "mtimeMs": mtime_ms, "isDir": False}

    def ask(self, call, what):
        """a short thing asked of the kept session; what the server refuses said with its errno."""
        def run(ftp):
            try:
                return call(ftp)
            except ftplib.error_perm as error:
                raise perm_error(error, what) from None

        return self.host.run(run)

    def stat(self, rel=""):
        path = self.full(rel)
        return self.ask(lambda ftp: self.stat_ask(ftp, path), path)

    def list(self, rel=""):
        path = self.full(rel)

        def run(ftp):
            if self.host.has_mlst:
                try:
                    return [entry for entry in (fact_entry(name, fact) for name, fact in ftp.mlsd(path)) if entry is not None]
                except ftplib.error_perm as error:
                    found = self.stat_ask(ftp, path)
                    if found is not None and not found["isDir"]:
                        raise FtpRefusal(errno.ENOTDIR, f"{path} is a file") from None
                    if found is None:
                        raise FtpRefusal(errno.ENOENT, str(error)) from None
                    raise
            try:
                ftp.cwd(path)
            except ftplib.error_perm as error:
                if self.stat_ask(ftp, path) is not None:
                    raise FtpRefusal(errno.ENOTDIR, f"{path} is a file") from None
                raise FtpRefusal(errno.ENOENT, str(error)) from None
            line_list = []
            # the names that begin with a dot too, where the server takes the switch
            try:
                ftp.retrlines("LIST -a", line_list.append)
            except ftplib.error_perm:
                line_list = []
            if not line_list:
                ftp.retrlines("LIST", line_list.append)
            now = time.gmtime()
            return [entry for entry in (list_line_read(line, now) for line in line_list) if entry is not None]

        return self.ask(run, path)

    def open_read(self, rel, offset=0):
        path = self.full(rel)
        ftp = self.host.transfer_take()
        try:
            ftp.voidcmd("TYPE I")
            conn = ftp.transfercmd("RETR " + path, rest=int(offset) if offset else None)
        except ftplib.error_perm as error:
            self.host.transfer_give(ftp, True)
            # a server that says only "failed": what is not there is said so
            if self.stat(rel) is None:
                raise FtpRefusal(errno.ENOENT, str(error)) from None
            raise perm_error(error, path) from None
        except (OSError, EOFError, ftplib.Error) as error:
            self.host.transfer_give(ftp, False)
            raise unreached_error(f"{path} was not read: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None
        return FtpReadStream(self.host, ftp, conn)

    # ----------------------------------------------------------------- write

    def mkdir(self, rel):
        part_list = rel_part_list(rel)

        def run(ftp):
            try:
                ftp.mkd(self.full(rel))
                return
            except ftplib.error_perm:
                pass
            # the folders above it that are missing, from the top
            error_last = None
            for count in range(1, len(part_list) + 1):
                try:
                    ftp.mkd(self.full("/".join(part_list[:count])))
                except ftplib.error_perm as error:
                    error_last = error
            found = self.stat_ask(ftp, self.full(rel))
            if found is None or not found["isDir"]:
                raise FtpRefusal(errno.EEXIST if found is not None else errno.EACCES, f"{rel}: {error_last}")

        self.ask(run, rel)

    def rename(self, rel_old, rel_new):
        if self.stat(rel_old) is None:
            raise AgentError(CODE_NOT_FOUND, f"{rel_old} is not there", {"reason": REASON_ENTRY_MISSING})
        is_case = is_case_rename(rel_old, rel_new)
        if not is_case and self.stat(rel_new) is not None:
            raise AgentError(CODE_REFUSED, f"something is at {rel_new} already", {"reason": REASON_TARGET_EXISTS, "path": rel_new})

        def run(ftp):
            if is_case:
                temp = rel_join(rel_parent(rel_old), temp_name_of(rel_name(rel_old)))
                ftp.rename(self.full(rel_old), self.full(temp))
                ftp.rename(self.full(temp), self.full(rel_new))
            else:
                ftp.rename(self.full(rel_old), self.full(rel_new))

        self.ask(run, rel_old)

    def rename_to(self, rel, access_dst, rel_dst):
        """a thing moved to a place of another drive of the same server (is_same_volume): one rename."""
        self.ask(lambda ftp: ftp.rename(self.full(rel), access_dst.full(rel_dst)), rel)

    def write_stream(self, rel, part_iter, progress=None, size=None):
        path = self.full(rel)
        temp = self.full(rel_join(rel_parent(rel), temp_name_of(rel_name(rel))))
        ftp = self.host.transfer_take()
        try:
            ftp.voidcmd("TYPE I")
            conn = ftp.transfercmd("STOR " + temp)
        except ftplib.error_perm as error:
            self.host.transfer_give(ftp, True)
            raise perm_error(error, rel) from None
        except (OSError, EOFError, ftplib.Error) as error:
            self.host.transfer_give(ftp, False)
            raise unreached_error(f"{rel} was not written: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None
        try:
            try:
                # what the parts raise (the file they come from, a job cancelled) passes as it is
                for part in part_iter:
                    view = memoryview(part)
                    try:
                        for start in range(0, len(view), SEND_PART_SIZE):
                            conn.sendall(view[start:start + SEND_PART_SIZE])
                    except OSError as error:
                        raise unreached_error(f"{rel} was not written: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None
                    if progress:
                        progress(len(part))
                if isinstance(conn, ssl.SSLSocket):
                    try:
                        conn.unwrap()
                    except (OSError, ValueError):
                        pass
            finally:
                conn.close()
            try:
                ftp.voidresp()
                try:
                    ftp.rename(temp, path)
                except ftplib.error_perm:
                    # a server that renames over nothing: what lies there goes first
                    try:
                        ftp.delete(path)
                    except ftplib.error_perm:
                        pass
                    ftp.rename(temp, path)
            except ftplib.error_perm as error:
                raise perm_error(error, rel) from None
            except (OSError, EOFError, ftplib.Error) as error:
                raise unreached_error(f"{rel} was not written: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED if isinstance(error, (OSError, EOFError)) else DETAIL_FAILED) from None
        except BaseException:
            # the session of a file that did not end is closed; what was written of it is removed
            self.host.transfer_give(ftp, False)
            try:
                self.host.run(lambda kept: kept.delete(temp))
            except Exception:  # noqa: BLE001  nothing was left, or the server is away
                pass
            raise
        self.host.transfer_give(ftp, True)

    def remove(self, rel):
        def run(ftp):
            try:
                ftp.delete(self.full(rel))
            except ftplib.error_perm as error:
                if self.stat_ask(ftp, self.full(rel)) is None:
                    raise FtpRefusal(errno.ENOENT, str(error)) from None
                raise

        self.ask(run, rel)

    def rmdir(self, rel):
        def run(ftp):
            try:
                ftp.rmd(self.full(rel))
            except ftplib.error_perm as error:
                said = perm_error(error, rel)
                if isinstance(said, OSError) and said.errno == errno.EACCES:
                    # a server that says only "failed": a folder that is there holds something
                    if self.stat_ask(ftp, self.full(rel)) is None:
                        raise FtpRefusal(errno.ENOENT, str(error)) from None
                    raise FtpRefusal(errno.ENOTEMPTY, str(error)) from None
                raise said from None

        self.ask(run, rel)
