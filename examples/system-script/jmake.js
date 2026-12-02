import {systemExampleJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:../..'}};
export const ctest={jobs:f=>[systemExampleJob(f)]};
export default()=>{};
