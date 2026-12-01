export const install = {modules: {'jmake-ctest': process.env.JMAKE_CTEST_TGZ}}
export const ctest = {jobs: f => [f.native({id: 'math', tests: ['math_test.c'], suites: ['math']})]}
export default () => {}
