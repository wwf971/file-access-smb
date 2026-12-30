# the connections of the agent: how it reaches a storage (an address, an account), by kind.
# design: ../doc/file-remote-agent.md#connections, ../doc/file-remote-data.md#a-connection
#
# A CONNECTION IS A ROW OF THE PROVIDER (its fields, never its secret) AND A COPY THE AGENT KEEPS
# (agent.yaml: connectionList) WITH ITS SECRET, WHICH IS KEPT NOWHERE ELSE. a drive names its
# connection (access.connectionId) and a folder of it; the agent finds the connection in its copy.
#
#   kind     what a drive names   the access              the machine of the agent needs
#   smb      share, path          agent_access.SmbAccess    the library smbprotocol (pip)
#   ftp      path                 agent_access_ftp          nothing (the standard library)
#   webdav   path                 agent_access_webdav       nothing (the standard library)
#   nfs      path                 agent_access_nfs          the library libnfs of its system (apt: libnfs-utils)
#
# START READING HERE:
#   connection_of(spec, config)                the connection an access names (connectionId; the name of a
#                                              place of the version before: location)
#   connection_access(connection, share, path) the access of a folder of it; refused -4 driveUnreached with
#                                              detail notSupported (the machine lacks what the kind needs) or
#                                              secretNeeded (it has an account and no password is kept)
#   connection_check(connection)               its server asked now -> { isReached, message, detail, shareList? }
#   connection_state_fixed(connection)         what is known of it without asking any server, or None
#   connection_forget(connection)              the sessions kept of it let go (it changed, or is removed)
#   capability_all()                           { kind: { isSupported, why } }

from agent_access import SmbAccess, smb_session_forget, unreached_error
from agent_error import CODE_BAD, CODE_NOT_FOUND, AgentError
from file_protocol import (
    ACCESS_FTP,
    ACCESS_NFS,
    ACCESS_SMB,
    ACCESS_WEBDAV,
    CONNECTION_KIND_LIST,
    CONNECTION_NOT_SUPPORTED,
    CONNECTION_SECRET_NEEDED,
    DETAIL_FAILED,
    DETAIL_NOT_SUPPORTED,
    DETAIL_SECRET_NEEDED,
    REASON_CONNECTION_MISSING,
    REASON_LOCATION_UNKNOWN,
    connection_secret_is_needed,
)


def password_of(connection):
    """the password the agent keeps of a connection, or None when none was given."""
    secret = connection.get("secret")
    return str(secret.get("password") or "") if isinstance(secret, dict) and secret.get("password") is not None else None


def capability_get(kind):
    """whether the machine of the agent has what a kind needs -> { isSupported, why }."""
    if kind == ACCESS_SMB:
        try:
            import smbclient  # noqa: F401
        except ImportError:
            return {"isSupported": False, "why": "the agent was installed without the library smbprotocol"}
        return {"isSupported": True, "why": ""}
    if kind == ACCESS_NFS:
        from agent_access_nfs import nfs_capability

        return nfs_capability()
    if kind in (ACCESS_FTP, ACCESS_WEBDAV):
        return {"isSupported": True, "why": ""}
    return {"isSupported": False, "why": f"this agent knows no connection of kind {kind}: it is of an older version"}


def capability_all():
    return {kind: capability_get(kind) for kind in CONNECTION_KIND_LIST}


def connection_of(spec, config):
    """the connection an access names: by its id; by the name of a place of the version before
    (location: an smb connection of that name)."""
    connection_id, location = spec.get("connectionId"), spec.get("location")
    connection = config.connection_get(connection_id)
    if connection is None and location and spec.get("kind") == ACCESS_SMB:
        connection = config.connection_by_location(location)
    if connection is None:
        if connection_id:
            raise AgentError(CODE_NOT_FOUND, f"the agent holds no connection {connection_id}: it was not told of it yet", {"reason": REASON_CONNECTION_MISSING, "connectionId": connection_id})
        if location:
            raise AgentError(CODE_NOT_FOUND, f"the agent knows no network place named {location}", {"reason": REASON_LOCATION_UNKNOWN})
        raise AgentError(CODE_BAD, "an access names its connection (connectionId)")
    if connection.get("kind") != spec.get("kind"):
        raise AgentError(CODE_BAD, f"the connection {connection.get('name')} is of kind {connection.get('kind')}, not {spec.get('kind')}")
    return connection


def connection_state_fixed(connection):
    """what is known of a connection without asking any server: its kind is not supported on this
    machine, or it has an account and no password -> { state, message }, else None."""
    capability = capability_get(connection.get("kind"))
    if not capability["isSupported"]:
        return {"state": CONNECTION_NOT_SUPPORTED, "message": capability["why"]}
    if connection_secret_is_needed(connection) and password_of(connection) is None:
        return {"state": CONNECTION_SECRET_NEEDED, "message": f"the agent holds no password of the account {connection.get('user')}: type it again"}
    return None


def connection_ready_need(connection):
    fixed = connection_state_fixed(connection)
    if fixed is not None:
        raise unreached_error(f"the connection {connection.get('name') or connection.get('connectionId')}: {fixed['message']}", DETAIL_NOT_SUPPORTED if fixed["state"] == CONNECTION_NOT_SUPPORTED else DETAIL_SECRET_NEEDED)


def connection_access(connection, share, path):
    """the access of a folder of a connection (smb: of one of its shares)."""
    connection_ready_need(connection)
    kind, password = connection.get("kind"), password_of(connection) or ""
    if kind == ACCESS_SMB:
        if not str(share or "").strip("/\\ "):
            raise AgentError(CODE_BAD, "a folder of an smb connection names its share")
        access = SmbAccess(connection.get("host"), share, path, connection.get("user") or "", password, connection.get("port") or 445, connection.get("domain") or "", connection.get("name") or "")
        access.connection_id = connection.get("connectionId") or ""
        return access
    if kind == ACCESS_FTP:
        from agent_access_ftp import FtpAccess

        return FtpAccess(connection, password, path)
    if kind == ACCESS_WEBDAV:
        from agent_access_webdav import WebdavAccess

        return WebdavAccess(connection, password, path)
    if kind == ACCESS_NFS:
        from agent_access_nfs import NfsAccess

        return NfsAccess(connection, path)
    raise AgentError(CODE_BAD, f"no such kind of connection: {kind}")


def connection_check(connection):
    """the server of a connection asked now, with a session of its own -> { isReached, message, detail,
    shareList? (smb: the shares the account sees) }. never raises."""
    fixed = connection_state_fixed(connection)
    if fixed is not None:
        return {"isReached": False, "message": fixed["message"], "detail": DETAIL_NOT_SUPPORTED if fixed["state"] == CONNECTION_NOT_SUPPORTED else DETAIL_SECRET_NEEDED}
    kind, password = connection.get("kind"), password_of(connection) or ""
    try:
        if kind == ACCESS_SMB:
            from agent_smb_share import smb_check

            found = smb_check(connection.get("host"), connection.get("port") or 445, connection.get("user") or "", password, connection.get("domain") or "")
        elif kind == ACCESS_FTP:
            from agent_access_ftp import ftp_check

            found = ftp_check(connection, password)
        elif kind == ACCESS_WEBDAV:
            from agent_access_webdav import webdav_check

            found = webdav_check(connection, password)
        else:
            from agent_access_nfs import nfs_check

            found = nfs_check(connection)
    except AgentError as error:
        return {"isReached": False, "message": error.message, "detail": (error.data or {}).get("detail") or DETAIL_FAILED}
    except Exception as error:  # noqa: BLE001
        return {"isReached": False, "message": f"{type(error).__name__}: {error}", "detail": DETAIL_FAILED}
    answer = {"isReached": True, "message": (found or {}).get("shareMessage") or "", "detail": ""}
    if isinstance((found or {}).get("shareList"), list):
        answer["shareList"] = found["shareList"]
    return answer


def connection_forget(connection):
    """the sessions kept of a connection let go: made again, with what it says now, when it is asked next."""
    kind = (connection or {}).get("kind")
    if kind == ACCESS_SMB:
        smb_session_forget()
    elif kind == ACCESS_FTP:
        from agent_access_ftp import ftp_forget

        ftp_forget(connection)
    elif kind == ACCESS_WEBDAV:
        from agent_access_webdav import webdav_forget

        webdav_forget(connection)
    elif kind == ACCESS_NFS:
        from agent_access_nfs import nfs_forget

        nfs_forget(connection)
