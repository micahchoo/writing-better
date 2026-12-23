Two computers keep both sets of writing notes, and a damaged file no longer costs you your notes.

- **Notes from all your computers stay.** Before, when a sync tool brought the file of another computer while Obsidian was open, the next save replaced its notes with yours. Now the plugin joins them, whichever file arrives last, also after a computer was offline for days.
- **What you removed stays removed.** A note that you dismissed, cleared or replaced on one computer does not come back from another. If you undo that, it comes back on all of them.
- **Notes from another computer appear while you work.** You do not have to restart Obsidian.
- **A renamed file keeps its writing notes** when you renamed it in Obsidian on one computer and changed its writing notes on another. This is also true for a renamed folder. If a new file takes the old name, each file keeps its own.
- **Settings from all your computers join too.** If you change the model on one computer and the server address on another, both changes stay.
- **A damaged file is kept.** Before, a `data.json` that was cut short loaded as empty, and the next save replaced it. Now the plugin keeps the damaged file, tells you its name, and continues with what its other files hold. The first start of this version makes those files.
- **Each computer has files of its own** in the plugin's folder, named `notes-….jsonl`, usually up to eight. Together they hold the same writing notes as `data.json`. If you delete `data.json`, the notes come back from these files. The README says how to start again.
- With 400 writing notes, one change takes about 47 ms to save (44 ms before) and writes 5% more. Typing is as fast as before.

**Before you update:** let your sync tool finish, install this version on every computer that shares the vault, and only then coach or dismiss notes again. What a computer does in 0.3.0 while another already has 0.4.0 can be lost when they sync. If notes are missing after the update, keep any file named `data.sync-conflict-….json`: it can hold the only copy, and the README says how to add it.

A computer that still has 0.3.0 opens the same data, and what you then remove, bring back or set there counts here. But its saves can replace the notes of others until this version runs again. A change made with 0.4.0 that 0.3.0 had not seen counts over a change made in 0.3.0. If it is not clear whether 0.3.0 removed a note, the note stays.

What can still go wrong:

- **Clocks.** If two computers change the same thing before they get each other's files, the later change counts, by their clocks. This is true for notes, for an undo and for settings. So a clock that is wrong, by an hour or by years, can choose the earlier change. If the clocks of two computers are more than 30 days apart, one of them may not offer to bring back what the other removed.
- **Names.** If two computers rename the same file in different ways before they get each other's files, some of its writing notes can stay with the wrong name.

Tested with two copies of Obsidian on Linux and Syncthing between them. Not tested with Obsidian Sync, iCloud or other tools, or on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama. Notes from earlier versions load as before.
