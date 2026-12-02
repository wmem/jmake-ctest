import { availableParallelism } from 'node:os';
import { driverAbiCTestJob, kernelCTestJob, kernelCTestJobFactory, testConfig, umlKernelEnvironment } from "../../dist/config/index.js";
import { umlEnvironmentInput } from "./uml-support.mjs";

function realEnvironment(prerequisites) {
  return umlKernelEnvironment(umlEnvironmentInput(prerequisites));
}

export function kernelUmlSmokeConfig(prerequisites) {
  const environment = realEnvironment(prerequisites);
  const driverUnitTest = kernelCTestJobFactory({ kernelEnvironment: environment, defaults: { scope: 'regression', tags: ["unit", "driver"] } });
  return testConfig({ jobs: [kernelCTestJob({
    id: "component.kernel-counter",
    scope: 'regression',
    kernelEnvironment: environment,
    tests: ["examples/kernel-lib/test/**/*_test.c"],
    sources: ["examples/kernel-lib/src/**/*.c"],
    headers: ["examples/kernel-lib/include/**/*.h"],
    suites: ["kernel_counter", "kernel_counter_limits"],
    run: { include: ["kernel_counter/increments"], caseTimeoutMs: 2_000, runTimeoutMs: 20_000, stepTimeoutMs: 60_000 },
    timeoutMs: 30 * 60_000,
  }), driverUnitTest({
    id: "unit.example-driver-core",
    tests: ["examples/linux-driver-unit/test/**/*_test.c"],
    sources: ["examples/linux-driver-unit/driver/**/*.c"],
    headers: ["examples/linux-driver-unit/include/**/*.h"],
    suites: ["example_driver_core", "example_driver_state"],
    run: { include: ["example_driver_core/clamps_to_driver_limits"], caseTimeoutMs: 2_000, runTimeoutMs: 20_000, stepTimeoutMs: 60_000 },
    timeoutMs: 30 * 60_000,
  })] });
}

export function driverUmlSmokeConfig(prerequisites) {
  return testConfig({ jobs: [driverAbiCTestJob({
    id: "integration.uml.driver-probe-smoke",
    kernelEnvironment: realEnvironment(prerequisites),
    probe: {},
    drivers: [{
      name: "example_driver",
      jobs: availableParallelism(),
      sourceDir: "examples/linux-driver/driver",
      sandboxRoot: "examples/linux-driver",
      output: "example_driver.ko",
    }],
    guest: {
      tests: ["examples/linux-driver/guest/**/*_test.c"],
      headers: ["examples/linux-driver/include/**/*.h"],
      suites: ["driver_api", "driver_contract"],
    },
    run: { include: ["driver_api/read_reaches_driver_boundary"], caseTimeoutMs: 2_000, runTimeoutMs: 20_000, stepTimeoutMs: 60_000 },
    timeoutMs: 30 * 60_000,
  })] });
}
