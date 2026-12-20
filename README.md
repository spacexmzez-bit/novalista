# Storybook

A local-first app for writing novels and stories. Each storybook has five tabs: Story, Characters, Direction, Timeline and General info. Data is stored in the browser's IndexedDB, and the app installs as a PWA.

Version 0.3.0 covers phases 1–3. Sync (phase 4) is not built yet, so for now data stays on the device that wrote it.

## Run locally
```
npm install
npm run dev
```

## Deploy to GitHub Pages
1. Upload every file in this folder to the repo root. That includes `.github/workflows/deploy.yml`: your file picker may hide dot-folders, so check that it uploaded.
2. In the repo, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main`. The workflow builds the app and publishes it at `https://<user>.github.io/<repo>/`.

The build uses relative paths and hash routing, so any repo name works.

## Features
- **Story editor**: bold, italic, alignment, bullet and numbered lists, and Quotation (Ctrl+Shift+Q), which adds quote marks, dims the text and raises it slightly. Sizes go from H1 to H6. Typing `---` inserts a scene break.
- **Structure**: in Settings you pick the body text size and give each heading level a role (part, chapter, scene, or styled text only). The book sorter on the side splits the story by those headings and shows word counts and times.
- **Characters**: name, alternative names, role, traits, appearance, bio and connections to other characters. Names are detected in the story. Clicking a detected name opens the character card, where you can unlink that occurrence. Selecting text and pressing the chain icon restores links.
- **Time**: the chip under the toolbar shows the time at the cursor. It looks first for a time tag, then the scene's time, then the chapter's, then the part's. The clock button sets a time on the selection, the paragraph, or the scene, chapter or part around the cursor.
- **Direction**: drafts for where the story is going. Connect a paragraph to a part, chapter or scene, and click the chip to jump to it. The sorter shows how many notes are connected to each section.
- **Timeline**: your events plus every chapter that has a time, spaced by the time between them. A gap longer than the threshold times the median gap is drawn dashed.
- **General info**: nested cards, which you can move with ↑ ↓ and indent or outdent.
- **Calendars**: Gregorian, or a custom calendar with your own month names, month lengths and era label.
