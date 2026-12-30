# a folder below the address of a webdav server, asked with the standard library (http.client):
# http or https, an account by basic or digest authentication. the interface of agent_access.py;
# design: ../doc/file-remote-agent.md#how-it-reaches-files
#
#   WebdavAccess(connection, password, path)   connection: { url (http:// or https://, the folder that is its root), user ('' = no account) }
#   webdav_check(connection, password)         its root asked now: raises -4 driveUnreached with data.detail
#   webdav_forget(connection)                  the connections kept of it closed
#
#   a folder        PROPFIND, depth 1 (one request, with sizes and times)      a thing   PROPFIND, depth 0
#   the bytes       GET, with Range from an offset on                          a folder made   MKCOL
#   a file written  PUT to a temporary name beside it (its length said ahead where it is known: a server
#                   may refuse a body in chunks), then MOVE over it
#   a rename        MOVE (Overwrite: F)       a copy on one server   COPY       a removal   DELETE
#
# a few connections of http are kept per server and used again (keep-alive). the way the server
# asks for the account is learned from its first 401 and said with every request after it.
#
# a certificate is not checked (a disk at home signs its own): https keeps the password and the bytes
# from whoever listens, it does not prove who the server is.

import base64
import email.utils
import errno
import hashlib
import http.client
import os
import ssl
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ElementTree

from agent_access import AccessBase, RefusalMemory, is_case_rename, name_wire_check, rel_join, rel_name, rel_parent, rel_part_list, temp_name_of, unreached_error
from agent_error import CODE_BAD, CODE_NOT_FOUND, CODE_REFUSED, AgentError
from file_protocol import (
    ACCESS_WEBDAV,
    DETAIL_ACCOUNT_REFUSED,
    DETAIL_FAILED,
    DETAIL_HOST_UNREACHED,
    DETAIL_ROOT_MISSING,
    DETAIL_SECURITY_REFUSED,
    REASON_ENTRY_MISSING,
    REASON_TARGET_EXISTS,
    entry_build,
)

HTTP_TIMEOUT_SEC = 15
IDLE_MAX = 4
# a connection kept longer than this without a request is not used again (a server closes it)
IDLE_KEEP_SEC = 20
REDIRECT_LIST = (301, 302, 307, 308)
DAV = "{DAV:}"
PROPFIND_BODY = b'<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>'

HOST_LOCK = threading.Lock()
HOST_BY_KEY = {}


class DavRefusal(OSError):
    """what a server refused, with the errno the rest of the agent reads."""


def status_error(status, what, reason=""):
    """an answer that is no success, as the rest of the agent reads it."""
    said = f"{what}: the server answered {status} {reason}".strip()
    if status == 404 or status == 410:
        return DavRefusal(errno.ENOENT, said)
    if status in (401,):
        return unreached_error(said, DETAIL_ACCOUNT_REFUSED)
    if status in (403, 423):
        return DavRefusal(errno.EACCES, said)
    if status == 507:
        return DavRefusal(errno.ENOSPC, said)
    if status == 412:
        return DavRefusal(errno.EEXIST, said)
    return unreached_error(said, DETAIL_FAILED)


def challenge_read(header_list):
    """the WWW-Authenticate headers of a 401 -> ('digest', { realm, nonce, … }) | ('basic', {}) | None."""
    found = {}
    for header in header_list:
        scheme, _space, rest = header.strip().partition(" ")
        try:
            found[scheme.lower()] = urllib.request.parse_keqv_list(urllib.request.parse_http_list(rest))
        except Exception:  # noqa: BLE001
            found[scheme.lower()] = {}
    if "digest" in found:
        return "digest", found["digest"]
    if "basic" in found:
        return "basic", found["basic"]
    return None


class DavHost:
    """one webdav server as one connection of the agent asks it: its address, its account, the
    connections of http kept, the way it asks for the account."""

    def __init__(self, url, user, password):
        part = urllib.parse.urlsplit(str(url or "").strip())
        if part.scheme not in ("http", "https") or not part.hostname:
            raise AgentError(CODE_BAD, "the address of a webdav connection begins with http:// or https://")
        self.url = url
        self.scheme = part.scheme
        self.hostname = part.hostname
        self.port = part.port or (443 if part.scheme == "https" else 80)
        self.netloc = part.netloc.rsplit("@", 1)[-1]
        # the path of the root, as an address carries it, without its last /
        self.base = urllib.parse.quote(urllib.parse.unquote(part.path), safe="/").rstrip("/")
        self.user = user or ""
        self.password = password or ""
        self.lock = threading.Lock()
        self.idle_list = []
        self.auth = None      # None | ("basic", header) | ("digest", challenge)
        self.nonce_count = 0
        self.refusal = RefusalMemory()

    @property
    def where(self):
        return f"{self.scheme}://{self.netloc}{self.base}/"

    # ------------------------------------------------------------ connections

    def connection_make(self):
        if self.scheme == "https":
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
            return http.client.HTTPSConnection(self.hostname, self.port, timeout=HTTP_TIMEOUT_SEC, context=context)
        return http.client.HTTPConnection(self.hostname, self.port, timeout=HTTP_TIMEOUT_SEC)

    def take(self):
        """a connection of http -> (connection, whether it was kept from a request before)."""
        now = time.monotonic()
        with self.lock:
            while self.idle_list:
                conn, time_given = self.idle_list.pop()
                if now - time_given < IDLE_KEEP_SEC:
                    return conn, True
                conn.close()
        return self.connection_make(), False

    def give(self, conn):
        with self.lock:
            if len(self.idle_list) < IDLE_MAX:
                self.idle_list.append((conn, time.monotonic()))
                return
        conn.close()

    def close(self):
        with self.lock:
            for conn, _time_given in self.idle_list:
                conn.close()
            self.idle_list = []

    # ------------------------------------------------------------------ account

    def auth_header(self, method, path):
        if self.auth is None:
            return None
        if self.auth[0] == "basic":
            return self.auth[1]
        challenge = self.auth[1]
        algorithm = (challenge.get("algorithm") or "MD5").upper()
        digest = hashlib.sha256 if algorithm.startswith("SHA-256") else hashlib.md5

        def hashed(text):
            return digest(text.encode("utf-8")).hexdigest()

        with self.lock:
            self.nonce_count += 1
            count = f"{self.nonce_count:08x}"
        cnonce = os.urandom(8).hex()
        realm, nonce = challenge.get("realm") or "", challenge.get("nonce") or ""
        first = hashed(f"{self.user}:{realm}:{self.password}")
        if algorithm.endswith("-SESS"):
            first = hashed(f"{first}:{nonce}:{cnonce}")
        second = hashed(f"{method}:{path}")
        qop_list = [one.strip() for one in (challenge.get("qop") or "").split(",") if one.strip()]
        part_list = [f'username="{self.user}"', f'realm="{realm}"', f'nonce="{nonce}"', f'uri="{path}"', f"algorithm={algorithm}"]
        if "auth" in qop_list:
            part_list += [f'response="{hashed(f"{first}:{nonce}:{count}:{cnonce}:auth:{second}")}"', "qop=auth", f"nc={count}", f'cnonce="{cnonce}"']
        else:
            part_list.append(f'response="{hashed(f"{first}:{nonce}:{second}")}"')
        if challenge.get("opaque"):
            part_list.append(f'opaque="{challenge["opaque"]}"')
        return "Digest " + ", ".join(part_list)

    def auth_learn(self, header_list):
        """the way the server asks for the account, from a 401 -> whether it is one this agent answers."""
        found = challenge_read(header_list)
        if found is None:
            return False
        if found[0] == "basic":
            self.auth = ("basic", "Basic " + base64.b64encode(f"{self.user}:{self.password}".encode("utf-8")).decode("ascii"))
        else:
            with self.lock:
                self.nonce_count = 0
            self.auth = ("digest", found[1])
        return True

    # ----------------------------------------------------------------- requests

    def request(self, method, path, header_by_name=None, body=None, is_stream=False, what=""):
        """one request -> (status, reason, headers, data), or with is_stream (status, reason, headers,
        response, connection): the answer is read by whoever asked, who gives the connection back.
        a connection kept that broke is made anew, once. a 401 is answered with the account: learned
        from the first one, and once more where the server no longer takes what it handed (digest).
        body: bytes, or parts (sent once, on a connection of their own: never again)."""
        is_replayable = body is None or isinstance(body, (bytes, bytearray))
        refused_count = 0
        # an account the server refused is not said to it again for a moment
        self.refusal.check("account")
        for _attempt in range(6):
            conn, is_kept = self.take() if is_replayable else (self.connection_make(), False)
            header = dict(header_by_name or {})
            said = self.auth_header(method, path)
            if said:
                header["Authorization"] = said
            try:
                conn.request(method, path, body=body, headers=header)
                answer = conn.getresponse()
            except (OSError, http.client.HTTPException) as error:
                conn.close()
                if is_kept and is_replayable:
                    continue
                detail = DETAIL_SECURITY_REFUSED if isinstance(error, ssl.SSLError) else DETAIL_HOST_UNREACHED
                raise unreached_error(f"{self.where} was not reached: {type(error).__name__}: {error}", detail) from None
            except BaseException:
                conn.close()
                raise
            if answer.status == 401:
                challenge_list = answer.headers.get_all("WWW-Authenticate") or []
                self.drain(answer, conn)
                if not self.user:
                    raise unreached_error(f"{self.where} asks for an account, and the connection has none", DETAIL_ACCOUNT_REFUSED)
                if said:
                    # the account was said and refused: wrong, unless what a digest was made from is no longer taken
                    refused_count += 1
                    if self.auth is None or self.auth[0] != "digest" or refused_count > 1:
                        self.auth = None
                        raise self.refusal.note("account", unreached_error(f"{self.where} refused the account {self.user}", DETAIL_ACCOUNT_REFUSED))
                if not self.auth_learn(challenge_list):
                    raise unreached_error(f"{self.where} asks for the account in a way this agent does not answer ({', '.join(challenge_list)[:80]})", DETAIL_FAILED)
                if not is_replayable:
                    raise unreached_error(f"{what or path}: the server asked for the account in the middle of a file: ask again", DETAIL_FAILED)
                continue
            if answer.status in REDIRECT_LIST and is_replayable:
                target = urllib.parse.urlsplit(answer.getheader("Location") or "")
                self.drain(answer, conn)
                if target.path and target.path != path and (not target.netloc or target.netloc == self.netloc):
                    path = target.path
                    continue
                raise unreached_error(f"{what or path}: the server points elsewhere ({answer.getheader('Location')})", DETAIL_FAILED)
            if is_stream:
                return answer.status, answer.reason, answer.headers, answer, conn
            data = self.drain(answer, conn)
            return answer.status, answer.reason, answer.headers, data
        raise unreached_error(f"{self.where} did not settle on an answer", DETAIL_FAILED)

    def drain(self, answer, conn):
        """the body of an answer read whole, and its connection kept for the next request."""
        try:
            data = answer.read()
        except (OSError, http.client.HTTPException):
            conn.close()
            return b""
        if answer.will_close:
            conn.close()
        else:
            self.give(conn)
        return data

    def account_ensure(self):
        """the way the server asks for the account is known before a body that is sent once."""
        if self.user and (self.auth is None or self.auth[0] == "digest"):
            self.request("PROPFIND", self.base + "/", {"Depth": "0", "Content-Type": "application/xml; charset=utf-8"}, PROPFIND_BODY)


def host_key(connection, password):
    return (str(connection.get("url") or ""), str(connection.get("user") or ""), password or "")


def host_get(connection, password):
    key = host_key(connection, password)
    with HOST_LOCK:
        if key not in HOST_BY_KEY:
            HOST_BY_KEY[key] = DavHost(*key)
        return HOST_BY_KEY[key]


def webdav_forget(connection):
    with HOST_LOCK:
        host_list = [HOST_BY_KEY.pop(key) for key in [key for key in HOST_BY_KEY if key[0] == str(connection.get("url") or "")]]
    for host in host_list:
        host.close()


def webdav_check(connection, password):
    host = DavHost(*host_key(connection, password))
    try:
        status, reason, _header, _data = host.request("PROPFIND", host.base + "/", {"Depth": "0", "Content-Type": "application/xml; charset=utf-8"}, PROPFIND_BODY)
    finally:
        host.close()
    if status == 207:
        return {}
    if status == 404:
        raise unreached_error(f"{host.where}: the server has no such folder (404)", DETAIL_ROOT_MISSING)
    if status in (403,):
        raise unreached_error(f"{host.where}: the server refuses it (403 {reason})", DETAIL_ACCOUNT_REFUSED)
    raise unreached_error(f"{host.where} does not answer as a webdav server ({status} {reason})", DETAIL_FAILED)


def multistatus_read(data):
    """the answer of PROPFIND -> [(the path of the thing, unquoted, without its last /, { size, mtimeMs, isDir })]."""
    try:
        root = ElementTree.fromstring(data)
    except ElementTree.ParseError as error:
        raise unreached_error(f"the server answered no list of things: {error}", DETAIL_FAILED) from None
    result = []
    for response in root.iter(f"{DAV}response"):
        href = response.findtext(f"{DAV}href") or ""
        path = urllib.parse.unquote(urllib.parse.urlsplit(href.strip()).path).rstrip("/")
        found = None
        for propstat in response.findall(f"{DAV}propstat"):
            if " 200" not in (propstat.findtext(f"{DAV}status") or " 200"):
                continue
            prop = propstat.find(f"{DAV}prop")
            if prop is None:
                continue
            found = found or {"size": 0, "mtimeMs": 0, "isDir": False}
            kind = prop.find(f"{DAV}resourcetype")
            if kind is not None and kind.find(f"{DAV}collection") is not None:
                found["isDir"] = True
            size = prop.findtext(f"{DAV}getcontentlength")
            if size and size.strip().isdigit():
                found["size"] = int(size.strip())
            modified = prop.findtext(f"{DAV}getlastmodified")
            if modified:
                try:
                    found["mtimeMs"] = int(email.utils.parsedate_to_datetime(modified.strip()).timestamp() * 1000)
                except (TypeError, ValueError):
                    pass
        if found is not None:
            if found["isDir"]:
                found["size"] = 0
            result.append((path, found))
    return result


class DavReadStream:
    """the bytes of an answer of GET."""

    def __init__(self, host, answer, conn, skip=0):
        self.host, self.answer, self.conn = host, answer, conn
        self.is_closed = False
        # a server that answered the whole file where a part was asked: what lies before it is passed
        while skip > 0:
            part = self.read(min(skip, 1024 * 1024))
            if not part:
                break
            skip -= len(part)

    def read(self, size=-1):
        try:
            return self.answer.read() if size is None or size < 0 else self.answer.read(size)
        except (OSError, http.client.HTTPException) as error:
            raise unreached_error(f"the file stopped coming: {type(error).__name__}: {error}", DETAIL_HOST_UNREACHED) from None

    def close(self):
        if self.is_closed:
            return
        self.is_closed = True
        if self.answer.isclosed() and not self.answer.will_close:
            self.host.give(self.conn)
        else:
            self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()


class EmptyStream:
    def read(self, size=-1):
        return b""

    def close(self):
        pass


class WebdavAccess(AccessBase):
    kind = ACCESS_WEBDAV
    is_size_wanted = True

    def __init__(self, connection, password, path=""):
        self.connection = connection
        self.host = host_get(connection, password)
        self.path_list = rel_part_list(path)

    def describe(self):
        return {"kind": ACCESS_WEBDAV, "connectionId": self.connection.get("connectionId") or "", "url": self.host.url, "path": "/".join(self.path_list), "user": self.host.user}

    def full(self, rel="", is_dir=False):
        """the path of a thing as a request carries it."""
        part_list = self.path_list + rel_part_list(rel)
        path = self.host.base + "".join("/" + urllib.parse.quote(name_wire_check(part), safe="") for part in part_list)
        return path + "/" if is_dir or not part_list else path

    def plain(self, rel=""):
        """the same path as an answer of PROPFIND names it, unquoted."""
        return urllib.parse.unquote(self.host.base) + "".join("/" + part for part in self.path_list + rel_part_list(rel))

    def address(self, rel, is_dir=False):
        return f"{self.host.scheme}://{self.host.netloc}{self.full(rel, is_dir)}"

    def is_same_volume(self, other):
        return isinstance(other, WebdavAccess) and other.host is self.host

    def writable_why(self):
        """what the account may do is known only when it is asked: a refusal is said by the change itself."""
        return ""

    def propfind(self, rel, depth, is_dir=False):
        status, reason, _header, data = self.host.request("PROPFIND", self.full(rel, is_dir), {"Depth": str(depth), "Content-Type": "application/xml; charset=utf-8"}, PROPFIND_BODY, what=rel)
        if status == 404:
            return None
        if status != 207:
            raise status_error(status, rel or "the folder of the drive", reason)
        return multistatus_read(data)

    # ------------------------------------------------------------------ read

    def stat(self, rel=""):
        found = self.propfind(rel, 0)
        if not found:
            return None
        return found[0][1]

    def list(self, rel=""):
        found = self.propfind(rel, 1, is_dir=True)
        if found is None:
            raise DavRefusal(errno.ENOENT, f"{rel} is not there")
        # the folder itself is among what it answers: the one named as it was asked, else the one every other lies below
        own = unicodedata.normalize("NFC", self.plain(rel).rstrip("/"))
        path_list = [unicodedata.normalize("NFC", path) for path, _entry in found]
        if own not in path_list and path_list:
            shortest = min(path_list, key=len)
            if all(path == shortest or path.startswith(shortest + "/") for path in path_list):
                own = shortest
        result = []
        for (path, entry), path_key in zip(found, path_list):
            if path_key == own:
                if not entry["isDir"]:
                    raise DavRefusal(errno.ENOTDIR, f"{rel} is a file")
                continue
            name = path.rsplit("/", 1)[-1]
            if name:
                result.append(entry_build(name, entry["isDir"], entry["size"], entry["mtimeMs"]))
        return result

    def open_read(self, rel, offset=0):
        header = {"Range": f"bytes={int(offset)}-"} if offset else {}
        status, reason, _header, answer, conn = self.host.request("GET", self.full(rel), header, is_stream=True, what=rel)
        if status in (200, 206):
            return DavReadStream(self.host, answer, conn, skip=int(offset) if offset and status == 200 else 0)
        self.host.drain(answer, conn)
        if status == 416:
            return EmptyStream()
        raise status_error(status, rel, reason)

    # ----------------------------------------------------------------- write

    def expect(self, found, ok_list, what):
        status, reason = found[0], found[1]
        if status not in ok_list:
            raise status_error(status, what, reason)

    def mkdir(self, rel):
        part_list = rel_part_list(rel)
        status = self.host.request("MKCOL", self.full(rel, True), what=rel)[0]
        if status in (201, 200, 204):
            return
        # the folders above it that are missing, from the top; one that is there answers 405
        for count in range(1, len(part_list) + 1 if status != 405 else 0):
            found = self.host.request("MKCOL", self.full("/".join(part_list[:count]), True), what=rel)
            if found[0] not in (201, 200, 204, 405, 301, 409):
                raise status_error(found[0], rel, found[1])
        made = self.stat(rel)
        if made is None or not made["isDir"]:
            raise DavRefusal(errno.EEXIST if made is not None else errno.EACCES, f"{rel}: the server made no folder there")

    def move(self, rel_old, address_new, is_over):
        found = self.host.request("MOVE", self.full(rel_old), {"Destination": address_new, "Overwrite": "T" if is_over else "F"}, what=rel_old)
        self.expect(found, (201, 204, 200), rel_old)

    def rename(self, rel_old, rel_new):
        if self.stat(rel_old) is None:
            raise AgentError(CODE_NOT_FOUND, f"{rel_old} is not there", {"reason": REASON_ENTRY_MISSING})
        is_case = is_case_rename(rel_old, rel_new)
        if not is_case and self.stat(rel_new) is not None:
            raise AgentError(CODE_REFUSED, f"something is at {rel_new} already", {"reason": REASON_TARGET_EXISTS, "path": rel_new})
        if is_case:
            temp = rel_join(rel_parent(rel_old), temp_name_of(rel_name(rel_old)))
            self.move(rel_old, self.address(temp), False)
            self.move(temp, self.address(rel_new), False)
        else:
            self.move(rel_old, self.address(rel_new), False)

    def rename_to(self, rel, access_dst, rel_dst):
        """a thing moved to a place of another drive of the same server (is_same_volume): one MOVE."""
        self.move(rel, access_dst.address(rel_dst), False)

    def write_stream(self, rel, part_iter, progress=None, size=None):
        temp = rel_join(rel_parent(rel), temp_name_of(rel_name(rel)))
        self.host.account_ensure()
        source = {}

        def parts():
            iterator = iter(part_iter)
            while True:
                try:
                    part = next(iterator)
                except StopIteration:
                    return
                except BaseException as error:
                    # what the parts raise (the file they come from, a job cancelled) is said as it is
                    source["error"] = error
                    raise
                yield bytes(part)
                if progress:
                    progress(len(part))

        header = {"Content-Type": "application/octet-stream"}
        if size is not None:
            # the length said ahead: a server may refuse a body in chunks
            header["Content-Length"] = str(int(size))
        try:
            found = self.host.request("PUT", self.full(temp), header, parts() if size is None or size > 0 else b"", what=rel)
            if found[0] == 411:
                raise unreached_error(f"{rel}: the server takes no file whose length is not said ahead", DETAIL_FAILED)
            self.expect(found, (201, 204, 200), rel)
            self.move(temp, self.address(rel), True)
        except BaseException:
            try:
                self.host.request("DELETE", self.full(temp))
            except Exception:  # noqa: BLE001  nothing was left, or the server is away
                pass
            if source.get("error") is not None:
                raise source["error"] from None
            raise

    def remove(self, rel):
        self.expect(self.host.request("DELETE", self.full(rel), what=rel), (204, 200, 202), rel)

    def rmdir(self, rel):
        # DELETE of a folder removes what it holds: only an empty one is removed here
        if self.list(rel):
            raise DavRefusal(errno.ENOTEMPTY, f"{rel} is not empty")
        self.expect(self.host.request("DELETE", self.full(rel, True), what=rel), (204, 200, 202), rel)

    def copy_file(self, rel_src, access_dst, rel_dst, progress=None, is_cancelled=None):
        """on one server the server copies the file itself (nothing passes through the agent); a
        server that cannot is copied part by part."""
        if self.is_same_volume(access_dst):
            found = self.host.request("COPY", self.full(rel_src), {"Destination": access_dst.address(rel_dst), "Overwrite": "T", "Depth": "0"}, what=rel_src)
            if found[0] in (201, 204, 200):
                return
            if found[0] in (401, 403, 404, 507):
                raise status_error(found[0], rel_src, found[1])
        super().copy_file(rel_src, access_dst, rel_dst, progress, is_cancelled)
