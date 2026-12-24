Write craft cards of your own, and each paragraph that you coach is checked against them too.

- **Your rules, in a note of yours.** Write a heading for each card, and under it when it applies and what to do. Then run **Use this note for my craft cards**. The plugin only reads that note.
- **A note in your own words.** If words of a paragraph go against a card, you see these words, one sentence on why, and the text of your card as the edit to try. The label **Your card** stands below it.
- **One card, one note for a paragraph.** If a paragraph goes against a card at more places than one, the note names the others below **Also at:**. Each place is marked in your text. The note is open until you have rewritten all of them.
- **You see what goes.** As long as cards are in use, the panel says that each paragraph is checked against them in one more request, and to which server and model. The other requests stay as they were. If you use no cards, nothing changes.
- **Nothing is left out in silence.** At most 12 cards are used, each with at most 300 letters. In scripts such as Hindi, Arabic or Chinese, where a letter can cost a whole token, about 1,000 letters fit in all. The panel names the cards that are not used, and why. If there are more than three, press **Name all** to see the others. If the check of a paragraph fails, the other notes stay and the panel says so.
- **You can stop at any time.** Your cards are read again for each paragraph. If you stop using them or change them during a run, that counts from the next paragraph, and the last line says so. After a change, **Coach this note** coaches each paragraph again.
- **One notice at a time.** If the plugin says the same sentence again, the older notice goes.
- **The button Coach paragraph** keeps its words inside in a very narrow panel.

What to know:

- **How we measured it.** Three times, with a small Claude model and not with a model that runs on your computer, so yours can do worse. The first two tests failed the limits that we had written down before. In the first, about a quarter of the notes were about places that we had not listed. In the second, the coach without cards already had a remark on 19 of 22 places, often because the card was a rule that every editor knows. The third test passed. For it, other Claude models wrote 48 cards and 120 paragraphs. The coach without cards made the point of the card at 17 and 14 of 73 places, and with cards 69 and 66 were found. 10% and 4% of these notes were judged wrong. Then one card could still give more than one note on a paragraph. With one note for each card, 11% and 7% have a place that was judged wrong.
- Write cards for what is special to you. The coach knows the common rules.
- The check makes each coached paragraph take longer, by one request.
- Your cards are kept in your note. A note that comes from a card keeps the text of that card in the plugin's folder.

Your writing notes and settings load as before. Version 0.10.0 can still open them and loses no note. It shows a note from a card with the kind “Your card: ” and its name. It shows and marks only the first place of such a note, and counts the note as done when that place is rewritten. It does not check your cards, and it does not follow the note that holds them if you rename it there.

Tested in Obsidian 1.16 on Linux, with a stand-in for the language model. Not tested on Windows and macOS.

Needs Obsidian 1.13 on desktop and a language model server with an OpenAI-compatible API, such as Ollama, with a context of 4096 tokens or more.
