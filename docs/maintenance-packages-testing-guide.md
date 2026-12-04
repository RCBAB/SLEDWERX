# Maintenance Packages: hands-on testing guide

The preview uses the **production database**, so anything you create there is real.
Use a test package and a snowmobile you don't mind changing, and delete them afterwards.

Start from **Garage → Library → Packages**. Each package card has the link
**Schedules, apply & synchronize**, which opens the package page.

## 1. Package page and schedules

1. Open a package. Each task shows a plain summary, such as "Replace every 2,500 mi or 12 months" or "Not scheduled".
2. Tap a task to open its settings. The fields are the same as the Maintenance Board's schedule: what's tracked, replace intervals, season, replace as needed, and check intervals. Starting points are not part of a package; you choose them when you apply.
3. Save, and check that the summary updates.
4. Tap **Select**, choose several tasks, then tap **Edit settings (n)**. Set one schedule for all of them and save.
5. Reorder, remove and add tasks as before.

## 2. Copy from a board and duplicate

1. Tap **Copy from a board**, pick a snowmobile and choose some of its scheduled tasks. The result reports each one as added, updated, unchanged or skipped.
2. Tap **Duplicate**, give the copy a new name and confirm. The copy opens with every task and setting.

## 3. Apply to snowmobiles

1. Tap **Apply to snowmobiles** to apply the whole package, or use Select → **Apply (n)** for chosen tasks only.
2. **Step 1:** pick one or more snowmobiles.
3. **Step 2:** choose starting points.
   - The default covers every snowmobile: start tracking today using each snowmobile's own meters, a known last-done date and reading, or unknown.
   - You can change the starting point for one snowmobile, or for one task on one snowmobile.
4. **Step 3:** review each snowmobile.
   - New tasks are added.
   - **Already on board:** skip it, or update its schedule. **Compare** shows the current and package settings side by side.
   - **Same name:** skip it, or add it anyway.
   - **Recently Deleted:** skip it, restore the previous schedule, or restore it with the package schedule. Each choice can be applied to all matching tasks at once.
5. **Step 4:** confirm. The summary lists how many tasks were added, updated, restored and skipped.
6. If the board changed in another tab in the meantime, you get a "review again" message and nothing is saved.

You can also start from a Maintenance Board: **Add package** applies a package to that snowmobile.

## 4. Task details on the board

Open an applied task's schedule on the board. It shows "From package: X · synchronized <date>" and one status:

- Up to date
- Changed on this snowmobile
- Package updated since: review in Synchronize
- No longer in the package
- Package removed

Tap **Synchronize from package** to synchronize that one task.

## 5. Synchronize

1. Change a task's settings in the package.
2. Change the same task on one snowmobile's board. That marks it as customized.
3. On the package page, tap **Synchronize** and choose the snowmobiles.
4. Out-of-date tasks are preselected. Customized tasks are **not** preselected and show a warning.
5. **Compare** lists only the settings that would change.
6. Tasks newly added to the package can also be added here.
7. Confirm, then check the statuses on the board.

## 6. Unchanged behaviour

- **Complete Package** works exactly as before.
- Library rename and delete work exactly as before.

## 7. Garage Mode and phone

- Repeat a short apply and a short synchronize in **Garage Mode** and on a phone.
- All buttons should be large touch targets, the steps should stack, and nothing should scroll sideways.
