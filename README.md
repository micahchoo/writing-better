# Writing Better

An editor's notes on your paragraphs. It points at the words a reader stumbles on and names one edit to try. It never rewrites you.

![Coaching a whole note: each paragraph gets a reader's summary, and the words that need work are marked in the text.](https://raw.githubusercontent.com/micahchoo/writing-better/0.2.0/docs/coach.gif)

## What it does

- **Reads like a stranger.** For each paragraph, it says in one or two sentences what a reader takes from it.
- **Points at your words.** Each note quotes the exact words it is about, and the editor marks them.
- **Names one edit.** A note says what the words do to a reader, then names one edit to try first. The edit comes from a bank of 170 craft cards.
- **Stays quiet when a paragraph works.** A paragraph with nothing to fix gets its summary and no notes.
- **Never writes your prose.** A code check refuses any note that gives you a replacement sentence. The words stay yours.
- **Runs on your machine.** It uses a language model on a server you choose, such as Ollama. The search for the craft cards is part of the plugin and needs no download.

## Use it

You need a language model server. If you have none, install [Ollama](https://ollama.com), then run `ollama pull gemma3:4b`. Nothing else is downloaded. If your server has other models, the Writing notes panel shows them. Choose one, and press **Use this model**.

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

## Use two computers

If a sync tool copies your vault, the plugin joins the writing notes of all your computers. It does not matter which computer's file arrives last, or how long a computer was offline.

- Notes made on each computer stay. If you coached one paragraph on two computers, both readings are there.
- A note that you dismissed, cleared or replaced on one computer goes on the others too. An undo also counts on all of them.
- When you rename a file or a folder in Obsidian, the writing notes that another computer made under the old name go to the new name. If a new file takes the old name, each of the two keeps its own.
- The server address and the model name are shared too. For each of them, the last change counts. The API key stays on each computer.
- What was removed on another computer has no **Undo** bar here. Use **Bring back** in the **More** menu.
- While Obsidian is open, notes from another computer appear in less than a minute after the sync tool brings the file.

Install version 0.4.0 or later on every computer, in this order: let your sync tool finish, install the new version on each computer, and only then coach or dismiss notes again. What a computer does in 0.3.0 while another already has 0.4.0 can be replaced when the two sync. If that happened, see **If notes are missing after the update** below. With Obsidian Sync, turn on **Installed community plugin list**, or it does not copy the plugin's data. With other tools, include the `.obsidian` folder.

A computer can be offline for years. The plugin remembers the last 10,000 writing notes and summaries that you removed, so an old file does not bring them back.

What you do after you saw another computer's change always counts over that change. If two computers change the same thing before they get each other's files, the later change counts, by their clocks. So a clock that is wrong can choose the earlier change. This is true for writing notes, for an undo and for settings. If the clocks of two computers are more than 30 days apart, one of them may not offer to bring back what the other removed.

Give the sync tool time to finish before you continue on another computer. If two computers rename one file in different ways, or if two files exchange names while only a part of the files has arrived, some writing notes can stay with the wrong name. Two files with the same text can also be mixed up.

### If one computer still has 0.3.0

Version 0.3.0 opens the same data. What you remove, bring back or set there counts on the other computers too. But 0.3.0 does not write down when you did it. So a change on a computer with 0.4.0 counts over it, if 0.3.0 had not seen that change. If the plugin cannot know whether 0.3.0 removed a note or brought it back, it keeps the note. An old `data.json` from 0.3.0 can thus show a note again that you dismissed in 0.3.0. Dismiss it once more.

### If notes are missing after the update

Look in `.obsidian/plugins/writing-better/` on each computer for a file named `data.sync-conflict-….json`. Syncthing makes it when two computers saved at the same time, and it can hold the only copy of what was done in 0.3.0. Copy it, name the copy `data.json`, and put it in place of the `data.json` there. Its notes are added to the ones you have. Other sync tools have other names for such a file.

## If a file is damaged

A crash, a full disk or a conflict in git can damage a file. The plugin then keeps the damaged file, tells you its name, and continues with what its other files hold. To add notes from a backup, copy the backup's `data.json` into `.obsidian/plugins/writing-better/`. Its notes are added to the ones you have.

| File in `.obsidian/plugins/writing-better/` | What it is |
| --- | --- |
| `data.json` | The settings and all writing notes. |
| `notes-….jsonl` | What one computer knows. Each computer usually has up to eight of these files. After a crash, a computer can start a new set, and the old files stay. |
| `data.damaged-….json` | A file that could not be read. The plugin does not use it. Delete it when you do not need it. |

Syncthing can also leave a `data.sync-conflict-….json` here. If it was made after every computer had 0.4.0 or later, you can delete it: the same notes are in the `notes-….jsonl` files. If it is older, first make sure that no notes are missing, because it can hold the only copy.

To start again with no notes, turn the plugin off, then delete `data.json` and the `notes-….jsonl` files on every computer.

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
| Model name | The model on that server. A larger model notices more. The plugin sends text to this model only. |
| API key | Only if your server needs one. Obsidian keeps it in secret storage on this device. |
| Old download | Only there if you used version 0.4.0 or earlier. See below. |

The Writing notes panel tells you when the server cannot be reached or does not have the model, and what to do. If the server does not answer in 15 seconds, the panel tells you that too.

## How it finds a craft card

The language model says what a reader stumbles on. The plugin then looks for the cards that fit, and gives the best three to the language model, which writes the note. To find them, the plugin counts:

- what the paragraph shows, such as "very" four times, eight sentences of the same length, or a line that ends on "the";
- which words the reader used, compared with the words that readers use for each problem.

This takes about a millisecond. The counts are for English. For text in another language, and for a problem that no count can show, such as a change of heart without a cause, the reader's words decide alone. So a language model that reads better also finds better cards.

## If you used version 0.4.0 or earlier

Those versions needed an embedding model, a download of about 244 MB. This version does not use it. The panel tells you if its files are still there and how large they are. Choose **Delete files** to get the space back, or **Keep files**. If you keep them, you can delete them later in the settings. The plugin deletes only the files that it downloaded, and only when you ask. If the folder or a file is a link, what it leads to stays, and the plugin tells you.

If a sync tool copies the plugin's folder to other computers, install 0.5.0 on them first. Without the files, version 0.4.0 stops coaching until it downloads them again.

## Privacy and network use

- The paragraph you coach, the paragraph before it and the note's title go to the server in **Server address**, and to nothing else. With a local server and a local model, they do not leave your computer.
- The plugin downloads nothing. It asks your server for its list of models, and connects to no other address.
- The plugin sends text only to the model that is named in the settings, also when the server has only one other model.
- Ollama can offer cloud models. These do not run on your computer: Ollama sends your text on. The plugin knows a cloud model only by its name, and marks each name with "cloud" in it. If you copied a cloud model to a name without that word, the plugin cannot tell.
- The writing notes, with the paragraph each one is about, are kept in the plugin's folder in your vault. So are the ones you removed in the last 30 days. A sync tool that copies that folder copies them. The plugin never writes to your notes.
- The plugin also keeps a short code and a date for the last 10,000 writing notes and summaries that you removed, so that another computer does not bring them back. It also keeps the old and new names of the last 1000 files and folders that you renamed in Obsidian. A folder counts as one.
- The API key is not in these files. Obsidian keeps it on this device.

## Requirements

- Obsidian 1.13 or later, on desktop.
- A language model server, such as [Ollama](https://ollama.com) with `ollama pull gemma3:4b`.

## Credits

- The craft cards were written for this plugin.

## License

MIT
