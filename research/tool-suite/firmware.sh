#!/bin/sh
# Cross-check the actual Boot build source and a legacy assertion using two tag snapshots.
set -eu
repo=../../xmake/x-firmware
boot=/home/mem/work/project/kunyi/ky3134-v01/device/mcu/deps/mcu_boot/src
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
for tag in v0.1.0 v0.2.0; do
  mkdir -p "$d/$tag/x_firmware"
  for h in firmware product; do
    git -C "$repo" show "$tag:addon/modules/include/x_firmware/$h.h" > "$d/$tag/x_firmware/$h.h"
  done
  for sample in common/boot/boot.c common/protocol_check.c; do
    actual=0
    gcc -std=c11 -fsyntax-only -I"$d/$tag" -I"$boot/common/flash" -I"$boot/common/codec" -I"$boot/common/test" "$boot/$sample" > "$d/log" 2>&1 || actual=$?
    echo "$tag $sample exit=$actual"
    if test "$actual" -ne 0; then head -2 "$d/log"; fi
    case "$tag/$sample" in
      v0.2.0/common/boot/boot.c|v0.1.0/common/protocol_check.c) test "$actual" -eq 0 ;;
      *) test "$actual" -ne 0 ;;
    esac
  done
done
