See what a reader takes from each part of your whole note.

- **Read the whole piece** is a new button in the Writing notes panel, and a new command. You get one short line for each part of the note: what it tells a reader. Compare the lines with what you meant. Choose a line to go to its part. If the tense changes part of the way and stays changed, or the narrator goes from “I” to “we” or “you”, the panel shows where.
- **It sends the text of the whole note to your server.** Coaching a paragraph sends only that paragraph and the one before it. Before you press the button, the panel says how many words go, to which model and address, and in how many requests. **Show the text that goes** opens exactly that text, before anything is sent.
- **What is hidden in Obsidian, or is not prose, is not sent.** That is properties, comments, code, formulas, tables, quotes, footnotes, pictures, addresses of links, and HTML with the text in it. The panel says how many were left out, and how many words that is. If it is not clear what a mark hides, for example a comment that is not closed, the text after it is not sent, and the panel names the line and the mark. In doubt, the plugin leaves text out, so it can also leave out some of your prose.
- **Coaching a paragraph no longer sends the comments in it.** Version 0.5.0 and earlier sent `%%comments%%` and `<!-- comments -->` with the paragraph. A paragraph that is in a comment, or that can be in one, is not coached. When you coach a whole note, the panel says how many were left out and why.
- **If you change the server address, the model or the API key, work that is under way ends at once.** Before, a coaching of a whole note went on with the old one to its end.
- **A note can have about 10,000 English words.** If it is longer, the panel tells you the limit, and nothing is sent. A note under 150 words is not read either.
- **A server that cuts your text is noticed.** Some servers drop the beginning of a long text and say nothing. The plugin now sends small requests with a code that the model must repeat. If the model cannot, the plugin shows nothing and tells you what to do.
- **The button that deleted the old embedding model is gone.** Version 0.4.0 and earlier downloaded that model, about 244 MB, and this version does not need it. To delete safely when a file is a link, the plugin had to use direct access to all files on your computer. It no longer has that access, so it deletes nothing there. If the files are still there, the panel and the settings name them, with their size and folder, and **Open folder** shows the folder. You can delete them yourself. Look first: the folder can hold files of yours, or be a link.
- **Stop now works while the model writes,** also when you coach a paragraph. Before, it waited for the answer. An answer that comes later is not used. Your server may work on it a little longer.

What it does not do:

- **It does not look for problems in the whole piece.** We built that first: notes on the order of the parts, on a beginning and an end that do not match, and on points made twice. We tested it on invented pieces with one known fault or none, in two rounds, against a simple request to the same model. In the first round it found 6 of 14 faults, and the simple request 10. We changed it. In the second round it found 13 of 15, and the simple request 11. But it also gave a false note on 2 of 9 good pieces, and the simple request on none. Our rule, written down before, was that it must not be worse in either. So it is not in this version.
- **A line can be wrong.** A judge that did not know where the lines came from read 364 of them, and found a mistake in 27. The judge also found all 54 lines that we had put at a wrong part to test it.
- **The change of tense or narrator is a hint only.** Two of the 24 test pieces had such a change as their fault, and the plugin found one of them. It cannot find a change from “I” to “he” or “she”. In one good piece, it showed a change that was made for a reason.
- **It can still miss hidden text in unusual notes.** We made random notes that mix and nest all these forms, much more than people do, and compared the plugin with what Obsidian itself hides. In the last test, 6 of 4,000 such notes still let hidden words through, 33 words in all. When you coach a paragraph, 2 of the 4,000 let part of a comment through. In 1,000 more ordinary notes, none did. Text after “100%%” is not in these numbers: only the editor shows it as a comment, and the plugin reads it. If a note holds something private, look at **Show the text that goes** first.
- We do not know if the lines help a writer. We did not test that.

These tests used a small Claude model as the reader, and Claude models wrote and judged the pieces. We did not test with a model that runs on your computer. Expect other results there.

Your writing notes and settings load as before. Version 0.5.0 can still open them. In place of a reading, it shows a line that says that it needs 0.6.0, and it puts a tick beside the first paragraph of that note.

Tested in Obsidian 1.16 on Linux with a stand-in for the language model server. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
