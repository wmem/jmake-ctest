

export function driverAbiJob(f, baseDir = ".") {
  const {driverAbiCTestJob, testConfig, umlKernelEnvironment}=f;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  const environment = umlKernelEnvironment({
    kernel: {
      preparedOutput: process.env.KERNEL_OUTPUT,
      timeoutMs: 20 * 60_000,
    },
    busybox: {
      preparedBinary: process.env.BUSYBOX_BINARY,
      timeoutMs: 10 * 60_000,
    },
  });

  return driverAbiCTestJob({
    id: "integration.example-driver",
    kernelEnvironment: environment,
    probe: {},
    drivers: [{ name: "example_driver", sourceDir: fromExample("driver"), sandboxRoot: baseDir, output: "example_driver.ko" }],
    guest: {
      tests: [fromExample("guest/**/*_test.c")],
      headers: [fromExample("include/**/*.h")],
      suites: ["driver_api", "driver_contract"],
    },
  });
}

