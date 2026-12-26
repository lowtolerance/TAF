# Lookout

Lookout watches web pages, ports, certificates and disk space, keeps a history and tracks incidents. It is also an example host for [live updates](live.md). A monitor that stops to update has a blind spot, so every part you would want to change can be changed while it runs.

## Try an update

1. Run `npm run lookout -- --demo`. The practice API goes down for 20 of every 75 seconds.
2. Press U, choose **Board**, then release 1.1, then Apply. Press Esc and you are on the new board with the same check picked.
3. Press U and choose the broken **Checker**. It fails its test run and the current one keeps working.
4. Choose the broken **History**. Lookout closes the writer, finds the new one cannot read the data and reopens the old one.

## What to check

Edit `.lookout/lookout.json`. Lookout applies a valid edit within a second or two. It ignores an invalid one and says why at the top of the board.

```json
{
  "failures": 2,
  "checks": [
    {"name":"Shop", "web":"https://example.com", "contains":"Example", "slow":1500, "every":30, "group":"Web"},
    {"name":"Shop certificate", "cert":"example.com", "days":14},
    {"name":"Database", "port":"10.0.0.5:5432"},
    {"name":"Backups drive", "disk":"/mnt/backups", "free":10}
  ]
}
```

| Field | Meaning |
| --- | --- |
| `failures` | Failures in a row before an incident opens. Default 2. Lookout checks again within 15 seconds after a first failure |
| `web`, `cert`, `port`, `disk` | One per check. The address, host, `host:port` or folder |
| `every` | Seconds between checks. At least 2. Default 30, or 60 for a disk and 3600 for a certificate |
| `timeout` | Seconds to wait, 1 to 5. Default 4 |
| `slow` | Milliseconds before a page or port is marked Warn |
| `contains` | Text that a page must include. Only the first 256 KB is searched |
| `days`, `free` | Warn when a certificate has fewer days left or a disk has less free space, in percent |

A redirect counts as up and is not followed. There is no check that runs a command, because [a worker must never take commands from JSON](live.md#replace-an-application-process-in-node-alpha-4).

## How each part is replaced

| Part | API | What people notice |
| --- | --- | --- |
| `lookout.json` | `createLiveResource`, `watchJsonFile` | Checks change between runs |
| Board | `createUpdateManager` with `resume` | The screen changes in place and keeps its selection |
| Incident form | `createUpdateManager` with `drain` | Anyone writing finishes on the old form |
| Checker | `createProcessHost` | Nothing. The new process is tested first and the old one finishes its batch |
| History | `registerService` | A pause while one writer closes and the next is checked |

[`hub.js`](../examples/lookout/hub.js) owns the schedule, incident decisions, storage and releases. Screens only read from it and ask it to act. Three choices are worth copying.

- A checker failure is never recorded as a failure of the thing being checked. The batch is run again. TAF restarts a crashed worker once, then the hub starts a new one every 10 seconds until it works. A manual restart clears the checker's rollback.
- The checkpoint receipt counts results, incidents, notes and acknowledgements. A new writer must report the same receipt before it is accepted.
- History 1.1 only adds a table. Going back to 1.0 keeps everything written since, and returning to 1.1 fills in the hours it missed from the results that 1.0 kept.

To ship your own release, install its code beside the current one, add it to the release table for that part and restart once. `createProcessHost` holds two entry files, so replace the older checker.

## Share it over SSH

Install `ssh2`, set `LOOKOUT_PASSWORD` to 12 or more characters and add `--ssh 2222`. Lookout listens on 127.0.0.1 unless you also pass `--host`. Everyone shares the passphrase and the user name is only a label, so do not treat it as proof of who took an incident. Viewers can take incidents and write notes. Only the terminal that started Lookout can apply updates.

## Limits

Alerts are a color, a message and the terminal bell. There is no email, text message or paging. Lookout stops watching when its terminal closes, so run it under a tool such as tmux, and use something else to watch the computer it runs on. Results are kept for 7 days.
