# Try the offline pedalboard on a computer

Build from `embedded/esp32s3` with a C11 compiler. The desktop program links the same runtime and pedalboard as the standalone firmware. It replaces the LCD and GPIO with a text display and keyboard. Once built, it runs offline without Node, Python, a board or a serial port.

**Linux**

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror -Imain main/taf_native.c main/pedalboard.c native/demo.c -o /tmp/taf-pedals
/tmp/taf-pedals
```

**Windows PowerShell with GCC**

```powershell
gcc -std=c11 -O2 -Wall -Wextra -Werror -Imain main/taf_native.c main/pedalboard.c native/demo.c -o "$env:TEMP\taf-pedals.exe"
& "$env:TEMP\taf-pedals.exe"
```

Type one or more command letters and press Enter. Use `E` for the Enter key shown on the board. The display prints once at startup and after each tap. The `>` marks the selected pedal. The meter uses `#` and `.` for filled and empty segments. This keyboard demo simulates the controls. To hear the effects on a recording, [build the separate audio filter](AUDIO.md).

| Command | Action |
| --- | --- |
| W / S | Move up / down |
| A / D | Lower / raise the selected level |
| E | Toggle a pedal, or resume from pause |
| B | Pause, or reset to defaults if already paused |
| N / P | Next / previous focus |
| Q | Quit |

Try `sdebeq` to select Echo, raise its level to 100%, turn it off, pause, resume and quit. Both upper and lower case work. The program also accepts piped commands and exits at end of input.

```sh
printf 'sdebeq\n' | /tmp/taf-pedals
```
