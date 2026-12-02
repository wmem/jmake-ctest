#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
area="${JMAKE_GUEST_AREA:-$root/.cache/guest}"
mkdir -p "$area/rootfs/bin" "$area/rootfs/dev" "$area/rootfs/proc" "$area/rootfs/sys" "$area/rootfs/tmp" "$area/tmp" "$root/evidence/kernel-prep"
cp "$area/busybox/busybox" "$area/rootfs/bin/busybox"
ln -sf busybox "$area/rootfs/bin/sh"
cat > "$area/rootfs/init" <<'INIT'
#!/bin/busybox sh
/bin/busybox --install -s /bin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
echo JMAKE_GUEST_BOOTED
uname -r
echo JMAKE_GUEST_SMOKE_SUCCESS
poweroff -f
INIT
chmod +x "$area/rootfs/init"
python3 - "$area/rootfs" "$area/rootfs.cpio" <<'PY'
import os,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1])
names=['.']+[str(p.relative_to(root)) for p in sorted(root.rglob('*'))]
with open(sys.argv[2],'wb') as output:subprocess.run(['cpio','--null','-o','--format=newc'],cwd=root,input=('\0'.join(names)+'\0').encode(),stdout=output,check=True)
PY
set +e
TMPDIR="$area/tmp" timeout 45 "$area/kernel/linux" mem=192M initrd="$area/rootfs.cpio" root=/dev/ram rdinit=/init con0=fd:0,fd:1 con=null > "$root/evidence/kernel-prep/boot.log" 2>&1
code=$?
set -e
printf '%s\n' "$code" > "$root/evidence/kernel-prep/boot.exit"
python3 - "$root/evidence/kernel-prep/boot.log" "$code" <<'PY'
from pathlib import Path
import sys
text=Path(sys.argv[1]).read_text()
if 'JMAKE_GUEST_SMOKE_SUCCESS' not in text or sys.argv[2]!='0':
 print(text[-6000:]);raise SystemExit(1)
print('真实 UML + 静态 BusyBox rootfs 启动/关机通过；尚非CT2/CT3协议与ABI验收。')
PY
