# Runs one program of the model on the computer of the person and prints what came out as a ZIP in base64.
#
# The program was written by a model that may have read a page or a file of a stranger. So it gets its own files and
# nothing else: no network, no home folder, no other processes, no rights and no way to get them back. When the box
# cannot be closed, the program does not start.
set -u
here=$1 # box.zip, brought from the service
python=/usr/bin/python3
libs=/opt/chat-code
box=$(sudo -n mktemp -d /var/lib/chat-code.XXXXXX) || exit 90
trap 'sudo -n rm -rf "$box" "$here"' EXIT

if [ ! -e "$libs" ]; then
    # They get their name only when all of them are there, so a broken download is not taken for a good one.
    {
        "$python" -m pip --version || sudo -n sh -c 'apt-get update -qq &&
            DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends python3 python3-pip'
        sudo -n rm -rf "$libs.new" && sudo -n timeout 180 "$python" -m pip install --quiet --no-cache-dir \
            --target "$libs.new" pandas openpyxl xlsxwriter matplotlib python-docx pypdf && sudo -n mv "$libs.new" "$libs"
    } >/dev/null </dev/null || exit 93
fi

sudo -n "$python" -m zipfile -e "$here/box.zip" "$box" || exit 91
sudo -n mkdir -p "$box/files/out" || exit 91
sudo -n chown -R 65534:65534 "$box/files" || exit 91
sudo -n chmod 755 "$box" || exit 91

sudo -n unshare --net --mount --pid --ipc --fork --kill-child --mount-proc bash -c '
    set -eu
    cd "$1/files"
    for place in /home /root /run /tmp /var/tmp /dev/shm /mnt /media /srv /.sprite; do
        if [ -d "$place" ]; then mount -t tmpfs -o size=256m,mode=1777 none "$place"; fi
    done
    ulimit -c 0 -n 512 -u 256 -f 65536 # No file over 64 MB, what it prints too.
    inside() {
        setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs env -i PATH=/usr/bin:/bin HOME=/tmp \
            LANG=C.UTF-8 PYTHONPATH="$2" PYTHONDONTWRITEBYTECODE=1 MPLBACKEND=Agg MPLCONFIGDIR=/tmp timeout -k 1 "$1" "${@:3}"
    }
    said=0
    inside 60 "$2" "$3" "$1/main.py" >"$1/said" 2>&1 </dev/null || said=$?
    inside 30 "$2" "$3" "$1/pack.py" "$1/said" "$said" >"$1/made.zip"
' box "$box" "$libs" "$python" || exit 92

base64 -w0 "$box/made.zip"
