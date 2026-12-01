

export function driverUnitJob(f, baseDir = ".") {
  const {kernelCTestJobFactory,
  testConfig,
  umlKernelEnvironment,}=f;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  const environment = umlKernelEnvironment({
    kernel: {
      preparedOutput: process.env.KERNEL_OUTPUT,
      sourceDir: process.env.KERNEL_SRC ?? fromExample("vendor/linux"),
      timeoutMs: 20 * 60_000,
    },
    busybox: {
      preparedBinary: process.env.BUSYBOX_BINARY,
      sourceDir: process.env.BUSYBOX_SRC ?? fromExample("vendor/busybox"),
      timeoutMs: 10 * 60_000,
    },
    moduleDefaults: { timeoutMs: 5 * 60_000 },
  });

  const driverUnitTest = kernelCTestJobFactory({
    environment,
    defaults: { level: "unit", tags: ["unit", "driver"] },
  });

  return driverUnitTest({
    id: "unit.example-driver-core",
    tests: [fromExample("test/**/*_test.c")],
    sources: [fromExample("driver/**/*.c")],
    headers: [fromExample("include/**/*.h")],
    suites: ["example_driver_core", "example_driver_state"],
  });
}

