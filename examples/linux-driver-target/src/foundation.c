#include <linux/module.h>
#include "driver_api.h"
__u32 foundation_value(void) { return 42; }
EXPORT_SYMBOL_GPL(foundation_value);
MODULE_LICENSE("GPL");
