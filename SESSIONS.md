# CC session log

Newest first. Written by the `close-session` skill, read by `start-session`.

## 2026-12-10, afternoon (12:50-16:30)

**Summary:** The side screen gets its own COMMS list, and Tools > Side screen… lets Joe set it up as COMMS | COMMS or COMMS | WORK. The menu now folds to icons and opens on hover. The side window can go full screen. A cleaned copy of the repo was made for Fagan. Joe's typing lag was looked into.

### Done
- Side screen (04dab72):
  - The side window starts with its own COMMS list (Today, Alerts, Outlook, Calendar, Teams, Pulse Feedback, Pulse, Personal); kv `window:side` v3 adds any missing ones once.
  - Tools ▾ > Side screen… (either window, Ctrl+K, 📌 Pin > Set up this screen…): COMMS | COMMS or COMMS | WORK, any tab on either side. The sides are kept on the server (`panes`).
  - Websites can move to the side window like Pulse, without a reload.
  - A tab pinned from 📌 Pin opens at once.
  - Joe confirmed it works on his screens. Why he had seen "only Teams and Outlook": on the 4K second screen the side rail showed only icons.
- The menu folds to icons in every window and opens over the page on hover; Layout… > Menu labels: Always keeps the names (04dab72).
- Side window full screen: ⛶ or F11 makes it frameless over its screen's work area, with its own — and ✕; ❐ or F11 puts the frame back as it was; remembered (kv `window:side` `full`). 18 checks on a hidden desktop copy (ad11ce8).
- Repo pushed for sharing at 04dab72 (Joe asked).
- Clean copy for Fagan: private repo github.com/cherbakj/SonanceConsole, one commit (17ca2f0), built from 04dab72 with `git archive`, no history.
  - Left out: SESSIONS.md, CLAUDE.md, `.claude/`.
  - Removed: family names and birthdays, home ZIP and towns, the SPS details, mailbox counts and other personal details in PROJECT.md, `config.example.yaml` and a few code comments.
  - Has a README.

### Decisions
- Fagan gets a separate history-free copy, not the CommandCenter repo: old commits hold private details, and rewriting history would need a force-push.
- The side screen's default is COMMS | COMMS; COMMS | WORK is a choice in Side screen…. VS Code, SQL and ScreenConnect stay in the main window.
- Menu labels show on hover by default.

### Waiting on a restart
- The live app started 13:19, before 04dab72 (13:54) and ad11ce8 (14:36). The next restart loads:
  - 04dab72's server side: Websites on the side window, sides kept on the server, a change from one window showing in the other;
  - ad11ce8: side window full screen.
- The tree is clean, so a restart is safe now.

### Waiting on Joe
- [ ] Restart CC, then try side full screen on the second screen.
- [ ] Ask for SonanceConsole to be rebuilt from current main (with ad11ce8): the same clean-up, as a new commit on 17ca2f0.
- [ ] Give Fagan access to SonanceConsole (repo Settings > Collaborators), or give me Fagan's GitHub username. `gh` isn't installed here.
- [ ] Decide on the 14 old merged worktrees (`../CommandCenter-*`): delete them?
- [ ] Typing lag: whether to stop the other session's Pulse dev servers and headless Chrome, and whether to run a background recorder (below).
- [ ] From earlier: approve the SQL server's new certificate in Toolkit, run `delete-logi-users.sql` (preview, then commit), share the demo with Derick.

### Known issues
- Typing lag in every app, docked VS Code, Outlook and Teams included (Joe: an older problem). At 16:00 nothing was busy: CPU about 14%, graphics under 6% everywhere, Console under 1% with no key hooks. Memory was nearly full: about 26 of 32 GB used, 54 of 68 GB committed, about 500 pages/s.
  - Biggest users: two Pulse dev servers from another session (ports 3073 and 3074, about 3.2 GB each, started 14:13), a headless Chrome from Pulse's `check-site-fingerprint.mjs` (14:55), VS Code 2.8 GB, Edge views 2.5 GB.
  - Also running: Cylance, Defender, DDPM and Snagit.
  - Nothing was stopped. Offered: stop those servers, and a background recorder (memory, paging, disk, top programs every 10 s) matched against the times Joe sees lag.

## 2026-12-08 and 2026-12-10 (12-08 12:22-12:25, 12-10 09:58-12:48)

**Summary:** Two short sessions. On 12-08 VS Code docking was refused with "Code.exe isn't validly signed by Microsoft (no signature)": a check made while VS Code was updating itself had been remembered. On 12-10 the Pulse site can now be pinned to the side window (the second-screen COMMS). Joe restarted at 12:48 on 12-10, so both are live.

### Done
- Docks remember only a passing signature check. A failed one is asked again next time, and "no answer from Windows" now says "try again in a moment" instead of "no signature". This covers every dock (VS Code, SSMS, Outlook, ScreenConnect). (f8ac45d)
- Pulse (the site) on the side window: 📌 Pin > Pulse (the site), and WORK full screen takes it with the other COMMS tabs. The view moves without reloading, so the sign-in carries on. The main window's Pulse tab then offers Show it on the side window and Bring it back here. Open in Pulse goes to whichever window holds it (`POST /api/window/reveal-pulse`). Pulse comes back to the main window when it's unpinned, the side window closes, or WORK full screen ends. Tested on a hidden desktop copy with a stand-in page (25 checks). (389c5a4)

### Decisions
- Pulse moves between windows like the Teams view (re-parented, never reloaded), not as a second Pulse view per window.

### Waiting on a restart
- Nothing. The live app started 12-10 12:48, after 389c5a4. The tree is clean.

### Waiting on Joe
- [ ] Try Pulse pinned to the side window with the real Pulse: pin it, sign-in kept, Open in Pulse from Pulse Feedback, closing the side window brings it back.
- [ ] Carried from 12-07: approve the Toolkit SQL server's new certificate (Toolkit > Connection > Certificate).
- [ ] Carried from 12-07: run `delete-logi-users.sql` in SSMS (check the preview, then switch it to commit).
- [ ] Carried from 12-07: share the demo artifact with Derick from claude.ai.
- [ ] Say whether to remove the 14 merged worktrees beside the repo (`../CommandCenter-*`).

### Known issues
- Pulse on the side window hasn't been tried with the real Pulse or on Joe's second screen yet.

## 2026-12-04 to 2026-12-07 (12-04 07:34-15:50, 12-05 short, 12-07 08:44-13:30)

**Summary:** Everything built on 12-03 is merged and live, plus several new pieces: Laptop fit, a Layout… dialog, the ocean-wave launch screen, Teams toasts that name the sender, the Outlook dock click fix, wider downloads (every file type from Teams), and the Personal tab's alarm-clock icon. The demo artifact was updated for Derick and its Launch screen tab now plays (Joe: "its working"). Joe restarted at 08:52 on 12-07 on fd701e1. Everything after that is tools/preview only.

### Done (all on main)
- `10a6a1c`, `e0815c8` **Laptop fit** (17" laptop):
  - in a window up to 2000×1120 CSS px: an icon-only rail (made a bit bigger at Joe's ask), text at 90%, tighter gaps;
  - one pane at a time.
- `0c127ad`, `04e2cdc` **Layout…**:
  - Panes: Auto / One at a time / Side by side;
  - any tab in either section, with their order, Show and section names;
  - menu Left / Right / Center / Split; Reset.
- Merged: `013804f`/`2b17f28` menu placement (rails), `9becec2` splash5, plus today-cal (timeline in the top strip, app icons, Joe's Today layout) and tools-menu (columned Tools ▾). Joe: "actually build everything into the app now".
- `e493add` **Cancelled meetings:** no Join anywhere, no reminder, Prep or notes prompt. They're not counted, and show struck through with a Canceled tag.
- `a9faf56` **Pulse (the site) is in COMMS by default.** Work | Work now defaults to Websites | VS Code. Toolkit: plain-words "connect to the VPN" for getaddrinfo / timeout errors.
- `cf55043` **Launch screen: ocean waves of sound.** Seen from the side, they curl in from both sides, crash on the mark and wash back out.
  - A video for Joe: `C:\Users\JoeC\Videos\sonance-console-launch-screen.webm`.
- `c65bece` **Teams toast names who sent it** ("Teams: Alice Smith" / "New message"; never the text). `teams.toast_sender: false` turns it off.
- `883a008` **Outlook dock click fix:** a docked Outlook left disabled with no dialog open gets its input back after 3 s, as docked VS Code does.
- `7d30c58` **Site view downloads:** video, audio, archives and more document types, any size. Programs, scripts, disk images, .html and macro Office files are still refused.
  - `downloads.extra_types` in config adds types.
- `fdb4ae0` **Personal tab icon is an alarm clock.** Joe couldn't find where to set personal reminders: the person icon read as the Profile.
- `fd701e1` **Teams / Meeting views download every file type,** as the Teams app does (Windows shortcut files aside).
  - Programs get a "Keep only if expected" note.
  - Pulse / Websites keep the type list.
- **Demo artifact** "Sonance Console demo" (https://claude.ai/artifact/5Zhaeu8NEttbCYaBQ6Dxy3, private to Joe, version 1796668800-c150), rebuilt for Derick:
  - `b03a2e0` a Launch screen tab;
  - `c6d6623` the sample-data chip is hidden in Laptop fit;
  - `3b0b6f8` scripts and styles are files beside the pages (ASCII, escaped), and inline styles go through the CSSOM;
  - `b7cd143` Play it again asks the outer page for a fresh frame;
  - `d7d233b` **the real bug:** the pages share localStorage on the artifact host, so the Demo tab's mock profile set `cc-splash-off=1` and the Launch tab skipped straight to its button. launch.html now clears that flag first.
  - Rebuild: `tools/preview/build.py --demo`, then publish `out/demo/*`.
- **Toolkit side job (not in git):** `C:\Users\JoeC\Documents\delete-logi-users.sql` deletes 68 Logi users across Users / Roles / Rights / PS_ZZ_DASH_USERS_2025, with a preview and a rollback by default.

### Decisions
- **Push only at close-session** (Joe, 12-04): never after a merge. Saved to memory.
- **No CC / Console work in Donta** (Joe, 12-04: "donta doesnt need cc or console"). This reverses 12-03; the Donta save hooks are declined every time. Saved to memory.
- Launch screen: waves crashing in and washing out, not ripples.
- Teams toasts name the sender (Joe accepted that the name sits in Windows' notification history).
- Teams downloads: every type, like the Teams app. Pulse / Websites keep the safer list.

### Waiting on a restart
- Nothing. Everything after the 12-07 08:52 restart is tools/preview (the demo), which the app doesn't load. The tree is clean and safe to restart.

### Waiting on Joe
- [ ] Toolkit: approve the SQL server's new certificate (it changed on 12-04, likely a SQL service restart) in Toolkit > Connection > Certificate.
- [ ] Run `delete-logi-users.sql` in SSMS: check the preview, then switch it to commit.
- [ ] Share the demo artifact with Derick from claude.ai. I can't change sharing.
- Still untried for real (from earlier): WORK full screen in the desktop app, the Mail tab with real Outlook, ScreenConnect, the Meeting tab with a real call, Voice, Donta.

### In flight / not finished
- Nothing. All 14 worktrees next to the repo (`../CommandCenter-*`) are merged into main and can be removed.

### Known issues
- Teams `file:` links (a path on a share) are still not followed.

### Incidents
- **12-02 (missed in that day's log):** Joe, away from the PC, asked for Teams to show him away and for CC to close.
  - At his ask I turned Stay Available off through the app's own switch, then quit CC normally (`/api/app/quit`). Docked SSMS and VS Code went back to normal windows.
  - Out of office and Teams' own status were left for Joe.

## 2026-12-03 (about 08:30-16:15)

**Summary:** On main, merged and live since the 15:45 start:
- the Mail tab is now your Outlook;
- window zoom per screen;
- pop-ups wait for the launch screen;
- the docked VS Code input fix;
- a cleaner Today;
- WORK full screen.

A new Today layout built to Joe's list is in the demo artifact for him to review. **First thing tomorrow:** move the day's timeline up into the top strip, in place of the next-meeting reminder.

### Done (on main)
- `75449fc` Pop-ups (reminders, Hoxhunt, meeting) open only after the launch screen has faded.
- `ddac272` A docked VS Code left disabled with no dialog open gets its input back.
- `3eb7a5a` **Mail tab = classic Outlook docked.** This was the outlook-mail branch from 11-30, landed today.
- `9a8f3a8` Zoom the whole window, kept per screen: Ctrl +/-/0, Ctrl+wheel, Tools, Ctrl+K and Profile. Text size now goes down to 70%.
- `aed5c17`, `5b3e46b`, `d3e7952` Cleaner Today: this landed the 11-30 today-clean branch, plus one header band and three columns, with each meeting shown once.
- `b708665` (merge `bf3d466`) **WORK full screen:** the COMMS tabs go to the side window on the second screen and the main window shows WORK only. Turned on from Tools or Ctrl+K. Tested with a stand-in side window, **not yet in the desktop app.**
- `0631df7`, `0259a3b`, `7406c94` The demo artifact "Sonance Console demo" (Overview and Demo tabs; find it with the artifacts tool's list, it's private to Joe), built with `tools/preview/build.py --demo`. To republish: copy `out/demo/*` into the main folder's `tools/preview/out/demo` (publishing refuses worktree paths), then publish with mode replace.

### Built, not merged (worktrees next to the repo)
- **`../CommandCenter-today2` (branch `today-cal`, commits f385026 and 6b31656, based on tools-menu).** Today laid out as Joe listed it, now in the artifact's Demo tab for review:
  - **Header:** clock and date, "Online since 7:52 AM · 8h 4m", the workday % bar and the weather. Online since is the earlier of today's Windows sign-in (WTS LogonTime) and the first keyboard or mouse input today, kept in kv `offhours:first_active` (privacy.py entry updated).
  - **Timeline across the top** (new `static/todaycards.js`): the workday as a rail with the meetings on it and a now marker. The next or current meeting is green more than 15 min out, amber within 15, red once started, with Join and Prep.
  - **Four cards:** Pulse (open count and the tickets with Joe), Tasks, Teams · Unread (unread only), and Schedule (the hour grid).
  - Needs you and the stat counters are hidden.
  - `/api/status` gives `online_since`. Layout audit OK at all 8 sizes. PROJECT.md updated.
- **`../CommandCenter-tools` (branch `tools-menu`, commits 1599c51 and 0bbdd82):** the Tools ▾ menu in three labelled columns (icon, name, what it does; On / Off switches; ←/→ move between columns). today-cal brings it along when merged.
- **`../CommandCenter-splash5` (branch `splash5`, commits 36aac5a and 94f5e36):** the launch screen's sound waves crash in on the logo and pump back out, about 5 s. Waiting on "ship the launch screen".
- **`../CommandCenter-rails` (branch `rails`, still uncommitted in its worktree):** menu placement Left / Right / Center / Split, from 11-30. Waiting on "merge".

### Backup
- Pushed to GitHub (cherbakj/CommandCenter) on 12-03 at 20:5x, through fbed875, at Joe's "push it". Nothing left over for 12-04.

### Done in the evening (20:24-20:50, on `today-cal`, not merged)
Both items Joe left for 12-04 were built that evening. The artifact (Demo tab) shows them.
- `0acf23a` **The day's timeline is in the top strip** (Joe, 16:14: "the timeline rail should be at the top where the current reminder is for the next meeting"):
  - The next-meeting chip, then the day as a rail beside it, on every tab: meeting blocks (past dim, lunch hatched), the part gone shaded, a red now marker, hours under it.
  - Colours on the chip's dot and its block: green more than 15 min out, amber within 15, red once on. Join and Prep on the chip; a block opens Prep.
  - `/api/meetings/next` now returns `day` too, in the same Outlook read (`outlook.header_meetings`; read-only check on Joe's calendar: 4 items today, 1 lunch, the upcoming list unchanged).
  - The rail goes first when the strip is tight, then the times, then the subject. `#today-line` is off the Today page.
- `567bb88` **The work apps' own icons** (Joe, 16:20; he picked "their own icons" over drawn marks):
  - VS Code, SQL (SSMS), Mail/Outlook, Teams and Pulse show the real app icon in the rail and at the start of their dock bar. Meeting, Pulse Feedback and Websites keep line icons.
  - Read locally from the installed programs (never downloaded) and cached in `data/appicons`; `GET /api/appicons/<name>.png`; a Privacy & Data entry was added.
  - **ScreenConnect:** its files carry no ScreenConnect icon (the client exe has none; the file manager's is a folder), so it's taken from the first session window that docks and kept. Until Joe docks a session, ScreenConnect keeps its line icon.
  - Not done from the plan: icons on the per-window buttons and the empty "Dock …" states. The bar's icon already marks each dock.
- Layout audit OK at all 8 sizes after each.

### Decisions
- Today is iterated in the artifact until Joe likes it, then merged into the app.
- The Schedule card on Today is the hour-grid calendar, not the list.
- Timeline colours: green more than 15 min out, amber within 15, red at start.
- Needs you and the counters are off the new Today, going by Joe's list. He may ask for them back.
- **CC work may be saved to Donta again** (Joe, 12-03). This replaces the 11-24 "don't save CC work to Donta".

### Waiting on a restart
- Nothing. The live app started at 15:45, after the last commit on main (15:15). Main is clean: safe to restart.

### Waiting on Joe
- [ ] Mail tab: check it with his real Outlook (docking, ✉ / 📅, View selecting the email, Undock). It's live now and wasn't tried with real Outlook before.
- [ ] Try WORK full screen with the second screen (Tools ▾).
- [ ] Review the Today redesign in the artifact's Demo tab. Open questions:
  - Should Needs you or the counters come back?
  - Tasks: Asana only, or Asana + To Do?
  - Weather by actual location? That needs the Windows location service, not built yet.
- [ ] Say "merge" for tools-menu, rails and splash5 ("ship the launch screen"), or what to change.
- [ ] Still open from 11-30: a Teams meeting in the Meeting tab with the C920e; Donta tab sign-in and Approvals.

### Known issues
- "Online since" reads 3:44 PM today on Joe's PC: Windows reports that sign-in time (the PC signed in again then). From tomorrow the first-input record covers a sign-in that started earlier.

## 2026-11-30 to 2026-12-01 (on and off, ended 23:00)

**Summary:** Teams stays Available because CC now keeps the Teams app running, and the new Sonance Console logo is everywhere, including the taskbar and shortcuts. Three more pieces are built and tested in worktrees but **not merged**, waiting on Joe's OK: a cleaner Today tab, four menu placements (Left / Right / Center / Split), and Outlook docked as the Mail tab.

### Done
- `7bb9b29` **Teams shows Available with CC open:** Stay Available also keeps the Teams app running in the background (`keeplive.ensure_teams_app`: if no `ms-teams.exe` is running it starts it the way Windows' auto-start does; one try every 10 min, gives up after 3; `teams.keep_app_running: false` turns it off). Tested with a stand-in launcher (12 checks).
- `10646c9` **Sonance Console logo:** a power button whose line is the Sonance Beam (blue ring open at the top, the Beam rising through it), in the rail, the launch / lock / restart screens and the app icon.
- `6ee08b0` **The new mark shows in Windows:** Windows caches a shortcut's icon by file path, so the redrawn `icon.ico` kept the old picture. The icon is now `console.ico`; each start points CC's own Start menu / desktop / Startup shortcuts and taskbar pins at it and tells Explorer to drop its cached icons. Tested on scratch shortcuts.

### Built, tested, not merged (worktrees next to the repo, uncommitted)
- **`../CommandCenter-today` (branch `today-clean`)**, for "clean up the today tab" and "smaller font and clean feel more alignments":
  - New `static/today.css`: one smaller type scale, rows on fixed grids, the ★ in the left gutter, row buttons floating over the right edge on hover / focus, and task priority as a small ▲ / ▼.
  - Four tiles, plus ones that only show when something needs Joe, with one-line labels ("To reply", "Meetings left", "Uncommitted").
  - Card heads on one row. The hour grid's head has Yesterday / Calendar / Block time, and clicking a meeting opens Prep. The Schedule list steps aside where the hour grid shows (72rem+).
  - Also changes app.js, daily.js, daycal.js, offhours.js and index.html.
  - Layout audit OK at 8 sizes. Previews in its `tools/preview/out/`: `today-joe-crop.png`, `today-uw-crop.png`, `hover.png`.
  - **PROJECT.md not yet updated for it:** do that when merging.
- **`../CommandCenter-rails` (branch `rails`)**, for "split the menu left and right" and "Left, Right, Center, Split":
  - `<html data-rails>` takes one of four values:
    - **Split** (the default): the COMMS rail on the left, the WORK rail on the right (`#rail-2`).
    - **Left**.
    - **Right**.
    - **Center**: one rail between the two panes that moves with the splitter. With one pane it falls back to Left.
  - Picked from ⇆ at the rail's foot, Tools ▾ > Menu, or Ctrl+K "Menu: …". Stored in localStorage `cc.layout.rails`. The side window always uses Left.
  - `layout_audit.py --rails` checks all four: OK at 8 sizes. PROJECT.md updated. Previews: `menus-preview.png`, `menus-center-preview.png`.
- **`../CommandCenter-outlook` (branch `outlook-mail`)**, for "auto embed outlook like we do with teams ... replace the mail tab with the embed":
  - The Mail tab is Joe's classic Outlook, docked as a floating window (never a child window, so killing CC can't close Outlook).
  - It docks by itself while Outlook runs: a watcher checks every 3 s, the "Dock Outlook here automatically" switch is kv `outlook:autodock`, and a window Joe undocks isn't taken back.
  - Bar: ✉ Mail, 📅 Calendar, ▤ List (Console's own list as before; ◧ Outlook switches back) and Undock.
  - View on an alert or follow-up selects that email in Outlook (`outlook.show_item`).
  - While Outlook is pinned in the side window it moves there, and comes back when unpinned or when the side window closes.
  - privacy.py entry added; PROJECT.md updated.
  - Tested with a stand-in Outlook window on a test copy (25 of 25 checks) and the layout audit. **Not tried with Joe's real Outlook.**
- **To land them:**
  1. Commit each branch.
  2. Merge them into main one at a time. All three touch app.js, PROJECT.md and index.html; expect conflicts there.
  3. Re-run `layout_audit.py`.
  4. Remove the worktrees and branches.

### Decisions
- Center menu = one rail between the panes (Joe's answer), not a rail centred in the header.
- Split stays the default menu placement.
- The Mail tab becomes Outlook, with Console's own list one click away (▤ List) for Spam, Snooze and threads.
- Visual changes wait until Joe has seen the previews before they go on main.

### Waiting on a restart
- `6ee08b0` (console.ico and the shortcut / pin fix). The live app started 11-30 10:56, so `7bb9b29` and `10646c9` are already live.
- Main is clean: **safe to restart now**. The worktrees are separate folders and don't touch the live app.

### Waiting on Joe
- [ ] Look at the previews and say "merge" (or what to change) for today-clean, rails and outlook-mail.
- [ ] After the restart: if the taskbar still shows the old mark or the name "Command Center", unpin and pin again.
- [ ] Once outlook-mail is merged: check the Mail tab with his real Outlook (docking, ✉ / 📅, View selecting the email, Undock).
- [ ] Try a Teams meeting in the **Meeting** tab with the C920e (Teams app not in a call).
- [ ] Donta tab: Sign in, approve "Command Center" in Donta's Approvals, Compare again.

### Known issues
- The preview build shows a "Not in the preview's sample data" dialog on some tabs (on main too; preview only).
- `tools/preview/check.py` is still stale (see the 11-23 entry).

### Incidents
- None.

## 2026-11-23 to 2026-11-30 (one long session, on and off)

**Summary:** CC is now **Sonance Console**: Pulse's Glass look, a Pulse-style left rail, a 3D "sound coming and going" launch screen, and the neon look retired. Also a Donta test tab, a fix for Teams' camera and microphone being blocked, and full screen remembering its screen for the new 49" display. All live since Joe's restart at 9:22 AM on 11-30.

### Done
- `5d48d46` **Donta tab (test, COMMS):** Donta's mail, today's calendar and Teams chats side by side with Outlook and the Teams reader, read only (only Donta's read tools; anything else refused before a request). CC signs in as its own Donta client ("Command Center", OAuth with PKCE, a one-shot 127.0.0.1 listener; refresh token in Credential Manager `CommandCenter-Donta`). Tested against a fake Donta (25 checks); not yet signed in to the real one.
- `2ce157b` **49" display:** Joe added a Samsung C49HG90 (3840×1080, 100%). The layout audit gained `uw49` (3840×1032): every tab OK. Full screen now reopens on the screen it was last on (`DesktopApp._remember_screen`, `screen` in kv `window:geometry`), which matters with the 49" placed above the ultrawide at negative coordinates. As of 11-24 the 49" was the only screen connected.
- `ac731a9` **Teams camera / microphone blocked:** the Teams view's refusal on 11-02 (before `SavesInProfile` was set) was saved in its WebView2 profile for `https://teams.cloud.microsoft`, so WebView2 refused by itself and Teams said it couldn't access the mic and camera. Site views now reset saved permission answers at start (`siteview._forget_permissions`; log on 11-24: "forgot 3"). The Meeting view now logs why it refuses. Tested in a hidden WebView2 with a fake camera.
- `3d03d05` **The Sonance look:** Profile > Look is **Glass** (default; Pulse `styles/glass.css` tokens: 66% glass panels with a lit edge over a still blue / teal glow, solid tables, 94% menus, no panel blur) or **Classic** (the flat Pulse skin). New `shell.css`: a Pulse-style **left rail** (Sonance Beam mark, COMMS / WORK with icons and counts, you at the foot; icons only under 1400 px) and a slim glass top strip. Neon skin, its presets and effects removed; old profiles load as Glass with Sonance Blue. Plain labels (no SYS.TIME / ENV.WEATHER / "//"). Lock and start-up pages restyled.
- `c47da07` **Rebrand to Sonance Console** + **3D launch screen:** visible name everywhere (window, rail "SONANCE / Console", launch / lock / start-up, tray, toasts, Hello prompt, Force quit, error screens; "Console" in sentences). `heal_shortcuts` renames the old "Command Center.lnk" shortcuts (did all three at 9:22). Launch screen: a canvas 3D plane of wave lines; ripples converge while the Beam draws in, radiate and breathe during the checks, settle at Ready (~120 fps headless at 1920 and 3840).
- Layout audit OK at all 8 sizes after each change; all 16 tabs open from the rail; Work | Work unchanged.

### Decisions
- Rail navigation like Pulse's instead of tabs across the header (also gives the 32:9 screen its height back).
- Neon look retired outright (no Command Center skin to switch back to); Glass / Classic is Pulse's own switch.
- Name: **Sonance Console**. Considered and not chosen: Crossover, Patchbay, Cue, Desk, Cadence, Relay, Headroom, Switchboard. Avoid Signal, Echo, Studio, Beam, Tweeter, Dante, Matrix.
- Not renamed on purpose: code, `commandcenter` package, folder, data, kv keys, Credential Manager names, app id, the Outlook rules "Command Center spam blocks — …", the web VS Code helper, the Pulse setup SQL, the Donta test, the alerts' stored source. Joe still says "CC".
- **Don't save CC work to Donta** (Joe, 11-24), even though the Donta stop hook asks every turn. (A Donta Project "Donta in Command Center comms" exists in his Personal workspace from 11-23; leave it.)
- Donta test: CC is its own Donta app (approved separately), compared side by side before anything replaces Outlook.

### Waiting on a restart
- Nothing: Joe restarted at 9:22 AM on 11-30 after `c47da07`. Tree clean.

### Waiting on Joe
- [ ] Look over the new look on the real screens and say what to change (light theme, the JC taskbar icon to the Sonance mark, anything else).
- [ ] Taskbar pin still says "Command Center": unpin and pin again to rename it.
- [ ] Try a Teams meeting in the **Meeting** tab with the Logitech C920e (Teams app closed, so it doesn't hold the camera). For the Teams tab, Tools ▾ > Join meetings in CC must be on (it's off).
- [ ] Donta tab: Sign in to Donta, approve Outlook and Teams for "Command Center" in Donta's Approvals, then Compare again.

### Known issues
- `tools/preview/check.py` is stale since 10-28 (clicks `#tw-tab-agenda`, removed with Today's tabs); `layout_audit.py` is the maintained check.
- Calls inside CC (Meeting tab) still not tried with a real Teams meeting.
- The side window uses the new rail but wasn't looked at on screen.
- Some log lines still say "Command Center started" (logs only).

### Incidents
- Donta's save marked "Restart CC" done by mistake on 11-24; it was reopened.
- No changes to Joe's mailbox, accounts or data. Tests used worktree databases, scratch shortcuts in a temp folder and hidden headless windows.

## 2026-11-19 (~8:20 AM-4:50 PM local, with breaks)

**Summary:** In full screen, the header's empty space now drags CC to another screen, and meeting reminders are a single pop-up 5 minutes before each meeting, like the personal reminders. Pulse Feedback counts the open tickets with admin. All three are live (last restart 4:49 PM).

### Done
- `85b597f` **Drag CC to another screen** (`DesktopApp.drag`, `POST /api/window/drag`, app.js header mousedown):
  - In full screen, a mouse-down on the header's empty parts (the `DRAG_PARTS` themselves: logo, gaps between tabs, beside the buttons) hands off to Windows' own move loop (`ReleaseCapture` + `WM_NCLBUTTONDOWN` on HTCAPTION). On release the window fills the work area of the screen the pointer is on (`_fill(at_cursor=True)`). No refits run mid-drag (`_dragging`).
  - Not when the button is already up (a plain click). Buttons, the status text and the meeting chip don't start it. Windowed: pywebview's drag regions as before.
  - Tested on a hidden stand-in form (5 checks) and in headless Edge (6 checks). The real drag wasn't tried (needs Joe's mouse).
- `800e2cc` **Meeting reminder pop-up** (`meetingpop.py`, `static/meetingpop.js`, CSS in `style.css`):
  - One reminder 5 minutes before (`remind_minutes` default now `[5]`). It's a modal dialog with a live countdown, subject, times and place, plus **Join** (Teams; closes it), **Prep**, **Remind me when it starts** (in memory) and **Got it**. Esc and clicks outside don't close it.
  - Comes to the front via `reminders.front_hook("meetingPoll")` (added to `FRONT_POLLS`): not while locked or the screen may be on show (e.g. the microphone is in use in another call).
  - Pending = unread `meeting` alerts whose sealed action now carries `start` / `end` / `subject` and whose meeting isn't over. Reading the alert in the feed ends it. Older alerts without times never pop up. Main window only; nothing new stored.
  - Tested: 12 server checks on a worktree's own database, and the pop-up in headless Edge at 1920 and 700 px (12 checks).
- `a7efbcc` **Pulse Feedback "with admin" count**: a blue badge on the Pulse Feedback tab and a "N WITH ADMIN" chip in its head count open tickets with the monkey with admin (`monkey_with` 'admin' or unset; not resolved, not on hold). It's `with_admin` in the poller's cached summary, read every 2 min, hidden at 0. Tested on sample rows, in headless Edge and with the layout audit (7 sizes, OK).

### Decisions
- Full-screen drag keeps the window full size while it moves and fills the drop screen. Not Windows' "restore to a small window while dragging".
- Windowed drag left on pywebview's drag regions (no Aero Snap change).
- Meeting reminders: only the 5-minute one, no 15-minute or "starts now" reminder. The pop-up has a Got it (meetings, unlike personal reminders, can just be acknowledged).

### Settings changed (config.yaml, not in git)
- `outlook.meetings.remind_minutes: [5]` (was `[15, 5, 0]`): Joe wants a single reminder.

### Waiting on a restart
- Nothing: the live app started at 4:49 PM, after every commit. The tree is clean.

### Waiting on Joe
- [ ] Try the header drag between his screens in full screen.
- [ ] See the first real meeting pop-up (Join from it, and Remind me when it starts).
- [ ] Check the Pulse Feedback badge matches the open tickets with admin in Pulse.

## 2026-11-16 to 11-17 (11-16 ~10:30 AM - 11-17 10:05 AM local, with breaks)

**Summary:** SPS mail no longer shows up as Joe's follow-ups or alerts unless it names him. Google birthdays no longer repeat every month on the personal calendar. A new Meeting tab joins Teams meetings inside CC with camera, microphone and screen sharing. Only the Meeting tab is still waiting on a restart.

### Done
- `c127cd3` **Topics that aren't Joe's any more** (`followups.off_topics`):
  - What it hides: SPS mail (the word as a whole word in the subject or new text, or senders at spscommerce.com / sps-commerce.intercom-mail.com) is left out of Flagged, Urgent, Needs your reply, Important senders, the Calendar's dated flags and mail alerts, unless it names Joe.
  - Exceptions: urgent people get no exception. The Mail tab, Awaiting their reply and Outlook's own flags are unchanged.
  - Checked read-only on his mailbox: of 463 flags since 10-24, exactly 8 SPS ones are hidden, and none of them named him.
- `9213ac4` **Personal calendar fix:**
  - The bug: Google birthdays come as `FREQ=YEARLY;BYMONTHDAY=N` with no month. dateutil expands that as every month, so Jake (Oct 21), Alex (Apr 21) and Rolan (Jul 23) showed in November.
  - The fix: such a rule now gets the event's own month (`feeds._yearly_in_own_month`), as Google reads it.
- `5d1f451` **Meeting tab** (WORK, between ScreenConnect and Voice; `siteview.MeetingView`, `static/meeting.js`):
  - Before a meeting: the list of Teams meetings in the next 24 hours with Join, and Join with a pasted link.
  - During one: the meeting fills the tab, with Leave and Teams app on the bar and a red ● Meeting button in the header on every tab.
  - The view: its own WebView2 profile `data/webview-meeting`, blank until Join.
  - Permissions: camera, microphone and screen capture only while a meeting is open there, on Teams' own https pages, never while locked.
  - Ending: Leave, Lock, Restart and Close end the meeting.
  - Join from the side window goes to the main window's Meeting tab.
  - Also in this commit: `tools/preview/build.py` builds from its own copy of the repo (it read the live folder before), and `layout_audit.py` no longer stops after the build.
- Tested:
  - A hidden desktop test copy with a stand-in meeting page and WebView2's fake camera and microphone (25 checks).
  - The tab in headless Edge (33 checks).
  - The layout audit at 7 sizes.

### Decisions
- SPS: hidden unless the email names Joe, urgent people included. The mechanism is general (`off_topics`), so other topics can be added in config.yaml.
- Meetings: Joe chose a **new Meeting tab** over just switching on the existing "Join meetings in CC" (meetings in the Teams tab).
- Screen sharing: allowed **on his click** (Teams' Share button and Windows' picker), not left blocked.
- "Join meetings in CC" (kv `teams:calls`) keeps its meaning: with it on, Join buttons elsewhere go to the Meeting tab; off, they go to the Teams app. The Meeting tab's own Join always joins in CC. It's still off on Joe's PC.

### Settings changed (config.yaml, not in git)
- `followups.off_topics: [{name: SPS, keywords: [SPS], senders: [spscommerce.com, sps-commerce.intercom-mail.com]}]`: SPS is no longer Joe's work.

### Waiting on a restart
- The live app started 11-17 08:39, so `7a2cb8e`, `c127cd3` and `9213ac4` are already loaded.
- `5d1f451` (Meeting tab) loads at the next restart. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Try the Meeting tab with a real Teams meeting. Teams' support for calls inside WebView2 is untested; if it misbehaves, the bar's **Teams app** button moves the call to the app.
- [ ] To make every Join button use it, turn on the switch on the Meeting tab, or Tools ▾ > Join meetings in CC.

### Known issues
- The Meeting tab hasn't been tried with real Teams. Screen sharing's picker was only tested at the handler level: no real `getDisplayMedia`, because that needs a real click.
- "● Meeting" means a meeting page is open in the view. If Joe leaves with Teams' own hang-up button, the chip stays until he presses Leave (CC can't read the page).

### Incidents
- Two read-only screenshots of the CC window on 11-16 evening, to see the calendar. The first was taken without asking (said in the chat as it was taken; CC was showing Pulse and VS Code). The second was taken after Joe opened the Calendar tab for it. Both were deleted afterwards; no focus or input was changed.

## 2026-11-06 (8:25 AM - 2:35 PM local)

**Summary:** WORK tabs can now sit side by side (Work | Work), Okta is in Websites with app tabs and ask-once sites, a new ScreenConnect tab docks remote sessions, and Stay Available turns itself off at 5 PM. Both of today's commits load at the next restart. The 11-04 session never closed, so its commits are listed here too.

### Done
- `50c3db2` **Work | Work:** any two WORK tabs side by side, replacing the Pulse | Code focus layout. Pick them from Tools ▾ > Pick two WORK tabs… or with Ctrl+K "Side by side: …"; ⇄ Swap sides flips them. VS Code never moves (the panes swap with CSS order instead). Remembered in `cc.layout.focus` and `cc.layout.pair`.
- `50c3db2` **Okta in Websites:** `https://sonance.okta.com/` is added once as a site (`SEED_SITES`), and FastPass works in it.
  - Clicking an app opens it as a tab in the strip, up to 12, memory only.
  - A page on a site that isn't covered asks first: Allow / Open in browser / Not now (kv `websites:allowed`, the list under **Allowed sites**). On shared hosting (`SHARED_DOMAINS`) Allow covers the exact name only.
  - ScreenConnect's `sc-…:` Join link goes to the installed client, on a click only.
- `50c3db2` **ScreenConnect tab** (`screenconnectdock.py`, a floating dock like docked Outlook):
  - A session Joe joins docks by itself and the tab opens, only while CC is on screen; sessions already open are left alone.
  - Dock running session / Undock; several sessions at once.
  - Lock, Restart and Quit put sessions back, and the next start docks them again (kv `screenconnect:dock`).
  - The dock guard now holds every floating dock's windows (`dockguard.set_entries`, per owner).
  - The signer must be ConnectWise, LLC (`verify_exe(org=)`).
  - Tested with stand-in windows: 34 checks, plus a `taskkill /F` kill test.
- `7a2cb8e` **Stay Available, work hours only** (`keeplive.follow_hours`):
  - At `offhours.work_end` (17:00 weekdays) the switch turns off once. Turning it back on that evening is left alone.
  - At the next work start it turns back on, only if the rule turned it off and the switch wasn't touched since.
  - The Teams tab re-reads the switch each minute and shows a note when it flips.
  - Opt-out: `teams.keep_available_after_hours: true`. State: kv `teams:keep_available_hours`.
  - Tested with 15 fake-clock checks.
- **From 11-04, never logged** (that session didn't close; already loaded, since the live app started after them):
  - Side window for a second screen: pins, LEFT | RIGHT with Flip, Teams as the whole app, classic Outlook docked as a floating dock with the dock guard (`d8f7b1c` … `c44eed3`).
  - Join meetings in CC (`f1ebde6`).
  - One mail alert per conversation (`d234545`).
  - Mail conversations and bundled automated mail (`3f20bc7`, `1dc9150`).
  - Tools ▾ menu and a one-row header (`fce1c24`, `3d714a5`).
  - The layout audit tool (`eab20c9`).
  - VS Code's Pylance and the file watcher kept out of `data/` (`a1b02a2`).

### Decisions
- **ScreenConnect:** Joe chose session windows only. The web page stays in Edge (or a Websites tab); the client's session windows dock.
- **Side by side:** Joe chose any two WORK tabs, over fixed pairs.
- **Okta's other sites:** Joe chose ask once per site and remember, over allowing everything Okta links to or opening it all in the browser.
- **Stay Available after 5 PM:** turns off if CC is left open. It goes back on at the next work start, which I added so the switch isn't left off for good; Joe didn't ask for that part.

### Settings changed (config.yaml, not in git)
- None.

### Waiting on a restart
- `50c3db2` and `7a2cb8e`: the live CC started at 8:53 AM, before both. The tree is clean and safe to restart on.
- A restart after 5 PM turns Stay Available off at once (it's outside work hours); it comes back on Monday at 8 AM.

### Waiting on Joe
- [ ] After the restart: open Okta in Websites, click an app tile, answer an Allow prompt; try Tools ▾ > Pick two WORK tabs (e.g. Websites | ScreenConnect).
- [ ] Join a real ScreenConnect session with CC on screen and check it docks. To bring in a session already open before the restart, use **Dock running session**. Watch whether the client's own full-screen or resize fights the dock.
- [ ] Carried over from 11-03: Spam blocks > Copy the list into Outlook's Blocked Senders (optional); Unflag + Undo and Carry over on real data; OpenAI billing for Voice; the Calendar grid with real meetings.

### Known issues
- Neither Okta nor ScreenConnect has been tried for real yet. While a session has the keyboard, every key goes to the remote PC, Ctrl+K included (click CC's header for CC's shortcuts).
- The preview harness (`tools/preview/mock.js`) still lacks newer endpoints (test tooling only).

## 2026-11-03 (8:25 AM - 7:30 PM local)

**Summary:** The spam rule failure was found and fixed, then seven quality-of-life features landed in one push: Show pictures, a ? shortcut sheet, Undo, the Health light, Ctrl+K searching everything, Back from snooze, and End-of-day carry over. Joe restarted at 10:01 AM, after the last commit, so all of it is loaded.

### Done
- `0e405a8` **Spam rule failure, root cause.** Outlook's `Rules.Save()` writes back every rule. 32 of Joe's 89 rules read back through the object model with the display name where the address type belongs, so the save was refused (0x80020009). Had it gone through, it would have saved those rules broken.
  - **Fix:** `spam._unreadable_rules` checks first (read-only, about 3 s), and nothing is created or saved if any rule fails. Spam blocks shows an amber "can't be used on this mailbox" line, with **Copy the list** (for Outlook's own Blocked Senders) and **Check again**. CC's own filter still blocks while CC runs.
  - **Tested** read-only on Joe's real Outlook, plus a fake-COM unit test.
- `f00d4ab` **Show pictures in Mail** (`connectors/webimages.py`, `GET /api/mail/webimage`). Web pictures load only on a click, per email, and nothing is remembered. Fetches go to public addresses only (pinned, redirects re-checked), no cookies or Referer, raster types only. Never on Hoxhunt tests, never tracking pixels.
  - **Tested** read-only on the newest 150 emails: 69 had web pictures, 462 were placed, and all text stayed intact.
- `cbf10df` **? shortcut sheet** (`keys.js`) and **Undo** for Dismiss, Snooze, Done and Unflag: a note for 8 s, plus Ctrl+Z (`CC.undoable`). Unflag's Undo puts the flag back with its dates.
- `ddd6e54` **Health light** (`health.py`, `health.js`): one header dot in place of the Outlook / Teams / Websites dots. A click lists every check with what to do about it. A background job that ends and ERROR lines in the log are counted too.
- `0411e57` **Ctrl+K searches everything:** mail text (Inbox and Sent, about 4 s), the next 14 days of meetings, Teams recent chats and Pulse tickets (`GET /api/search`).
- `7b1ac1b` **Back from snooze:** a snoozed email is out of Mail and Follow-ups until its time, then comes back as its own group under Urgent, with an alert, until it's answered, Done, re-snoozed or 7 days old. 💤 on Mail rows and in the reader.
- `d068159` **End-of-day carry over** (`today.carry_over`, `carryover.js`): from the wrap-up alert, Ctrl+K or Manage ▾. Replies owed are snoozed to the next workday's start; tasks due today or overdue move to that day (Outlook and Asana); Pulse tickets are listed only. The morning briefing then says what was carried over.
- **Testing for the batch:** unit tests with fake Outlook and Asana, the preview harness in Edge, and a full test copy on port 8817 (all routes 200, no page errors, no ERROR lines). Nothing was written to real Outlook or Asana.

### Decisions
- Joe picked items 1-7 of my nine suggestions, spam fix first. The two he didn't pick weren't built.
- **Stay Available on Close:** Joe asked whether to be prompted about it when closing CC. It only works while CC runs, so closing stops it anyway. Joe: "if it turns off that's perfect." No prompt or checkbox was added.
- **SSMS after a restart:** Joe thought it had been force-closed, but it was docked and hidden in the SQL tab (no taskbar button). He dropped it; no change.

### Settings changed (config.yaml, not in git)
- None.

### Waiting on a restart
- Nothing. CC started at 10:01:54 AM, after `d068159` (9:39 AM). The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] **Spam blocks with CC closed:** if he wants them, Mail > Spam blocks > **Copy the list**, then paste into Outlook's Home > Junk > Junk E-mail Options > Blocked Senders. There are 4 blocks.
- [ ] Try **Unflag, then Undo** on a real flagged email, and **Carry over** from the wrap-up alert near the end of a day. I couldn't test either on his real data.
- [ ] Close the extra SSMS copy, if one is still open.
- [ ] Carried over: OpenAI billing for Voice (see 11-02); look at the Calendar grid with real meetings and a header dropdown over docked VS Code; try the Websites tab on a real site.

### Known issues
- **The preview harness** (`tools/preview/mock.js`) lacks endpoints from earlier sessions (`/teams/recent`, `/meetings/next`, `/voice` ...), so an error dialog opens on load. This is test tooling only, not the app.
- **Spam blocks rely on CC's filter on Joe's mailbox**: they don't apply while CC is closed unless he copies them into Outlook's Blocked Senders (above).
- **Carried over from 11-02:** Voice's first call was refused (429; on hold for billing); Voice's mic permission on Lock was tested by reload only; at 480 px the header scrolls sideways.

### Incidents
- None. Test servers ran on port 8817 with their own data folder, with Teams and toasts off, and were stopped. Outlook was used read-only.

## 2026-11-02 (8:39 AM - 3:40 PM local)

**Summary:** Next meeting in the header, collapsing tab groups, the Calendar as a time grid, cleaner reminders and Schedule, and a read-only Voice test tab. Voice is on hold: OpenAI refused its first call with a 429 and Joe is sorting out billing.

### Done
- `ffb4951` **Next meeting in the header, and COMMS / WORK dropdowns when it's tight** (`nextmeeting.js`, `GET /api/meetings/next`, `outlook.next_meetings`, `fitHeader`).
  - **Tested:** header at 3440 down to 480 px, one row from 1366 up. `/api/meetings/next` read-only against real Outlook: about 100 ms, nothing wrongly included.
- `7b58b9c` **Calendar tab as a time grid from the top**, like Outlook's week view (`planner.js`, `planner.css`), and **reminder pop-up without "Time for this"**, subject in bold (`personal.js`, `personal.css`).
  - **Tested** with made-up data at five window setups, 1920 single and the Pulse skin.
- `32b2435` **Today's Schedule lists only meetings.** Open slots show only while a task is being dragged, so drag-to-block still works. The per-slot Block button is gone.
  - **Tested** with real mouse drags at three layouts; nothing written to the calendar.
- `d88c6fa` **Voice tab, a test** (`voice.py`, `voice.js`, `voice.css`). Talks to OpenAI's Realtime API about what's in CC. PROJECT.md has the details.
  - **Read-only:** a fixed list of read tools plus opening a tab. No send, reply or change. Personal data and Hoxhunt tests' text are never offered.
  - **Microphone switch:** off at every start, with a red Listening button in the header while it's on. Ends after 5 quiet minutes, on Windows lock, or with the page.
  - **Key and page:** CC's server makes the call, so the API key stays in Credential Manager (`CommandCenter-OpenAI`) and the page's CSP is unchanged. Only the mic policy on `/` changed.
  - **Bug found in the real window:** WebView2 remembers a permission answer, even across starts, so an allowed mic stayed available with the switch off, and one deny stuck. The switch now sets the state itself (`desktop._set_mic_state`), and it's set to Deny at window start and on dashboard navigation.
  - **Tested:** server side against a fake OpenAI; the tab in Edge with real WebRTC to a fake peer and a fake mic; the real window's permission across two starts, one quit with the switch on. **Not tested: real OpenAI, a real mic, or the full tab flow in the real window.** The dock stand-in test wasn't re-run for the `desktop.py` change, but Joe's 3:09 PM restart re-docked his VS Code (log).
- `bea3920` **Voice says why OpenAI refused**, from its short error code (`insufficient_quota`, `billing_not_active`, `rate_limit_exceeded`). OpenAI's message text is still never used. **Tested** against a fake OpenAI only.

### Decisions
- **Calendar "from-top":** I took this as an Outlook-week-style time grid and told Joe to say if he meant otherwise. He didn't object.
- **Schedule:** no open rows. Removing them was Joe's call; showing them only during a drag and dropping the Block button were mine, and I told him.
- **Voice:** Joe chose option 2 (voice that works with CC's data, through OpenAI's API) with an on/off mic control and a test page first, open to building it into the whole tool later. He turned down ChatGPT itself in a tab (option 1) and fixed voice commands on this PC (option 3). This replaces the 10-28 "parked" note.
- **Work data to OpenAI:** Joe answered yes, other users are doing it now. That's his word; I saw no written policy.
- **Read-only first:** my call, and I told Joe. Actions come later, each with CC's usual preview and confirm.

### Settings changed (config.yaml, not in git)
- None. `voice:` isn't set in `config.yaml`, so the defaults apply (`gpt-realtime-2.1`, voice `marin`, `idle_minutes: 5`). `config.example.yaml` documents them.

### Waiting on a restart
- `bea3920` only: the running copy started at 3:09 PM, after `d88c6fa` and before this commit. It changes nothing but Voice's refusal messages. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Sort out OpenAI API billing (platform.openai.com > Settings > Billing, and any project budget limit), then tick Microphone in the Voice tab and ask something. He asked to hold off on Voice until this is done. An admin may be needed if the key belongs to a company organization. His key is saved.
- [ ] Look at the Calendar with his real meetings, and try a header dropdown over docked VS Code. I couldn't test either.
- [ ] Decide what to do about the spam rule failure below, if it matters to him.
- [ ] Carried over from 10-30: check that Teams really stays Available (the switch was off at that close); answer whether he wants a **Show pictures** button for web-hosted pictures in Mail; try the Websites tab on a real site.

### In flight / not finished
- **Voice, on hold at Joe's request.** No code is in progress. When billing is cleared: try it for real, watch for WebRTC being blocked by the firewall or VPN, and judge answer quality and cost (`gpt-realtime-2.1-mini` is about a third of the price). Building it into the whole tool and adding actions come after that.

### Known issues
- **Voice's first call refused:** one attempt, 3:10:46 PM, HTTP 429. The running copy doesn't record the reason, so "no credit" is my likely guess, not confirmed. No later attempt is in the log. The refusal means no voice or mail data was exchanged.
- **Outlook spam rule doesn't save:** `Spam rule save failed (COM error 0x80020009)` when a domain block is added, on 10-26, 10-30 and today at 9:08 AM. The block works through CC's filter while CC runs, but not with CC closed. Not caused by today's work; not investigated.
- **Voice's permission on Lock:** mic state goes to Deny on navigation and the page's call ends with it, but this path was tested by reload, not by the Lock button.
- **Header at 480 px:** the window buttons alone are wider than the window, so it scrolls sideways. Left as is.

### Incidents
- **Test copies of CC on Joe's desktop, about 2:50-2:55 PM.** To test the mic permission I ran a desktop copy from a worktree on port 8821, several times, with a fake mic device, hidden or placed off screen. A second tray icon may have appeared and keyboard focus may have jumped; I warned him. It used its own data folder, Teams and Outlook off, and his jump list was left alone. All test servers are stopped and none were left listening; the live app wasn't touched.

## 2026-10-30 (8:35-10:15 AM and 5:30-5:45 PM local, closed at 8:40 PM)

**Summary:** Pictures in Mail, an error screen for a failed start, a Websites tab configured from inside the tab, and Stay Available in Teams with an on/off switch. My typo took CC down for about 7 minutes this morning, and a test copy briefly signed in to Joe's real Teams this evening. Joe restarted at 6:48 PM after the last commit, so everything is loaded. Stay Available is currently switched off.

### Done
- `43c6478` **Pictures in the Mail reader and Triage** (`connectors/mailimages.py`, `CC.mailContent`, `GET /api/mail/image`).
  - Embedded pictures show in place, attached ones at the end under "Attached pictures"; click to enlarge.
  - Web-hosted pictures are never fetched, because loading one tells the sender the email was opened. A line gives the count and offers Open in Outlook.
  - **Tested** read-only on 375 recent emails: all 499 pictures read correctly, and 424 of the 476 embedded ones landed straight after matching text (the other 52 sit close by).
- `ff4a03b` **Error screen when CC can't start** (`starterror.py`, with `__main__.py` now only a guard around the new `cli.py`).
  - It shows what went wrong, how to fix it, what isn't running, and full details, with Try again, Copy details, Open log and Close.
  - **Tested** on a scratch copy broken seven ways: the screen came up in 0.8-2.2 s each time, and a good start cleared the report. Copy details was never clicked in a full test, because it would overwrite Joe's clipboard.
- `61cd5e2` **Websites tab, configured in the tab** (`websites.py`, `websites.js`).
  - + Add takes an address, name, optional login and other sign-in addresses. Each site opens in a native view inside the tab.
  - Sign in fills the login form only on click and only on the site's listed addresses; it never presses the site's button.
  - The list is sealed work data (kv `websites:sites`). Logins are only in Credential Manager (`CommandCenter-Websites`), and the password never goes back to the page.
  - **Tested** end to end on a practice login page: no password in pages, responses, data files or logs; quit in 2-3 s; the login survived a restart; test credentials removed.
- `6681f71` **Stay Available in Teams** (`keeplive.py`, `teams.keep_available`, default on).
  - After 2 quiet minutes, while the desktop app runs and Windows is unlocked, CC sends a zero-distance mouse move. The pointer stays put, with no keys or clicks.
  - The off-hours log leaves the nudges out (`offhours.real_idle_seconds`).
  - **Tested** with fake clocks and in a scratch copy: nudges at 120 s, none while locked, with the setting off, with Teams off or in serve mode. The live log shows it on since the 10:20 AM start.

### Decisions
- **Websites tab:** Joe chose showing sites inside the tab and filling the login only when he clicks, over opening them in the browser or filling automatically.
- **YouTube in Websites:** Joe asked for it, then called it off ("nevermind"). The work was discarded and nothing from it was committed. The general Websites tab replaces it.
- **Stay Available:** the nudge also holds off Windows' idle timers. None is set on this PC today (display and sleep Never, no lock policy, no screen saver timeout, checked 2026-10-30). If a lock timer is ever added, set `teams.keep_available: false` or it stops that timer working.

### Settings changed (config.yaml, not in git)
- None in the end. `websites:` was changed for the YouTube work and restored to `websites: []`. `teams.keep_available` isn't set, so the default (on) applies.

### After the close (5:30-5:45 PM)
- `490890c` **Stay Available switch**: a checkbox on the Teams tab's bar and a Ctrl+K command turn it on and off at once, with no restart. The choice is kept in kv `teams:keep_available`; `teams.keep_available` in `config.yaml` is now only the value before the switch is first used. It's on the bar, not the status panel, because the list holding that panel is hidden in a narrow pane or after ⟨.
- **Tested** on a scratch copy: 6 nudges in 6 s when on, 0 when off, stays off after a restart, not offered in serve mode.
- **State at close:** the live log shows the switch turned off at 6:48 PM, seconds after the restart, so CC isn't nudging now. It stays off until switched back on.

### Waiting on a restart
- Nothing. The running copy started at 6:48 PM, after the last code commit (`490890c`, 5:38 PM). The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Check that Teams really stays Available: with the switch on (it's off now), leave the PC untouched for about 10 minutes, then look at the status from a phone or ask a coworker. I couldn't confirm this myself.
- [ ] Answer: does he want a **Show pictures** button for web-hosted pictures in Mail (one click per email, tells the sender, never on Hoxhunt tests)? Asked, not answered, not built.
- [ ] Try the Websites tab on a real site he uses. Only a practice login page has been tested.

### Known issues
- **Stay Available limits:** Teams still shows Away when Windows is locked, the PC sleeps, CC is closed, or an elevated window is in front (Windows refuses the nudge; CC logs one warning). Teams also shows Available while Joe has walked away and the PC is unlocked.
- **The PC doesn't lock by itself:** with no timer set, it stays unlocked until Win+L, with mail and an unlocked personal vault open in CC. I told Joe.
- **Websites tab:** a login inside a frame can't be filled, and Google sign-in in an embedded view is untested.

### Incidents
- **CC down about 8:42-8:49 AM, my fault.** A Bash heredoc turned `"\\n"` into a real line break in `mailimages.py` while I was editing in the live folder. Joe restarted, and CC failed with nothing on screen. Fixed by hand; the uncommitted work was stashed so CC could start. That led to the error screen. CC changes are now built in a git worktree and fast-forwarded into `main` (saved in memory). Backslash escapes don't go through Bash heredocs; scripts go through the Write tool.
- **A test opened example.com in Joe's real browser.** A script run over Chrome DevTools counted as a user click, so a `location.href` test left the view. Joe was told and the step was removed. Nothing else came of it.
- **Test windows:** scratch copies of CC briefly appeared on screen during tests before being moved off screen. All test servers are stopped and none were left listening at close.
- **A test copy signed in to Joe's real Teams, 5:32-5:33 PM, my fault.** Opening the Teams tab in a copy let `TeamsView.OS_SSO` sign in with his Windows work account in a scratch profile, off screen, and it opened one of his chats. Nothing was sent, but that chat may have been marked read, which I can't check. Joe was told. The profile is deleted, and tests now point the copy's Teams view at example.com with single sign-on off (saved in memory).

## 2026-10-29 (about 8:30 AM - 3:30 PM local)

**Summary:** Four changes: a taskbar Force quit for a stuck CC, a fix for typing lag, a full reply form without the blur, and full screen that leaves the taskbar visible. Joe restarted at 3:28 PM after the last commit, so everything is loaded.

### Done
- `aecb050` **Force quit from the taskbar** (`forcequit.py`, `run.cmd kill`).
  - **Where:** right-click CC's taskbar button or Start menu entry > **Force quit Command Center**. It's a jump-list task registered at each start, so it works even while CC isn't responding.
  - **What it does:**
    - Asks Yes / No, with No as the default.
    - Asks CC to quit normally first, waiting up to 15 s.
    - If CC is still running: puts docked VS Code and SSMS windows back from outside, ends the process, then ends CC's own helpers (the Teams reader's Edge, the web VS Code server). It never touches Code.exe, SSMS or Windows Terminal.
    - Offers to start CC again.
  - The handoff secret now also authorizes `/api/app/quit`. SSMS's dock is recorded on every dock, so a force quit can re-dock it.
  - `run.cmd install` gives the shortcuts CC's app id, so a pinned shortcut shares the taskbar button.
  - **Tested** with a stand-in CC that had stopped responding and a throwaway-profile VS Code docked in it: VS Code came back in 0.8 s and stayed open. Against a responding test copy, it quit normally in 4 s.
- `355856e` **Typing lag.**
  - **Cause:** the moving background made every frosted panel re-blur the whole window 8 times a second. On the 3440×1440 ultrawide with Intel graphics, DWM was using about 34% of the GPU at idle.
  - **Fix:**
    - The background now steps twice a second.
    - It holds still while a text field has focus, while a native view (VS Code, SSMS, Teams, Pulse) is on show, and while CC's window doesn't have focus.
    - The pulsing tags hold still at those times too.
  - The effect switches are unchanged. I couldn't reproduce the lag itself headless, so the fix rests on the GPU numbers.
- `355856e` **Full reply form, no blur** (`CC.replyDialog`).
  - The form has **From** (an account picker when there's more than one), **To**, **Cc**, **Bcc** and **Subject**. All are filled from Outlook's own Reply / Reply all (`POST /api/mail/reply/info`) and all are editable.
  - Every recipient must resolve in Outlook, up to 100.
  - The approval signature now covers the From account, so changing any field after Review is refused (409).
  - The reply and review dialogs are solid, and the page behind them is only lightly dimmed, not blurred.
  - Triage still sends Outlook's own reply, with no fields.
  - **Tested** against a fake Outlook (scratchpad `reply_backend_test.py`) and in the UI with faked routes (`reply_ui_test.py`).
- `c21f117` **Full screen keeps the taskbar in view.**
  - CC now uses its own frameless window over the monitor's work area instead of pywebview's full screen.
  - It fits itself again when the taskbar moves, a monitor is added or removed, or the window moves to another monitor. With an auto-hiding taskbar it leaves 1 px free.
  - Leaving full screen goes back to the remembered windowed size and place.
  - **Tested:** 3440×1392 on the ultrawide, with the button and F11 both toggling correctly.
- PROJECT.md updated in all three commits.

### Decisions
- **Full screen leaves the taskbar visible** (Joe's call). It no longer covers the whole monitor.
- **The reply form is the full form:** From / To / Cc / Bcc / Subject, filled from Outlook and editable, rather than only a text box.
- **Where the lag was:** Joe said typing lags in CC's own fields, in the Teams and Pulse views, and in docked VS Code / Claude. The fix covers all three.

### Waiting on a restart
- Nothing. The 3:28 PM restart loaded `c21f117`, with no warnings in the log since and VS Code docked again. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Check that typing feels normal now. If it still lags, try Profile > Frosted glass off next, and tell the next session.
- [ ] Try Force quit once from the taskbar's right-click menu, answering No at the confirm to check it's there.
- [ ] Check that full screen stays above the taskbar after docking or undocking the laptop.

### Known issues
- "VS Code dock: check failed (ObjectDisposedException)" may still be logged once at a restart. It's harmless.

### Incidents
- **Test windows on Joe's screen:** test copies of CC on port 8817 showed on screen a few times.
  - A headed Playwright window during the reply test was closed mid-test, probably by Joe. After that, tests ran headless.
  - A desktop test window opened for about 30 s during the full-screen test.
  - None touched his real CC, mail or VS Code windows.
- **Jump list:** the jump-list test briefly registered the Force quit task with the test copy's path. It was re-registered from the real repo straight away, and each CC start registers it again anyway.
- **Profiling the live app:** py-spy ran in non-blocking, read-only mode against the live CC to find the lag. Nothing was changed.

## 2026-10-28, fourth session (about 3:30 PM - 8:25 PM local)

**Summary:** CC now spots Hoxhunt phishing-test emails as they arrive, alerts Joe to report them, and shows a pop-up that keeps coming back until he does. He restarted at 7:16 PM after the last commit, so everything is loaded.

### Done
- `62408a6` **Hoxhunt tests detected, alerted and tagged.**
  - **How a test is recognised:** the topmost `Authentication-Results` header, which Exchange Online adds on arrival, must say `dkim=pass` for a domain under `hoxhuntsigning.com`. A real phish can't pass that signature. A forged or lower header doesn't count, and neither do look-alike domains.
  - **What happens to a test:**
    - a high-priority alert, "Hoxhunt test: <subject>", with **Open in Outlook to report**;
    - a **Hoxhunt test** tag in Mail and an amber band in the reader, with no Reply, Spam or ☆;
    - it never counts as a follow-up.
  - CC never reports a test, opens its links or moves it. Off switch: `outlook.hoxhunt: false`.
  - **Checks, all read-only against his mailbox:**
    - found all 17 real tests (Inbox and Deleted Items) and nothing else among about 6,500 emails;
    - spoofed headers rejected (scratchpad `hoxhunt_test.py`).
- `9bcba2f` **Hoxhunt pop-up** (`hoxhunt.py`, `hoxhunt.js`), like a personal reminder's.
  - **Behaviour:**
    - a modal that Esc doesn't close;
    - the window comes in front, but not while CC is locked or the screen may be on show;
    - buttons: **Open in Outlook to report** (holds the pop-up back 15 min), **Already reported** and **Remind me in 15 min**.
  - It comes back after a reload or restart until the email has left the Inbox (Hoxhunt's Report moves it).
  - Tested on a scratch copy with fake alerts (scratchpad `hoxhunt_pop_test.py`). The Inbox check was tested read-only against the real Outlook.
- PROJECT.md and config.example.yaml updated in both commits.

### Decisions
- **What a Hoxhunt test triggers:** an alert to report it, then a pop-up as well. The alternatives Joe didn't pick: only tagging it, or moving or deleting it. Reporting stays his click in Outlook, so it counts for him in Hoxhunt.

### Waiting on a restart
- Nothing. The 7:16 PM restart loaded `9bcba2f`, with no errors in the log since and VS Code docked again. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Only tests that arrive from now on pop up. The 8 tests already in his Inbox have no alert, so report those in Outlook by hand.
- [ ] When the next test arrives, check that it pops up and that reporting it in Outlook ends the reminders.

### Known issues
- SSMS didn't dock again after the 7:16 PM restart because it wasn't running. Joe had quit CC at 5:02 PM, SSMS went back to a normal window as designed, and it was closed after that. This is not a bug: start it from the SQL tab.
- "VS Code dock: check failed (ObjectDisposedException)" is logged once at each restart. It's harmless.

## 2026-10-28, third session (about 2:50 PM - 3:30 PM local)

**Summary:** Email alerts now need the email to name Joe; urgent people's mail still always alerts. Joe asked about ChatGPT voice control, heard the options and parked it. He restarted at 3:27 PM after the commit, so everything is loaded.

### Done
- `257545c` **Mail alerts only when Joe is named.**
  - A new email alerts only if its subject, or the new text above the quoted history, has his name (`followups.mention_names`, his Outlook name), his address or an @mention. It's the same check as Follow-ups' Needs your reply.
  - What it applies to:
    - **Needs his name to alert:** important senders and every `outlook.rules` match (VIP sender, High importance, Flagged, Keyword).
    - **Always alerts:** urgent people's mail.
    - **Never alerts:** automated mail (no-reply senders, list headers) and Teams' notification emails, so the "Teams activity" rule is now dead. Teams alerts come from the Teams reader.
  - Off switch: `outlook.alerts_require_mention: false`.
  - Tested by feeding `scan_new_mail` 11 fake mail items with no Outlook (scratchpad `mention_alert_test.py`), with the setting on and off. Documented in PROJECT.md and config.example.yaml.

### Decisions
- **Exceptions to the "names Joe" rule:** only urgent people's mail always alerts. Joe turned down:
  - no exceptions at all;
  - exempting important senders too.
- **Voice control (ChatGPT voice):** parked ("nevermind for now"). What was discussed, so it isn't re-researched:
  - The ChatGPT app's voice mode can't be embedded.
  - OpenAI's Realtime API could drive CC by push-to-talk. It needs an API key, billed separately from ChatGPT.
  - Sends would still need the review click.
  - The open question is whether Sonance allows work mail to go to OpenAI (or Claude).
  - Alternatives offered:
    - speech-to-text on the PC plus Claude;
    - fixed voice commands with Windows speech, entirely on the PC.

### Waiting on a restart
- Nothing. The 3:27 PM restart loaded `257545c`, with no errors in the log since and both docks back. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Watch whether any wanted email stops alerting (one that is meant for him but doesn't use his name). The fix is to add names to `followups.mention_names`, add the sender to urgent people, or set `outlook.alerts_require_mention: false`.
- [ ] From the second session: check the new Today with real data, and share the demo page if he wants.

## 2026-10-28, second session (about 11:30 AM - 2:50 PM local)

**Summary:** Built a shareable CC demo page in the Sonance skin. Today is now a one-screen overview: no tabs, laid out for the screen size. Empty follow-up groups are hidden. Joe restarted at 2:46 PM after the last code commit, so everything is loaded and checked in the log.

### Done
- **Demo artifact** (not in the repo): https://claude.ai/artifact/JeSJGvmLKRc6Ukuukxuu4t, private until Joe shares it.
  - A clickable mock of CC in the Sonance / Pulse skin, with sample data only. No real mail, chats, tickets or server names.
  - Covers: Today (Block time, Teams Recent DMs), the Alerts table, Teams with the hideable list, docked VS Code / SSMS, and short notes on features and privacy.
  - The source is in the session scratchpad only, so a later change means rebuilding it from the published page (Artifact read).
- `2446ebc` **Follow-ups:** groups with nothing in them are hidden (no "0" headings). With nothing at all, the card says "No follow-ups."
- `d0427c4` **Today redesign:** every card shows at once instead of the Agenda / Tasks / Follow-ups tabs.
  - Cards: Needs you (follow-ups), Schedule, Tasks, Teams Recent DMs and the hour grid.
  - Columns follow the pane width:
    - 1 column under 44rem;
    - 2 columns at 44-72rem (the laptop's split COMMS pane);
    - 3 columns at 72rem and up, where the hour grid gets its own column.
  - Detail follows each card's width:
    - narrow cards are summaries: one line a row, the main buttons only, and the first 3 rows of each follow-up group plus "N more" (Urgent always shows all);
    - wider cards add location, organizer, due text, project and the weather detail.
  - Other changes:
    - a slim clock / weather strip, with the stat tiles as one-line chips;
    - task Snooze / Open moved into a ⋯ menu;
    - the hour grid fetches nothing while it's hidden;
    - `CC.todayTab(name)` and the tiles now scroll to a card.
  - Tested on a scratch copy at 560 / 800 / 1280×720 / 1920 split and single / 2560 split and single / 3840, in both skins. There was no sideways scroll at any size, and no page errors.

### Decisions
- **Today layout:** Joe chose "everything at once", with the meeting list as the Schedule and the hour grid only as a third column on a wide pane. He turned down:
  - the hour grid as the Schedule;
  - keeping the tabs and only tightening the top.
- **Screen sizes:** Joe wants Today to suit the laptop (1920×1080 at 100%) and bigger screens: summaries or short text when small, more detail when large.
- **Demo page:** the Sonance skin and sample data only.

### Waiting on a restart
- Nothing. Joe's 2:46 PM restart loaded `2446ebc` and `d0427c4`, and SSMS and VS Code docked again. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Look at the new Today with real mail and calendar on the laptop, and say what feels cramped or sparse. It was only tested with sample data.
- [ ] Share the demo page from its Share menu if he wants others to see it. It's private until then.

### Known issues
- Every restart logs "VS Code dock: check failed (ObjectDisposedException)" once, while the window closes. It has done so since 10/26 and it's harmless: the windows dock again. Fix it only if it starts to matter.

## 2026-10-28 (about 8:35 AM - 11:30 AM local)

**Summary:** Fixed the morning freeze (a deadlock when a second launch or the tray showed CC) and the misplaced native views on Joe's 150% displays. Then a run of UI changes: Alerts as an aligned table, Close that always ends the process, block time and Teams DMs on Today, an SSMS-only SQL tab, SSMS re-docking after restarts and a hideable Teams list. CC now has a private GitHub backup, pushed by `close-session`. Everything is committed and loaded: Joe restarted at 10:54 after the last commit, and the restart was verified in the log.

### Done
- `a930364` **Freeze fix.** CC hung (pythonw "not responding" on 10/25, 10/26, 10/27 and 10/28) whenever a second launch or the tray "Open" showed the already-running copy.
  - Cause: `DesktopApp.show` set pywebview's `window.on_top` from the server thread. pythonnet keeps the GIL through a .NET property set, and `TopMost` waits on the UI thread, which was itself waiting for the GIL.
  - Fix: bring the window forward with ctypes `SetWindowPos`, and run `/api/window/show` off the event loop.
  - Diagnosed with a py-spy dump of the hung process. A stand-alone repro deadlocked every run on the old code; the new code passed 3 × 1000 rounds. PROJECT.md Constraints now has a "window from other threads" rule.
- `064b350` **Native views at the real DPI.** The Pulse and Teams views and the docked VS Code / SSMS were drawn at 2/3 size on Joe's 4K monitors at 150%. WinForms' `DeviceDpi` stays 96; `overlay._geometry` now uses `GetDpiForWindow`. Verified live after the restart.
- `ed69401`, `aa33866` **Alerts tab.**
  - Layout: All | Unread, a kind filter (Mail / Teams / Calendar / Pulse / Other), both remembered; grouped by day with sticky headers.
  - A table with column headings (Time · Source · Alert · Action): the list is one CSS grid and every row a subgrid, so the columns line up.
  - Clear and Reload config moved into a ⋯ menu. The list fills the tab (it was capped at 60vh in split view).
- `188d502` **⏻ is just Close** (confirm, then quit); its menu duplicated header buttons.
  - Closing always ends the process: `desktop.exit_process` gives atexit hooks 10 s, then `os._exit`, and a 45 s watchdog runs from Close / Restart.
  - Tested end to end on a desktop-mode scratch copy driven over CDP: a normal close was gone in 4.7 s, one with a stuck Outlook call in 25 s, and the old code was still running after 75 s.
- `9c4d9a7`, `4e1693e` **Private GitHub backup.** `origin` = github.com/cherbakj/CommandCenter. Joe did the first push himself.
  - `close-session` now pushes the day's commits with `git push origin main`, which is allowed in the git-ignored `.claude/settings.local.json`.
  - CLAUDE.md and PROJECT.md updated.
- `3965131` **Today.**
  - **＋ Block time** (Agenda toolbar), **Block** on free slots and Ctrl+K add a busy Outlook appointment (existing `/api/calendar/block`). "Blocked" / "Lunch" titles are refused.
  - No meeting notes on Today: no Notes button and no per-meeting Notes. The Calendar tab, Prep and Ctrl+K keep them.
  - A **Teams · Recent DMs** panel under the main panel: the newest 6, served by `GET /api/teams/recent`, which skips Outlook. A row opens that chat in the Teams tab.
  - Teams tab: Recent DMs and mentions is collapsible, collapsed by default and remembered.
- `f961260` **SQL tab is the docked SSMS only.**
  - Removed: the CC queries view, its switch, the `/api/sql*` routes and the palette's "Run query".
  - The order lookup still works; its password is set via `run.cmd setpass main`.
- `2b03ccf` **SSMS docked again after Restart / Close / Lock**, like VS Code.
  - The docked window is recorded in sealed kv `ssms:dock`, and the next start re-docks it once unlocked. Undock clears it.
  - Privacy & Data has a "Docked windows" entry (VS Code's record was missing too).
  - Tested with a throwaway SSMS in a scratch copy, plus a stand-in window for the record logic. Verified live at the 10:54 restart (pid 43312 re-docked).
- `220e219` **Teams tab:** ⟨ on the Teams bar hides the status / Recent column so Teams on the web gets the whole tab, and ⟩ List brings it back (remembered). Wide panes only.
- `8599513` Docs: the launch sign-in is off in Joe's config.

### Decisions
- GitHub backup: private repo under cherbakj, everything tracked (SESSIONS.md included). Joe created the repo on the web rather than installing the GitHub CLI.
- No launch sign-in: the Windows sign-in is enough. Lock still asks, and the personal vault keeps its passphrase.
- Meeting notes: not on Today, and no "capture notes?" prompts. They stay available on the Calendar tab and in Ctrl+K.
- SQL: Joe only ever docks SSMS, so the CC queries view is gone.
- Teams tab: Recent collapsed by default; the list can be hidden.
- Per-monitor DPI ("adapt to the screen it's on") wasn't built. Both of Joe's monitors are 150% and fine after the DPI fix; offered if he uses the laptop screen or another monitor with different scaling.

### Settings changed (config.yaml, not in git)
- `daily.meeting_notes_prompt: false`: no "capture notes?" alert after meetings.
- `security.unlock_on_start: false`: no Windows Hello / password at launch.

### Waiting on a restart
- Nothing. The last commit was `220e219` (10:33); CC restarted at 10:43 and 10:54. The tree is clean and safe to restart on.

### Waiting on Joe
- [ ] Optional: try Profile > Skin > Pulse and say what to adjust.
- [ ] Still open from earlier: Toolkit → Connection → Test; SSMS AutoRecover on; sign in to the Pulse view; mark important senders; Google/iCloud calendar links; urgent people, Asana token.
- Done today: yesterday's leftover test processes are gone, and a personal reminder was seen "brought forward" live at 10:30.

### In flight / not finished
- Nothing uncommitted. No agents and no test servers running. The scratch copy lives in the session scratchpad (`cctest`, made-up data only).

### Known issues
- Windows Hello reports DeviceNotPresent on this PC, so Lock falls back to the Windows password.
- The Today Teams panel and the Teams tab's Recent list stay empty until the first background Teams read after a start (names are memory-only).
- Carried over:
  - `config.yaml` line 39 comment on `teams.poll_minutes`;
  - the start-up page always plays the puzzle;
  - a force-kill or crash of CC still closes docked VS Code / SSMS;
  - the web VS Code terminal fails (0xC0000022);
  - a hung docked SSMS or VS Code slows CC;
  - the keyboard follows only a mouse click into docked VS Code.

### Incidents
- Joe force-closed the hung CC this morning (the freeze above). Before he did, its stacks were dumped read-only with py-spy, installed in the scratchpad (not the venv).
- Test windows appeared on Joe's screen: a small CC test copy several times, a pywebview repro window and a throwaway SSMS. Joe accidentally closed one CC test copy mid-test. No harm: the remaining check was done in code. Only processes the tests started were ended; Joe's CC and his SSMS (43312) were never touched.
- The first GitHub push from a session was blocked by the permission check. Joe pushed himself, then allowed exactly `git push origin main` for `close-session`.

## 2026-10-27 (about 8:40 AM - 5:15 PM local)

**Summary:** A long day of CC changes: a header Power menu, Teams fixes (signing in with the Windows work account, checks every minute, opening a chat in place), alerts that go away once answered, and a Pulse skin. The work ended on performance: CC's Teams reader no longer loads Teams from scratch every minute. Everything is committed and loaded (CC restarted at 1:52 PM); the tree is clean.

### Done
- `090822f` Header: a ⏻ Power menu replaces the ✕ close-to-tray button. It has Minimize, Windowed / Full screen, Restart and Close Command Center; Close is a real quit after a confirm and leaves docked VS Code / SSMS running. Lock gets a padlock.
- `97544b2` Teams view signs in with the Windows work account (OS single sign-on). Before, Sign in did nothing, because Teams wanted a pop-up and the view sent it to the browser. Pulse keeps SSO off.
- `7f1721f` After an update, the window never runs a cached older script. Before this, a stale app.js left `window.CC` undefined: no WORK tabs and no window buttons. `index.html` now stamps `/static/` links with `?v=<mtime>`, and `/static/` is sent with no-cache.
- `a1bbec1` Teams checks run every `poll_minutes` from the start of one check to the next. They had been about every 80 s.
- `b90d74d` Teams view: opening a chat while Teams is up changes only the `#/l/chat/…` part of the address, so the chat opens in about a second without reloading Teams.
- `78264d3` The window is only ever open, minimized or closed. Alt+F4 minimizes, and the "Hide to tray" links are gone.
- `2694381` Alerts go away once answered:
  - A reply sent from CC deletes that email's alerts.
  - Teams alerts are deleted once their chat is no longer unread.
  - Pulse no longer alerts on "Waiting on reporter".
- `81de205` Profile > Skin: **Pulse** (`static/skin-pulse.css`). It uses Pulse's dark-theme tokens, self-hosted Montserrat, Sonance Blue, underline tabs, KPI-card tiles and a flat look (glow, glass, motion and dot grid are off). Command Center stays the default skin.
- `4a1fd03` Teams reader keeps its hidden Edge open between checks:
  - Before, each check cold-booted Teams (about 20 s, bursts of 3–8 cores), every minute.
  - It starts afresh every `teams.keep_open_minutes` (60), after a bad read and at sign-in; it closes on quit.
  - Verified live after the 1:52 PM restart: one open, then a read every minute, using 0.004 cores over a minute and holding about 2 GB of memory.
- PC load check (not CC code). The main load was two Pulse `next dev` servers (about 28 GB of RAM, about 2.6 cores) and a stuck `check-site-fingerprint.mjs`. Joe stopped them. RAM use went down to about 20 / 32 GB.
- Gave Joe a list of what not to keep running:
  - stop: dev servers and leftovers from old Claude sessions, Teams / Outlook / Pulse open in browser tabs, idle SSMS, VS Code windows for projects not in use;
  - optional: the Teams app (needed for calls), the Claude desktop app, the Asana app;
  - keep: Outlook desktop, CC.

### Decisions
- Teams view: OS single sign-on on (Joe's call). Pulse view stays off.
- Window: open, minimized or closed only. Nothing hides to the tray.
- No Pulse alert when a ticket moves to "Waiting on reporter". Coming back to Open still alerts.
- Kept `teams.poll_minutes: 1`. After the reader fix each check is cheap. Setting `keep_open_minutes: 0` (frees about 2 GB but brings back the minute-by-minute cold boots) was advised against.

### Waiting on a restart
- Nothing. CC started at 1:52 PM, after the last commit (`4a1fd03`, 12:26 PM). The tree is clean and safe to restart.

### Waiting on Joe
- [ ] OK to stop two leftover test processes from Oct 24 (python PIDs 25240 and 16088, a few MB, harmless). Stopping them was refused by the permission check without his OK.
- [ ] Optional: try Profile > Skin > Pulse and say what to adjust. A Pulse light skin was offered, not asked for.
- [ ] Still open from earlier: watch for a personal reminder actually being "brought forward" (see Known issues); Toolkit → Connection → Test; SSMS AutoRecover on; sign in to the Pulse view; mark important senders; Google/iCloud calendar links; urgent people, Asana token; optionally move blocked-sender mail to Junk via Spam.

### In flight / not finished
- Nothing uncommitted. No agents and no test servers running. The scratch test copy and its data were deleted.

### Known issues
- Personal reminders fired today (10:00, 10:15, 10:30, 12:00) and showed in CC. Three found CC "already in front". The 10:00 one was "kept back (full-screen app)", which could be a false positive (CC is full screen itself); not looked into. "Brought forward" hasn't been seen live yet.
- The Teams reader now holds about 2 GB at all times (the trade for the CPU saving).
- `config.yaml` line 39: the comment on `teams.poll_minutes` still says each check loads Teams. `config.example.yaml` is updated.
- Carried over:
  - the start-up page always plays the puzzle;
  - a force-kill or crash of CC closes docked VS Code / SSMS;
  - the web VS Code terminal fails (0xC0000022);
  - a hung docked SSMS or VS Code slows CC;
  - the keyboard follows only a mouse click into docked VS Code.

### Incidents
- A throwaway test copy on port 8817 read Joe's real Outlook (read-only) for its Today tab during the skin check. Its screenshot, which showed real data, and its data folder were deleted, and the server was stopped. Nothing was written.
- Performance check: read-only process and counter sampling only. No processes were stopped; Joe stopped the Pulse dev servers himself.

## 2026-10-26, third session (about 6:40 PM - 8:00 PM local)

**Summary:** Joe had never seen a personal reminder: none had been saved, and the pop-up only ever showed inside CC's window. Due reminders now bring CC to the front (not while it's locked or the screen may be shared). Joe saved his reminders for tomorrow; the bring-to-front hasn't been seen firing live yet.

### Done
- `6f8da62` Personal reminders come to the front: a due reminder (or a snooze running out) restores CC from the tray / minimized and brings it in front of other apps, with the pop-up centered (`DesktopApp.raise_for_reminder`, `reminders.front_hook`, `CC.reminderPoll`). Kept back (toast + sound only, pop-up waits in CC) while CC is locked or when `reminders.share_risk` finds presentation mode / a full-screen app other than CC, the mic or camera in use (Windows' CapabilityAccessManager records), or a duplicated display. Logs "brought forward" / "kept back (<reason>)". Tests: 12/12 logic checks with a fake window and user32, real detection read-only on this PC (all clear), preview page check (hook present, no errors). PROJECT.md updated.

### Decisions
- Bring to front, but not while sharing (chosen over "always jump to front" and "a small always-on-top window").
- Vault across restarts: **leave as is**. It stays unlocked all day but a CC restart still locks it (the key is never written to disk). Turned down: keeping the key until midnight sealed by a Windows Hello/TPM key, or by DPAPI.

### Waiting on a restart
- Nothing: CC started at 7:00 PM, after `6f8da62` (6:52 PM). Tree clean, safe to restart.

### Waiting on Joe
- [ ] Tomorrow: watch for the first personal reminder (four saved at 7:55-7:56 PM: ids fb79b6, 6112d0, dc3a5c, 9a80e3) and say whether CC came forward; the log line "Personal reminders: window …" says what happened.
- [ ] Optional: blocked-sender mail still in the Inbox via Spam → "Also move matching emails to Junk".
- [ ] Still open from earlier: Toolkit → Connection → Test; SSMS AutoRecover on; sign in to the Pulse and Teams views; mark important senders; Google/iCloud calendar links; urgent people, Asana token.

### In flight / not finished
- Nothing uncommitted, no agents or test servers running. A scratch test copy (code only) was made and deleted without being started.

### Known issues
- Bring-to-front not yet seen live (only tested with fakes). Two demo attempts at 7:05 and 7:10 didn't happen because the reminders were never saved (the vault was locked after the 7:00 restart, then not re-saved); saving itself works (4 saves logged).
- If CC is already in front while Joe shares his screen, the pop-up still shows its text (as before). Offered to hide it during calls; not asked for.
- Ad-hoc screen shares without the mic or camera on aren't detected (only the mic/camera, presentation/full-screen and duplicated-display signals).
- Carried over: start-up page always plays the puzzle; a force-kill or crash of CC closes docked VS Code / SSMS; web VS Code terminal fails (0xC0000022); a hung docked SSMS or VS Code slows CC; the keyboard follows only a mouse click into docked VS Code.

### Incidents
- None. Only read-only checks on the PC: microphone/camera privacy registry keys, the notification state and display topology, and the CC log.

## 2026-10-26, second session (about 2:25 PM - 4:30 PM local)

**Summary:** Fixed typing in the docked VS Code (the keyboard stayed on CC's dashboard) and added an Inbox | Sent switch to the Mail tab. Both are committed and loaded (CC restarted at 3:06 PM); the tree is clean.

### Done
- `917ea5d` Docked VS Code: a click inside it now gives it the keyboard. Cause: as a child window VS Code (Chromium) is never the active window, so it never took the focus and keys went to the dashboard's WebView2. The panel now gets `WM_PARENTNOTIFY` for button presses through a window subclass (`SetWindowSubclass`) and calls `SetFocus` on the docked window. Tested with a stand-in window + throwaway VS Code profile and real input: 3/8 checks without the fix (bug reproduced), 8/8 with it. Confirmed on the live app with a read-only focus watcher (a click on VS Code moved focus to it in 7 ms); Joe confirmed he can type.
- `c738cc1` Mail tab: **Inbox | Sent** switch (`folder=inbox|sent` on `/api/mail`, `outlook.sent_mail`, localStorage `cc.mail.folder`). Sent shows the newest 50 sent emails as "To: …" rows; All | Unread hides there; picking a folder ends a search (search still covers both); sent mail gets no Spam / ☆ actions (`get_message` returns `folder: "Sent"`). Preview mock serves Sent mail. Tests: read-only Outlook check (50 rows, newest first, ~1.2 s warm, reader detects Sent) and a Playwright preview check at 1920 / 1280 / 390 (no page errors, no sideways scroll; the only 3 fails were the test's case-sensitive "Sent" vs the CSS-uppercased "SENT").

### Decisions
- Joe changed the password he had pasted in the earlier session, so redacting the old transcript is no longer needed.
- Inbox | Sent: search keeps covering both folders rather than only the chosen one.

### Waiting on a restart
- Nothing: CC started at 3:06 PM, after the last commit (2:45 PM). Tree clean.

### Waiting on Joe
- [ ] Add the three weekday personal reminders (Personal tab); none saved yet.
- [ ] Optional: move blocked-sender mail still in the Inbox via Spam → "Also move matching emails to Junk".
- [ ] Still open from earlier: Toolkit → Connection → Test; SSMS AutoRecover on; sign in to the Pulse and Teams views; mark important senders; Google/iCloud calendar links; urgent people, Asana token.

### In flight / not finished
- Nothing uncommitted, no agents, no test servers left running.

### Known issues
- Docked VS Code: the keyboard follows a mouse click only. Choosing a project's window in the tab bar doesn't move the keyboard into VS Code (click inside it).
- Carried over: start-up page always plays the puzzle; a force-kill or crash of CC closes docked VS Code / SSMS windows; web VS Code terminal fails (0xC0000022); a hung docked SSMS or VS Code slows CC.

### Incidents
- The focus tests (with Joe's OK) took over the mouse and keyboard for about two minutes and showed a stand-in window and a throwaway VS Code (temp profile in the session scratchpad); those were closed by command line afterwards and the cursor put back. Joe's own VS Code windows were only read (focus probes), never changed.
- Read-only Outlook reads for checks: Sent Items and Inbox lists (counts and timings only printed).

## 2026-10-26 (about 11 AM - 2:40 PM local)

**Summary:** Nine of Joe's requests built, tested and committed. The biggest: desktop VS Code docked in the VS Code tab, so a CC restart keeps VS Code and its Claude chats running (it already worked live in Joe's 2:20 PM restart). Everything is live; nothing is waiting on a restart.

### Done
- `62041fc` Spam: a block deletes the alerts for that email, the previewed matching Inbox mail and other alerted emails it matches (Outlook lookup, newest 300), then Mail, Today, the alert feed and badge refresh. Today's **Recent alerts** column replaced by **Today's calendar** (`daycal.js`): a time grid of the day from `/api/planner?days=1` (Outlook, overlay calendars, personal entries; now line, all-day strip, overlaps side by side).
- `d50e07e` Start-up: the launch puzzle (splash.js in gate mode, inlined by `desktop._gate_page`) plays behind Windows Hello instead of the padlock page; Unlock/Quit appear only if Hello fails. The dashboard then opens at `/#signed-in` and skips the fly-in. Lock still shows the padlock page.
- `7f60cb4` Snip: ✂ Snip in the header and Ctrl+K open Windows' snip overlay (`ms-screenclip:`), which copies to the clipboard (`snip.py`, `snip.js`).
- `ecd7bfa` Lunch blocks: Joe's recurring "Blocked" 12:00-1:30 (any plain appointment named Blocked/Lunch inside 11:00-14:30, `outlook.meetings.lunch`) shows as 🍽 Lunch: not counted, warned, prepped or summarized as a meeting.
- `2c71c60` Vault stays unlocked for the day (`privacy.stay_unlocked_today`, default on): survives Windows lock, sleep and CC Lock; locks at midnight, with Lock vault, in Privacy mode and on restart.
- `045dca7` + `44ccf58` **Docked desktop VS Code** (`codedock.py`, `codedock.js`): one window per project, the WORKING ON one shows. Restart/Quit hand the windows back (never closed) and record them (kv `vscode:dock`); the next start docks them again after unlock. Fix in `44ccf58`: later clean-up passes no longer wipe that record. CLAUDE.md rule updated (restarts must keep Joe's VS Code + Claude sessions alive). Web VS Code stays for serve mode.
- `045dca7` Alerts: any action button marks the alert read; reading an email in CC marks its alerts read.
- `be98df3` Mail tab: legible two-line rows, an **Unread** section on top with every unread Inbox email (not just the newest 50), All | Unread, and search across Inbox + Sent (subject, people, text via Outlook's index; ~3 s). Narrow pane: list and reader take turns.
- Tests: preview check at 3 widths after each change (no page errors, no sideways scroll); unit tests with fakes (spam alert removal, vault lock rules 6/6, alert/mail read); a stand-in window + throwaway VS Code profile for the dock (16/16, then 9/9 for restart/quit incl. same VS Code processes before and after); read-only checks on Joe's real Outlook (lunch rule, mail view and search timings).

### Decisions
- Sign-in: keep Windows Hello at start, with the loading screen behind it (not "skip Hello at start").
- VS Code: dock the real desktop VS Code (not "offer both" or "leave as is"). Running chats can't survive a web-VS-Code reload, which is why.
- Vault: unlocked for the whole day; a CC restart still locks it (the key is never written to disk).
- Snip: Windows' own snip overlay, not a CC-built tool.
- Spam-blocked alerts are deleted (Undo doesn't bring them back). Mail rows drop the "OUTLOOK" source tag (address on hover and in the reader).
- "Ledgeable" was taken as "legible".

### Waiting on a restart
- Nothing: CC restarted at 2:20 PM, after the last commit (2:18 PM). The tree is clean.

### Waiting on Joe
- [x] (Done another way: Joe changed the password, 2026-10-26 second session.) **Remove the password he pasted into this chat** from the session transcript: run `C:\sonance\internal\CommandCenter\.venv\Scripts\python.exe -I "<scratchpad>\redact.py" fix` (the command is in the last message of the 2026-10-26 session; the script finds the message by its shape and overwrites it in place). Claude was blocked from editing its own transcript. Change that password if it's a real one (a copy went to Anthropic with the conversation).
- [ ] Add the three weekday personal reminders (Personal tab). No reminder has ever been saved, which is why no pop-up has appeared.
- [ ] Optional: blocked-sender mail still sitting in the Inbox (e.g. 23 matching "pricing"; CC hides it) can be moved with Spam → "Also move matching emails to Junk".
- [ ] Still open from earlier: Toolkit → Connection → Test; SSMS AutoRecover on; sign in to the Pulse and Teams views; mark important senders; Google/iCloud calendar links; urgent people, Asana token.

### In flight / not finished
- Nothing uncommitted, no agents running. `redact.py` lives in the session's temp scratchpad; if it's gone, recreate it: find the single password-shaped user message in the transcript and overwrite it with `*` of the same length, in place.

### Known issues
- The start-up page always plays the puzzle, even with the launch animation turned off in Profile (it can't read the Profile before sign-in).
- Docked VS Code: a force-kill or crash of CC closes docked VS Code windows (same as SSMS). Only tested at 100% display scaling.
- After a crash or reboot the recorded VS Code windows are gone, so nothing re-docks (by design).
- Carried over: the web VS Code terminal fails (0xC0000022); a hung docked SSMS or VS Code slows CC.

### Incidents
- Joe pasted what looks like a password into the chat. It was not used or stored by Claude; a scan found it in exactly one file on the PC (this session's transcript). Redaction was blocked by CC's safety rules, so Joe has to run the script himself (see Waiting on Joe).
- The VS Code dock tests briefly showed a test window and a throwaway VS Code instance (temp profile, Joe's installed extensions read-only) on Joe's screen; all were closed by process command line. Joe's own VS Code windows were never targeted.
- Read-only Outlook reads for checks: today's midday calendar item, this week's calendar (lunch rule), Inbox unread counts and search timings (counts only printed).

## 2026-10-25 (about 9 AM - 3:40 PM local)

**Summary:** Fixed the boot error Joe hit ("Cannot read properties of null (reading 'replaceChildren')"). Then did the four open items from the last log: dead code removed, Today tools on one row, Pulse alerts open in the Pulse tab, and the preview artifact republished. Everything is committed and tested, and the tree is clean.

### Done
- `b95cd4a` Boot error fix. It happened whenever Calendar was the open COMMS tab at startup: app.js's old 24-hour calendar loader started, planner.js then replaced the tab, and the loader filled a list that no longer existed. Reproduced in the preview by pausing on caught exceptions over CDP, across all 70 tab and focus-layout combinations.
- `6303c1f`:
  - Removed the old 24-hour calendar list (markup, loader, `calMeetings`), the unused `.teams-grid` CSS and `static/vendor/` (xterm).
  - Today's Follow-ups tools: Urgent people, Important senders, Snoozed and Muted senders now sit behind one **Manage ▾** menu (the buttons are kept hidden in `#fu-manage`; important.js still adds its button there).
  - A narrow Today head tightens the tabs ("Agenda", Rescan as ↻; container queries on `.tw-head`), so the tools stay on one row at 1200 / 1600 / 1920 / 2560 px.
  - Pulse alerts use a new action type `pulse` (pulse.py), and pulse.js opens them in the Pulse tab (the browser when there's no view).
  - Preview mock data: Important senders (GET/POST, stars, follow-up group), `/api/window/teams`, the Pulse alert action.
  - PROJECT.md updated.
- `39f36a6` The preview build now swaps out the weather places, the surname and "Cherbak's Toolkit". The Urgent people placeholder uses a generic name instead of a coworker's.
- Preview artifact "Command Center" republished (version 2, private): https://claude.ai/artifact/4nkSbtnowfNmg2ukvSqN2Q. The whole build was read before publishing. The old version had shown a real city and ZIP.
- Tests: the preview check at 3 widths (no page errors, no blocked requests, no sideways scroll), the 70 startup layouts, and the Manage menu items and keyboard, stars, Important senders group and Pulse alert routing (browser and faked desktop). No test servers were started, and the live app wasn't touched.

### Decisions
- Joe asked for items 1-4 from the open list: preview artifact, dead code, Today wrap, Pulse alerts.
- Today wrap: fixed with a Manage menu and compact tabs, not by letting the tools wrap.

### Waiting on a restart
- CC started at 9:00 AM, before all three commits. The next restart loads the Calendar boot fix, the Manage menu, the compact Today head, Pulse alerts opening in the Pulse tab, and the dead-code removal.
- **Safe to restart now**: the tree is clean, and everything is committed and tested.

### Waiting on Joe
- [ ] Restart CC to load today's fixes.
- [ ] Sharing: the shared-by-link page is still "JC Command Center" (https://claude.ai/artifact/AGg3kutmutf5r6UtVEpAAk, not updated today). The new preview is private; share it from its page's Share menu if wanted. Code comments in it still mention Sonance and Joe (offered to remove; not done).
- [ ] Still open from 2026-10-24:
  - Toolkit → Connection → Test.
  - SSMS AutoRecover on.
  - Sign in to the Pulse view (Prod and Dev) and the Teams web view.
  - Mark important senders.
  - Trust a folder in VS Code · Claude.
  - Add the three weekday reminders.
  - Google / iCloud calendar links.
  - Urgent people, Asana token, Windows Hello.

### In flight / not finished
Nothing running or uncommitted. Optional next steps:
- The Walkthrough artifact (https://claude.ai/artifact/NRrSk4oqSEfpQLZnLu5not) doesn't cover today's changes yet (Manage menu, compact Today head, Pulse alerts); offered to update it.
- Remove the Sonance and Joe mentions from the preview's code comments (add them to `SCRUB` in `tools/preview/build.py`) before sharing it.

### Known issues
- Pulse alerts raised before today carry the old `url` action and still open in the browser. They age out within 30 days.
- In a pane under about 40rem, the Follow-ups tools can still wrap when counts get long (3-digit numbers).
- Carried over: the embedded VS Code terminal fails (0xC0000022); "Git Base not loaded" until the VS Code window reloads; a hard kill of CC takes a docked SSMS with it; the Okta / Teams sign-ins in the views are untested; a hung docked SSMS slows CC.

## 2026-10-24 (about 6 PM - 11 PM local; the first session crashed at 9 PM and was resumed)

**Summary:** Big build day. Glass restyle, spam blocks, SQL certificate pin, Pulse site inside CC with a Pulse | Code focus layout, SSMS docked in the SQL tab, VS Code · Claude replacing the terminal Claude tab, a reworked Today, a Personal tab with pop-up reminders, Teams unread counts plus a full Teams chat view, Important senders, an off-hours log, meeting warnings at 15 / 5 / now, and many fixes. Everything is committed and tested. The tree is clean, so it's safe to restart.

### Done
- `25b4121` Glass launcher restyle (Inter + Orbitron, frosted panels, Profile switches); spam blocks (sender / domain / subject phrase, preview, Junk Email via two Outlook rules plus an app filter, Undo, Spam blocks list); Toolkit SQL certificate pin (`connectors/sqlcert.py`); "Needs your reply" only when the email names Joe outside the quoted history; Open in Outlook brings the window forward; View on flagged opens that email; Teams sign-in startup retry.
- `2875d3f` CLAUDE.md: CC working rules (loads PROJECT.md).
- `08c3b60`:
  - Pulse (WORK) as a native WebView2 view of pulse.sonance.com with Prod | Dev; Pulse Feedback ticket list in COMMS; Focus layout "⧉ Pulse | Code".
  - SSMS docked in the SQL tab with a "CC queries" toggle for the old saved queries; shared native-view code in `overlay.py` / `nativestage.js`.
  - VS Code · Claude tab: desktop extensions and settings mirrored on every start; Claude panel opens by itself; Sync from desktop; project picker only on that tab.
  - Today:
    - layout: clock and weather in one panel; Agenda / Tasks / Follow-ups tabs; follow-ups as a list;
    - KPI tiles open and highlight what they count;
    - Recent alerts show unread only;
    - tasks get a priority pill (Outlook Importance, or local for Asana); Unflag on flagged emails;
    - flags set before `flagged_since` are ignored;
    - off-hours tile;
    - hotbar and Top 3 removed.
  - Personal tab: reminders (text in the vault, times-only DPAPI schedule), pop-ups that stay until Done, Snooze 15 min, missed reminders batched, generic toasts.
  - Teams: unread DMs + mentions badge, counts and Recent list, an alert per new DM or mention.
  - Fixes from the security review (no high-severity findings): reminder off/on no false "missed"; VS Code mirror can't delete outside `data/vscode` or wipe copies on an empty desktop list, copies Marketplace extensions only, skips secret-like settings; Asana priorities past 100 tasks; Pulse view links need a real click, rate-limited; Ctrl+Shift+P forwarded; `.xls` downloads removed; Alerts badge no longer shows 0.
- Pulse read-only DB login (`commandcenter_ro`) created in production Pulse through Cortex, verified read-only, TLS `verify-full` with `data/certs/supabase-prod-ca-2021.crt`.
- `2f248cb`:
  - Teams chat view: Teams on the web in a native view beside the counts and Recent list (`siteview.py`, `teamsview.js`, profile `data/webview-teams`). "Open chat" opens the full conversation.
  - Important senders: kv `people:important`, ★ Mark important, high-priority alerts, "Important senders" follow-up group, manage dialog. Spam blocks refuse important senders.
  - Meeting reminders 15 / 5 / 0.
- `d649d4b` Preview artifact build tooling moved into the repo (`tools/preview/`; output in the git-ignored `tools/preview/out/`).
- Skills `start-session` / `close-session` and this log (`.claude/skills/`, `SESSIONS.md`); CLAUDE.md points to them.
- Artifacts republished:
  - "JC Command Center" (shared by link): glass look, generic wording only. https://claude.ai/artifact/AGg3kutmutf5r6UtVEpAAk
  - "Command Center Walkthrough" (private): 18 chapters covering everything through today. https://claude.ai/artifact/NRrSk4oqSEfpQLZnLu5not
- Final test pass on `2f248cb`: compile and import, spam suite, reminders suite, Important senders suite (57), and the all-tab click-through. All pass, no page errors.

### Decisions
- SQL server's self-signed certificate: **pin it** (not "trust without verifying", not "wait for IT").
- Pulse: real site embedded, **one tab with a Prod | Dev switch**, keep background ticket alerts. Ticket list moved to a COMMS **Pulse Feedback** tab; WORK Pulse is the site only.
- Claude: **replace** the terminal tab with embedded VS Code + the Claude Code extension.
- SQL tab: **dock real SSMS** inside CC, accepting the risks below (not MSSQL-in-VS-Code, not a launch button).
- Off-hours: count **active-at-PC** time; show a **Today tile + weekly total** (no Friday summary, no CSV).
- Spam: Joe picks sender / domain / phrase each time; blocked mail goes to **Junk Email**; enforced by **Outlook rule + app filter**; existing matches are moved only after a preview.
- Flagged mail: Joe has 7,766 flagged emails. **Hide flags set before today in CC; don't clear them in Outlook.** The bulk unflag was counted only, nothing changed.
- Task priority on Outlook tasks is stored in **Outlook's own Importance**, so it shows on his phone.
- Personal reminders: the pop-up closes **only with Done** (no Dismiss); **Snooze on by default, 15 min**; **Weekdays** is the default repeat.
- Teams: **full chat embedded in CC** (a native Teams web view), not just previews.
- Important senders: a separate tier from Urgent people.
- Pulse Supabase `service_role` key (was readable by other local accounts before the lock-down; all copies on this PC were removed): Joe decided **not to rotate it** and not to track it. Don't raise it again or list it as a to-do. It's still recorded in `C:\Sonance\internal\Security\Pulse-security-findings-2026-10-24.md`.
- Today: hotbar not needed (alerts have "open with" actions, sites are embedded); Top 3 strip not needed.

### Settings changed (config.yaml, not in git)
- `followups.needs_reply_requires_mention: true`, `followups.mention_names: ["Joe", "Joe Cherbak"]`
- `followups.flagged_since: "2026-10-24"`
- `teams.poll_minutes: 1` (was 3)
- `outlook.meetings.remind_minutes: [15, 5, 0]` (was [10, 1]; 0 = "starts now")
- New sections `spam:` and `offhours:` (work hours 08:00-17:00 Mon-Fri)

### Waiting on a restart
- CC was last restarted at 10:20 PM, before `08c3b60` landed. The next restart loads `08c3b60` and `2f248cb`: Pulse / SSMS / VS Code mirror finishing touches, Teams chat view, Important senders, meeting warnings, Teams every 1 min, and the Alerts badge fix.
- **Safe to restart now**: the tree is clean and everything is committed and tested. The first start takes about 30 s longer while VS Code copies extensions.

### Waiting on Joe
- [ ] Restart CC once the in-flight work is committed; the first start takes about 30 s longer while it copies VS Code extensions.
- [ ] Toolkit → Connection → **Test** (certificate is pinned and the password is saved, but no successful test yet).
- [ ] SSMS: check Tools → Options → Environment → **AutoRecover** is on (1-5 min). In the connect dialog: Encryption Mandatory + Trust server certificate (his saved connections already have both).
- [ ] Sign in to Pulse in the Pulse tab (Okta, Prod and Dev), and to the Teams web view on the right of the Teams tab (Microsoft, then Okta).
- [ ] Mark a few important senders (☆ Mark important on their email, or Ctrl+K → Important senders). The old config VIP list only held placeholders.
- [ ] VS Code · Claude: open a project and **Trust** the folder.
- [ ] Personal tab: add the three weekday reminders he described. Do it after the restart; the vault is already set up.
- [ ] Calendar → Calendars: add the Google / iCloud links (he was doing iCloud).
- [ ] Still open from the account setup list: urgent people, Asana token, Windows Hello.

### In flight / not finished
Nothing is running or uncommitted. Open items:
- **Interactive preview artifact** ("Command Center", private, https://claude.ai/artifact/4nkSbtnowfNmg2ukvSqN2Q): **not republished yet**; the live page is still the old HUD-era preview.
  - Build with `.venv\Scripts\python.exe tools\preview\build.py`, then check with `tools\preview\check.py`.
  - The build of `2f248cb` is 675 KB and clean: no errors, all 12 tabs and 10 tiles at 3 widths, no outside requests except Google Fonts.
  - To do first: add sample data in `tools/preview/mock.js` for the 3 new endpoints (`/api/people/important` and the Teams view's `/api/window/teams`).
  - Then rebuild, **read the whole output** (the publish rule), and publish to the URL above. The page still has "Sonance" / "Joe" in code comments; it's private.
- Small follow-ups: remove the unused `.teams-grid` rules in style.css and `static/vendor/` (xterm).

### Known issues
- The terminal inside CC's embedded VS Code fails to start (PowerShell exits with 0xC0000022, access denied). This predates today; cause unknown (not the copied extensions).
- "Git Base not loaded" errors in embedded VS Code after trusting a folder, until the window reloads.
- A hard crash or kill of CC takes a docked SSMS down with it. Normal exits hand SSMS back.
- Untested until Joe signs in: real Okta sign-in in the Pulse and Teams views (and whether Teams sign-in uses any host beyond the allowlist; add it under `teams.view_hosts` if a link opens in the browser instead); a deep link opening the chat itself; Ctrl+Shift+P while SSMS has focus; Teams channel-message links may not open.
- "Open in Pulse" on alerts still opens the default browser.
- A docked SSMS that hangs can make CC feel slow until it recovers. Undock ends it.
- The Today tools row wraps under the tabs in the narrow split COMMS pane.

### Incidents
- The first session crashed at about 9 PM. It was resumed from its saved transcript in `~\.claude\projects\C--Users-JoeC\`.
- An agent test popped a CC "can't use port 8819" error box on Joe's screen. Tests now check ports and suppress dialogs.
- An agent probe briefly opened an SSMS window on Joe's screen (a dropdown and a "Change Password" box appeared) and killed it after about 45 s. Nothing was connected or saved. Later SSMS tests ran on a hidden desktop.
- A test keystroke sent a stray prompt ("pen User Settings (JSON)") to a real Claude session in the CommandCenter project. Text reply only, no tools, stopped within seconds. Transcript `947c2514-…jsonl`; safe to delete.
- Joe restarted CC at 9:47 PM and 10:20 PM while agents were mid-edit. Both starts loaded without errors (checked with a test copy).
