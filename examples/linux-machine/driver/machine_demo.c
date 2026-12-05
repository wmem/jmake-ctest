#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/module.h>
#include <linux/uaccess.h>

static ssize_t machine_read(struct file *file, char __user *buffer, size_t size, loff_t *offset)
{
    s32 value = 42;
    return simple_read_from_buffer(buffer, size, offset, &value, sizeof(value));
}
static const struct file_operations machine_ops = {.owner = THIS_MODULE, .read = machine_read};
static struct miscdevice machine_device = {
    .minor = MISC_DYNAMIC_MINOR, .name = "jmake-ctest-example", .fops = &machine_ops, .mode = 0666,
};
static int __init machine_init(void) { return misc_register(&machine_device); }
static void __exit machine_exit(void) { misc_deregister(&machine_device); }
module_init(machine_init);
module_exit(machine_exit);
MODULE_LICENSE("GPL");
