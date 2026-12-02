import {kernelCounterJob} from './jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:../..'}};
export const ctest={jobs:f=>[kernelCounterJob(f)]};
export default()=>{};
