# an smb connection looked at now, with a session of its own (never the sessions the drives use):
# whether the host answers and takes the account, and the shares the account sees.
#
#   smb_check(host, port, user, password, domain) -> { shareList: [{ name }] }
#       raises AgentError -4 driveUnreached with data.detail (hostUnreached, accountRefused, …)
#
# the shares are asked of the server service of the host (MS-SRVS NetrShareEnum, level 1) through
# its named pipe srvsvc on the share IPC$: two small messages of dce/rpc (bind, request), written
# here because the library smbprotocol carries smb requests alone. a host that answers the session
# and not the pipe is reached all the same: shareList is then left out.

import struct
import uuid

from agent_access import SMB_TIMEOUT_SEC, smb_detail_of, unreached_error
from agent_error import CODE_NOT_READY, AgentError
from file_protocol import DETAIL_NOT_SUPPORTED, REASON_DRIVE_UNREACHED

# the interface of the server service, version 3.0, and the transfer syntax ndr 2.0 (MS-SRVS 1.9, MS-RPCE)
SRVSVC_UUID = uuid.UUID("4b324fc8-1670-01d3-1278-5a47bf6ee188")
NDR_UUID = uuid.UUID("8a885d04-1ceb-11c9-9fe8-08002b104860")
OPNUM_SHARE_ENUM = 15
PDU_REQUEST, PDU_RESPONSE, PDU_FAULT, PDU_BIND, PDU_BIND_ACK = 0, 2, 3, 11, 12
PFC_FIRST, PFC_LAST = 0x01, 0x02
FRAG_SIZE = 4280
# the low bits of the type of a share: a disk (0); the rest are printers, devices, pipes
SHARE_TYPE_MASK = 0x0FFFFFFF
SHARE_TYPE_DISK = 0
SHARE_COUNT_MAX = 2000


def pdu_header(kind, length, call_id):
    return struct.pack("<BBBB4sHHI", 5, 0, kind, PFC_FIRST | PFC_LAST, b"\x10\x00\x00\x00", length, 0, call_id)


def bind_build(call_id=1):
    body = struct.pack("<HHI", FRAG_SIZE, FRAG_SIZE, 0) + struct.pack("<BBH", 1, 0, 0) + struct.pack("<HBB", 0, 1, 0)
    body += SRVSVC_UUID.bytes_le + struct.pack("<HH", 3, 0) + NDR_UUID.bytes_le + struct.pack("<I", 2)
    return pdu_header(PDU_BIND, 16 + len(body), call_id) + body


def ndr_text(text):
    """a text as ndr carries one: how many characters (three times), utf-16 with its end, padded to four."""
    data = (text + "\x00").encode("utf-16-le")
    count = len(data) // 2
    return struct.pack("<III", count, 0, count) + data + b"\x00" * (-len(data) % 4)


def share_enum_build(host, call_id=2):
    stub = struct.pack("<I", 0x00020000) + ndr_text("\\\\" + host)
    # level 1, a container that holds nothing yet; as many as the server has; no place to go on from
    stub += struct.pack("<IIIII", 1, 1, 0x00020004, 0, 0) + struct.pack("<I", 0xFFFFFFFF) + struct.pack("<I", 0)
    return pdu_header(PDU_REQUEST, 24 + len(stub), call_id) + struct.pack("<IHH", len(stub), 0, OPNUM_SHARE_ENUM) + stub


class NdrReader:
    def __init__(self, data):
        self.data = data
        self.at = 0

    def u32(self):
        value = struct.unpack_from("<I", self.data, self.at)[0]
        self.at += 4
        return value

    def text(self):
        _count_max, _offset, count = self.u32(), self.u32(), self.u32()
        if count > 4096:
            raise ValueError("a text of the answer is too long")
        data = self.data[self.at:self.at + count * 2]
        self.at += count * 2 + (-(count * 2) % 4)
        return data.decode("utf-16-le").rstrip("\x00")


def share_enum_read(stub):
    """the stub of the answer of NetrShareEnum (level 1) -> [(name, type)]."""
    reader = NdrReader(stub)
    level, _switch, container = reader.u32(), reader.u32(), reader.u32()
    if level != 1 or not container:
        return []
    count, buffer = reader.u32(), reader.u32()
    if not buffer or not count:
        return []
    if count > SHARE_COUNT_MAX or reader.u32() < count:
        raise ValueError("the list of shares of the answer is not one")
    head_list = [(reader.u32(), reader.u32(), reader.u32()) for _ in range(count)]
    result = []
    for name_pointer, share_type, remark_pointer in head_list:
        name = reader.text() if name_pointer else ""
        if remark_pointer:
            reader.text()
        result.append((name, share_type))
    return result


def pipe_exchange(pipe, message):
    """one message written to the pipe, its answer read whole (an answer comes in fragments) -> (kind, body)."""
    pipe.write(message, 0)
    body, kind = b"", None
    while True:
        data = pipe.read(0, 8192)
        if len(data) < 16:
            raise ValueError("the pipe answered no message")
        kind, flags, length = data[2], data[3], struct.unpack_from("<H", data, 8)[0]
        while len(data) < length:
            more = pipe.read(0, 8192)
            if not more:
                raise ValueError("the pipe ended in the middle of a message")
            data += more
        body += data[24:length] if kind in (PDU_RESPONSE, PDU_FAULT) else data[16:length]
        if flags & PFC_LAST:
            return kind, body


def share_list_ask(session, host):
    """the disks the account of a session sees, by name."""
    from smbprotocol.open import CreateDisposition, CreateOptions, FilePipePrinterAccessMask, ImpersonationLevel, Open, ShareAccess
    from smbprotocol.tree import TreeConnect

    tree = TreeConnect(session, f"\\\\{host}\\IPC$")
    tree.connect()
    try:
        pipe = Open(tree, "srvsvc")
        pipe.create(
            ImpersonationLevel.Impersonation, FilePipePrinterAccessMask.GENERIC_READ | FilePipePrinterAccessMask.GENERIC_WRITE, 0,
            ShareAccess.FILE_SHARE_READ | ShareAccess.FILE_SHARE_WRITE, CreateDisposition.FILE_OPEN, CreateOptions.FILE_NON_DIRECTORY_FILE,
        )
        try:
            kind, _body = pipe_exchange(pipe, bind_build())
            if kind != PDU_BIND_ACK:
                raise ValueError("the server service refused the bind")
            kind, stub = pipe_exchange(pipe, share_enum_build(host))
            if kind != PDU_RESPONSE:
                raise ValueError("the server service refused the request")
            found = share_enum_read(stub)
        finally:
            pipe.close()
    finally:
        tree.disconnect()
    name_list = [name for name, share_type in found if name and share_type & SHARE_TYPE_MASK == SHARE_TYPE_DISK and not name.endswith("$")]
    return [{"name": name} for name in sorted(dict.fromkeys(name_list), key=str.lower)]


def smb_check(host, port, user, password, domain=""):
    try:
        from smbprotocol.connection import Connection
        from smbprotocol.session import Session
    except ImportError:
        raise AgentError(CODE_NOT_READY, "this agent was installed without smb requests (the library smbprotocol)", {"reason": REASON_DRIVE_UNREACHED, "detail": DETAIL_NOT_SUPPORTED}) from None
    account = (f"{domain}\\{user}" if domain else user) if user else None
    connection = Connection(uuid.uuid4(), str(host), int(port or 445))
    try:
        try:
            connection.connect(timeout=SMB_TIMEOUT_SEC)
            session = Session(connection, username=account, password=password or None, require_encryption=False)
            session.connect()
        except Exception as error:  # noqa: BLE001  the host is away, or the account is refused
            raise unreached_error(f"//{host} was not reached: {type(error).__name__}: {error}", smb_detail_of(error)) from None
        answer = {}
        try:
            answer["shareList"] = share_list_ask(session, str(host))
        except Exception as error:  # noqa: BLE001  a host that does not say its shares is reached all the same
            answer["shareMessage"] = f"the host does not list its shares: {type(error).__name__}: {error}"
        return answer
    finally:
        try:
            connection.disconnect(True)
        except Exception:  # noqa: BLE001
            pass
