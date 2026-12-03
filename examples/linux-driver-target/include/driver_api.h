#ifndef JMAKE_DRIVER_TARGET_API_H
#define JMAKE_DRIVER_TARGET_API_H
#include <linux/types.h>
#include <linux/ioctl.h>
#define DRIVER_DEVICE "/dev/jmake-target-example"
#define DRIVER_GET_VALUE _IOR('j', 1, __u32)
#define DRIVER_PROBE "jmake-target-example.read"
#endif
