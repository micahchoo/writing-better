Say why a note is wrong, and the model reads the text again.

- **I disagree, on each open note.** Write what the note gets wrong. The model goes back to the text and keeps the note or takes it back, with its reason and the words that it points at. If it doubts the note but does not find that you are right, it says that too.
- **A note that is taken back stays in its place, struck through.** Its words are no longer marked in the text, and it does not count as an open note. **Put the note back** opens it again.
- **It does not give in to a plain “no”.** The model answers if you are right about the text and if the note holds. The plugin takes a note back only if you are right and the note does not hold.
- **You see what goes before you press Send.** It is one request: your words, the note, its paragraph and the paragraph before it, without comments, to the server in your settings.
- **Stop or a failure costs you nothing.** The note stays as it was, and your words stay in the panel until you close Obsidian. An edit of the text or a new coaching does not take them away.

What to know:

- The model can be wrong here too. We measured with a small Claude model, not with a model that runs on your computer, so yours can do worse. We wrote the objections, and most of the wrong notes were made wrong on purpose. It took back 26 of 27 wrong notes when the objection was right, and none of 46 good notes when it was not. For 28 objections that are true but do not show that the note is wrong, such as “I like short sentences”, it took back 1 good note. In 2 answers it said or implied that the writer was wrong about what the writer had said.
- After a stop, your server can work on the request for a while. Obsidian cannot recall it.
- The plugin keeps your words with the answer, in its folder in your vault: the last exchange for each note, as long as the note stays and up to 30 days after you remove it.
- If you coach the paragraph again, the new notes do not know what you said.

Your writing notes and settings load as before. Version 0.9.0 can still open them. It shows a note that was taken back as an open note. If you go back to 0.9.0, your words and the answers can be lost.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
