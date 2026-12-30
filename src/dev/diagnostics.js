// Stable repair hints for local tooling. Never interpolate arguments, errors,
// document names or application output into instructions.
const hints = {
  TAF_API:'List public names with taf api --json. Use one exact selector, optionally adding --symbol to --module.',
  TAF_OPTIONS:'Check taf --help. Use each single-value option once.',
  TAF_TARGET:'Use 1.3.0, 1.4.0 or 1.5.0. Check the manifest range.',
  TAF_MANIFEST:'Compare taf.json to taf api --schema manifest --json and validate again against the intended target.',
  TAF_CONFIG:'Check package.json type and tsconfig.json. Use ESM, NodeNext, src and dist as in the typed starters.',
  TAF_COMPILER:'Restore the locked TypeScript development dependency in the trusted project.',
  TAF_COMPILE:'Fix the first source diagnostic at its one-based line and column. Run taf build --json again.',
  TAF_SOURCE:'Keep one source per module under src. Keep generated files under dist and remove linked inputs.',
  TAF_SOURCE_STALE:'Keep the draft and review the changed file. Reopen the latest revision before saving.',
  TAF_SOURCE_READONLY:'Check file permissions. Enable source writes only for an approved local project.',
  TAF_SOURCE_LIMIT:'Select a UTF-8 source up to 64 KiB and limit the project source tree to 1024 entries.',
  TAF_OUTPUT:'Check output paths, filename collisions and links. Emit only JavaScript under dist.',
  TAF_ENTRY:'Export a default application function from src/app and verify that dist/app.js is emitted.',
  TAF_TESTS:'Run taf test --json in the trusted project and inspect the test output locally.',
  TAF_BUNDLER:'Install the page bundler as a development dependency with npm install -D esbuild and keep it in the lockfile.',
  TAF_WEB:'Remove the Node-only import at the reported line, or accept the data as an application service.',
  TAF_BUILD:'Check source files, compiler access and writable output directories. Run taf build --json.',
  TAF_VALIDATE:'Check that the manifest is a readable local file. Run taf validate against the intended target.',
  TAF_CHECK:'Check that the manifest is a readable local file. Run taf check against the intended target.',
  TAF_CAPTURE:'Reproduce with taf capture --inspect --json using synthetic input. Inspect startup and input waits.',
  TAF_TRACE:'Check the trace version, file size and recording options. Keep the original recording unchanged.',
  TAF_REPLAY:'Compare the first divergent step, cell coordinates and semantic indices. Replay with --debug using synthetic data.',
  TAF_ACCESSIBILITY:'Inspect semantic labels, focus order and motion in the failing profile.',
  TAF_CAPTURE_LIFECYCLE:'Check session cleanup, pending input, timers and subscriptions after teardown.',
  TAF_CAPTURE_BUDGET:'Inspect queue overflows, blocked writes and frame budgets in the failing session.',
  TAF_DRIFT:'Stop concurrent edits. Check tests for mutations of compiler output or package inputs and qualify again.',
  TAF_PACKAGE:'Review the exact emit, named assets and archive limits. Never overwrite a different release with the same version.',
  TAF_PROGRESSIVE:'Run assertProgressiveApp locally with the same keys. Check the failing checkpoint, native palettes and fallback controls.',
  TAF_QUALIFY:'Inspect the failing stage and rerun that command in the trusted project.',
  TAF_REGISTRY:'Review pinned origins, revocations, dependencies and the operator decision. Never infer approval.',
  TAF_POLICY:'Check the operator policy and requested permissions before asking for approval.',
  TAF_AUDIT_COMMIT:'Suspend affected launches. Reconcile the store and retained audit checkpoint before a fresh review.',
  INTENT_DENIED:'Compare the requested item, both signed grants, action version and current caller policy. Keep denied controls in the test.',
};

export function repairHint(code) {
  return Object.hasOwn(hints,code) ? hints[code] : undefined;
}
export function diagnostics() { return {...hints}; }

export function diagnosticSchema() {
  const text = {type:'string'}, position = {type:'integer',minimum:1};
  return {
    $schema:'https://json-schema.org/draft/2020-12/schema',
    $id:'urn:taf:schema:diagnostics:1','x-taf-version':1,
    title:'TAF project command failure',type:'object',required:['schema','command','ok','error'],
    properties:{schema:{const:1},ok:{const:false},command:text,error:{
      type:'object',required:['code','message','diagnostics'],
      properties:{code:text,message:text,hint:text,stage:text,step:{type:'integer',minimum:0},
        completed:{type:'array',items:text},diff:{type:'object'},
        diagnostics:{type:'array',maxItems:100,items:{type:'object',required:['code','message'],
          properties:{code:text,message:text,file:text,line:position,column:position}}},
      },
    }},
    examples:[{schema:1,command:'build',ok:false,error:{code:'TAF_COMPILE',message:'Fix the TypeScript diagnostics and rebuild.',
      hint:hints.TAF_COMPILE,diagnostics:[{file:'src/cues.ts',line:1,column:25,code:'TS2322',message:'Expected a string.'}]}}],
  };
}
