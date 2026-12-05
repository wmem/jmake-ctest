export const install = {
  modules: {'@wmem/jmake-ctest': process.env.JMAKE_CTEST_PACKAGE ?? 'file:../..'},
}

export const ctest = {
  jobs: factory => {
    const host = process.env.JMAKE_CTEST_MACHINE_HOST
    const kernelDir = process.env.JMAKE_CTEST_MACHINE_KERNEL
    const machine = factory.linuxMachineEnvironment({
      connection: host ? {type: 'remote', host} : {type: 'local'},
      userspace: {compiler: process.env.JMAKE_CTEST_MACHINE_CC ?? 'cc'},
      ...(kernelDir ? {kernel: {
        buildDir: kernelDir,
        arch: process.env.JMAKE_CTEST_MACHINE_ARCH ?? 'x86_64',
        crossCompile: process.env.JMAKE_CTEST_MACHINE_CROSS ?? '',
      }} : {}),
    })
    const jobs = [factory.linuxProcess({
      id: 'machine.process', environment: 'phy-linux', prepareThrough: 'build', machine,
      tests: ['process_test.c'], suites: ['machine_process'],
    })]
    if (kernelDir) jobs.push(
      factory.linuxKernel({
        id: 'machine.kernel', environment: 'phy-linux', prepareThrough: 'build', machine,
        tests: ['kernel_test.c'], suites: ['machine_kernel'],
      }),
      factory.linuxProcess({
        id: 'machine.driver', environment: 'phy-linux', prepareThrough: 'build', machine,
        modules: [{name: 'machine_demo', sourceDir: 'driver', output: 'machine_demo.ko'}],
        tests: ['driver_test.c'], suites: ['machine_driver'],
        load: {readyPaths: ['/dev/jmake-ctest-example']},
      }),
    )
    return jobs
  },
}
export default () => {}
