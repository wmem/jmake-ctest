

export function mcuSimJob(f, baseDir = ".") {
  const {mcuCTestJob, testConfig}=f;
  const fromExample = (relative) => baseDir === "." ? relative : `${baseDir}/${relative}`;
  return mcuCTestJob({
    id: "component.mcu-sim",
    firmware: {
      kind: "host-simulated",
      output: "build/.ctest/generated/mcu-sim-target",
      sources: [fromExample("src/**/*.c"), fromExample("test/**/*.c")],
      headers: [fromExample("include/**/*.h")],
    },
  });
}

