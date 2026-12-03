export const install = {
  modules: {'@wmem/jmake-ctest': process.env.JMAKE_CTEST_PACKAGE ?? 'file:../..'}
}
export default async ({use, target}) => {
  const {kernelModule} = await use('@jmake/linux')
  target('cmoe', kernelModule({default: false, files: ['src/cmoe.c'], includes: ['include']}))
}
export const ctest = {
  jobs: factory => {
    const kernelEnvironment = factory.umlKernelEnvironment({kernel: {}, busybox: {}})
    return [factory.kernel({
      id: 'cmoe.kernel', kernelEnvironment,
      tests: ['test/cmoe_test.c'], suites: ['cmoe'],
      module: {includeDirs: ['include']},
      extraModules: [{target: 'cmoe'}]
    })]
  }
}
