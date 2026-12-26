import {parseArgs} from 'node:util';
import {mixedLoad} from './mixed-load.js';

const {values} = parseArgs({options:{seed:{type:'string',default:'42'},cycles:{type:'string',default:'3'}}});
const result = await mixedLoad({cycles:Number(values.cycles),seed:Number(values.seed)});
console.log(JSON.stringify({node:process.version,platform:process.platform,...result},null,2));
