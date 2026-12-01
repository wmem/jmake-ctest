import {driverAbiJob} from './jobs.mjs';
export const install={modules:{'jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:../..'}};
export const ctest={jobs:f=>[driverAbiJob(f)]};
export default()=>{};
