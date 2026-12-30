# Year Line

An [Obsidian](https://obsidian.md) plugin that shows a whole year, one line per month, from the dates in your notes. Every project and event is an ordinary note.

Inspired by the linear calendar idea of Nick Milo. Written from scratch and not affiliated with Linking Your Thinking; there is also an [official LYT Linear Calendar](https://community.obsidian.md/plugins/lyt-linear-calendar).

## Install

Year Line is not in the community directory. Install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat): choose **Add beta plugin** and enter `0ldboy87/year-line`.

Or copy `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/0ldboy87/year-line/releases/latest) to `<vault>/.obsidian/plugins/year-line/`.

## Notes it reads

| | Properties |
|---|---|
| Project | `type: project` (or no type and the tag `#project`), `start-date`, `deadline` (empty = ongoing) |
| Event | `type: event`, `start-date`, `end-date` (absent = one day) |
| Sometime | `yl-sometime: 2027-05` instead of a start date |

Other notes with dates are ignored. Property names, folders, templates, categories and statuses can be changed in the settings.

## Using it

- Click a day to add an event; drag across days to add a project.
- Click an entry to open its note in a pane on the right (or a tab; see the settings).
- Drag an entry to move it, or its ends to resize it. Escape cancels. "Undo last change" is a command and a toolbar button.
- New events go into a folder per year (`Events/2027`) and move along when their date moves to another year. This can be turned off.
- Drag to and from the Sometime column.
- "Focus" fades every project that is not active. Events stay as they are.
- "+" next to the filters adds a category; right-click one to edit it. Renaming can update the notes that use it.
- Right-click an entry for exact dates, "Move to sometime", "Edit project", "Turn into project", "Archive" and "Delete".
- "Archive" moves the note to the archive folder, where it shows dimmed, and marks a project as done. Undo brings it back. "Delete" asks first and says which notes link to it.
- "Edit project" (also a command) sets status, area, dates and "Done when". Pausing asks why and logs it; finishing asks for the outcome and can move the note to the archive.

## Development

```sh
npm install
npm run build          # writes dist/
./make-test-vault.sh   # sample vault in test-vault/, linked to dist/
npm test               # dates, properties, layout
npm run test:e2e       # drives headless Obsidian; set TEMPLATER_DIR to include Templater
```

To release, set the same version in `manifest.json` and `package.json`, commit, and push a tag with that version. GitHub Actions builds and publishes it, and BRAT picks it up.

## License

[MIT](LICENSE)
