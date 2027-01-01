import {execFile} from 'node:child_process';
import {join} from 'node:path';

// Constant program, no prompts, profiles, temporary files or caller data in
// arguments. Read UTF-8 JSON on stdin and return raw WAV or UTF-8 on stdout.
const program = `
$ErrorActionPreference = 'Stop'
try { Add-Type -AssemblyName System.Speech } catch { exit 10 }
$reader = [IO.StreamReader]::new([Console]::OpenStandardInput())
$request = ConvertFrom-Json -InputObject ($reader.ReadToEnd())
$engine = $null
$wave = $null
try {
  if ($request.action -eq 'speak') {
    try {
      $engine = [System.Speech.Synthesis.SpeechSynthesizer]::new()
      if (!$engine.GetInstalledVoices().Count) { exit 11 }
    } catch [System.InvalidOperationException] { exit 11 }
    if ($request.returnWave) {
      $wave = [IO.MemoryStream]::new([byte[]]::new(8388608))
      $wave.SetLength(0)
      $engine.SetOutputToWaveStream($wave)
    } else {
      $engine.SetOutputToDefaultAudioDevice()
    }
    $engine.Speak([string]$request.text)
    $engine.SetOutputToNull()
    if ($request.returnWave) { $bytes = $wave.ToArray() }
  } elseif ($request.action -eq 'recognize') {
    try {
      $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
      if (!$installed.Count) { exit 12 }
      $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
    } catch [System.InvalidOperationException] { exit 12 }
    if ($request.phrases) {
      $choices = [System.Speech.Recognition.Choices]::new([string[]]$request.phrases)
      $builder = [System.Speech.Recognition.GrammarBuilder]::new()
      $builder.Culture = $engine.RecognizerInfo.Culture
      $builder.Append($choices)
      $grammar = [System.Speech.Recognition.Grammar]::new($builder)
    } else {
      $grammar = [System.Speech.Recognition.DictationGrammar]::new()
    }
    $engine.LoadGrammar($grammar)
    if ($request.useWave) {
      $wave = [IO.MemoryStream]::new([Convert]::FromBase64String($request.wave))
      $engine.SetInputToWaveStream($wave)
    } else {
      $engine.SetInputToDefaultAudioDevice()
    }
    $result = $engine.Recognize([TimeSpan]::FromSeconds(8))
    if (!$result) { exit 13 }
    $bytes = [Text.Encoding]::UTF8.GetBytes($result.Text)
  }
  if ($null -ne $bytes) { [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length) }
} finally {
  if ($engine) { $engine.Dispose() }
  if ($wave) { $wave.Dispose() }
}
`;

function desktop(signal) {
  signal.throwIfAborted();
  if (process.platform!=='win32' || !process.env.SystemRoot)
    throw new Error('Windows desktop required');
  return join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
}

function run(request,signal) {
  const exe = desktop(signal);
  return new Promise((resolve,reject)=>{
    const options = {signal,windowsHide:true,encoding:'buffer',timeout:60000,
      maxBuffer:request.returnWave ? 8388608 : 4096};
    const child = execFile(exe,['-NoProfile','-NonInteractive','-Mta','-Command',program],options,
      (error,bytes)=>{
        // Never repeat the PowerShell command, errors, or private text.
        if (signal.aborted) return reject(signal.reason);
        if (!error) return resolve(bytes);
        const missing = {10:'System.Speech',11:'speech synthesizer',12:'speech recognizer'}[error.code];
        if (missing) return reject(Object.assign(new Error('No installed '+missing),{code:'VOICE_MISSING'}));
        reject(new Error('Windows speech failed'));
      });
    // Early process termination may close the pipe before the write drains.
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(request));
  });
}

function wav(bytes,max) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength<44 || bytes.byteLength>max)
    throw new RangeError('Invalid WAV length');
  const data = Buffer.from(bytes);
  if (data.toString('latin1',0,4)!=='RIFF' || data.toString('latin1',8,12)!=='WAVE')
    throw new TypeError('Expected WAV data');
  return data;
}

const valid = (text,max)=>typeof text==='string' && text.length<=max && text.trim() &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text);

export function windowsVoice({phrases,capture,play}={}) {
  if (phrases!==undefined) {
    if (!Array.isArray(phrases) || !phrases.length || phrases.length>128 ||
        !Array.from(phrases).every(p=>valid(p,80)))
      throw new TypeError('Expected 1-128 speech phrases');
    phrases = [...phrases];
  }
  if ([capture,play].some(hook=>hook!==undefined && typeof hook!=='function'))
    throw new TypeError('Expected voice callback');
  return Object.freeze({
    async recognize({signal}) {
      desktop(signal);
      const wave = capture ? wav(await capture({signal}),1048576).toString('base64') : undefined;
      const bytes = await run({action:'recognize',phrases,useWave:!!capture,wave},signal);
      signal.throwIfAborted();
      const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes).trim();
      if (!valid(text,512)) throw new Error('Invalid speech transcript');
      return text;
    },
    async speak(text,{signal}) {
      signal.throwIfAborted();
      if (!valid(text,8192)) throw new TypeError('Invalid speech text');
      const bytes = await run({action:'speak',text,returnWave:!!play},signal);
      signal.throwIfAborted();
      if (play) await play(wav(bytes,8388608),{signal});
      signal.throwIfAborted();
    }
  });
}
