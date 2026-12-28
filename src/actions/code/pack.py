"""Puts what a program printed and the files it left in the folder "out" into one ZIP."""

import os
import sys
import zipfile

MOST_PRINTED = 32_000
MOST_FILES = 10
MOST_BYTES = 20 * 1024 * 1024

said, code = sys.argv[1:]
with open(said, "rb") as printed:
    printed = printed.read(MOST_PRINTED + 1)

with zipfile.ZipFile(sys.stdout.buffer, "w", zipfile.ZIP_DEFLATED) as made:
    made.writestr("exit", code)
    made.writestr("said", printed)
    left = MOST_BYTES
    places = sorted(os.path.join(folder, name) for folder, _, names in os.walk("out") for name in names)
    for number, place in enumerate(place for place in places if os.path.isfile(place) and not os.path.islink(place)):
        left -= os.path.getsize(place)
        if number >= MOST_FILES or left < 0:
            made.writestr("left_out", "yes")
            break
        made.write(place, f"out/{os.path.basename(place)}")
