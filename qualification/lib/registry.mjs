import {fileURLToPath} from 'node:url';
import {readJson} from './util.mjs';

export const home = fileURLToPath(new URL('../',import.meta.url));
const SHA = /^[0-9a-f]{40}$/, DIGEST = /^[0-9a-f]{64}$/, ID = /^[a-z0-9][a-z0-9.-]*$/;
export const KINDS = ['suite','probe','load','manual','planned'];
export const TAF_METHODS = ['self','declared','package','vendor'];

/** Every problem in a registry, as sentences. An empty list means it can be used. */
export function problems(registry,profiles) {
  const out = [], bad = (ok,text) => { if (!ok) out.push(text); };
  bad(registry.schema === 1,'schema must be 1');
  for (const [id,c] of Object.entries(registry.taf?.candidates ?? {})) {
    bad(SHA.test(c.revision),`TAF ${id}: revision must be a full commit SHA`);
    bad(DIGEST.test(c.packageDigest ?? ''),`TAF ${id}: packageDigest must be a SHA-256`);
    bad(typeof c.version === 'string',`TAF ${id}: version is missing`);
  }
  for (const [name,lane] of Object.entries(registry.lanes ?? {}))
    bad(lane.taf === 'declared' || registry.taf?.candidates?.[lane.taf],`Lane ${name}: unknown TAF ${lane.taf}`);
  const ids = new Set();
  for (const app of registry.apps ?? []) {
    const at = app.id;
    bad(ID.test(at ?? '') && !ids.has(at),`App id ${at} is invalid or repeated`);
    ids.add(at);
    for (const field of ['name','repository','license','visibility','node','lanes','scenarios']) bad(app[field] !== undefined,`${at}: ${field} is missing`);
    bad(['public','private'].includes(app.visibility),`${at}: visibility must be public or private`);
    bad(app.maintainer === null || typeof app.maintainer === 'string',`${at}: maintainer must be a name, or null while nobody is assigned`);
    bad(app.status === 'candidate',`${at}: status is set by review of evidence, so the registry only accepts candidate`);
    for (const lane of Object.keys(registry.lanes ?? {})) {
      const pin = app.lanes?.[lane];
      if (!pin) { bad(false,`${at}: no pin for lane ${lane}`); continue; }
      bad(SHA.test(pin.revision),`${at}/${lane}: revision must be a full commit SHA`);
      bad(typeof pin.ref === 'string',`${at}/${lane}: ref is missing`);
      bad(TAF_METHODS.includes(pin.taf),`${at}/${lane}: taf must be one of ${TAF_METHODS.join(', ')}`);
    }
    for (const p of app.profiles ?? []) bad(profiles.profiles[p.id],`${at}: unknown profile ${p.id}`);
    const seen = new Set();
    for (const s of app.scenarios ?? []) {
      bad(ID.test(s.id ?? '') && !seen.has(s.id),`${at}: scenario id ${s.id} is invalid or repeated`);
      seen.add(s.id);
      bad(KINDS.includes(s.kind),`${at}/${s.id}: kind must be one of ${KINDS.join(', ')}`);
      if (s.kind === 'suite' || s.kind === 'load') bad(Array.isArray(s.command) && ['node','npm'].includes(s.command[0]),`${at}/${s.id}: command must start with node or npm`);
      if (s.kind === 'manual' || s.kind === 'planned') bad(typeof s.reason === 'string',`${at}/${s.id}: say why it does not run`);
      if (s.kind === 'probe') bad(app.profiles?.length,`${at}/${s.id}: a probe needs profiles`);
      for (const need of s.needs ?? []) {
        bad(/^(command|fixture|platform|feature):.+/.test(need),`${at}/${s.id}: cannot check "${need}"`);
        if (need.startsWith('fixture:')) bad(app.fixtures?.some(f => f.id === need.slice(8)),`${at}/${s.id}: unknown ${need}`);
      }
      for (const lane of s.lanes ?? []) bad(registry.lanes[lane],`${at}/${s.id}: unknown lane ${lane}`);
      for (const [name,re] of Object.entries(s.extract ?? {})) try { RegExp(re); } catch { bad(false,`${at}/${s.id}: bad pattern for ${name}`); }
    }
  }
  return out;
}

export function loadRegistry(path = home+'registry.json') {
  const registry = readJson(path), profiles = readJson(home+'profiles.json');
  const found = problems(registry,profiles);
  if (found.length) throw Error('The registry has problems:\n  '+found.join('\n  '));
  return {registry,profiles:profiles.profiles};
}
