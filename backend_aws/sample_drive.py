# a sample folder for a stack on this machine and for the tests: what a drive of a home
# disk looks like in small. written into a temporary folder (local_serve.py --seed, test.py).
#
#   drive_write(dir_root) -> dir_root        the tree below written
#
#   readme.txt  notes.md  data.json  legacy-gbk.txt (an older encoding)  windows.txt (CRLF, a mark)
#   documents/  report.pdf  plan.txt  archive/ old-plan.txt
#   pictures/   red.png green.png blue.png wide.png  trip/ day-1.png day-2.png
#   music/      tone.wav
#   empty/
#   .hidden-file  @Recycle/ gone.txt        (left out of a list unless hidden names are shown)

import math
import struct
import zlib
from pathlib import Path


def png_build(width, height, color, color_alt=None):
    """a png of one colour, or of two in stripes: written by hand, so nothing but python is needed."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    row_list = []
    for y in range(height):
        row = bytearray([0])
        for x in range(width):
            row += bytes(color_alt if color_alt and ((x // 16) + (y // 16)) % 2 else color)
        row_list.append(bytes(row))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(row_list), 9)) + chunk(b"IEND", b"")


def wav_build(second=1.0, hertz=440, rate=8000):
    count = int(second * rate)
    data = b"".join(struct.pack("<h", int(12000 * math.sin(2 * math.pi * hertz * index / rate))) for index in range(count))
    return b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(data)) + data


def pdf_build(line_list):
    """a pdf of one page with a few lines of text."""
    text = "BT /F1 18 Tf 72 720 Td 24 TL " + " ".join(f"({line}) Tj T*" for line in line_list) + " ET"
    object_list = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text)} >>\nstream\n{text}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = b"%PDF-1.4\n"
    offset_list = []
    for index, body in enumerate(object_list, start=1):
        offset_list.append(len(out))
        out += f"{index} 0 obj\n{body}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(object_list) + 1}\n0000000000 65535 f \n".encode("latin-1")
    out += "".join(f"{offset:010d} 00000 n \n" for offset in offset_list).encode("latin-1")
    out += f"trailer\n<< /Size {len(object_list) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("latin-1")
    return out


FILE_BY_PATH = {
    "readme.txt": "A sample drive.\nIts files are made by sample_drive.py, in a temporary folder.\n".encode("utf-8"),
    "notes.md": "# Notes\n\n- 第一行\n- 二行目\n- a third line\n".encode("utf-8"),
    "data.json": b'{\n  "name": "sample",\n  "count": 3\n}\n',
    "legacy-gbk.txt": "这是一个用旧编码写的文件。\n第二行。\n".encode("gb18030"),
    "windows.txt": b"\xef\xbb\xbf" + "written on Windows\r\nwith its line endings\r\n".encode("utf-8"),
    "documents/report.pdf": pdf_build(["A sample report", "of one page", "made by sample_drive.py"]),
    "documents/plan.txt": b"the plan of this year\n",
    "documents/archive/old-plan.txt": b"the plan of last year\n",
    "pictures/red.png": png_build(96, 64, (220, 60, 60)),
    "pictures/green.png": png_build(64, 96, (60, 170, 90)),
    "pictures/blue.png": png_build(96, 96, (60, 100, 220), (240, 240, 250)),
    "pictures/wide.png": png_build(320, 96, (250, 190, 60), (60, 60, 70)),
    "pictures/trip/day-1.png": png_build(128, 96, (120, 80, 200)),
    "pictures/trip/day-2.png": png_build(128, 96, (40, 160, 180), (230, 250, 250)),
    "music/tone.wav": wav_build(),
    ".hidden-file": b"hidden\n",
    "@Recycle/gone.txt": b"what the disk kept of a deleted file\n",
}
FOLDER_LIST = ["empty"]


def drive_write(dir_root):
    dir_root = Path(dir_root)
    for path, data in FILE_BY_PATH.items():
        full = dir_root / path
        full.parent.mkdir(parents=True, exist_ok=True)
        full.write_bytes(data)
    for folder in FOLDER_LIST:
        (dir_root / folder).mkdir(parents=True, exist_ok=True)
    return dir_root
