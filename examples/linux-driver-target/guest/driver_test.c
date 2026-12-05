#define _POSIX_C_SOURCE 200809L
#include <cautest/cautest.h>
#include <fcntl.h>
#include <stdint.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "driver_api.h"
#ifdef EXPECT_PROBE
#include "probe_client.h"
#endif
extern unsigned int expected_value(void);
CAUTEST_CASE(read_and_ioctl)
{
    uint32_t value = 0;
    int descriptor;
    (void)suite_fixture; (void)case_fixture; (void)cautest_parameter;
#ifdef EXPECT_PROBE
    struct cautest_probe_client probe;
    struct cautest_probe_event_record event;
    probe.fd = -1;
    CAUTEST_ASSERT_EQ_INT(0, cautest_probe_client_open(&probe, "/dev/jmake-ctest-probe", DRIVER_PROBE));
#endif
    descriptor = open(DRIVER_DEVICE, O_RDONLY | O_CLOEXEC);
    CAUTEST_ASSERT_TRUE(descriptor >= 0);
    CAUTEST_EXPECT_EQ_INT(sizeof(value), read(descriptor, &value, sizeof(value)));
    CAUTEST_EXPECT_EQ_U32(expected_value(), value);
    value = 0;
    CAUTEST_EXPECT_EQ_INT(0, ioctl(descriptor, DRIVER_GET_VALUE, &value));
    CAUTEST_EXPECT_EQ_U32(expected_value(), value);
    close(descriptor);
#ifdef EXPECT_PROBE
    CAUTEST_EXPECT_EQ_INT(0, cautest_probe_client_wait(&probe, 1000));
    CAUTEST_EXPECT_EQ_INT(0, cautest_probe_client_read(&probe, &event));
    CAUTEST_EXPECT_EQ_U32(1U, event.kind);
    cautest_probe_client_close(&probe);
#endif
}
CAUTEST_SUITE(driver_abi, CAUTEST_CASE_ENTRY(read_and_ioctl));
