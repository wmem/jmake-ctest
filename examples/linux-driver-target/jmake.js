export const install = {
  modules: {'@wmem/jmake-ctest': process.env.JMAKE_CTEST_PACKAGE ?? 'file:../..'}
}
export default async ({use, target}) => {
  const {kernelModule} = await use('@jmake/linux')
  const {resolveCautestC} = await use('@wmem/jmake-ctest')
  const kit = resolveCautestC()
  target('foundation', kernelModule({default: false, files: ['src/foundation.c'], includes: ['include']}))
  target('device', kernelModule({
    default: false, files: ['src/device.c'], includes: ['include'], symbolDeps: ['foundation'],
    profiles: {probe: {
      defines: {CONFIG_CAUTEST: 1},
      includes: [kit.includeDir, kit.packageRoot + '/platform/linux-kernel/include']
    }}
  }))
}
export const ctest = {
  jobs: factory => {
    const kernelEnvironment = factory.umlKernelEnvironment({kernel: {}, busybox: {}})
    return [factory.driver({
      id: 'driver.api', kernelEnvironment, drivers: [{target: 'device'}],
      guest: {
        tests: ['guest/driver_test.c'], sources: ['guest/helper.c'], headers: ['include/driver_api.h'],
        includeDirs: ['include'], suites: ['driver_abi'], cflags: ['-Wall'], ldflags: ['-Wl,--build-id=none']
      }
    })]
  }
}
