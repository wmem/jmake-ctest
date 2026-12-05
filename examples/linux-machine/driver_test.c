#include <cautest/cautest.h>
#include <fcntl.h>
#include <stdint.h>
#include <unistd.h>
CAUTEST_CASE(read_value)
{
    int fd = open("/dev/jmake-ctest-example", O_RDONLY);
    int32_t value = 0;
    CAUTEST_ASSERT_TRUE(fd >= 0);
    ssize_t count = read(fd, &value, sizeof(value));
    close(fd);
    CAUTEST_EXPECT_EQ_INT(sizeof(value), count);
    CAUTEST_EXPECT_EQ_INT(42, value);
}
CAUTEST_SUITE(machine_driver, CAUTEST_CASE_ENTRY(read_value));
