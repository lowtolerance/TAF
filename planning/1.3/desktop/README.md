# Nightline desktop preview

An isolated two-panel example for the combined TAF 1.3 checkout. It opens a
Nightline port for the viewer and a DCC port for a simulated friend on the same
in-memory host. It never connects to either production service. Each launch
starts a fresh host. Kestrel is a static row.

From the repository root, use a terminal of at least 40 columns and 20 rows.

```sh
node src/dev/cli.js start planning/1.3/desktop/app.js
```

Press **S** to bring Finch online. **J** redeems the invitation, and **B**
returns to the board even if the slide is still playing. An invitation can
only be used once. Press **S** twice to sign Finch off and back on for a
fresh invitation. Presence expires after one hour and is checked on use.

- **Tab** cycles panel focus. **Enter** performs the focused panel's displayed
  action. **F** collapses or restores Friends.
- **M** toggles reduced motion. **P** switches to an ASCII text view and
  disables animation until graphics return. The text view uses the same
  panel state and commands. It still redraws terminal cells and has not been
  tested with a screen reader.
- **Q** or **Escape** exits.

The mural uses a wipe at five frames per second or below and a slide otherwise. The invitation
and current room update immediately outside the animated area. Joining
illustrates the host's action check and a view change. No real game session,
mouse adapter, live runtime migration, audio or network service is involved.

Run the memory transport checks from the repository root.

```sh
node --test planning/1.3/desktop/desktop.test.js
```
