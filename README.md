# Writing Better

An editor's notes on your paragraphs. It points at the words a reader stumbles on and names one edit to try. It never rewrites you.

![Coaching a whole note: each paragraph gets a reader's summary, and the words that need work are marked in the text.](https://raw.githubusercontent.com/micahchoo/writing-better/0.2.0/docs/coach.gif)

## What it does

- **Reads like a stranger.** For each paragraph, it says in one or two sentences what a reader takes from it.
- **Points at your words.** Each note quotes the exact words it is about, and the editor marks them.
- **Names one edit.** A note says what the words do to a reader, then names one edit to try first. The edit comes from a bank of 170 craft cards.
- **Stays quiet when a paragraph works.** A paragraph with nothing to fix gets its summary and no notes.
- **Never writes your prose.** A code check refuses any note that gives you a replacement sentence. The words stay yours.
- **Runs on your machine.** It uses a language model on a server you choose, such as Ollama. The card search runs inside Obsidian.

## Use it

1. Put your cursor in a paragraph.
2. Run **Coach this paragraph** from the command palette, the editor menu, or the Writing notes panel.
3. Read the notes in the panel. Click a quote to go to its words.
4. Rewrite the words, or dismiss the note.

To coach a whole note, run **Coach this note**. It skips any paragraph it has already coached and not changed since, so you can run it again after you edit. **Stop** ends a run after the step in progress.

![Hovering a marked phrase, going to it from the panel, and rewriting it: the note turns into "Rewritten".](https://raw.githubusercontent.com/micahchoo/writing-better/0.2.0/docs/rewrite.gif)

## What a note holds

| Part | What it tells you |
| --- | --- |
| Quote | The exact words the note is about. |
| Diagnosis | What those words do to a reader. |
| Move | The one edit to try first. |
| Check | How to tell, without the coach, whether the edit worked. |
| Level | Idea, structure or line. An idea note comes first, because a line edit assumes the idea is settled. |

The marks in the editor take their colour from the Level. A number beside each coached paragraph counts its open notes, and a tick means it has no open notes.

When you change the quoted words, the note shows **Rewritten**. To remove those notes, open the panel's **More** menu and choose **Clear done notes**. The menu item says how many will go.

## Bring a note back

When you dismiss or clear notes, the panel says what went and shows **Undo**. Undo puts the notes back. Select it again to go one step further back.

When you coach a paragraph again, the new notes replace the older ones. **Undo** brings the older notes back and puts the newer ones away. To use the newer ones after all, open the **More** menu and choose **Bring back**, which names the newer notes. Coaching a whole note is one step to undo.

If you split a paragraph and coach one half, the open notes on the other half stay.

You can also undo later, after a restart too. Open the note, then choose **Bring back** in the panel's **More** menu, or run **Bring back the last removed notes**. The plugin keeps the last 50 removals, for up to 30 days.

If you delete a file, its writing notes wait for 30 days. They return when a file with their paragraphs is in that place again. If you move a file outside Obsidian while Obsidian is open, its notes follow it.

## In the editor and the panel

| Action | Result |
| --- | --- |
| Hover a mark | Shows the diagnosis and the move. |
| Click a mark | Selects its note in the panel. |
| Click a quote in the panel | Selects the words in the editor. |
| ↑ and ↓ in the panel | Move between notes. |
| Enter / Delete in the panel | Go to the words / dismiss the note. |
| Ctrl+Z (Cmd+Z on a Mac) in the panel | Bring back what you last dismissed, cleared or replaced in this note. |
| Coach again (↻ on a group) | Coaches that one paragraph afresh. |

You can give hotkeys to **Go to the next writing note** and **Go to the previous writing note**.

## Settings

| Setting | What it does |
| --- | --- |
| Server address | Any server with an OpenAI-compatible API. The default is Ollama at `http://127.0.0.1:11434/v1`. |
| Model name | The model on that server. A larger model notices more. |
| API key | Only if your server needs one. Obsidian keeps it in secret storage on this device. |
| Embedding model | A one-time download, about 244 MB. It finds the cards that fit a note. |

The Writing notes panel tells you when the server cannot be reached or the embedding model is missing, and what to do about each.

## Privacy and network use

- The paragraph you coach, the paragraph before it and the note's title go to the server in **Server address**, and to nothing else. With a local server, they do not leave your machine.
- The embedding model downloads once, on request, from Hugging Face (EmbeddingGemma) and jsDelivr (the ONNX runtime). Each file is checked against a SHA-256 hash. No writing is sent.
- The notes are kept in the plugin's data, keyed by file path. So are the notes you removed in the last 30 days, with the paragraph each one is about. The plugin never writes to your notes.

## Requirements

- Obsidian 1.13 or later, on desktop.
- A language model server, such as [Ollama](https://ollama.com) with `ollama pull gemma3:4b`.

## Credits

- Card search: [EmbeddingGemma](https://huggingface.co/google/embeddinggemma-300m), under the Gemma terms of use, run by [Transformers.js](https://github.com/huggingface/transformers.js).
- The craft cards were written for this plugin.

## License

MIT
