#!/bin/sh
# 全部构建输出位于正式仓隔离目录，参考源码仅以 Git archive 读取。
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
area="${JMAKE_GUEST_AREA:-$root/.cache/guest}"
kernel_ref="${JMAKE_KERNEL_SOURCE:?请设置 Linux 源码 Git 仓路径}"
busybox_ref="${JMAKE_BUSYBOX_SOURCE:?请设置 BusyBox 源码 Git 仓路径}"
jobs=${JMAKE_GUEST_JOBS:-$(nproc)}
mkdir -p "$area/kernel-src" "$area/kernel" "$area/busybox-src" "$area/busybox" "$root/evidence/kernel-prep"
python3 - "$kernel_ref" "$busybox_ref" "$area" <<'PY'
import subprocess,sys, pathlib
for source,name in [(sys.argv[1],'kernel'),(sys.argv[2],'busybox')]:
    dest=pathlib.Path(sys.argv[3])/(name+'-src')
    if (dest/'Makefile').exists(): continue
    archive=subprocess.Popen(['git','-C',source,'archive','HEAD'],stdout=subprocess.PIPE)
    subprocess.run(['tar','-x','-C',str(dest)],stdin=archive.stdout,check=True)
    archive.stdout.close()
    if archive.wait(): raise RuntimeError('git archive failed: '+source)
PY
printf 'kernel source: '
git -C "$kernel_ref" rev-parse HEAD
printf 'busybox source: '
git -C "$busybox_ref" rev-parse HEAD
if test ! -f "$area/kernel/.config"; then
 make -C "$area/kernel-src" O="$area/kernel" ARCH=um x86_64_defconfig
 "$area/kernel-src/scripts/config" --file "$area/kernel/.config" --enable MODULES --enable BLK_DEV_INITRD --enable DEVTMPFS --enable DEVTMPFS_MOUNT --enable PROC_FS --enable SYSFS --enable TMPFS --enable UNIX --disable DEBUG_INFO --disable DEBUG_INFO_BTF --disable WERROR
 make -C "$area/kernel-src" O="$area/kernel" ARCH=um olddefconfig
fi
make -C "$area/kernel-src" O="$area/kernel" ARCH=um -j"$jobs" linux modules
if test ! -f "$area/busybox/.config"; then
 make -C "$area/busybox-src" O="$area/busybox" defconfig
 python3 - "$area/busybox/.config" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
for key,val in [('STATIC','y'),('TC','n'),('SH_IS_ASH','y'),('ASH','y'),('MOUNT','y'),('INSMOD','y'),('POWEROFF','y'),('REBOOT','y')]:
    lines=[line for line in s.splitlines() if not line.startswith('CONFIG_'+key+'=') and line!='# CONFIG_'+key+' is not set']
    lines.append('CONFIG_'+key+'='+val if val!='n' else '# CONFIG_'+key+' is not set');s='\n'.join(lines)+'\n'
p.write_text(s)
PY
fi
make -C "$area/busybox-src" O="$area/busybox" -j"$jobs" oldconfig </dev/null
make -C "$area/busybox-src" O="$area/busybox" -j"$jobs"
file "$area/kernel/linux" "$area/busybox/busybox"
"$area/busybox/busybox" true
