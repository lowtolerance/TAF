// SPDX-License-Identifier: GPL-2.0-or-later
// Build only against the operator's external id-Software/Quake WinQuake tree.
// Adapt a temporary copy, never the checkout or a game's data directory.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const [, , source, output, cc = process.env.CC || 'gcc', target] = process.argv
if (!source || !output) throw Error('node build.js WinQuake output [cc] [zig-target]')
const zig = /^zig(?:\.exe)?$/i.test(basename(cc))
const windows = target ? target.includes('windows') : process.platform === 'win32' || cc.includes('mingw')
const local = fileURLToPath(new URL('.', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'taf-quake-build-'))
const units = `
  cl_demo cl_input cl_main cl_parse cl_tent chase cmd common console crc cvar draw
  d_edge d_fill d_init d_modech d_part d_polyse d_scan d_sky d_sprite d_surf d_vars d_zpoint
  host host_cmd keys menu mathlib model net_dgrm net_loop net_main net_vcr net_bsd nonintel
  pr_cmds pr_edict pr_exec r_aclip r_alias r_bsp r_light r_draw r_efrag r_edge r_misc r_main
  r_sky r_sprite r_surf r_part r_vars screen sbar sv_main sv_phys sv_move sv_user
  zone view wad world cd_null snd_dma snd_mem snd_mix
`.trim().split(/\s+/).map(x => x + '.c')

function adapt(file, text) {
  // Use portable C paths on both systems. Windows SDK calls are isolated in
  // platform.c, and not the engine's obsolete DirectDraw/DirectSound drivers.
  if (file !== 'net.h') text = text.replaceAll('_WIN32', 'TAF_UNUSED_NATIVE_VIDEO')
  if (file === 'net_dgrm.c') text = text.replace('#define BAN_TEST', '#undef BAN_TEST')
  if (file === 'net_main.c') text = text.replace('slistSilent = host ?', 'if (host && !strcmp(host, "127.0.0.1")) goto JustDoIt; slistSilent = host ?')
  // Software renderer aligns pointers by hand. LLP64 has 32-bit long.
  if (/^(r_|d_|common)/.test(file)) text = '#include <stdint.h>\n' + text
    .replaceAll('(unsigned long)', '(uintptr_t)').replaceAll('(long)', '(intptr_t)')
  // A large inlined renderer frame invalidates the old +/-10 KB estimate.
  // Ask Windows for this thread's actual stack bounds instead.
  if (windows && file === 'r_main.c') {
    const check = /delta = \(byte \*\)&dummy - r_stack_start;\s*if \(delta < -10000 \|\| delta > 10000\)/
    if (!check.test(text)) throw Error('Unrecognized stack check')
    text = 'extern int taf_stack_available(void);\n' + text.replace(check, 'if (!taf_stack_available())')
  }
  // Keep array indexing within a row under modern optimizers.
  if (file === 'model.c') text = text.replaceAll('->vecs[0][j]', '->vecs[j/4][j%4]')
  if (file === 'r_part.c') text = text.replaceAll('avelocities[0][i]', 'avelocities[i/3][i%3]')
  // Save text is already NUL-terminated in the engine string table. Send
  // it straight to fprintf, avoiding the legacy 256-byte formatting buffer.
  if (file === 'pr_edict.c') {
    const start=text.indexOf('char *PR_UglyValueString (')
    const end=text.indexOf('return line;',start)
    if(start<0 || end<0) throw Error('Unrecognized save formatter')
    const formatter=text.slice(start,end).replace(/sprintf \(line, "%s", (pr_strings \+ [^)]+)\);\s*break;/g,'return $1;')
    if(formatter.match(/return pr_strings/g)?.length!==3) throw Error('Unrecognized save strings')
    text=text.slice(0,start)+formatter+text.slice(end)
  }
  // Report actual engine completion, including a failed flush on save.
  if (file === 'host_cmd.c') {
    const save = /fclose \(f\);\s*Con_Printf \("done\.\\n"\);/
    const load = /Host_Reconnect_f \(\);\s*\}\s*\}\s*#ifdef QUAKE2\s*void SaveGamestate/
    if (!save.test(text) || !load.test(text)) throw Error('Unrecognized host_cmd.c')
    text = 'extern int taf_saved, taf_loaded;\n' + text.replace(save,
      'taf_saved = !ferror(f); if (fclose(f)) taf_saved = 0;')
      .replace(load, s => 'taf_loaded = 1; ' + s)
  }
  return text
}

try {
  for (const file of [...readdirSync(source).filter(x => x.endsWith('.h') || x === 'progdefs.q1'), ...units]) {
    writeFileSync(join(work, file), adapt(file, readFileSync(join(source, file), 'latin1')), 'latin1')
  }
  const args = [
    ...(zig ? ['cc', ...(target ? ['-target', target] : [])] : []),
    '-std=gnu11', '-O2', '-fcommon', '-fno-strict-aliasing', '-fwrapv',
    '-Wno-implicit-int', '-Wno-implicit-function-declaration', '-Wno-int-conversion',
    '-I.', ...units, join(local, 'platform.c'), join(local, 'bridge.c'),
    '-o', resolve(output), ...(windows ? ['-lws2_32'] : ['-lm'])
  ]
  const result = spawnSync(cc.includes('/') ? resolve(cc) : cc, args, {cwd: work, stdio: 'inherit'})
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  rmSync(work, {recursive: true, force: true})
}
