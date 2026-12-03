#include <linux/errno.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/module.h>
#include <linux/uaccess.h>
#include "driver_api.h"
extern __u32 foundation_value(void);
#ifdef CONFIG_CAUTEST
#include <cautest/probe.h>
static struct cautest_probe_channel *probe;
#endif
static ssize_t device_read(struct file *file, char __user *buffer, size_t length, loff_t *offset)
{
    __u32 value = foundation_value();
    (void)file;
    if (*offset) return 0;
    if (length < sizeof(value)) return -EINVAL;
    if (copy_to_user(buffer, &value, sizeof(value))) return -EFAULT;
#ifdef CONFIG_CAUTEST
    (void)cautest_probe_emit(probe, 1U, &value, sizeof(value));
#endif
    *offset += sizeof(value);
    return sizeof(value);
}
static long device_ioctl(struct file *file, unsigned int command, unsigned long argument)
{
    __u32 value = foundation_value();
    (void)file;
    if (command != DRIVER_GET_VALUE) return -ENOTTY;
    return copy_to_user((void __user *)argument, &value, sizeof(value)) ? -EFAULT : 0;
}
static const struct file_operations operations = {
    .owner = THIS_MODULE, .read = device_read,
    .unlocked_ioctl = device_ioctl, .llseek = no_llseek,
};
static struct miscdevice device = {
    .minor = MISC_DYNAMIC_MINOR, .name = "jmake-target-example", .fops = &operations, .mode = 0600,
};
static int __init device_init(void)
{
    int result;
#ifdef CONFIG_CAUTEST
    probe = cautest_probe_register(DRIVER_PROBE, 16U);
    if (IS_ERR(probe)) return PTR_ERR(probe);
#endif
    result = misc_register(&device);
#ifdef CONFIG_CAUTEST
    if (result) (void)cautest_probe_unregister(probe);
#endif
    return result;
}
static void __exit device_exit(void)
{
    misc_deregister(&device);
#ifdef CONFIG_CAUTEST
    (void)cautest_probe_unregister(probe);
#endif
}
module_init(device_init);
module_exit(device_exit);
MODULE_LICENSE("GPL");
