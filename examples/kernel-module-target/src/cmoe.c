#include <linux/module.h>
#include "cmoe.h"
int cmoe_value(void) { return 42; }
EXPORT_SYMBOL_GPL(cmoe_value);
MODULE_LICENSE("GPL");
