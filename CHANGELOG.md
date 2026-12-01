# Changelog

Changes in this fork ([sebkouba/applaud](https://github.com/sebkouba/applaud)) since upstream Applaud v0.5.11.

## Unreleased

### Works again with Plaud's new system
- Plaud moved accounts to its new "4.0" system in November 2026, and Applaud v0.5.11 stopped syncing for those accounts. Applaud now uses Plaud's new system when needed, so your recordings, audio, transcripts and summaries download again.
- When a sync fails, Settings now shows the real error message instead of a blank error.

### Copy as Markdown
- The summary has a copy button that puts it on your clipboard as Markdown.
- The transcript has a copy button with a small menu. Switch speaker names and timestamps on or off, or turn both off to copy everything as one block of text. Applaud remembers your choice, and a checkmark shows that the copy worked.

### Rename speakers
- Click a speaker's name in a transcript to rename them, for example "Speaker 2" to "Patrick". Every line from that speaker changes.
- Renames are saved on your computer. They survive restarts and Plaud's regular syncs, and they also appear in the Obsidian notes.
- Renaming one speaker never changes anyone else's name. Renaming a speaker back to the original name works too.
- Names can be up to 80 characters. Line breaks are turned into spaces.

### Hide and delete recordings
- Every row on the Recordings page has a checkbox, plus a "select all" box. Use Hide, Unhide or Delete on the selected recordings.
- Hidden recordings disappear from the list but keep syncing in the background. Use the "Show hidden" filter to see them and unhide them.
- Delete removes the recording's files from this computer right away, and Applaud won't download it again. Notes already in your Obsidian vault stay.
- New Settings switch, off by default: "Also delete in Plaud when deleting here". When it's on, deleting a recording also moves it to Plaud's trash, where you can still recover it.
- Deleting happens immediately, without a confirmation popup. This applies on the Recordings page, on a recording's page and in Trash.

### Security and privacy
- **Other websites can no longer control Applaud.** Applaud has no login, so a web page you visited could previously trick your browser into talking to it, read your Plaud login, or change settings. Applaud now only answers requests addressed to `127.0.0.1` or `localhost`, and it refuses changes that come from other websites. If you reach Applaud under a different name (Docker, n8n, another computer on your network), list that name in `APPLAUD_ALLOWED_HOSTS`.
- **Your Plaud login stays on the server.** During setup, the automatic browser detection no longer sends your Plaud tokens to the web page. You see which browser and profile were found and confirm with "Use this session", and the tokens never leave the server.
- **Safer recordings folder.** The recordings folder must be a normal folder inside your home folder, not your home folder itself and not a hidden folder like `~/.ssh` or `~/.config`. Applaud only serves the files it writes itself (audio, transcript, summary, metadata). For an external drive, list it in `APPLAUD_RECORDINGS_ROOTS`.
- **The listening address can only be changed in `settings.json`**, not from the web page.
- **Safer webhooks.** Webhooks are only sent to public internet addresses, redirects are not followed, and "Test webhook" no longer shows what the other server replied. To send to something on your own computer or network, such as a local n8n, start Applaud with `APPLAUD_WEBHOOK_ALLOW_PRIVATE=1`.
- **No more Google requests.** The fonts now come with Applaud, so opening the web page doesn't contact Google.
- **No remote images in summaries.** Images in a Plaud summary are no longer loaded, so they can't be used to track when you open a recording.
- **Sturdier file writes.** Speaker names and transcripts are written so a crash can't leave a half-written file, and the speaker list is readable only by you.
- **Fixed:** a recording whose title contains a `%` sign could fail to load its files.
- **Up-to-date dependencies.** All known security advisories in the libraries Applaud uses are fixed (`pnpm audit` reports none).
- The AI code-review workflow inherited from upstream was removed from this fork.
