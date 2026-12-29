# Process an existing recording offline

The `audio` program links the board's C effects engine. It reads raw PCM from standard input and writes processed PCM to standard output. It needs no sound device, microcontroller, network connection, Python or Node.js.

Both streams use **48,000 Hz signed 16-bit little-endian stereo**. Each four-byte frame contains left then right. WAV headers and compressed files need decoding first. Diagnostics go to standard error.

## Build and run

Start in `embedded/esp32s3`. Use fresh output names because shell redirection replaces existing files. Never redirect output onto the input file.

**Linux**

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror -Imain main/taf_dsp.c native/audio.c -lm -o /tmp/taf-audio
/tmp/taf-audio 40 80 60 < take-in.pcm > take-wet.pcm
```

**Windows Command Prompt with GCC**

```bat
gcc -std=c11 -O2 -Wall -Wextra -Werror -Imain main/taf_dsp.c native/audio.c -lm -o "%TEMP%\taf-audio.exe"
"%TEMP%\taf-audio.exe" 40 80 60 < take-in.pcm > take-wet.pcm
```

On Windows, use `cmd.exe` for binary redirection. PowerShell text commands such as `Get-Content` and `Out-File` can corrupt raw bytes.

The three numbers are percentages in **Boost, Echo, Reverb** order. Use 0 to bypass an effect or 20, 40, 60, 80 or 100 to enable it. Omit all three arguments for the board's initial settings of Boost off, Echo 80% and Reverb 60%. Use `0 0 0` for dry output.

The program flushes up to 64 frames at a time. A final shorter block is valid. An incomplete stereo frame causes a nonzero exit status after any complete frames have been written. Discard the output on error.

## Convert a recording with FFmpeg

If you have an existing local recording such as `take.wav`, run this command first on either platform. The four seconds of silence at the end let the delay and reverb decay. Increase the padding for a longer tail. The filter itself returns exactly as many complete frames as it receives.

```sh
ffmpeg -nostdin -v error -i take.wav -map 0:a:0 -af "apad=pad_dur=4" -ar 48000 -ac 2 -f s16le take-in.pcm
```

Run the filter above, then wrap the processed file in a WAV container.

```sh
ffmpeg -nostdin -v error -f s16le -ar 48000 -ac 2 -i take-wet.pcm -c:a pcm_s16le take-wet.wav
```
