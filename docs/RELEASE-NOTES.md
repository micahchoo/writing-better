Coach without the 244 MB download. All you need is a language model server.

- **Coaching starts without a download.** Before, it did not start until you had downloaded an embedding model of 244 MB, which found the craft cards. Now the plugin finds them by itself, by counting what the paragraph shows and comparing the words of the reader.
- **On our test, more of the cards fit.** We used invented paragraphs, each written to need a known card. The first test had 44 paragraphs that the new search had never seen. A right card was among the three offered for 34 of them; with the download, for 19. We also have 170 paragraphs that we used to set the new search up: there it is 91 against 54.
- **It works without the internet**, if your server is on your computer. Version 0.4.0 also fetched a small program file from jsDelivr when it first coached after a start, and stopped if it could not get it. This version connects only to your server.
- **Your text goes only to the model in your settings.** If the server does not have that model, the panel shows the models it has. Choose one, and the coaching that you asked for goes on. Before, the panel told you to download another model. And if the server had only one model, 0.4.0 used it without a question. So with llama.cpp you now press **Use this model** once, and again when you load another model.
- **A server that does not answer no longer blocks coaching.** Stop works at once. If you correct the address, coaching goes on there. After 15 seconds the panel says what to do. Version 0.4.0 waited for more than two minutes, and Stop did nothing.
- **The plugin is smaller:** 0.35 MB, and it was 2.05 MB. Finding cards takes about a millisecond. Before, the first coaching after a start waited about three seconds for the embedding model.

**If you have the download,** the plugin does not use it any more. The Writing notes panel tells you how large it is, with **Delete files** and **Keep files**. Nothing is deleted until you choose. Files behind a link stay where they are. If other computers share this vault, install 0.5.0 there first: version 0.4.0 stops coaching without these files.

The plugin can recognize a cloud model only by the word “cloud” in its name. It marks such a name in the list. If you copied a cloud model to another name, there is no mark.

Where the new way is worse:

- It counts in English only. In another language it goes by the words of the language model alone. On 12 paragraphs in French, both ways found a right card for 9. With a small language model, expect worse cards than before: on 61 English paragraphs read by a small model, 8 without the counts, and 25 with the download.
- Some problems cannot be counted, such as a character who acts against their nature. For these it depends on what the language model says. Of the 214 paragraphs above, 20 got a right card only with the download.
- On 12 paragraphs from old books, which were not made to need a card, a judge that did not know which was which found the two ways about equal: the new one better 4 times, the old one 3 times, no difference 5 times.

Your writing notes and settings load as before, and 0.4.0 can still open them.

Tested in Obsidian 1.16 on Linux with a stand-in for the language model server. We measured which cards are found, not the notes that a real model writes from them. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama.
