#!/bin/sh
set -eu
b=/home/mem/work/src/busybox/busybox-1.38.0
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
mkdir "$d/src" "$d/out"
git -C "$b" archive HEAD > "$d/src.tar"
tar -xf "$d/src.tar" -C "$d/src"
make -s -j1 -C "$d/src" O="$d/out" defconfig </dev/null > "$d/config.log" 2>&1 || { tail -15 "$d/config.log"; exit 1; }
wc -c "$d/out/.config"
rg 'CONFIG_STATIC|CONFIG_(ASH|MOUNT|INSMOD|POWEROFF|REBOOT)=' "$d/out/.config"
printf '%s\n' 'int main(void) {return 0;}' | gcc -x c - -static -o "$d/static-probe"
file "$d/static-probe"
du -sh "$d"
