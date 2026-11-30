# Garage Board Wall Display

Open `/garage/board?display=wall` on the garage screen (or choose **Wall
display** on the Garage Board). It fills the window with large touch
targets, refreshes every 5 minutes and when the screen wakes, and keeps the
screen on where the browser allows it.

## Garage Mode and the on-screen keyboard

**Garage Mode** is a setting of the device (this browser), not of your
account. Switch it on or off from **Garage Mode** in the header of any page
(also on the sign-in pages and in admin); opening **Wall display** switches it
on too. It stays on across every page, reloads and signing out, until it is
switched off on that device. Your phone and laptop are not affected.

While Garage Mode is on, the SledWerx keyboard serves every text, number,
email and password field in the app, on every page and in every dialog (it
can be switched off with **Keyboard: On / Off**, also per device). Each field
gets the layout it needs:

- **Number pad** for mileage, hours, money and counts, with a decimal point
  where decimals are allowed. Fields that take negative values (suspension
  values in Quick Tune and Adjust, the ride temperature) also get **±**: it
  flips the sign of the whole value, a minus can only be first, and only one
  decimal point can be typed. Other numbers never get ±.
- **Full keyboard** for names and notes, with Shift (tap twice for caps lock),
  Space, Backspace, a new-line key in notes, and two symbol pages (every
  character on a standard keyboard, plus °).
- **Email** puts `@`, `-`, `_` and `.` on the letters page.
- **Password** is the full keyboard; the field stays masked.

Every layout has **Select all**, **◀ / ▶** to move the cursor, and a
**Backspace** that repeats while held.

- Keys never move focus or submit the form; **Save** does.
- **Hide** (or Esc) puts the keyboard away and leaves the field ready;
  **Show keyboard** (bottom right) or tapping the field brings it back.
  **Done** puts it away and leaves the field. Esc again closes a dialog.
- The field being typed in, with its message, stays visible above the
  keyboard, on long pages and in dialogs (dialogs shrink above it).
- A physical keyboard always works. Typing on it puts the on-screen keyboard
  away until a field is tapped again (or **Show keyboard**).
- Date fields keep the browser's own date picker.
- The keyboard never stores, logs or sends what is typed (passwords
  included). Only the Garage Mode and keyboard switches are kept on the
  device.

## Windows touchscreens

Windows can open its own touch keyboard when a field is tapped (in tablet
mode, or with "Show the touch keyboard when there's no keyboard attached").
While the SledWerx keyboard is showing (and on date fields in Garage Mode),
the field is marked `inputmode="none"`, which Microsoft Edge and Google Chrome respect, so the
Windows keyboard stays closed. With the SledWerx keyboard off, Windows
behaves normally.

Recommended set-up for a wall PC:

- Use Microsoft Edge or Google Chrome (Firefox honours `inputmode="none"`
  less reliably), ideally in full screen (F11) or kiosk mode.
- The Windows keyboard can still be opened by hand from the taskbar; it
  types into the same field and does not conflict.
