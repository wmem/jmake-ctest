import {createConfiguration} from './jobs.mjs';
export const install={modules:{'jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:../..'}};
export const ctest={jobs:f=>createConfiguration(f).jobs};
export default()=>{};
