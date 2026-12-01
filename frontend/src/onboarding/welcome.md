<!--
The welcome's words (issue #10). Edit freely; the app reads this file when it is built.

How it's read:
- Each "## id" starts a step. Keep the ids; the order of steps is set in Welcome.tsx.
- The first "# " line under it is the step's title.
- Paragraphs are separated by a blank line.
- In a step with choices, each "### id: Label" is one choice, and the paragraphs under it are its note.
  A line of "---" ends the choices; anything after it shows below them.
- A paragraph opening "[mac] " shows only on a Mac, iPhone or iPad, one opening "[other] " only elsewhere. Off Apple devices every other Opt and Option reads Alt.
- Inline: `Opt+M` is a key, **bold** is bold, [text](https://…) is a link.
- install-ios shows on iPhone and iPad, install-other everywhere else; neither shows once the app is installed.
-->

## hello
# Welcome to Organon

Organon is an outliner: headings inside headings, folded and zoomed, with org-mode's tasks (TODO, priorities, tags, scheduled and deadline dates) on any row. It works offline and you can drive it from the keyboard.

[mac] The keys are mostly `Opt` chords: `Opt` is the Option key (⌥). On Windows and Linux it's `Alt`.

[other] The keys are mostly `Alt` chords. On a Mac the same key is Option (`Opt`), and in Emacs it is Meta, so guides that say `Opt+H` or `M-h` mean `Alt` here.

Before you dive in, you can make a few choices to set it up. Each one is in Settings later, and you can always come back to this onboarding later. 

## density
# How much metadata?

### calm: Calm
Rows show their state; priority, tags and dates appear on hover or on the row you are editing. Notes fold to a line.

Use this mode when you want to dash in an outline, or you don’t want the distraction of task metadata.

### full: Full
Every row shows everything, always.

Use this mode when it’s important to see priorities, deadlines, and scheduling information. 

---

`Opt+M` flips it any time.

## keys
# Which keys?

### organon: Organon
Option chords: `Opt+T` cycles TODO, `Opt+K` opens the task picker. `Opt+H` shows every key beside the view.

Use these keys if you’re not familiar with Emacs or org-mode. 

### emacs: Emacs (org-mode)
org-mode's bindings in a row: `C-c C-t`, Option as Meta, an echo line at the bottom. `C-h b` lists them all, `C-g` cancels a half-typed prefix, and Organon's Opt chords still work with no row focused.

### doom: Doom (Emacs + leader)
Everything Emacs has, plus Doom's leader, `M-SPC` (Option-Space), from anywhere: press it and a menu shows what can follow (`m` for org, `o` to open a view, `t` to toggle). Settings can change the leader.

---

New to org-mode or need a refresher? You can use [orgreps.puddingtime.net](https://orgreps.puddingtime.net) to skill up. 

## start
# Where should it open?

### agenda: Agenda
What's due: Overdue, Today, Tomorrow and the days ahead, from SCHEDULED and DEADLINE dates. `Opt+A`.

### open: Open tasks
Every open task, grouped under its top-level heading. `Opt+P`.

### log: Log
The dated notes you add to rows (`Opt+J`), newest first.

### outline: Outline
The outline itself, where you write. `Opt+L`.

---

Also: `Opt+Shift+/` searches, `Opt+/` jumps to a heading, a tag opens a page of everything carrying it, and `Opt+Enter` zooms into any heading so it fills the page.

## writing
# Writing mode

Zoom into a heading and press `Opt+W`: the heading and everything under it read as a document, with each heading's note as its prose. `Enter` at the end of a title goes into its prose; `Opt+Enter` in prose starts the next heading.

`Opt+Shift+P` previews it as one page, to copy as Markdown or save as a .md file. Settings > Writing sets the column width and line spacing.

**Tip:** Use the standard mode for developing your ideas or making sure you’ve captured everything you need to include, then use Writing mode for a more distraction-free prose environment where it’s easier to “just type.” 

## install-ios
# Install it

In Safari, tap Share, then **Add to Home Screen**. Organon then opens full screen from its icon and works offline.

## install-other
# Install it

Install Organon as an app to give it its own window and icon: in Chrome or Edge, the install button at the right of the address bar; in Safari on the Mac, File > **Add to Dock**.

On an iPhone or iPad, Safari's Share > Add to Home Screen.

## sample
# A sample outline?

### yes: Yes, add one
A "Tour of Organon" heading with tasks, dates, a checklist and an essay to try Writing mode on. One heading, so it deletes in one move.

### no: No thanks
Start with an empty outline.

## done
# All set

Everything you chose is in Settings (`Opt+,`, or the ⚙ in the Views nav), with themes, fonts and org import and export. **Run the welcome again** at the bottom of Settings brings this back.

`Opt+H` lists the keys whenever you need them.
