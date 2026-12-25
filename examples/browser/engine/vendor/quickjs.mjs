import {newQuickJSWASMModuleFromVariant} from './core.mjs';
export const loadQuickJS = ()=>newQuickJSWASMModuleFromVariant({
  type:'sync',
  importFFI:()=>import('./ffi.mjs').then(m=>m.QuickJSFFI),
  importModuleLoader:()=>import('./emscripten-module.mjs').then(m=>m.default),
});
