# a small webdav server over a folder of this machine, with an account (basic authentication):
# what test.py asks a webdav connection of, so that a connection of a kind other than smb is
# exercised whole (the provider, the agent, its webdav access) without anything installed.
# it answers what the access of the agent asks and no more: PROPFIND (depth 0 and 1), GET (with
# Range), PUT (a length said ahead, or chunks), MKCOL, MOVE, COPY, DELETE.
#
#   webdav_start(folder, user, password) -> (server, url)      server.shutdown() ends it
#
# it is no server to keep anything behind: one account, no lock, no tls.

import base64
import email.utils
import os
import shutil
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit
from xml.sax.saxutils import escape

PREFIX = "/dav"


def handler_make(folder, user, password):
    token = "Basic " + base64.b64encode(f"{user}:{password}".encode("utf-8")).decode("ascii")

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):  # noqa: A002
            pass

        def answer(self, status, body=b"", header_by_name=None):
            self.send_response(status)
            for name, value in (header_by_name or {}).items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def body_read(self):
            if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
                part_list = []
                while True:
                    size = int(self.rfile.readline().split(b";")[0].strip() or b"0", 16)
                    if not size:
                        self.rfile.readline()
                        break
                    part_list.append(self.rfile.read(size))
                    self.rfile.readline()
                return b"".join(part_list)
            return self.rfile.read(int(self.headers.get("Content-Length") or 0))

        def local(self, path=None):
            """the path of a request -> the path on this machine, or None for one that is not below the folder."""
            rel = unquote(urlsplit(self.path if path is None else path).path)
            if not (rel == PREFIX or rel.startswith(PREFIX + "/")):
                return None
            part_list = [part for part in rel[len(PREFIX):].split("/") if part]
            if any(part in (".", "..") for part in part_list):
                return None
            return os.path.join(folder, *part_list)

        def begin(self, is_body_read=True):
            """the account checked and the body read -> the local path, or None when the request was answered."""
            body = self.body_read() if is_body_read else b""
            if self.headers.get("Authorization") != token:
                self.answer(401, b"", {"WWW-Authenticate": 'Basic realm="sample"'})
                return None, body
            path = self.local()
            if path is None:
                self.answer(404)
            return path, body

        def prop(self, path, href):
            found = os.stat(path)
            is_dir = os.path.isdir(path)
            return (
                f"<D:response><D:href>{escape(quote(href))}</D:href><D:propstat><D:prop>"
                f"<D:resourcetype>{'<D:collection/>' if is_dir else ''}</D:resourcetype>"
                + ("" if is_dir else f"<D:getcontentlength>{found.st_size}</D:getcontentlength>")
                + f"<D:getlastmodified>{email.utils.formatdate(found.st_mtime, usegmt=True)}</D:getlastmodified>"
                "</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>"
            )

        def do_PROPFIND(self):  # noqa: N802
            path, _body = self.begin()
            if path is None:
                return
            if not os.path.exists(path):
                return self.answer(404)
            href = unquote(urlsplit(self.path).path).rstrip("/")
            part_list = [self.prop(path, href + ("/" if os.path.isdir(path) else ""))]
            if self.headers.get("Depth") == "1" and os.path.isdir(path):
                for name in sorted(os.listdir(path)):
                    child = os.path.join(path, name)
                    part_list.append(self.prop(child, f"{href}/{name}" + ("/" if os.path.isdir(child) else "")))
            body = ('<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">' + "".join(part_list) + "</D:multistatus>").encode("utf-8")
            self.answer(207, body, {"Content-Type": "application/xml; charset=utf-8"})

        def do_GET(self):  # noqa: N802
            path, _body = self.begin()
            if path is None:
                return
            if not os.path.isfile(path):
                return self.answer(404)
            with open(path, "rb") as file:
                data = file.read()
            given = self.headers.get("Range") or ""
            if given.startswith("bytes=") and given.endswith("-"):
                offset = int(given[6:-1])
                if offset >= len(data):
                    return self.answer(416)
                return self.answer(206, data[offset:], {"Content-Range": f"bytes {offset}-{len(data) - 1}/{len(data)}"})
            self.answer(200, data)

        def do_PUT(self):  # noqa: N802
            path, body = self.begin()
            if path is None:
                return
            if not os.path.isdir(os.path.dirname(path)):
                return self.answer(409)
            is_new = not os.path.exists(path)
            with open(path, "wb") as file:
                file.write(body)
            self.answer(201 if is_new else 204)

        def do_MKCOL(self):  # noqa: N802
            path, _body = self.begin()
            if path is None:
                return
            if os.path.exists(path):
                return self.answer(405)
            if not os.path.isdir(os.path.dirname(path)):
                return self.answer(409)
            os.mkdir(path)
            self.answer(201)

        def carry(self, is_move):
            path, _body = self.begin()
            if path is None:
                return
            target = self.local(self.headers.get("Destination") or "")
            if target is None or not os.path.exists(path):
                return self.answer(404)
            is_there = os.path.exists(target)
            if is_there and (self.headers.get("Overwrite") or "T").upper() == "F":
                return self.answer(412)
            if is_there:
                shutil.rmtree(target) if os.path.isdir(target) else os.remove(target)
            if is_move:
                os.rename(path, target)
            elif os.path.isdir(path):
                shutil.copytree(path, target)
            else:
                shutil.copyfile(path, target)
            self.answer(204 if is_there else 201)

        def do_MOVE(self):  # noqa: N802
            self.carry(True)

        def do_COPY(self):  # noqa: N802
            self.carry(False)

        def do_DELETE(self):  # noqa: N802
            path, _body = self.begin()
            if path is None:
                return
            if not os.path.exists(path):
                return self.answer(404)
            shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
            self.answer(204)

    return Handler


def webdav_start(folder, user, password):
    """the server started on a free port of the loopback address -> (server, the address of its root)."""
    class Server(ThreadingHTTPServer):
        def handle_error(self, request, client_address):
            # whoever asked let go of its connection (a part of a file was all it wanted): nothing to say
            pass

    server = Server(("127.0.0.1", 0), handler_make(str(folder), user, password))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, name="sample-webdav", daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}{PREFIX}"
