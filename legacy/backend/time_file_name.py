from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

TIME_PREFIX_RE = re.compile(r"^(\d{8}_\d{8}[+-]\d{2})(.*)$")


def parse_time_file_name(file_name: Any):
    name = str(file_name or "").strip()
    if not name:
        raise RuntimeError("fileName is required")
    if "/" in name or "\\" in name:
        raise RuntimeError("fileName cannot include path separator")
    match = TIME_PREFIX_RE.match(name)
    if not match:
        raise RuntimeError("fileName should begin with YYYYMMDD_HHMMSScc+HH or YYYYMMDD_HHMMSScc-HH")
    time_text = match.group(1)
    name_rest = match.group(2)
    date_text = time_text[:8]
    clock_text = time_text[9:17]
    offset_sign = 1 if time_text[17] == "+" else -1
    offset_hour = int(time_text[18:20])
    if offset_hour > 14:
        raise RuntimeError("time prefix timezone hour should be between -14 and +14")
    try:
        time_local = datetime.strptime(f"{date_text}_{clock_text[:6]}", "%Y%m%d_%H%M%S")
    except ValueError as error:
        raise RuntimeError(f"invalid time prefix: {time_text}") from error
    time_local = time_local.replace(
        microsecond=int(clock_text[6:8]) * 10000,
        tzinfo=timezone(timedelta(hours=offset_sign * offset_hour)),
    )
    return {
        "fileName": name,
        "timeText": time_text,
        "timeAt": time_local,
        "timeAtTimezone": offset_sign * offset_hour * 60,
        "nameRest": name_rest,
    }
