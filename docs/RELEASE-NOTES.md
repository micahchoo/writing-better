See where you rewrote the same kind of problem before.

- **The kind at the bottom of an open note leads to your own edits in other files.** It is underlined, with **See your rewrites** beside it, if you rewrote words for a note of the same kind in at least two other files. Choose it to see how each paragraph starts now, and choose one to go there.
- **It shows places, not counts.** A kind that comes back is no proof of a habit: in our test, among twenty paragraphs that do not belong together, three had a kind in common in 85 of 100 draws.
- **Nothing is sent for it.** The plugin reads the files on your computer.
- **Your words are not copied.** The plugin keeps the name of the file and codes made from the paragraph, the newest 500, each for one year at most. **Forget all** in the settings removes them.
- **Fixed: in Reading view, choosing a quote or a part could leave you where you were.** Now the view goes there.
- **What you opened stays open.** “How to tell it worked” no longer closes when the panel is drawn again.
- **Fixed: Undo could put back the wrong things that the reader noticed.** This could occur if you split a paragraph, coached both halves again, and then pressed Undo.

What to know:

- The model chooses the kind of a note, and it can be wrong.
- “Rewrote” means that you changed or cut words that the note was about, and the paragraph is still there. Bold, a link, a comma or a corrected letter do not count. The plugin does not know if the paragraph is better.
- A note that you dismissed while its words were there does not count. A copy of a file counts as the same file.
- In doubt the kind is not underlined, for example if you changed most of the paragraph, or split it.
- It starts almost empty. Notes that you made with version 0.7.0 or later and that are still in the panel count. Notes that you cleared with an earlier version do not, because no version kept where they were.
- If you delete a file in Obsidian, its name and codes go after 30 days, when Obsidian starts.

Your writing notes and settings load as before. Version 0.8.0 can still open them. It does not show where you rewrote.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
