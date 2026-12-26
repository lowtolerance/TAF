import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Preserve 1.4 resolution for real .js files and the existing JSX fallbacks.
// The project builder rejects ambiguous sibling sources before emitting.
export async function resolve(specifier, context, next) {
  if (!/^[.]{1,2}\/.*\.js$/.test(specifier) || !context.parentURL?.startsWith('file:') ||
      !/\.(?:[jt]sx|ts)$/.test(context.parentURL)) return next(specifier,context);
  for (const suffix of ['.js','.jsx','.tsx','.ts']) {
    try { return await next(specifier.slice(0,-3)+suffix,context); }
    catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  }
  return next(specifier,context);
}

export async function load(url, context, next) {
  if (!url.startsWith('file:') || !/\.(?:[jt]sx|ts)$/.test(url)) return next(url,context);
  let ts;
  try { ts = createRequire(url)('typescript'); }
  catch { throw new Error('JSX preview requires TypeScript. Run npm install --save-dev typescript'); }
  const fileName = fileURLToPath(url);
  const result = ts.transpileModule(await readFile(fileName,'utf8'), {
    fileName, reportDiagnostics:true, compilerOptions:{
      target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext,
      jsx:ts.JsxEmit.ReactJSXDev, jsxImportSource:'@lowtolerance/taf',
    },
  });
  if (result.diagnostics.length) {
    const error = result.diagnostics[0];
    const pos = error.file?.getLineAndCharacterOfPosition(error.start ?? 0);
    throw new Error(fileName + (pos ? ':'+(pos.line+1)+':'+(pos.character+1) : '') +
      ' ' + ts.flattenDiagnosticMessageText(error.messageText,'\n'));
  }
  return {format:'module',shortCircuit:true,source:result.outputText};
}
