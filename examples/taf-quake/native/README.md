# Native software renderer

This directory contains a process adapter for the C software renderer in
[id Software's WinQuake source at bf4ac424](https://github.com/id-Software/Quake/tree/bf4ac424ce754894ac8f1dae6a3981954bc9852d/WinQuake).
The adapter and build script are GPL-2.0-or-later. See the upstream
[license](https://github.com/id-Software/Quake/blob/bf4ac424ce754894ac8f1dae6a3981954bc9852d/gnu.txt)
and [release notes](https://github.com/id-Software/Quake/blob/bf4ac424ce754894ac8f1dae6a3981954bc9852d/readme.txt).
No engine binary, upstream source tree, QuakeC program or game data is bundled.

## Build

Use an external checkout of that exact revision. Run these commands from
`examples/taf-quake` with Node and a 64-bit C compiler. The build adapts a
temporary source copy for portable software video, audio, pointers, local
networking and save acknowledgements. It deletes the copy on completion.
Use a new output path outside the repository.

Linux x86-64 with GCC

```sh
node native/build.js /path/to/Quake/WinQuake /tmp/taf-quake gcc
```

Windows x86-64 with Zig 0.13

```powershell
node native/build.js C:\dev\Quake\WinQuake "$env:TEMP\taf-quake.exe" C:\dev\zig\zig.exe x86_64-windows-gnu
```

Zig also accepts that target on Linux. Build for little-endian x86-64 with
the portable C renderer. The 32-bit assembly paths and GPU drivers are
outside this build. Some upstream C files produce legacy compiler warnings.

## Host contract

Launch via the Node service with a private working directory for every
process. Each needs trusted `id1/pak0.pak` and any additional numbered
PAKs. Mods also need their own game directory. The engine reads the
configured directory and normal registration checks apply. Use only
administrator-reviewed PAKs and saves. Never point the adapter at caller
uploads. Launch with least privilege on a trusted host. In multiplayer
the engine uses unauthenticated legacy UDP on IPv4 loopback, including
ephemeral ports for each player. Keep untrusted local processes out of
that network namespace. Broadcast discovery is disabled.

The service supplies `--mode solo`, `--mode dedicated` or `--mode client`.
Solo uses the in-process loopback driver. Dedicated and client instances
share a port and compatible data. Set `--rules dm`, `--rules team` or
`--rules coop`. Players on team 1 wear color 4 and team 2 wear color 13.
Choose a map with enough spawn points for that rule and player count.
For example, LibreQuake Lite 0.09-beta has five co-op starts on `start`
and none on `lq_e0m1`. Multiple co-op callers can repeatedly kill each
other at spawn on a map with only one starting location.

The host sends LF-terminated ASCII records on stdin. `K 119 1` presses W
and `K 119 0` releases it. Only the bindings in bridge.c are recognized.
`M dx dy` supplies relative mouse movement. `S` and `L` use the single
private `taf.sav` slot in solo mode. Serialize these two requests.
`Q` or EOF terminates the process. Q8 adds a dedicated-server-only `N map_name` request. The service
selects the map from a configured PAK rotation. The bridge checks the token
before queuing changelevel. There is no raw console forwarding.

Drain stderr separately for diagnostics. Each stdout packet begins with
one ASCII type byte and an unsigned 32-bit little-endian payload length.

| Type | Payload |
| --- | --- |
| R | Empty. Initial engine frame finished. |
| C | Empty. Client signed on and ready for motion. Repeats on reconnection. |
| I | 768 RGB palette bytes followed by one 8-bit palette index per pixel in row order. |
| A | Signed 16-bit little-endian stereo PCM at 22,050 Hz, left channel first. |
| F | One signed 32-bit little-endian frag count from the local multiplayer score entry |
| N | Current dedicated server level, a zero-padded 25-byte name |
| T | Eight signed 32-bit little-endian values. X, Y, Z, yaw and pitch scaled by 100, then ammo, health and armor. Older six-value reports are accepted. |
| S | One byte, 1 after a successful save and file close, 0 on refusal or failure. |
| L | One byte, 1 after successful reload and renewed C, 0 on refusal or failure. |

A fatal error closes the pipes. The host must reject outstanding requests
on closure or timeout. Only the host persists and rotates the private save.
