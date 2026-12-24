See what else the reader noticed in a paragraph.

- **A line below the notes says how many more things the reader noticed.** Choose it to see them: your words, and what they do to a reader. Until now the plugin threw these away and did not tell you.
- **Nothing is sent to show them.** The model says them in the answer that it gives anyway. The plugin makes the same requests as version 0.7.0, and the first notes are the same.
- **“Reads well. Nothing to note.” now stands only where the reader named no problem.** Version 0.7.0 also said it when the reader had noticed something smaller, and when the model wrote no usable note on a main problem. You now see that main problem too, in the reader's words.
- **Dismiss, Undo and Clear done notes work for them as for notes.** One that you dismissed stays away, also on your other computers, and also when you coach the same text again and the model says the same.

What to know:

- **They name no edit to try.** They are the words of the reader, without a note. The editor does not mark them.
- **They are wrong or trivial more often than notes, so check them.** Of 45 written by a small Claude model, one Claude judge found 39 true and 34 useful, and a second, independent one found 37 and 35; our rule was at least 80% true and 60% useful. On paragraphs from published books, 4 of 9 were true. We did not measure this with a model that runs on your computer, or in a language other than English.
- **For paragraphs that you coached with version 0.7.0 or earlier, nobody knows what else there was.** The panel says so once, at the end. If such a paragraph has no notes, it now says “No notes.” Coach the paragraph again to see more.
- If you coach a paragraph again, the things from the older reading go with it. **Undo** brings them back.
- The words of one that you dismissed stay in the plugin folder for 30 days, for **Undo**, as for a note.
- If something cannot be shown, for example because its quote is not in your text, the panel says only that there was one.
- This is for paragraphs, not for **Read the whole piece**.

Your writing notes and settings load as before. Version 0.7.0 can still open them. It keeps what else the reader noticed, but does not show it.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
