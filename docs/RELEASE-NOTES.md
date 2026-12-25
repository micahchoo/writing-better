Work on while the coach reads a long note.

- **Ask for a paragraph, and it goes next.** While the coach reads a whole note or a whole piece, you can press **Coach paragraph** or **↻**, or send your words under **I disagree**. Before, the plugin refused this until the run was over. The coach finishes the answer that it waits for, does what you asked for, and then goes on.
- **The coach reads your text as it stands.** Each paragraph of a whole note goes as it is when its turn comes. Before, it went as it was when you pressed the button. A paragraph that you cut meanwhile is not sent, and a new one is not coached. If you write in a paragraph after you press the button, it waits until the others are done and you pause. If you change a paragraph between two of its requests, the coach begins it anew, and the old words do not go again. If you asked for one paragraph and no long run is under way, the new words do not go either, and the panel asks you to press again.
- **One failure does not end the run.** The coach goes on with the next paragraph and tries the failed one once more at the end. After four failures in a row, or if the server refuses the key or does not know the model, the run ends and the panel says why.
- **Coach what is left.** If a run left paragraphs unread, one button reads them.
- **The panel stands still under the mouse.** When lines come in above while the coach reads, the list moves with them, so that the note under your mouse stays there. If you remove that note, the rest of its paragraph stays in place.
- **A second press does no other act.** After a press on ×, another button can come under your mouse. If you press again at the same place within two seconds, the panel does not coach or undo. If it is the × of the next note, that note goes too.
- **The result waits for you.** If you go to another note during a run, the last line is there when you come back. It stays until you ask for something else in that note, or close Obsidian. A screen reader says it when the run is over.

What to know:

- What you write in a paragraph before its turn is sent too, also in a reading of the whole piece. The panel says this during the run.
- If you change the server address, the model or the API key, what still waits in line is not sent.
- If you asked for a paragraph or dismissed a note during a run, the coaching of the whole note is more than one step to undo.
- The requests themselves are the same as in 0.11.0.

Your writing notes and settings load as before, and version 0.11.0 can still open them.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS, and not with a real model.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
