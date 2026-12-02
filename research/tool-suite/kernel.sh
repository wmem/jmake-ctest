#!/bin/sh
# Only the two defconfig outputs are generated; production source is read-only.
set -eu
k=/home/mem/work/src/linux/ubuntu/ubuntu-kernel-src-6.8.0-138
b=/home/mem/work/src/busybox/busybox-1.38.0
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
for tree in "$k" "$b"; do
  git --no-optional-locks -C "$tree" rev-parse HEAD
  git --no-optional-locks -C "$tree" status --short
  head -8 "$tree/Makefile"
done
head -1 "$k/debian.master/changelog"
for f in include/linux/module.h arch/um/Kconfig debian.master/config/annotations .config include/generated/autoconf.h include/config/auto.conf include/config/kernel.release Module.symvers vmlinux linux; do
  if test -f "$k/$f"; then echo "present $f"; else echo "absent $f"; fi
done
for arch in x86_64 um; do
  make -s -j1 -C "$k" O="$d/$arch" ARCH="$arch" defconfig
  make -s -j1 -C "$k" O="$d/$arch" ARCH="$arch" kernelversion
  wc -c "$d/$arch/.config"
done
KERNEL_SRC="$k" BUSYBOX_SRC="$b" node --input-type=module -e 'import {inspectUmlPrerequisites} from "../../xmake/cautest/test/integration/uml-support.mjs";console.log(await inspectUmlPrerequisites())'
for tree in "$k" "$b"; do git --no-optional-locks -C "$tree" status --short; done
du -sh "$d"
