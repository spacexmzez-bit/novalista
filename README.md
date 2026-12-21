# Storybook

Storybook is an app for writing novels and stories. Each story lives in its own **storybook**, which holds:
- the text
- characters
- notes on where the story is going
- a timeline
- general world information
- writing statistics
- a full edit history

The app runs in the browser, can be installed on phones and computers, and works offline. Everything is saved on the device you use. Storybooks can be copied between your devices with manual sync to your own Cloudflare server (see [Sync](#18-sync-between-devices)).

Version **0.5.0**.

---

## Contents
1. [Getting started](#1-getting-started)
2. [The library](#2-the-library)
3. [Inside a storybook](#3-inside-a-storybook)
4. [Story tab](#4-story-tab)
5. [Characters tab](#5-characters-tab)
6. [Direction tab](#6-direction-tab)
7. [Timeline tab](#7-timeline-tab)
8. [General info tab](#8-general-info-tab)
9. [Analysis tab](#9-analysis-tab)
10. [History tab](#10-history-tab)
11. [Storybook settings](#11-storybook-settings)
12. [Import](#12-import)
13. [JSON import and the AI helper](#13-json-import-and-the-ai-helper)
14. [Export](#14-export)
15. [Clone and delete](#15-clone-and-delete)
16. [Install as an app and offline use](#16-install-as-an-app-and-offline-use)
17. [Where your data lives](#17-where-your-data-lives)
18. [Sync between devices](#18-sync-between-devices)
19. [Keyboard shortcuts](#19-keyboard-shortcuts)
20. [Developer guide](#20-developer-guide)
21. [Roadmap](#roadmap)

---

## 1. Getting started
1. Open the site and press **+ New storybook**.
2. Fill in:
   - **Title**.
   - **Category**: optional. It defaults to *Uncategorized*.
   - **Story language**: sets the writing direction (right-to-left for Arabic, Persian, Urdu and Hebrew), spellcheck, and how character names are detected.
   - **Calendar**: *Gregorian* or *Custom* (fictional months that you define).
3. Press **Create**. The storybook opens on the **Story** tab.

You can change all of these later in [Settings](#11-storybook-settings). Instead of starting empty, you can also [import](#12-import) an existing file or backup.

---

## 2. The library
The library is the home screen. It lists every storybook on this device, with the most recently edited first.

- **Book cards** show the cover (if you added one), the title, the language, the calendar type and the last edit date. Tap a card to open the storybook.
- **Categories**:
  - Once there are two or more categories, the library groups books under category headings.
  - A row of chips at the top filters by category. *All* shows everything, and each chip shows how many books it holds.
  - The library remembers the chosen filter.
  - *Uncategorized* is always listed last.
  - A new storybook created while a filter is active starts in that category.
- **+ New storybook**: see [Getting started](#1-getting-started).
- **Import**: creates a new storybook from a text file, or restores a full backup. See [Import](#12-import).
- **Sync**: opens the sync dialog (upload, download and compare storybooks with your own server). See [Sync](#18-sync-between-devices).
- **Install app**: appears when the app can be installed and isn't already. See [Install](#16-install-as-an-app-and-offline-use).

---

## 3. Inside a storybook
- **Header**:
  - **‹** returns to the library.
  - The title is in the middle.
  - **⋯** opens the storybook menu: *Settings*, *Import…*, *Export…*, *Clone storybook* and *Delete storybook…*.
- **Tabs**: Story, Characters, Direction, Timeline, General info, Analysis and History.
- **Address**: every tab has its own address (for example `#/book/<id>/timeline`). Reloading the page or using the browser's back button keeps you where you were.
- **Saving**: everything saves automatically within about half a second of your last change. There is no Save button except in dialogs.

---

## 4. Story tab
This is where the story itself is written.

### Writing tools (toolbar)
| Tool | What it does |
|---|---|
| **Text size** menu | Sets the line as *Body* or *H1*–*H6*. The menu also shows each heading's role, for example "H2 · chapter". |
| **B** | Bold (Ctrl/Cmd+B) |
| *I* | Italic (Ctrl/Cmd+I) |
| **❝ Quotation** | Marks character speech (Ctrl/Cmd+Shift+Q). See below. |
| Align left, center, right, justify | Text alignment of the paragraph or heading. |
| Bullet list, numbered list | Lists. Press Tab or Shift+Tab inside a list to nest or un-nest. |
| Undo, redo | Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z |
| 🕒 Set time | Gives a time to the selection, paragraph, scene, chapter or part. See [Time](#time). |
| 🔗 Restore links | Re-links character names inside the selected text. See [Characters](#5-characters-tab). |

- **Quotation (speech)**: text marked as Quotation automatically gets quote marks (“ ” in left-to-right books, « » in right-to-left books), is slightly dimmed, and sits a little higher than normal text. The quote marks are only displayed, so the stored text stays clean. Exports insert real quote characters.
- **Scene break**: type `---` at the start of an empty line to insert a ⁂ separator.
- **Body size**: normal paragraphs use the size of the heading level chosen as *body* in Settings (H4 by default).

### Parts, chapters and the book sorter
In [Settings](#11-storybook-settings) you give each heading level a role: **Part**, **Chapter**, **Scene / sub-part**, or *Styled text only*. The defaults are H1 = part, H2 = chapter and H3 = scene.

- A section runs from its heading to the next heading of the **same or a bigger** role. A scene ends at the next scene, chapter or part. A chapter ends at the next chapter or part.
- The heading level used as body size is never a separator.
- The **book sorter** is the side panel. On phones it opens with ☰.
  - It lists every part, chapter and scene, indented by level and numbered. Chapters are numbered through the whole book, and scenes restart in each chapter.
  - Each entry shows its word count and its time, if it has one.
  - Tap an entry to jump to it.
  - The entry you are currently in is highlighted.
  - A small number badge shows how many [Direction](#6-direction-tab) notes are connected to that section. Tap it to open them.
  - 🕒 next to an entry sets that section's time.
  - The total word count is at the top.
- Every heading has a hidden, permanent id. Changing a heading's text or level keeps its links (direction notes, timeline events, times).

### Character links
Names and alternative names of your characters are detected while you type and shown with a dotted underline.
- **Tap a name** to open the character's card: role, alternative names, traits, appearance, bio and social network. In the card you can:
  - press **Open character** to go to the Characters tab
  - tap a connected character to see their card
  - press **Unlink this word** to stop linking *that one occurrence*. Other occurrences stay linked.
- **To link an occurrence again**, select the text and press 🔗 in the toolbar.
- **Detection**:
  - It ignores capital letters, so "Mira" and "mira" both match.
  - Longer names win: "Abu Fahd" is matched before "Fahd".
  - Arabic names are also found with attached prefixes: و، ف، ب، ل، ك, for example وأحمد and لأحمد.
- **Limitations**:
  - Diacritics and different alef forms (أ / ا / إ) count as different spellings. Add them as alternative names.
  - Detection only marks text on screen and never changes your story text.

### Time
- The **time chip** under the toolbar shows the story time where the cursor is, and where that time comes from. The app looks in this order:
  1. a time tag on that text
  2. the scene's time
  3. the chapter's time
  4. the part's time
- **Setting a time**: press 🕒 in the toolbar or tap the time chip, then choose what the time applies to:
  - this time tag (to change or remove it)
  - the selected text
  - the whole paragraph
  - the scene, chapter or part around the cursor
- **Dates** have day, month and year. Day and month are optional, so a date can be just a year, or a month and a year. Day needs a month.
- **Time tags** appear as text with a faint highlight and a dashed underline.
- Section times also appear on the [Timeline](#7-timeline-tab).

---

## 5. Characters tab
- **List**: on the left, or full screen on phones. It has a search box (it searches names, alternative names and roles) and **+ Character**.
- **Character fields**:
  - **Name**.
  - **Color**: used for the avatar.
  - **Alternative names**: nicknames, titles and other spellings. Each one is detected in the story.
    - Type a name and press **Enter** (on any keyboard), type a **comma** (`,` or `،`), or press **+**. The cursor stays in the box so you can type the next name straight away.
    - Duplicates are ignored, ignoring capital letters.
    - Tap × to remove a name.
  - **Link this character's names in the story**: turn it off to stop all automatic links for this character.
  - **Role in story**.
  - **Characteristic traits**: tags that work the same way as alternative names.
  - **Visual traits**.
  - **Description / bio**.
  - **Social network**: connections to other characters, for example *Fahd — brother of*. Each connection has a character and a description. The section also lists connections other characters made to this one ("Connected from others"). Tap one to open that character.
- **Delete character**: also removes connections pointing to that character.

Changes save automatically.

---

## 6. Direction tab
A free writing space for drafts, plans and ideas about where the story goes next. It uses the same editor without the Quotation button.

- **Connect**: put the cursor in a paragraph and press **Connect**, then pick a part, chapter or scene.
  - The paragraph gets a colored side line and a chip such as "↳ chapter 3 · The Fall".
  - Tap the chip to jump to that section in the story.
  - Press **Connect** again to change or remove the link.
- **Broken links**: if the connected section is deleted from the story, the chip turns red and shows "Missing section".
- **From the story**: the book sorter shows how many notes are connected to each section. Tapping that badge opens this tab with those notes briefly highlighted.

---

## 7. Timeline tab
A vertical timeline of:
- **your events**, shown as cards with a colored dot
- **parts, chapters and scenes that have a time**, shown as dashed cards marked *STORY*. Tap one to jump to it in the story.

Details:
- **Spacing**: items are spaced by the real time between them on a logarithmic scale, so days and centuries both fit. Each gap is labeled, for example "+3 days" or "+6.6 years".
- **Dashed gaps** mark a long time passing ("⋯ 37 years pass"). A gap is dashed when it is longer than *threshold × the usual (median) gap*. The threshold is 3 by default and can be changed in Settings.
- **+ Event** has these fields:
  - title
  - date (day and month optional)
  - description
  - connected section (optional; the card then shows a chip that jumps to it)
  - color
- Tap an event to edit or delete it.
- **Same-day order**: events on the same date get ▲ ▼ buttons to set their order.

---

## 8. General info tab
Nested cards for world information, such as countries, institutions, administrative structures, magic systems or history.

- **+ Card** creates a top-level card.
- **+ Nested card** creates a card inside the selected one, with no limit on depth.
- Each card has a **title** and **rich text** (bold, italic, alignment, lists and sizes).
- **Organizing**:
  - **↑ / ↓** move a card among its siblings.
  - **In ⇥** nests a card under the card above it.
  - **⇤ Out** moves a card up one level.
- **Navigating**:
  - The tree on the left can be collapsed and expanded (▸ / ▾) and shows how many cards each one holds.
  - A breadcrumb path is shown at the top of the open card.
  - The open card's nested cards are listed at its bottom.
- **Delete** removes the card and every card nested inside it, after asking.

---

## 9. Analysis tab
Statistics about the story text, which update live.

**Overview**:
- words
- characters, with and without spaces
- letters only
- sentences
- paragraphs
- headings
- reading time (about 230 words a minute, or 180 for Arabic)
- dialogue share: the percentage of words in Quotation style
- unique words, and how many of all words are unique
- average words per sentence, and the longest sentence
- average sentences per paragraph
- longest paragraph

**By part / chapter**: a table with words (plus a bar), paragraphs, dialogue share and reading time for every section.

**Character mentions**: how often each character's names appear, and in how many sections. It counts every occurrence, including unlinked ones.

**Writing per day**: words added and removed per day for the last 30 days you wrote, taken from the History log.

**Most used words**: the top 40 words. Common short words in English and Arabic (the, and, في, من…) are left out.

*Note*: sentences are split at `. ! ? ؟ …`, so abbreviations like "Dr." can add extra sentences.

---

## 10. History tab
History records every editing session of the **story text**.

- **Editing session**: a session starts when you type and ends after **90 seconds without any change**, or when you leave the Story tab, switch apps or close the app. Each session saves a version.
- **What a log entry shows**:
  - time
  - type: *Editing session*, *Import*, *Restored* or *History started*
  - words added and removed (counted by comparing the changed paragraphs)
  - total words
  - which parts and chapters changed
  - a *current* tag on the latest version
- **Days**: entries are grouped by day, with each day's totals.
- **View**: shows the full text of that version.
- **Restore this version**: puts the story back to that version.
  - It saves the current text as a version first, so a restore can always be undone by restoring again.
  - Imports that replace the story also save the old text first.
- **How long versions are kept**: versions are kept for the **last 8 days on which you edited**. Days without edits don't count, so a break of weeks doesn't erase anything. For older days, the versions are removed and the log collapses into one "Day summary" line per day, which is kept permanently.
- **Space**: every paragraph is stored once and shared between versions, so a session usually costs only the paragraphs you changed.
- **Scope**: History covers the story text only. Characters, the timeline, general info and direction notes are not versioned.

---

## 11. Storybook settings
Open it from **⋯ → Settings**.

**General**:
- **Cover**: add, change or remove an image. It is resized (at most 600×900) and compressed automatically.
- **Title**.
- **Category**: type a new one or pick an existing one from the suggestions.
- **Created**: the creation date and time, read-only.
- **Story language** (with an *Other…* option for any language code) and **direction** (left-to-right or right-to-left).

**Font sizes & structure**:
- **Body text size**: which heading size normal paragraphs use (H1 32px … H6 13px).
- **Role for each heading level**: Part, Chapter, Scene / sub-part, or Styled text only. The body level is never a separator.

**Calendar & timeline**:
- **Calendar**: Gregorian or Custom.
  - For Custom, set month names and the number of days in each month. Add, reorder and remove months; the yearly total is shown.
  - Custom calendars have no leap years.
  - Switching calendar keeps date numbers as they are and reads them in the new calendar.
- **Era label**: optional text shown after years, for example "AE".
- **Dashed gap threshold**: see [Timeline](#7-timeline-tab).

**Delete storybook…**: see [Delete](#15-clone-and-delete).

---

## 12. Import
Open it from **⋯ → Import…** inside a storybook, or **Import** in the library.

### Text files
- **Accepted formats**:
  - `.txt`
  - `.md` / `.markdown`
  - `.html` / `.htm`
  - `.docx` (Word)
  - other plain-text files, read as text
- **Read as**: *Automatic* chooses by file extension. You can force Plain text, Markdown, HTML or Word.
- **Markdown structure is kept**: `#` … `######` become H1–H6, plus bold, italic, bullet and numbered lists, and `---` scene breaks.
- **HTML and Word** keep headings, bold, italic and lists.
- **Plain text rules**:
  - Each line becomes a paragraph.
  - Blank lines are ignored.
  - Lines like `***`, `* * *`, `---` or `⁂` become scene breaks.
- **Options**:
  - *Detect "Chapter / الفصل" lines as headings* (plain text only). Short lines starting with Chapter, Prologue, Epilogue, Interlude, الفصل, فصل, الباب, المقدمة, الخاتمة or تمهيد become chapter headings. Lines starting with Part, Book, Volume, الجزء, القسم, الكتاب or المجلد become part headings. The heading levels follow your role settings.
  - *Turn “quoted speech” into Quotation style*: text inside “…”, «…» or "…" gets the Quotation style, and the typed quote marks are removed because the style adds its own.
- **Preview**: the detected format, word count, number of part/chapter headings and the first lines.
- **Where to put it** (inside a storybook):
  - **At the end** of the current story
  - **Replace** the story (the current text is kept in [History](#10-history-tab))
  - **In a new storybook**, with title, category, language and calendar. When importing from the library, the language is guessed from the text.
- **Encoding**: files are read as UTF-8, with a fallback to Windows Arabic (1256) for older files.
- **Not supported**: PDF and RTF. They can't be read reliably in the browser. Convert them to .docx or .txt first.

### Restore a backup (library)
In the library, choose **Import → Backup (.json)** and pick a `.storybook.json` file made by [Export](#14-export).
- The preview shows its title, counts and export date.
- It is always restored as a **new** storybook with everything included: story, direction, characters, timeline, info cards, settings and cover. Existing storybooks are never changed.
- Edit history is not part of backups.

---

## 13. JSON import and the AI helper
Open it from **⋯ → Import… → JSON / AI helper**. It fills a storybook from structured data, typically made by an AI from your conversations about the story.

### Workflow
1. Press **Copy format**. This copies instructions plus the exact JSON structure, made for this storybook:
   - It always includes your calendar (and custom month names).
   - Optionally it includes your existing character names, so the AI reuses them instead of creating duplicates.
   - Optionally it includes your part/chapter list, so the AI can link events and notes to real sections.
2. Paste it into the AI chat where you discussed your story. The AI answers with JSON.
3. Paste the answer into the box, or use **Open file…** for a `.json`, `.txt` or `.md` file.
4. Press **Check**. Nothing is written yet. The preview shows:
   - errors (red): items that will be skipped
   - warnings (amber)
   - every item, marked **New**, **Update** or **Conflict**
5. For items that match existing ones, choose **Merge** (the default), **Replace** or **Skip**.
6. Press **Import N item(s)**. Everything is written at once. If the app fails partway, nothing is written.

### Format (`storybook-import-v1`)
```json
{
  "format": "storybook-import-v1",
  "characters": [
    { "name": "Ahmed", "aliases": ["Abu Ali"], "role": "Protagonist", "traits": ["brave", "stubborn"],
      "visual": "Tall, grey eyes", "bio": "A carpenter.", "relations": [{ "with": "Fahd", "type": "brother of" }] }
  ],
  "events": [{ "title": "The city falls", "date": { "y": 1453, "m": 5, "d": 29 }, "description": "", "linkedSection": "Chapter 1" }],
  "chapterTimes": [{ "section": "Chapter 2", "date": { "y": 1460 } }],
  "infoCards": [{ "title": "Country", "content": "Plain text", "children": [{ "title": "Ministries", "content": "" }] }],
  "direction": [{ "text": "Ahmed finds the letter.", "linkedSection": "Chapter 3" }],
  "story": "# Optional story text in Markdown"
}
```

**Field reference**:
- **Every section is optional.** A file with only one character works, and so does a bare character object `{ "name": … }` or a list of characters or events.
- **Characters**:
  - `name` is required.
  - Also accepted: `aliases` (or `alternativeNames`), `role`, `traits`, `visual` (or `appearance`), `bio` (or `description`), `color` (`#rrggbb`) and `linksEnabled` (true/false).
  - `relations[].with` is the name or alternative name of a character, either already in the book or in the same file.
- **Dates**:
  - Written as `{ "y": year, "m": month, "d": day }`. `year`, `month` and `day` keys also work, and so does the text form `"1453-05-29"`, `"1453-05"` or `"1453"`.
  - Only the year is required, and a day needs a month.
  - For custom calendars, the month is its number in your month list.
- **Events**: `title` and `date` are required.
- **Section references** (`linkedSection`, `section`): a section's title ("The Fall"), a label ("Chapter 3"), or the full label ("Chapter 3 — The Fall"). They are matched against the current story.
- **Info cards**: `title` is required. `content` is plain text (one paragraph per line). `children` holds nested cards, to any depth.
- **Direction**: text, or `{ text, linkedSection }`. Notes are added at the end of the Direction tab.
- **Story**: Markdown text. It is ignored unless you choose *Add it at the end* or *Replace the story* in the preview. Replacing keeps the old text in History.

### How problems are handled
| Problem | What happens |
|---|---|
| Text around the JSON, ```` ```json ```` fences, trailing commas, curly quotes | Cleaned automatically |
| Not valid JSON | Nothing is imported. The message shows the line and column. |
| `format` is something other than `storybook-import-v1` | Nothing is imported |
| `format` missing | Read as v1, with a warning |
| Unknown top-level field | Ignored, with a warning |
| Required field missing (character `name`, event `title` or `date`, card `title`) | That item is skipped and listed as an error. Everything else still imports. A card without a title is skipped together with its nested cards. |
| Wrong type, e.g. `"traits": "brave, stubborn"` | Converted when the meaning is clear (text → list split at commas). Otherwise that field is dropped with a warning. |
| Invalid date (month 13, 30 February…) | The item is **rejected**. A wrong date is never silently adjusted. |
| Unknown character in a relation, unknown section in a link | Only that link is dropped, with a warning. The item still imports. |
| Same name twice in one file | Combined into one character, with a warning |
| Missing optional field | Default value, no warning |

### Matching and updating
- **Characters** are matched in this order:
  1. their `id`, if present (backups include ids, so re-importing a backup updates the same records even after renames)
  2. their name
  3. any alternative name of an existing character (so "Abu Ali" updates Ahmed)
  
  If a name matches two existing characters, the item is marked **Conflict** and skipped.
- **Events** are matched by `id`, or by the same title and the same date.
- **Info cards** are matched by `id`, or by the same title under the same parent card. Nested cards are matched inside their matched parent.
- **Chapter times** match their section. If a section already has a time, *Merge* keeps it and *Replace* overwrites it.

**Modes for matched items**:
- **Merge** (default): fills only fields that are empty in your book and **adds** new alternative names, traits and connections. Your existing text is never overwritten. A different name matched through an alternative name is added as an alternative name.
- **Replace**: overwrites only the fields that appear in the JSON. An explicit `""` or `[]` clears that field. A character's name changes only when it was matched by id.
- **Skip**: leaves it unchanged.
- **In every mode**:
  - A field missing from the JSON is **never** cleared.
  - Connections are deduplicated by character and type.

### Backups in the JSON importer
A full backup file can also be imported here. Its characters, events, info cards and chapter times are merged into the open storybook using the rules above, and its story text can optionally be added. Direction notes from a backup are not merged; restore the backup as a new storybook from the library to get them.

---

## 14. Export
Open it from **⋯ → Export…**.

| Format | Notes |
|---|---|
| **PDF** | Opens the print dialog with a print-ready page. Choose **Save as PDF**. Parts and chapters start on a new page, the cover (if included) gets its own page, and Arabic and right-to-left text print correctly with the app's fonts. |
| **Word (.docx)** | Uses real Heading 1–6 styles, so Word's navigation pane and table of contents work. Bold, italic, alignment, lists, scene breaks, right-to-left paragraphs, a title, and a page break before every part and chapter. Quotation text is grey with quote marks. |
| **EPUB** | EPUB 3 e-book with one file per part or chapter, a table of contents, the cover (optional), right-to-left page order for Arabic, and the book language. |
| **Web page (.html)** | One self-contained page. |
| **Markdown (.md)** | Headings, bold, italic, lists and `---` scene breaks. |
| **Plain text (.txt)** | UTF-8 text. Headings of part/chapter size are in capitals, lists use • or numbers, and scene breaks are `* * *`. |
| **Full backup (.json)** | Everything in the storybook: story, direction, characters, timeline, info cards, settings and cover. It can be restored with [Import](#12-import). |

**Options** (all formats except the backup):
- **What to export**: the whole story, or chosen parts and chapters. Ticking a part ticks everything inside it.
- **Add at the end**: *Characters* (all fields and connections), *Timeline* (events and timed sections in date order), *General info* (cards with nesting) and *Direction notes*.
- **Include the cover**: PDF, HTML and EPUB, when the book has a cover.
- **Quotation**: in every format, Quotation text gets real quote characters (“ ” or « »).
- **Not exported**: time tags, link settings and unlinked-word markers. They only exist inside the app.
- **File names** follow the storybook title.

---

## 15. Clone and delete
- **Clone storybook** (⋯ menu) makes a full independent copy named "*Title* (copy)":
  - It includes the story, direction notes, characters and their connections, events, info cards, settings, section times and cover.
  - It gets a new creation date.
  - Edit history is not copied, so the copy starts its own history.
- **Delete storybook…** (⋯ menu, or the button in Settings) opens a confirmation dialog:
  - **Export as .txt**: the whole storybook as text, including the story, characters, timeline, info and direction notes.
  - **Full backup (.json)**: the only copy that can be imported back.
  - **Type the title to confirm**: the Delete button stays disabled until the title matches.
  - Deleting removes the storybook from this device permanently, including its history and cover.

---

## 16. Install as an app and offline use
- **Chrome, Edge, Samsung Internet (Android, Windows, macOS, Linux)**: press **Install app** in the library. If the button only shows instructions, open the browser menu and choose *Install app* or *Add to Home screen*. Reloading once may be needed before the browser offers it.
- **iPhone / iPad**: open the site in **Safari**, tap **Share**, then **Add to Home Screen**. The Install app button shows these steps.
- **What you get**:
  - The installed app opens in its own window with its own icon.
  - It works offline: all code and fonts are stored on the device after the first visit.
  - Updates install automatically the next time the app is opened while online.
- **Same data**: the installed app and the browser site share the same storybooks on that device.

---

## 17. Where your data lives
- **Storage**: everything is stored in the browser's **IndexedDB** on this device. The app asks the browser for persistent storage so the data isn't cleared when space runs low.
- **Clearing site data** for this site in the browser deletes your storybooks. Keep **Full backups** of important work.
- **Devices**: each device and browser has its own separate data. [Sync](#18-sync-between-devices) copies storybooks between them when you press a button.
- **No account.** Nothing is uploaded unless you connect your own server in the sync dialog and press Upload. The *Copy format* text for AI helpers only goes where you paste it.
- **Sync settings** (server address and passcode) are stored in this browser's IndexedDB only. They are never part of an export or backup.

---

## 18. Sync between devices
Sync is **manual** and uses **your own** Cloudflare Worker and D1 database. Nothing happens in the background; every upload and download is a button press.

### One-time server setup (about 10 minutes)
1. **D1 database**: Cloudflare dashboard → *Storage & Databases → D1 SQL Database → Create* → name `storybook`. You do not need to create tables; the Worker creates them.
2. **Worker**: *Workers & Pages → Create → Worker* → name `storybook-sync` → Deploy. Then **Edit code**, replace everything with the contents of `worker.js` from this repo, and **Deploy**.
3. **Binding**: Worker → *Settings → Bindings → Add → D1 database* → variable name **`DB`**, database `storybook`.
4. **Secret**: Worker → *Settings → Variables and Secrets* → add a **Secret** named **`SYNC_PASSCODE`** with a long random value (16+ characters). Keep it in a password manager.
5. **Variable**: in the same place add a **Text** variable named **`ALLOWED_ORIGIN`** with this site's address exactly, e.g. `https://novalistaa.mazendev.com` (no trailing slash).
6. Open the Worker address (`https://storybook-sync.<you>.workers.dev`) once to deploy; a "Wrong passcode" reply is normal and means it works.

`worker.js` is not part of the website; it only lives in the repo so you always have the code.

### Connecting a device
Library → **Sync** (or a storybook's **⋯ → Sync…**). Enter the Worker address and the passcode, then **Connect**. The app tests the connection first. The passcode is saved on this device only. **Disconnect** forgets it.

### The list
Every storybook known on this device or on the server is listed with a status:
| Status | Meaning | Buttons |
|---|---|---|
| **Not on server** | Exists only here | Upload |
| **Only on server** | Exists only on the server (for example when you set up a new device) | Download |
| **In sync** | Same on both sides | none needed |
| **Changed here** | You edited it after the last sync | Upload |
| **Newer on server** | Another device uploaded a newer version and you haven't edited here | Download |
| **Changed on both** | Both sides changed (or this device never synced a copy that already exists on the server) | Keep this device's copy / Keep the server's copy |

The book you are in is listed first and marked *open now*. **Refresh** re-reads the server. Sizes show how much the server holds for each book.

### What is synced
The whole storybook: story, direction notes, characters, timeline events, general info cards, settings, section times, category, **cover**, and the **history** (versions and log).
- **History is merged**, not replaced: after a download you have the versions from both devices, then the normal 8-day limit applies.
- Everything else follows the copy you keep.
- Open editors are saved first when you upload, and reloaded safely after a download.

### Conflicts
Sync never overwrites silently:
- If the server copy changed since your last sync and you also edited here, the book shows **Changed on both**. Choose which copy to keep. Each choice asks for a second click ("Sure? …") because the other copy is replaced.
- If the server rejects an upload because it changed meanwhile, you get a message, the list refreshes, and you choose again.
- Tip: for a copy of both versions, press **Clone storybook** first, keep one version, and compare by hand.

### Delete from server
Removes only the server copy after a second click. The copy on your devices stays, and shows as *Not on server* if you want to upload it again. Deleting a storybook on a device never deletes it from the server.

### Notes and limits
- Large books are uploaded in pieces (about 400,000 characters each), because D1 rows are limited to 2 MB. The upload is committed only after all pieces arrive, so a failed upload never damages the server copy.
- A single shared passcode protects the server. Use a long one and change the `SYNC_PASSCODE` secret if it ever leaks (then reconnect each device).
- The Worker also rejects requests from any website other than `ALLOWED_ORIGIN`.
- Sync needs internet; everything else keeps working offline.
- Sync compares *this device's* edit time with the time of its last sync, so device clocks don't have to agree.

---

## 19. Keyboard shortcuts
| Keys | Action |
|---|---|
| Ctrl/Cmd + B | Bold |
| Ctrl/Cmd + I | Italic |
| Ctrl/Cmd + Shift + Q | Quotation |
| Ctrl/Cmd + Z / Shift + Z | Undo / redo |
| Tab / Shift + Tab (in a list) | Nest / un-nest list item |
| `---` on an empty line | Scene break |
| Enter or `,` in a name or trait box | Add it and keep typing |
| Esc | Close the open dialog |

---

## 20. Developer guide
### Stack
- React 19, TypeScript and Vite
- Tiptap 3 (ProseMirror) for the editors
- Dexie (IndexedDB) for storage
- vite-plugin-pwa for offline support and installing
- Loaded only when needed: `marked` (Markdown import), `mammoth` (.docx import) and `fflate` (.docx and EPUB export)
- Fonts are bundled with `@fontsource`: Literata, Noto Naskh Arabic and Inter

### Run and build
```
npm install
npm run dev       # development server
npm run build     # type-check + production build into dist/
npm run preview   # serve the production build
```

### Deploy (GitHub Pages)
1. Push this folder to the repo root. `.github/workflows/deploy.yml` must be a **file inside the folders** `.github` → `workflows`.
2. Go to **Settings → Pages → Source: GitHub Actions**.
3. Every push to `main` builds the app and publishes it. `CNAME` is copied into the build, so a custom domain keeps working.

The build uses relative paths and hash routing, so any repo name or sub-path works.

### Files (all in the root)
| File | Purpose |
|---|---|
| `index.html`, `main.tsx` | Entry point, font imports, service worker, install prompt |
| `App.tsx` | Routing and library (categories, covers, install, create) |
| `BookPage.tsx` | Storybook shell: header menu, tabs, dialogs, safe reload after imports |
| `StoryTab.tsx` | Story editor, book sorter, time chip, character popover, editing sessions |
| `CharactersTab.tsx`, `CharacterCard.tsx` | Characters and their cards |
| `DirectionTab.tsx`, `TimelineTab.tsx`, `InfoTab.tsx` | The other content tabs |
| `AnalysisTab.tsx`, `analysis.ts` | Statistics |
| `HistoryTab.tsx`, `history.ts` | Versions, log, retention, restore |
| `ImportDialog.tsx`, `convert.ts` | File import (txt, md, html, docx) and backup restore |
| `jsonImport.ts` | JSON parser, validation, matching, merge, and the AI prompt |
| `BookDialogs.tsx`, `exporter.ts` | Export dialog, delete dialog, all export formats |
| `SettingsModal.tsx` | Settings, cover resizing, category input |
| `sync.ts`, `SyncDialog.tsx` | Sync client (chunking, upload, download, status) and its dialog |
| `worker.js` | The Cloudflare Worker code to paste into your Worker (not part of the build) |
| `db.ts` | Database schema and migrations, create, delete, clone, backup |
| `extensions.ts` | Editor extensions: Quotation, time tags, unlink mark, heading ids, name detection, direction chips |
| `outline.ts`, `calendar.ts` | Part/chapter splitting, time lookup, calendars |
| `install.ts` | Install-as-app support |
| `ui.tsx`, `Toolbar.tsx`, `styles.css` | Shared UI, toolbar, styles (light and dark follow the system) |
| `icon*.png`, `icon.svg`, `apple-touch-icon.png` | App icons |

### Data model (IndexedDB `storybook-db`, version 3)
| Table | Holds |
|---|---|
| `books` | Title, category, language, direction, body level, heading roles, calendar, gap threshold, section times, dates |
| `docs` | Story and direction documents (Tiptap JSON), one row each per book |
| `characters`, `events`, `infoCards` | Tab data |
| `covers` | Cover image (JPEG data URL) per book |
| `blocks` | History: each stored paragraph/heading once, keyed by book + content hash |
| `snapshots` | History: ordered list of block hashes per version |
| `log` | History log entries (kept permanently; collapsed per day after 8 edit-days) |
| `meta` | Device settings: sync server address and passcode |
| `syncState` | Per storybook: the server revision and local edit time of the last sync |

Storybooks created with 0.3 are upgraded automatically: they get the *Uncategorized* category and start a history when first opened.

---

## Roadmap
Sync (phase 4) is done. Ideas not built yet: history for characters, timeline and info cards; automatic sync; accent-insensitive name detection; PDF and RTF import.
