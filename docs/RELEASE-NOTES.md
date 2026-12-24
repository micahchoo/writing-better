If you held Enter on a note in the panel, your quoted words could be deleted. This version repairs that.

- **What you saw.** Enter on a note selects its words in your text. If you held the key for more than about half a second, the repeats of the key wrote empty lines over those words. Versions 0.2.0 to 0.10.0 have this fault.
- **If it happened to you.** If the text is still open, press Ctrl+Z (Cmd+Z on a Mac) in it. If not, look in **File recovery** in the settings of Obsidian.
- **Now one press does one thing.** Until you let the key go, it does nothing more. This is also true for the lines of **See your rewrites** and of the whole piece, for the commands of the plugin, for its lines in the menu of the editor, and for Tab.
- **Delete and Backspace.** If you hold one of them on a note, only that note goes. Before, the notes after it went too.
- **Forget all.** If you held Enter on this button in the settings for more than a second, the plugin also took that as your second press, and it forgot. Now you must press again.
- **One damaged line could hide all your notes.** If one entry about words that you rewrote was damaged in `data.json`, and you had used **I disagree**, version 0.10.0 did not start. It showed no panel, no commands and no message. The start did not change the file, so your notes come back with this version. If a sync tool brought such a file while Obsidian was open, the next save wrote over it. Notes that were only in that file were then lost. Now the plugin leaves out the damaged entry, loads the rest, keeps a copy of the damaged file and tells you its name.
- **A damaged setting.** If the server address or the model in `data.json` is not text, the plugin uses the default and starts without an error.

You can type as before. The arrow keys still move through the notes while you hold them.

Your notes and settings load as before, and the requests to your server are the same.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
