import {exampleMathJob} from './c-lib/jobs.mjs';
import {kernelCounterJob} from './kernel-lib/jobs.mjs';
import {driverUnitJob} from './linux-driver-unit/jobs.mjs';
import {driverAbiJob} from './linux-driver/jobs.mjs';
import {mcuSimJob} from './mcu-sim/jobs.mjs';
import {systemExampleJob} from './system-script/jobs.mjs';
export const install={modules:{'@wmem/jmake-ctest':process.env.JMAKE_CTEST_PACKAGE??'file:..'}};
export const ctest={profiles:[{id:'ci',reporters:['json','junit']}],jobs:f=>[
exampleMathJob(f,'c-lib'),
kernelCounterJob(f,'kernel-lib'),
driverUnitJob(f,'linux-driver-unit'),
driverAbiJob(f,'linux-driver'),
mcuSimJob(f,'mcu-sim'),
systemExampleJob(f,'system-script'),
]};
export default()=>{};
