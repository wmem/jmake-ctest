export const install = {
  modules: {'jmake-ctest': process.env.JMAKE_CTEST_PACKAGE ?? 'file:../..'}
}
export const ctest = {
  jobs: f => [f.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]
}
export default () => {}
