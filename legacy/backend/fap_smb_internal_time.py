from __future__ import annotations

import json
import mimetypes
import threading
from contextlib import closing
from io import BytesIO
from typing import Any

from flask import request, send_file
from psycopg import sql
from psycopg.rows import dict_row

from db import create_file_access_point_id, run_in_transaction
from fap_smb_internal import (
    FILE_ACCESS_POINT_ID_RE,
    _create_file_id,
    _get_fap_smb_external,
    _join_path,
    _normalize_file_access_point_smb_external_info,
    _normalize_path,
    _to_text,
)
from login import get_request_user, has_request_permission
from smb_service import smb_connection_manager, split_parent_and_name
from time_file_name import parse_time_file_name
from task_service import (
    TASK_STATUS_FAIL,
    TASK_STATUS_UNDERGOING,
    TASK_TYPE_SMB_INTERNAL_TIME_INITIALIZE,
    TASK_TYPE_SMB_INTERNAL_TIME_NORMALIZE,
    get_task,
    insert_task,
    set_task_result,
    update_task_progress,
)

STORAGE_LAYOUT_YEAR = "year"
STORAGE_LAYOUT_YEAR_MONTH = "year/month"
STORAGE_LAYOUT_YEAR_MONTH_COMPACT_DAY = "yearMonth/day"
STORAGE_LAYOUT_SET = {
    STORAGE_LAYOUT_YEAR,
    STORAGE_LAYOUT_YEAR_MONTH,
    STORAGE_LAYOUT_YEAR_MONTH_COMPACT_DAY,
}
_OPERATION_LOCK_BY_FAP_ID: dict[str, threading.RLock] = {}
_OPERATION_LOCKS_GUARD = threading.Lock()


def _get_operation_lock(file_access_point_id: str):
    normalized_id = _to_text(file_access_point_id).lower()
    with _OPERATION_LOCKS_GUARD:
        operation_lock = _OPERATION_LOCK_BY_FAP_ID.get(normalized_id)
        if operation_lock is None:
            operation_lock = threading.RLock()
            _OPERATION_LOCK_BY_FAP_ID[normalized_id] = operation_lock
        return operation_lock


def _get_file_table_name(file_access_point_id: str):
    normalized_id = _to_text(file_access_point_id).lower()
    if not FILE_ACCESS_POINT_ID_RE.match(normalized_id):
        raise RuntimeError("smb/internal/time fileAccessPointId should only contain lowercase letters, digits, and underscore")
    return f"time_files_{normalized_id}"


def _ensure_file_table(cursor, file_access_point_id: str):
    table_name = _get_file_table_name(file_access_point_id)
    cursor.execute(
        sql.SQL(
            """
            create table if not exists {} (
              fileId text primary key,
              fileName text not null,
              timeText text not null,
              timeAt timestamptz not null,
              timeAtTimezone integer not null,
              nameRest text not null default '',
              filePath text not null,
              fileType text not null default '',
              sizeBytes bigint not null default 0,
              metadata jsonb not null default '{{}}'::jsonb,
              isDeleted boolean not null default false,
              createdAt timestamptz not null default now(),
              createAtTimeZone integer not null default 0,
              updatedAt timestamptz not null default now(),
              updateAtTimeZone integer not null default 0,
              deletedAt timestamptz
            )
            """
        ).format(sql.Identifier(table_name))
    )
    cursor.execute(
        sql.SQL("alter table {} drop constraint if exists {}").format(
            sql.Identifier(table_name),
            sql.Identifier(f"{table_name}_filepath_key"),
        )
    )
    cursor.execute(
        sql.SQL("create unique index if not exists {} on {} (filePath) where isDeleted = false").format(
            sql.Identifier(f"idx_{table_name}_active_path"),
            sql.Identifier(table_name),
        )
    )
    cursor.execute(
        sql.SQL("create index if not exists {} on {} (timeAt, fileId)").format(
            sql.Identifier(f"idx_{table_name}_time"),
            sql.Identifier(table_name),
        )
    )
    cursor.execute(
        sql.SQL("create index if not exists {} on {} (isDeleted, timeAt, fileId)").format(
            sql.Identifier(f"idx_{table_name}_active_time"),
            sql.Identifier(table_name),
        )
    )
    cursor.execute(
        sql.SQL("create index if not exists {} on {} (timeText)").format(
            sql.Identifier(f"idx_{table_name}_time_text"),
            sql.Identifier(table_name),
        )
    )
    return table_name


def _normalize_storage_layout(value: Any):
    layout = _to_text(value) or STORAGE_LAYOUT_YEAR_MONTH
    if layout not in STORAGE_LAYOUT_SET:
        raise RuntimeError(f"unsupported storageLayout: {layout}")
    return layout


def _normalize_fap_body(body: dict[str, Any]):
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    external_info = _normalize_file_access_point_smb_external_info(
        body.get("fileAccessPointSmbExternalInfo")
        or metadata.get("fileAccessPointSmbExternalInfo")
        or {
            "id": body.get("fileAccessPointSmbExternalId") or metadata.get("fileAccessPointSmbExternalId"),
            "name": body.get("fileAccessPointSmbExternalName") or metadata.get("fileAccessPointSmbExternalName"),
        }
    )
    path_root = _normalize_path(body.get("pathRoot") or metadata.get("pathRoot") or "/")
    storage_layout = _normalize_storage_layout(body.get("storageLayout") or metadata.get("storageLayout"))
    metadata_next = dict(metadata)
    metadata_next["fileAccessPointSmbExternalInfo"] = external_info
    metadata_next["pathRoot"] = path_root
    metadata_next["storageLayout"] = storage_layout
    return {
        "name": _to_text(body.get("name")),
        "fileAccessPointSmbExternalInfo": external_info,
        "pathRoot": path_root,
        "metadata": metadata_next,
    }


def _row_to_fap(row):
    file_access_point_id = str(row["fileaccesspointid"])
    return {
        "fileAccessPointId": file_access_point_id,
        "name": str(row["name"] or ""),
        "fileAccessPointType": "smb/internal/time",
        "fileAccessPointSmbExternalInfo": (
            row["fileaccesspointsmbexternalinfo"]
            if isinstance(row["fileaccesspointsmbexternalinfo"], dict)
            else {}
        ),
        "pathRoot": str(row["pathroot"] or "/"),
        "metadata": row["metadata"] if isinstance(row["metadata"], dict) else {},
        "fileTableName": _get_file_table_name(file_access_point_id),
        "sourceType": "database",
        "isDeletable": True,
        "createdAt": str(row["createdat"] or ""),
        "updatedAt": str(row["updatedat"] or ""),
    }


def _row_to_file(row):
    return {
        "fileId": str(row["fileid"]),
        "fileName": str(row["filename"] or ""),
        "timeText": str(row["timetext"] or ""),
        "timeAt": str(row["timeat"] or ""),
        "timeAtTimezone": int(row["timeattimezone"] or 0),
        "nameRest": str(row["namerest"] or ""),
        "filePath": str(row["filepath"] or "").strip("/"),
        "fileType": str(row["filetype"] or ""),
        "sizeBytes": int(row["sizebytes"] or 0),
        "metadata": row["metadata"] if isinstance(row["metadata"], dict) else {},
        "isDeleted": bool(row["isdeleted"]),
        "createdAt": str(row["createdat"] or ""),
        "createAtTimeZone": int(row["createattimezone"] or 0),
        "updatedAt": str(row["updatedat"] or ""),
        "updateAtTimeZone": int(row["updateattimezone"] or 0),
        "deletedAt": str(row["deletedat"] or ""),
    }


def _to_public_file(file_info: dict[str, Any] | None):
    if file_info is None:
        return None
    result = dict(file_info)
    result.pop("filePath", None)
    return result


def _get_fap_by_id(cursor, file_access_point_id: str):
    cursor.execute(
        """
        select fileAccessPointId, name, fileAccessPointSmbExternalInfo, pathRoot, metadata, createdAt, updatedAt
        from smb_internal_time_file_access_point
        where fileAccessPointId = %s
        """,
        (_to_text(file_access_point_id).lower(),),
    )
    row = cursor.fetchone()
    return _row_to_fap(row) if row else None


def _get_fap_data(file_access_point_id: str):
    def action(db):
        with closing(db.cursor(row_factory=dict_row)) as cursor:
            fap = _get_fap_by_id(cursor, file_access_point_id)
            if fap is None:
                raise RuntimeError(f"smb/internal/time file access point not found: {file_access_point_id}")
            return fap

    return run_in_transaction(action)


def _list_faps():
    def action(db):
        with closing(db.cursor(row_factory=dict_row)) as cursor:
            cursor.execute(
                """
                select fileAccessPointId, name, fileAccessPointSmbExternalInfo, pathRoot, metadata, createdAt, updatedAt
                from smb_internal_time_file_access_point
                order by createdAt asc
                """
            )
            return [_row_to_fap(row) for row in cursor.fetchall() or []]

    return run_in_transaction(action)


def _upsert_fap(file_access_point_id: str, fap_data: dict[str, Any]):
    normalized_id = _to_text(file_access_point_id).lower() or create_file_access_point_id()
    if not FILE_ACCESS_POINT_ID_RE.match(normalized_id):
        raise RuntimeError("fileAccessPointId should only contain lowercase letters, digits, and underscore")
    name = _to_text(fap_data.get("name")) or normalized_id

    def action(db):
        with closing(db.cursor(row_factory=dict_row)) as cursor:
            existing_fap = _get_fap_by_id(cursor, normalized_id)
            if existing_fap is not None:
                table_name = _ensure_file_table(cursor, normalized_id)
                cursor.execute(
                    sql.SQL("select count(*) as count from {} where isDeleted = false").format(
                        sql.Identifier(table_name)
                    )
                )
                file_count = int(cursor.fetchone()["count"] or 0)
                is_storage_target_changed = (
                    existing_fap["fileAccessPointSmbExternalInfo"] != fap_data["fileAccessPointSmbExternalInfo"]
                    or existing_fap["pathRoot"] != fap_data["pathRoot"]
                )
                if file_count > 0 and is_storage_target_changed:
                    raise RuntimeError("SMB external target and pathRoot cannot change while managed files exist")
            cursor.execute(
                """
                insert into smb_internal_time_file_access_point(
                    fileAccessPointId, name, fileAccessPointSmbExternalInfo, pathRoot, metadata, updatedAt
                )
                values (%s, %s, %s::jsonb, %s, %s::jsonb, now())
                on conflict (fileAccessPointId) do update set
                    name = excluded.name,
                    fileAccessPointSmbExternalInfo = excluded.fileAccessPointSmbExternalInfo,
                    pathRoot = excluded.pathRoot,
                    metadata = excluded.metadata,
                    updatedAt = now()
                """,
                (
                    normalized_id,
                    name,
                    json.dumps(fap_data["fileAccessPointSmbExternalInfo"]),
                    fap_data["pathRoot"],
                    json.dumps(fap_data["metadata"]),
                ),
            )
            _ensure_file_table(cursor, normalized_id)
            fap = _get_fap_by_id(cursor, normalized_id)
            external_fap = _get_fap_smb_external(fap)
            smb_connection_manager.ensure_dir(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                fap["pathRoot"],
            )
            return fap

    with _get_operation_lock(normalized_id):
        return run_in_transaction(action)


def _delete_fap(file_access_point_id: str):
    normalized_id = _to_text(file_access_point_id).lower()
    if not normalized_id:
        raise RuntimeError("fileAccessPointId is required")

    def action(db):
        with closing(db.cursor()) as cursor:
            cursor.execute(
                """
                select count(*) as count
                from task
                where taskStatus = %s
                  and taskType in (%s, %s)
                  and taskInfo->'operationInfo'->>'fileAccessPointId' = %s
                """,
                (
                    TASK_STATUS_UNDERGOING,
                    TASK_TYPE_SMB_INTERNAL_TIME_INITIALIZE,
                    TASK_TYPE_SMB_INTERNAL_TIME_NORMALIZE,
                    normalized_id,
                ),
            )
            if int(cursor.fetchone()[0] or 0) > 0:
                raise RuntimeError("access point has an undergoing maintenance task")
            cursor.execute(
                "delete from smb_internal_time_file_access_point where fileAccessPointId = %s",
                (normalized_id,),
            )
            if cursor.rowcount != 1:
                raise RuntimeError(f"smb/internal/time file access point not found: {normalized_id}")
            cursor.execute(sql.SQL("drop table if exists {}").format(sql.Identifier(_get_file_table_name(normalized_id))))
            return {"fileAccessPointId": normalized_id}

    with _get_operation_lock(normalized_id):
        return run_in_transaction(action)


def _get_storage_path(file_info: dict[str, Any], storage_layout: str):
    time_text = str(file_info["timeText"])
    year = time_text[:4]
    month = time_text[4:6]
    day = time_text[6:8]
    if storage_layout == STORAGE_LAYOUT_YEAR:
        folder_path = year
    elif storage_layout == STORAGE_LAYOUT_YEAR_MONTH_COMPACT_DAY:
        folder_path = f"{year}{month}/{day}"
    else:
        folder_path = f"{year}/{month}"
    return f"{folder_path}/{file_info['fileName']}"


def _to_external_file_path(fap: dict[str, Any], file_path: str):
    return _join_path(fap["pathRoot"], str(file_path or "").strip("/"))


def _get_file_by_id(cursor, table_name: str, file_id: str, is_include_deleted: bool = False):
    deleted_sql = sql.SQL("") if is_include_deleted else sql.SQL("and isDeleted = false")
    cursor.execute(
        sql.SQL(
            """
            select *
            from {}
            where fileId = %s
            {}
            """
        ).format(sql.Identifier(table_name), deleted_sql),
        (_to_text(file_id),),
    )
    row = cursor.fetchone()
    return _row_to_file(row) if row else None


def _insert_file_row(
    cursor,
    table_name: str,
    file_id: str,
    parsed_name: dict[str, Any],
    file_path: str,
    file_type: str,
    size_bytes: int,
    metadata: dict[str, Any],
    is_ignore_existing_path: bool = False,
):
    conflict_sql = sql.SQL("on conflict do nothing") if is_ignore_existing_path else sql.SQL("")
    cursor.execute(
        sql.SQL(
            """
            insert into {}(
                fileId, fileName, timeText, timeAt, timeAtTimezone, nameRest,
                filePath, fileType, sizeBytes, metadata, updatedAt
            )
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, now())
            {}
            """
        ).format(sql.Identifier(table_name), conflict_sql),
        (
            file_id,
            parsed_name["fileName"],
            parsed_name["timeText"],
            parsed_name["timeAt"],
            parsed_name["timeAtTimezone"],
            parsed_name["nameRest"],
            str(file_path).strip("/"),
            file_type,
            int(size_bytes or 0),
            json.dumps(metadata or {}),
        ),
    )
    return cursor.rowcount == 1


def _scan_files_recursive(external_fap: dict[str, Any], root_path: str):
    external_id = str(external_fap["fileAccessPointId"])
    metadata = external_fap["metadata"]
    folder_stack = [(_normalize_path(root_path), "")]
    while folder_stack:
        folder_path, relative_folder = folder_stack.pop()
        for item in smb_connection_manager.list_dir(external_id, metadata, folder_path):
            item_path = _join_path(folder_path, item["name"])
            relative_path = f"{relative_folder}/{item['name']}".strip("/")
            if item["isDirectory"]:
                folder_stack.append((item_path, relative_path))
            else:
                yield {
                    "fileName": item["name"],
                    "filePath": relative_path,
                    "sizeBytes": int(item.get("sizeBytes") or 0),
                }


def _get_request_user_id():
    user = get_request_user()
    return _to_text(user.get("username") if user else "")


def _update_long_task_progress(task_id: str, message: str, item_count_done: int, item_count_total: int = 0):
    update_task_progress(
        task_id,
        TASK_STATUS_UNDERGOING,
        message,
        {
            "itemCountDone": item_count_done,
            "itemCountTotal": item_count_total,
        },
    )


def _is_task_running(task_id: str):
    task = get_task(task_id)
    return bool(task and int(task.get("taskStatus") or 0) == TASK_STATUS_UNDERGOING)


def _fail_task_if_running(task_id: str, error: Exception):
    if _is_task_running(task_id):
        update_task_progress(task_id, TASK_STATUS_FAIL, str(error))


def _run_initialize_task(task_id: str):
    task = get_task(task_id)
    if not task:
        return
    operation_info = task["taskInfo"].get("operationInfo") or {}
    file_access_point_id = _to_text(operation_info.get("fileAccessPointId")).lower()
    is_dry_run = operation_info.get("isDryRun") is True
    count_scanned = 0
    count_valid = 0
    count_inserted = 0
    count_existing = 0
    count_invalid = 0
    operation_lock = _get_operation_lock(file_access_point_id)
    operation_lock.acquire()
    try:
        fap = _get_fap_data(file_access_point_id)
        external_fap = _get_fap_smb_external(fap)
        for scanned in _scan_files_recursive(external_fap, fap["pathRoot"]):
            task_current = get_task(task_id)
            if not task_current or int(task_current["taskStatus"]) != TASK_STATUS_UNDERGOING:
                return
            count_scanned += 1
            try:
                parsed_name = parse_time_file_name(scanned["fileName"])
                count_valid += 1
            except RuntimeError:
                count_invalid += 1
                parsed_name = None
            if parsed_name is not None:
                def action(db):
                    with closing(db.cursor(row_factory=dict_row)) as cursor:
                        if _get_fap_by_id(cursor, file_access_point_id) is None:
                            raise RuntimeError(f"smb/internal/time file access point not found: {file_access_point_id}")
                        table_name = _ensure_file_table(cursor, file_access_point_id)
                        cursor.execute(
                            sql.SQL("select 1 from {} where filePath = %s and isDeleted = false").format(
                                sql.Identifier(table_name)
                            ),
                            (scanned["filePath"],),
                        )
                        if cursor.fetchone() is not None:
                            return "existing"
                        if is_dry_run:
                            return "new"
                        return _insert_file_row(
                            cursor,
                            table_name,
                            _create_file_id(),
                            parsed_name,
                            scanned["filePath"],
                            mimetypes.guess_type(scanned["fileName"])[0] or "",
                            scanned["sizeBytes"],
                            {},
                            is_ignore_existing_path=True,
                        ) and "inserted" or "existing"

                insert_status = run_in_transaction(action)
                if insert_status == "inserted":
                    count_inserted += 1
                elif insert_status == "existing":
                    count_existing += 1
            if count_scanned % 50 == 0:
                _update_long_task_progress(task_id, f"scanned {count_scanned} file(s)", count_scanned)
        result_info = {
            "fileAccessPointId": file_access_point_id,
            "isDryRun": is_dry_run,
            "countScanned": count_scanned,
            "countValid": count_valid,
            "countInserted": count_inserted,
            "countExisting": count_existing,
            "countInvalid": count_invalid,
        }
        if _is_task_running(task_id):
            set_task_result(
                task_id,
                f"initialize success: {count_inserted} inserted, {count_invalid} invalid",
                result_info,
                {"itemCountDone": count_scanned, "itemCountTotal": count_scanned},
            )
    except Exception as error:
        _fail_task_if_running(task_id, error)
    finally:
        operation_lock.release()


def _run_normalize_task(task_id: str):
    task = get_task(task_id)
    if not task:
        return
    operation_info = task["taskInfo"].get("operationInfo") or {}
    file_access_point_id = _to_text(operation_info.get("fileAccessPointId")).lower()
    storage_layout = _normalize_storage_layout(operation_info.get("storageLayout"))
    is_dry_run = operation_info.get("isDryRun") is True
    count_checked = 0
    count_changed = 0
    operation_lock = _get_operation_lock(file_access_point_id)
    operation_lock.acquire()
    try:
        fap = _get_fap_data(file_access_point_id)
        external_fap = _get_fap_smb_external(fap)

        def load_action(db):
            with closing(db.cursor(row_factory=dict_row)) as cursor:
                table_name = _ensure_file_table(cursor, file_access_point_id)
                cursor.execute(
                    sql.SQL("select * from {} where isDeleted = false order by timeAt asc, fileId asc").format(
                        sql.Identifier(table_name)
                    )
                )
                return [_row_to_file(row) for row in cursor.fetchall() or []]

        file_list = run_in_transaction(load_action)
        for file_info in file_list:
            task_current = get_task(task_id)
            if not task_current or int(task_current["taskStatus"]) != TASK_STATUS_UNDERGOING:
                return
            count_checked += 1
            file_path_next = _get_storage_path(file_info, storage_layout)
            if file_path_next != file_info["filePath"]:
                count_changed += 1
            if file_path_next != file_info["filePath"] and not is_dry_run:
                source_external = _to_external_file_path(fap, file_info["filePath"])
                target_external = _to_external_file_path(fap, file_path_next)
                target_folder, _target_name = split_parent_and_name(target_external)
                smb_connection_manager.ensure_dir(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    target_folder,
                )
                smb_connection_manager.move_file(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    source_external,
                    target_external,
                )

                def update_action(db):
                    with closing(db.cursor()) as cursor:
                        cursor.execute(
                            sql.SQL("update {} set filePath = %s, updatedAt = now() where fileId = %s").format(
                                sql.Identifier(_get_file_table_name(file_access_point_id))
                            ),
                            (file_path_next, file_info["fileId"]),
                        )

                try:
                    run_in_transaction(update_action)
                except Exception:
                    smb_connection_manager.move_file(
                        str(external_fap["fileAccessPointId"]),
                        external_fap["metadata"],
                        target_external,
                        source_external,
                    )
                    raise
            if count_checked % 50 == 0:
                _update_long_task_progress(
                    task_id,
                    f"checked {count_checked}/{len(file_list)} file(s)",
                    count_checked,
                    len(file_list),
                )
        if not is_dry_run and _is_task_running(task_id):
            def metadata_action(db):
                with closing(db.cursor()) as cursor:
                    cursor.execute(
                        """
                        update smb_internal_time_file_access_point
                        set metadata = jsonb_set(metadata, '{storageLayout}', %s::jsonb), updatedAt = now()
                        where fileAccessPointId = %s
                        """,
                        (json.dumps(storage_layout), file_access_point_id),
                    )

            run_in_transaction(metadata_action)
        if _is_task_running(task_id):
            set_task_result(
                task_id,
                f"normalize success: {count_changed} path(s) {'planned' if is_dry_run else 'changed'}",
                {
                    "fileAccessPointId": file_access_point_id,
                    "storageLayout": storage_layout,
                    "isDryRun": is_dry_run,
                    "countChecked": count_checked,
                    "countChanged": count_changed,
                },
                {"itemCountDone": count_checked, "itemCountTotal": len(file_list)},
            )
    except Exception as error:
        _fail_task_if_running(task_id, error)
    finally:
        operation_lock.release()


def _submit_background_task(task_type: int, operation_info: dict[str, Any]):
    if task_type == TASK_TYPE_SMB_INTERNAL_TIME_INITIALIZE:
        worker = _run_initialize_task
        submit_text = "initialize submitted"
    elif task_type == TASK_TYPE_SMB_INTERNAL_TIME_NORMALIZE:
        worker = _run_normalize_task
        submit_text = "normalize submitted"
    else:
        raise RuntimeError(f"unsupported taskType: {task_type}")
    task = insert_task(task_type, _get_request_user_id(), operation_info, submit_text)
    threading.Thread(target=worker, args=(task["taskId"],), daemon=True).start()
    return task


def register_fap_smb_internal_time_routes(app, make_json_response):
    @app.get("/fap-smb-internal-time/list")
    @app.post("/fap-smb-internal-time/list")
    def fap_list():
        if not has_request_permission("R"):
            return make_json_response(-1, message="read permission required"), 403
        try:
            items = _list_faps()
            return make_json_response(0, data={"items": items, "count": len(items)})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 500

    @app.post("/fap-smb-internal-time/create")
    def fap_create():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        try:
            return make_json_response(0, data=_upsert_fap("", _normalize_fap_body(request.get_json(silent=True) or {})))
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.post("/fap-smb-internal-time/update")
    def fap_update():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        if not file_access_point_id:
            return make_json_response(-1, message="fileAccessPointId is required"), 400
        try:
            return make_json_response(0, data=_upsert_fap(file_access_point_id, _normalize_fap_body(body)))
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.post("/fap-smb-internal-time/delete")
    def fap_delete():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        try:
            return make_json_response(0, data=_delete_fap((request.get_json(silent=True) or {}).get("fileAccessPointId")))
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.get("/fap-smb-internal-time/file/list")
    @app.post("/fap-smb-internal-time/file/list")
    def file_list():
        if not has_request_permission("R"):
            return make_json_response(-1, message="read permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId") or request.args.get("fileAccessPointId")).lower()
        page_index = max(0, int(body.get("pageIndex") or request.args.get("pageIndex") or 0))
        page_size = max(1, min(200, int(body.get("pageSize") or request.args.get("pageSize") or 50)))
        time_start_text = _to_text(body.get("timeStart") or request.args.get("timeStart"))
        time_end_text = _to_text(body.get("timeEnd") or request.args.get("timeEnd"))
        try:
            time_start = parse_time_file_name(time_start_text)["timeAt"] if time_start_text else None
            time_end = parse_time_file_name(time_end_text)["timeAt"] if time_end_text else None

            def action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    if _get_fap_by_id(cursor, file_access_point_id) is None:
                        raise RuntimeError(f"smb/internal/time file access point not found: {file_access_point_id}")
                    table_name = _ensure_file_table(cursor, file_access_point_id)
                    where_parts = [sql.SQL("isDeleted = false")]
                    params: list[Any] = []
                    if time_start is not None:
                        where_parts.append(sql.SQL("timeAt >= %s"))
                        params.append(time_start)
                    if time_end is not None:
                        where_parts.append(sql.SQL("timeAt <= %s"))
                        params.append(time_end)
                    where_sql = sql.SQL(" and ").join(where_parts)
                    cursor.execute(
                        sql.SQL("select count(*) as count from {} where {}").format(
                            sql.Identifier(table_name),
                            where_sql,
                        ),
                        params,
                    )
                    total_count = int(cursor.fetchone()["count"] or 0)
                    cursor.execute(
                        sql.SQL(
                            "select * from {} where {} order by timeAt desc, fileId desc limit %s offset %s"
                        ).format(sql.Identifier(table_name), where_sql),
                        [*params, page_size, page_index * page_size],
                    )
                    return {
                        "fileAccessPointId": file_access_point_id,
                        "items": [_to_public_file(_row_to_file(row)) for row in cursor.fetchall() or []],
                        "totalCount": total_count,
                        "pageIndex": page_index,
                        "pageSize": page_size,
                    }

            return make_json_response(0, data=run_in_transaction(action))
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.post("/fap-smb-internal-time/file/nearby")
    def file_nearby():
        if not has_request_permission("R"):
            return make_json_response(-1, message="read permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        file_id = _to_text(body.get("fileId"))
        previous_count = max(0, min(100, int(body.get("previousCount") or 10)))
        next_count = max(0, min(100, int(body.get("nextCount") or 10)))
        try:
            def action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    table_name = _ensure_file_table(cursor, file_access_point_id)
                    current = _get_file_by_id(cursor, table_name, file_id)
                    if current is None:
                        raise RuntimeError(f"file not found: {file_id}")
                    cursor.execute(
                        sql.SQL(
                            """
                            select * from {}
                            where isDeleted = false and (timeAt, fileId) < (%s, %s)
                            order by timeAt desc, fileId desc limit %s
                            """
                        ).format(sql.Identifier(table_name)),
                        (current["timeAt"], current["fileId"], previous_count),
                    )
                    previous_items = [_to_public_file(_row_to_file(row)) for row in cursor.fetchall() or []]
                    cursor.execute(
                        sql.SQL(
                            """
                            select * from {}
                            where isDeleted = false and (timeAt, fileId) > (%s, %s)
                            order by timeAt asc, fileId asc limit %s
                            """
                        ).format(sql.Identifier(table_name)),
                        (current["timeAt"], current["fileId"], next_count),
                    )
                    return {
                        "current": _to_public_file(current),
                        "previousItems": previous_items,
                        "nextItems": [_to_public_file(_row_to_file(row)) for row in cursor.fetchall() or []],
                    }

            return make_json_response(0, data=run_in_transaction(action))
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.post("/fap-smb-internal-time/file/upload")
    def file_upload():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        operation_lock = None
        try:
            file_access_point_id = _to_text(request.form.get("fileAccessPointId")).lower()
            file_obj = request.files.get("file")
            if not file_access_point_id or file_obj is None:
                raise RuntimeError("fileAccessPointId and file are required")
            operation_lock = _get_operation_lock(file_access_point_id)
            operation_lock.acquire()
            parsed_name = parse_time_file_name(request.form.get("fileName") or file_obj.filename)
            file_bytes = file_obj.read()
            file_type = _to_text(request.form.get("fileType")) or mimetypes.guess_type(parsed_name["fileName"])[0] or ""
            metadata_text = _to_text(request.form.get("metadata"))
            metadata = json.loads(metadata_text) if metadata_text else {}
            if not isinstance(metadata, dict):
                raise RuntimeError("metadata should be an object")
            fap = _get_fap_data(file_access_point_id)
            external_fap = _get_fap_smb_external(fap)
            storage_layout = _normalize_storage_layout(fap["metadata"].get("storageLayout"))
            file_info_for_path = {**parsed_name}
            file_path = _get_storage_path(file_info_for_path, storage_layout)
            external_path = _to_external_file_path(fap, file_path)
            folder_path, _name = split_parent_and_name(external_path)
            smb_connection_manager.ensure_dir(str(external_fap["fileAccessPointId"]), external_fap["metadata"], folder_path)
            smb_connection_manager.write_new_file_bytes(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                folder_path,
                parsed_name["fileName"],
                file_bytes,
            )
            file_id = _create_file_id()

            def action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    table_name = _ensure_file_table(cursor, file_access_point_id)
                    _insert_file_row(
                        cursor, table_name, file_id, parsed_name, file_path, file_type, len(file_bytes), metadata
                    )
                    return _get_file_by_id(cursor, table_name, file_id)

            try:
                file_info = run_in_transaction(action)
            except Exception:
                smb_connection_manager.remove_file(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    external_path,
                )
                raise
            return make_json_response(0, data={"file": _to_public_file(file_info)})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
        finally:
            if operation_lock is not None:
                operation_lock.release()

    @app.get("/fap-smb-internal-time/file/download")
    @app.post("/fap-smb-internal-time/file/download")
    def file_download():
        if not has_request_permission("R"):
            return make_json_response(-1, message="read permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId") or request.args.get("fileAccessPointId")).lower()
        file_id = _to_text(body.get("fileId") or request.args.get("fileId"))
        operation_lock = _get_operation_lock(file_access_point_id)
        operation_lock.acquire()
        try:
            def action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    fap = _get_fap_by_id(cursor, file_access_point_id)
                    if fap is None:
                        raise RuntimeError(f"smb/internal/time file access point not found: {file_access_point_id}")
                    file_info = _get_file_by_id(cursor, _get_file_table_name(file_access_point_id), file_id)
                    if file_info is None:
                        raise RuntimeError(f"file not found: {file_id}")
                    external_fap = _get_fap_smb_external(fap)
                    file_bytes = smb_connection_manager.read_file_bytes(
                        str(external_fap["fileAccessPointId"]),
                        external_fap["metadata"],
                        _to_external_file_path(fap, file_info["filePath"]),
                    )
                    return file_info, file_bytes

            file_info, file_bytes = run_in_transaction(action)
            return send_file(
                BytesIO(file_bytes),
                as_attachment=True,
                download_name=file_info["fileName"],
                mimetype=file_info["fileType"] or "application/octet-stream",
            )
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
        finally:
            operation_lock.release()

    @app.post("/fap-smb-internal-time/file/replace")
    def file_replace():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        operation_lock = None
        try:
            file_access_point_id = _to_text(request.form.get("fileAccessPointId")).lower()
            file_id = _to_text(request.form.get("fileId"))
            file_obj = request.files.get("file")
            if not file_access_point_id or not file_id or file_obj is None:
                raise RuntimeError("fileAccessPointId, fileId, and file are required")
            operation_lock = _get_operation_lock(file_access_point_id)
            operation_lock.acquire()
            file_bytes = file_obj.read()
            fap = _get_fap_data(file_access_point_id)
            external_fap = _get_fap_smb_external(fap)

            def load_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    file_info = _get_file_by_id(cursor, _get_file_table_name(file_access_point_id), file_id)
                    if file_info is None:
                        raise RuntimeError(f"file not found: {file_id}")
                    return file_info

            file_info = run_in_transaction(load_action)
            file_path_external = _to_external_file_path(fap, file_info["filePath"])
            file_bytes_before = smb_connection_manager.read_file_bytes(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                file_path_external,
            )
            smb_connection_manager.write_file_bytes(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                file_path_external,
                file_bytes,
            )

            def update_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    table_name = _get_file_table_name(file_access_point_id)
                    cursor.execute(
                        sql.SQL(
                            "update {} set sizeBytes = %s, updatedAt = now() where fileId = %s and isDeleted = false"
                        ).format(
                            sql.Identifier(table_name)
                        ),
                        (len(file_bytes), file_id),
                    )
                    if cursor.rowcount != 1:
                        raise RuntimeError(f"active file not found: {file_id}")
                    return _get_file_by_id(cursor, table_name, file_id)

            try:
                file_next = run_in_transaction(update_action)
            except Exception:
                smb_connection_manager.write_file_bytes(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    file_path_external,
                    file_bytes_before,
                )
                raise
            return make_json_response(0, data={"file": _to_public_file(file_next)})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
        finally:
            if operation_lock is not None:
                operation_lock.release()

    @app.post("/fap-smb-internal-time/file/name-rest/update")
    def file_name_rest_update():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        file_id = _to_text(body.get("fileId"))
        name_rest = str(body.get("nameRest") or "")
        if "/" in name_rest or "\\" in name_rest:
            return make_json_response(-1, message="nameRest cannot include path separator"), 400
        operation_lock = _get_operation_lock(file_access_point_id)
        operation_lock.acquire()
        try:
            fap = _get_fap_data(file_access_point_id)
            external_fap = _get_fap_smb_external(fap)

            def load_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    file_info = _get_file_by_id(cursor, _get_file_table_name(file_access_point_id), file_id)
                    if file_info is None:
                        raise RuntimeError(f"file not found: {file_id}")
                    return file_info

            file_info = run_in_transaction(load_action)
            file_name_next = f"{file_info['timeText']}{name_rest}"
            parsed_next = parse_time_file_name(file_name_next)
            folder_relative = file_info["filePath"].rsplit("/", 1)[0] if "/" in file_info["filePath"] else ""
            file_path_next = f"{folder_relative}/{file_name_next}".strip("/")
            source_external = _to_external_file_path(fap, file_info["filePath"])
            target_external = _to_external_file_path(fap, file_path_next)
            if source_external != target_external:
                smb_connection_manager.move_file(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    source_external,
                    target_external,
                )

            def update_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    table_name = _get_file_table_name(file_access_point_id)
                    cursor.execute(
                        sql.SQL(
                            """
                            update {} set fileName = %s, nameRest = %s, filePath = %s, updatedAt = now()
                            where fileId = %s and isDeleted = false
                            """
                        ).format(sql.Identifier(table_name)),
                        (parsed_next["fileName"], parsed_next["nameRest"], file_path_next, file_id),
                    )
                    return _get_file_by_id(cursor, table_name, file_id)

            try:
                file_next = run_in_transaction(update_action)
            except Exception:
                if source_external != target_external:
                    smb_connection_manager.move_file(
                        str(external_fap["fileAccessPointId"]),
                        external_fap["metadata"],
                        target_external,
                        source_external,
                    )
                raise
            return make_json_response(0, data={"file": _to_public_file(file_next)})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
        finally:
            operation_lock.release()

    @app.post("/fap-smb-internal-time/file/delete")
    def file_delete():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        file_id = _to_text(body.get("fileId"))
        operation_lock = _get_operation_lock(file_access_point_id)
        operation_lock.acquire()
        try:
            fap = _get_fap_data(file_access_point_id)
            external_fap = _get_fap_smb_external(fap)

            def load_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    file_info = _get_file_by_id(cursor, _get_file_table_name(file_access_point_id), file_id)
                    if file_info is None:
                        raise RuntimeError(f"file not found: {file_id}")
                    return file_info

            file_info = run_in_transaction(load_action)
            file_path_external = _to_external_file_path(fap, file_info["filePath"])
            file_bytes_before = smb_connection_manager.read_file_bytes(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                file_path_external,
            )
            smb_connection_manager.remove_file(
                str(external_fap["fileAccessPointId"]),
                external_fap["metadata"],
                file_path_external,
            )

            def delete_action(db):
                with closing(db.cursor(row_factory=dict_row)) as cursor:
                    table_name = _get_file_table_name(file_access_point_id)
                    cursor.execute(
                        sql.SQL(
                            """
                            update {} set isDeleted = true, deletedAt = now(), updatedAt = now()
                            where fileId = %s and isDeleted = false
                            """
                        ).format(sql.Identifier(table_name)),
                        (file_id,),
                    )
                    if cursor.rowcount != 1:
                        raise RuntimeError(f"active file not found: {file_id}")
                    return _get_file_by_id(cursor, table_name, file_id, is_include_deleted=True)

            try:
                file_deleted = run_in_transaction(delete_action)
            except Exception:
                smb_connection_manager.write_file_bytes(
                    str(external_fap["fileAccessPointId"]),
                    external_fap["metadata"],
                    file_path_external,
                    file_bytes_before,
                )
                raise
            return make_json_response(0, data={"file": _to_public_file(file_deleted)})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
        finally:
            operation_lock.release()

    @app.post("/fap-smb-internal-time/file/initialize")
    def file_initialize():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        try:
            _get_fap_data(file_access_point_id)
            task = _submit_background_task(
                TASK_TYPE_SMB_INTERNAL_TIME_INITIALIZE,
                {
                    "fileAccessPointId": file_access_point_id,
                    "isDryRun": body.get("isDryRun") is True,
                },
            )
            return make_json_response(0, data={"task": task, "taskId": task["taskId"]})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400

    @app.post("/fap-smb-internal-time/file/storage/normalize")
    def file_storage_normalize():
        if not has_request_permission("W"):
            return make_json_response(-1, message="write permission required"), 403
        body = request.get_json(silent=True) or {}
        file_access_point_id = _to_text(body.get("fileAccessPointId")).lower()
        try:
            _get_fap_data(file_access_point_id)
            task = _submit_background_task(
                TASK_TYPE_SMB_INTERNAL_TIME_NORMALIZE,
                {
                    "fileAccessPointId": file_access_point_id,
                    "storageLayout": _normalize_storage_layout(body.get("storageLayout")),
                    "isDryRun": body.get("isDryRun") is True,
                },
            )
            return make_json_response(0, data={"task": task, "taskId": task["taskId"]})
        except Exception as error:
            return make_json_response(-1, message=str(error)), 400
