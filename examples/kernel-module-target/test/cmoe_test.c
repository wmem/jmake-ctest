#include <cautest/cautest.h>
#include "cmoe.h"
CAUTEST_CASE(reads_exported_symbol) {
    (void)suite_fixture;
    (void)case_fixture;
    (void)cautest_parameter;
    CAUTEST_EXPECT_EQ_INT(42, cmoe_value());
}
CAUTEST_SUITE(cmoe, CAUTEST_CASE_ENTRY(reads_exported_symbol));
