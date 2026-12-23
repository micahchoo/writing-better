See what a reader took from a paragraph before your edit, and what a reader takes now.

- **Coach a paragraph again after you changed it, and the panel shows two lines:** what a reader takes from it now, and below that what a reader took before the edit. You decide which one is nearer to what you meant. The plugin gives no score, and does not say that a text got better.
- **If you changed the text and did not coach it again, the panel says so.** It shows “Read before the text changed”. Version 0.6.0 went on to say “Reads well. Nothing to note.” about the new text, which nobody had read.
- **A paragraph that you made longer is the same paragraph.** In 0.6.0, if you added a sentence and coached again, the older reading stayed in the panel as if it were of another paragraph. If the sentence was at the beginning, **Coach this paragraph again** said that the paragraph is no longer in the note. Now the new reading replaces the older one, and **Undo** brings it back.
- **Text in Hindi, Marathi, Malayalam, Kannada, Arabic with vowel signs, Chinese, Japanese and Thai is compared better.** Version 0.6.0 cut Hindi words at each vowel sign, so it could take one paragraph for another. In Chinese and Japanese, it could lose a paragraph after a few small changes.
- **You can remove the older line** with the × beside it. There is no undo for that.

Nothing more is sent than before. An edit sends nothing, and the older line and the older text do not go to the model.

What to know:

- **A difference between the two lines does not prove that your edit made it.** A model can read one text in two ways. We did not measure how much, so the panel tells you this and says nothing about the two lines.
- **The plugin shows an older line only if the older words show that it is the same paragraph.** Eight words in a row must be left, and no other paragraph in the note may be like it. We tried this with random edits on invented texts in nine languages. None of about 81,000 older lines stood below a wrong paragraph. The price is that lines are missing. Of the older lines that could stand there, 20 of 100 were missing in English prose, 24 to 38 in Hindi, Marathi, Malayalam, Kannada, Arabic and Japanese, and 45 in Chinese and Thai. In diaries where each day follows one pattern, almost all were missing, and in other runs 2 of 137 that were shown were wrong. Many of these edits were large, such as a split. The README has a table.
- **The first comparison needs a reading made with this version.** Coach a paragraph once before you edit it.
- **What is kept:** the older line, its date and the name of the model, at most three for a paragraph. Not your older words.
- **An older line can tell what you have since cut or hidden.** If you put a new comment in the paragraph and coach it again, the older line is not shown. If you only cut the words, or put the comment in another place, it is. The × removes it from the panel. The older reading stays in the plugin's files for up to 30 days, so that **Undo** can bring it back.
- If you use two computers, a line that you removed can come back in two cases. The README names them.
- This is for paragraphs, not for **Read the whole piece**.
- We do not know if the two lines help a writer. We did not test that, and we tested with a stand-in for the language model, not with a real one.

Your writing notes and settings load as before. Version 0.6.0 can still open them and keeps the older lines, but does not show them.

Tested in Obsidian 1.16 on Linux. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
