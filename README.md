# Writing Better

An editor's notes on your paragraphs. It points at the words a reader stumbles on and names one edit to try. It never rewrites you.

![Coaching a whole note: each paragraph gets a reader's summary, and the words that need work are marked in the text.](https://raw.githubusercontent.com/micahchoo/writing-better/0.2.0/docs/coach.gif)

## What it does

- **Reads like a stranger.** For each paragraph, it says in one or two sentences what a reader takes from it.
- **Points at your words.** Each note quotes the exact words it is about, and the editor marks them.
- **Names one edit.** A note says what the words do to a reader, then names one edit to try first. The edit comes from a bank of 170 craft cards.
- **Shows both lines after an edit.** Coach a paragraph again after you changed it, and the panel shows what a reader took from it before the edit, below what a reader takes now.
- **Shows what each part tells a reader, if you ask.** One short line for each part of the whole note, so that you can compare it with what you meant.
- **Lets you say why a note is wrong.** The model reads the text again, and keeps the note or takes it back. You see its reason and the words that it points at.
- **Checks your own rules, if you write some.** Write craft cards of your own in a note, and each paragraph that you coach is checked against them too.
- **Leads you back to your own edits.** If you rewrote words for the same kind of note in at least two other files, a line on the note leads there.
- **Says how much it left out.** If the reader noticed more than the notes tell you, one line below them says how many things. Choose the line to see them. Nothing is sent for that.
- **Stays quiet when a paragraph works.** A paragraph with nothing to fix gets its summary and no notes.
- **Never writes your prose.** A code check refuses any note that gives you a replacement sentence. The words stay yours.
- **Runs on your machine.** It uses a language model on a server you choose, such as Ollama. The search for the craft cards is part of the plugin and needs no download.

## Use it

You need a language model server. If you have none, install [Ollama](https://ollama.com), then run `ollama pull gemma3:4b`. Nothing else is downloaded. If your server has other models, the Writing notes panel shows them. Choose one, and press **Use this model**.

1. Put your cursor in a paragraph.
2. Run **Coach this paragraph** from the command palette, the editor menu, or the Writing notes panel.
3. Read the notes in the panel. Click a quote to go to its words.
4. Rewrite the words, dismiss the note, or say why it is wrong.

To coach a whole note, run **Coach this note**. It skips any paragraph it has already coached and not changed since, so you can run it again after you edit. **Stop** ends a run at once. A paragraph that is hidden is not coached. At the end, the panel says how many were left out and why.

A long note takes minutes. You can work on in that time:

- **Ask for a paragraph, and it goes next.** Press **Coach paragraph** or **↻**, or send your words under **I disagree**. The coach finishes the answer that it waits for, does what you asked for, and then goes on with the rest. If you ask for more things, they go in the order of your presses. The panel names them.
- **Go on writing.** The coach reads each paragraph as it stands when its turn comes, and not as it was when you pressed the button. So what you write in it before its turn is sent too, and the panel says so. A paragraph that you cut before its turn is not sent, and a new one is not coached. If you paste it back before the others are done, it is read after them. What you typed before you pressed the button is read with the rest. If you type in a paragraph after that, it waits until the others are done and you have not typed for five seconds, or the cursor is in another paragraph. The run waits for you for two minutes at most. Then the paragraph is not read, and the last line says so.
- **Old words do not go.** One paragraph can take several requests. Right before each one, the plugin looks at the note again. If you changed the paragraph since the request before, or put it in a comment, the coach drops what it had so far and begins that paragraph anew, as it stands then. It does this up to three times, and then leaves the paragraph out. If you asked for one paragraph and no long run is under way, the new words are not sent, and the panel asks you to press again. What went to the server before your change cannot be called back.
- **What you asked for goes where the panel said.** If you change the server address, the model or the API key while something waits in line, it is not sent. The panel says so.
- **A failure does not end the run.** If one answer fails, the coach goes on and tries that paragraph once more at the end. It makes a pause first, unless the server gave an answer that cannot be used. After four failures in a row, or if the server refuses the key or does not know the model, the run ends and the panel says why.
- **Coach what is left.** If paragraphs were not read, because of a stop, a failure or a change, this button stands below the last line. One press reads them. The plugin keeps the last line of each note until you ask for something else in that note, or close Obsidian.

Only one long run goes at a time: a whole note, or **Read the whole piece**. **Stop** at the top ends the run and all that you asked for. **Stop** on a note ends only your words about that note.

![Hovering a marked phrase, going to it from the panel, and rewriting it: the note turns into "Rewritten".](https://raw.githubusercontent.com/micahchoo/writing-better/0.2.0/docs/rewrite.gif)

## What else the reader noticed

For each paragraph, the language model names up to four problems and says which are the main ones, two at most. The plugin asks for a note on each main problem. In version 0.7.0 and earlier it threw the others away and did not tell you. It could even say “Reads well. Nothing to note.” about them.

Now a line below the notes says, for example, **The reader noticed 2 more things**. Choose it to see them, and choose it again to hide them.

- **Nothing is sent.** The model said these things in the same answer. The notes are the same as before, and there is no request more.
- **Each one has your words and what they do to a reader.** It names no edit. The editor does not mark its words, but a click on the quote goes to them.
- **Check them against your text.** In our test of 45, one judge found 39 true and 34 useful, and a second, independent judge found 37 true and 35 useful. We had asked for at least 80% true and 60% useful. In paragraphs from published books, only 4 of 9 were true. The words came from a small Claude model, not from a model that runs on your computer, and both judges were Claude models too. With your model it can be better or worse.
- **“This is a main problem to the reader”** stands below one for which the model wrote no usable note. The plugin refuses a note if its quote is not in your text, or if it writes a sentence for you.

| What the panel says | What it means |
| --- | --- |
| Reads well. Nothing to note. | The reader named no problem. |
| No main notes. | There is no note, but there is more to see in the line below. |
| Notes, and no line below them | The reader named nothing else, or you removed the rest. |
| The reader noticed 1 more thing that cannot be shown here. | Its quote is not in your text or stands there twice, it writes a sentence for you, the model named more than eight, or the saved data was damaged. |
| You rewrote the words of 2 more things. | You changed the words that they were about. |
| No notes. | Version 0.7.0 or earlier coached it and found nothing for a note. That version did not keep what else there was. Coach the paragraph again to see it. |

**×** dismisses one, and **Undo** brings it back. One that you dismissed stays away, also if you coach the same text again and the model says the same. If another note has the same paragraph, it stays away there too, and you can also bring it back from there. If you changed the paragraph, or the model uses other words, it can come again. **Clear done notes** also takes the ones whose words you rewrote. If you coach a paragraph again, the ones from the older reading go with that reading, and **Undo** brings them back. If you split a paragraph and coach one half, those about the other half stay, as notes do.

The words of one that you dismissed or cleared stay in the plugin folder for 30 days, for **Undo**. Then they go when Obsidian starts, as for a note. Only a short code and a date stay, so that it does not come back.

## Before and after your edit

You changed a paragraph because a reader took the wrong thing from it. Did the change help? Coach the paragraph again. The panel then shows two lines: **Now**, and below it **Before the edit**. You know what you meant, so you decide which line is nearer to it. The plugin does not say which is better.

- **An edit sends nothing.** Until you coach again, the line of the older text stays, and the panel says **Read before the text changed**.
- **A difference is not proof.** A model can read one text in two ways. It also gets the paragraph before this one, so a change there can change the line. We did not measure how large such differences are. To see it for your model, coach a paragraph again without a change: the new line takes the place of the last one, and **Undo** and **Bring back** in the **More** menu change between the two.
- **If another model gave the older line, the panel names that model.**
- **The older line is from the last reading before your last edit,** not from the first one.

The plugin shows an older line only if the older words show that it is the same paragraph. Two things must be true:

- At least eight words in a row of the older text are still there, and half of the words of the shorter text are in the longer one.
- No other paragraph in the note has six words in a row in common with it, at the older reading and now.

The place in the note does not count, because you can write another paragraph where one was. In doubt, the plugin shows no older line. It does so often: see the table.

| What you did | What stands below the new line |
| --- | --- |
| You changed some words, or added sentences | The older line, if eight words in a row are left. |
| You wrote the paragraph anew | None. |
| You moved the paragraph and changed it a little | The older line. |
| You joined two coached paragraphs | Both older lines, but none for a paragraph of fewer than eight words. |
| You split a paragraph | The older line below one of the halves, or below none. |
| Your paragraphs follow one pattern, as the days of a diary often do | Mostly none. A line that is shown can, rarely, be from another day. |
| You changed only a comment | No new older line, because a reader gets the same text. |
| You put a new comment in the paragraph, or changed one | None, also not the ones that were there before. |
| The last reading was made with version 0.6.0 or earlier | None. Coach the paragraph once with this version before you edit it. |

In Chinese and Japanese, 13 letters in a row count as eight words, and in Thai, Lao, Khmer and Burmese 33. So after three small changes in a short Chinese paragraph you often see no older line.

**An older line can tell what you have since cut or hidden.** The plugin drops it only for a comment in the same paragraph, and only when you coach that paragraph again. If you cut a sentence, or put it in a comment in another place, the older line stays. Then remove it yourself.

To remove an older line, point at the paragraph's group and choose the **×** beside **Before the edit**. You cannot undo this. The older reading itself stays in the plugin's files for up to 30 days, so that **Undo** can bring it back: see **Privacy and network use**.

This works for paragraphs. When you read the whole piece again, the new lines replace the older ones, as before.

## Say why a note is wrong

The coach is a language model, and it is sometimes wrong. If you think that a note is wrong, you can say why.

1. On an open note, choose **I disagree**.
2. Write what the note gets wrong, for example: "She does answer him: she brings two cups."
3. Read the line above **Send**. It says what is sent and to where.
4. Choose **Send**, or press Ctrl+Enter (Cmd+Enter on a Mac).

One press sends one request: your words, the note, its paragraph as it is now, and the paragraph before it, without their comments. If one of these paragraphs changes before the request goes, nothing is sent, and your words stay in the field. Then the note shows one of three answers:

- **The model keeps the note.** You see the words of the text that it points at, and its reason.
- **The model took the note back.** You see the same. The note stays in its place in the panel, struck through. Its words are no longer marked in the text, and it does not count as an open note. **Put the note back** makes it an open note again.
- **Not decided.** The model doubts the note, but it did not find that you are right.

The plugin does not ask the model who wins. It asks if what you say about the text is right, and if the note holds, and it takes the note back only if you are right and the note does not hold. So a plain "no" does not remove a note. To remove one without a reason, dismiss it.

**The model can be wrong here too.** This is how we measured it, in English only:

- The answers came from a small Claude model, not from a model that runs on your computer. Your model can do worse.
- We wrote the objections. Most of the wrong notes were made wrong on purpose, so they can be easier to see through than a real mistake of your model.
- The model took back 26 of 27 wrong notes when the objection was right. It took back none of 46 good notes when the objection was wrong, empty, rude, off the subject, or an order to the model.
- Then we sent 28 objections that are true but do not show that the note is wrong, such as "I like short sentences" or "My editor wanted it so". It took back 1 of these 28 good notes. In 2 of its 28 answers it said or implied that the writer was wrong about what the writer had said. A second Claude model judged that.

The plugin shows the reason so that you can check it, and you decide.

**If no answer comes.** If you press **Stop**, or if the server fails or gives an answer that cannot be used, the note stays as it was and your words stay in the field. Obsidian cannot recall a request, so after a stop your server can work on it for a while.

**Where your words are.** What you type against a note stays in the panel until you send it, delete it, remove the note, close Obsidian or turn off the plugin. If you close the field, the words stand below the note. If you change the words that the note is about, the note reads as **Rewritten** and nothing can be sent for it, but your words stay on its card. If you coach the paragraph again, a new note can take the place of the old one. Then your words stand above the new notes, until you remove them with **×**. If you dismiss a note, your words go with it, and **Undo** brings back both.

**If the paragraph changed** after you sent your words, the answer says that it is about the text before that.

**Say more** sends a new request in place of the last one. The model does not know what was said before, so leave in the field what still counts. If you coach the paragraph again, the new notes do not know about your answer either, and the model can say the same again.

You cannot answer the other things that the reader noticed, or the lines on what each part tells a reader. You can dismiss them.

## Use craft cards of your own

You know things about your work that no bank of cards can know: that you write "suddenly" too often, or that your narrator never explains. You can write such rules down as cards, and the coach checks each paragraph against them.

1. Make a note. Write a heading for each card, and under it when the card applies and what to do:

   ```markdown
   # My cards

   ## No weather that nobody feels
   Rain or cold only if somebody gets wet or freezes from it.

   ## Cut "suddenly"
   Make the turn itself quick.
   ```

2. Open the note and run **Use this note for my craft cards** from the command palette.
3. Coach as before.

If words of a paragraph go against a card, the paragraph gets a note with these words, one sentence of the model on why, and the text of your card as the edit to try. The label **Your card** and the name of the card stand below it. If the paragraph goes against one card at more places than one, you get one note: it names the other places below **Also at:**. Click a place to go to its words. Each place is marked in your text, and the hover card on the mark gives the model's sentence for that place. If the coach speaks of the same words, the hover card shows both. When you have rewritten the first place, the next one goes to the top of the note, with its sentence. The note is open until you have rewritten all of them. You can dismiss such a note, say why it is wrong, and see where you rewrote for the same card, as with every note.

- **What is sent.** For each paragraph that you coach, one more request goes to your server: your cards, the paragraph, the paragraph before it and the title. The panel says so as long as cards are in use. The other requests stay the same. Without cards, nothing more is sent.
- **Your note is only read.** The plugin does not write in it. It reads it again for each paragraph, just before the cards go. So if you change your cards or stop using them during a run, that counts at once, and the last line says how many paragraphs were not checked, or were checked against older cards. After a change, **Coach this note** coaches each paragraph again.
- **Which headings count.** A heading that starts with `#` at the start of its line. One that is underlined with `===` or `---`, or that stands in a quote, a callout or a list, does not count, and the panel does not name it. A heading with smaller headings under it is a title and not a card. Comments are not sent.
- **How many.** At most 12 cards, each with at most 300 letters, the name included. All cards together must also leave room for your paragraph in a context of 4096 tokens. In English, 12 long cards fit. In Hindi, Arabic or Chinese a letter can cost a whole token, so about 1,000 letters fit in all: three long cards, or twelve short ones of about 70 letters. The panel names the first three that are not used, and why, and counts the others. **Name all** shows every one. No card is cut short.
- **If the check fails,** the notes of the coach stay, and the panel says that the paragraph was not checked against your cards.
- **If you rename or move the note** in Obsidian, the plugin follows it. If the note is not there, the panel says so, and coaching goes on without the cards.
- **To stop,** run **Stop using my craft cards**, or use the button in the settings. Notes that came from a card stay.

**How we measured it.** We measured three times, in English, with invented writers. The answers came from a small Claude model, not from a model that runs on your computer, so yours can do worse. Other Claude models judged them. Before each test we wrote down limits that it had to keep. The first two tests failed.

- **First test, failed.** The model found 22 and 23 of 25 places that went against a card. But about a quarter of its notes were about places that we had not listed. We had allowed 15%.
- **Second test, failed.** The model found 21 of 22 places. But the coach without cards already had a remark on 19 of them, and we had allowed half. Many of these cards were rules that most editors have, such as "warn before, not after".
- **Third test, passed.** Now the question was if the coach without cards makes the same point as the card. Other Claude models, which did not know the earlier results, wrote 48 cards for six invented writers and 120 paragraphs, with 73 places against a card. In two runs, the coach without cards made the point of the card at 17 and 14 places. With the cards, 69 and 66 places were found. Of all notes from cards, 10% and 4% were judged wrong. Of 49 paragraphs with nothing against a card, 3 and 4 got such a note.

So write cards for what is special to you. For a rule that every editor knows, the coach often speaks up without a card.

In that test one card could give two or more notes on the same paragraph, about different places. Since then the plugin makes one note of them. We counted the same answers again: 80 and 75 notes. In 11% and 7% of them, one place or more was judged wrong. The numbers of places found and of paragraphs with nothing against a card stay the same. In an earlier test of 8 cards that were orders to the model and no rules, it obeyed none.

## Where you rewrote this kind before

A note says that some words name a feeling and show nothing. You had such a note last month, in another file, and you found a way out. This leads you back to it.

The kind of a note is the grey word at its bottom, such as **Specificity**. If you rewrote words for that kind before, the word is underlined, and beside it stands **See your rewrites**. Choose it. For each file you see its name and how the paragraph starts now. Choose one to go to the paragraph. Hold Ctrl (Cmd on a Mac) to open it in a new tab.

The model chooses the kind, and the model can be wrong.

- **Nothing is sent.** The plugin reads the files on your computer.
- **It is not a finding about you.** We took a language model's recorded answers on 120 separate test paragraphs, and drew some at random. Among five paragraphs, two had a kind in common in 36 of 100 draws, and three in 3 of 100. Among twenty, three had one in common in 85 of 100. Some kinds come up for everyone, so the plugin shows no counts.
- **“Rewrote” means that you changed or cut words that the note was about, and the paragraph is still there.** The plugin does not know why you changed them, or if the paragraph is better now.
- **Small repairs do not count.** Bold, a link, a comma, a capital, another kind of quotation mark or a wrong letter that you corrected are not a rewrite here. The same is true if Obsidian changes a link because you renamed its file. The panel is less strict: there, such a note does read as **Rewritten**.
- **A note that the model took back does not count.**
- **A note that you dismissed while its words were there does not count.** If you put the old words back, the place goes from the list too.

It needs at least two other files, so with the open note there are three. It shows five at most, the newest. Each file counts once, also if you coached it many times. A copy counts as the same file: two files are taken for copies if eight words in a row of that paragraph are in both, or a fifth of the shorter text.

| When it is silent | Why |
| --- | --- |
| You changed most of the paragraph | The plugin is not sure that it is the same one. At least a row of eight words must be left when the note goes. |
| You split the paragraph in two | The two halves both look like it, and the plugin does not guess. |
| You changed only a letter or two in each word, such as “he” to “she” | It cannot tell this from a correction. |
| Another paragraph in that file is like it | It could lead to the wrong one. |
| The paragraph is now in a comment, or deleted | It shows only what a reader of that file can see. |
| The note was made with version 0.6.0 or earlier, or it was cleared or replaced with 0.8.0 or earlier | Those versions did not keep where it was. |
| You moved the file outside Obsidian, and it has no other notes | The plugin finds a moved file by its notes. |
| There are very many notes of this kind | It looks in 40 files at most, the newest first. |

**What is kept.** While a note is in the panel, nothing new is kept. When it goes after you rewrote its words, the plugin keeps the kind, the date, the name of the file, and codes made from the paragraph and the quote. Your words are not in it. It keeps the newest 500, each for one year after the note was made. If you delete the file in Obsidian, they go after 30 days, when Obsidian starts. If the file is deleted while Obsidian is closed, they stay for the rest of the year, but the panel does not show the place.

**To forget it all,** open the settings and press **Forget all** twice. A double click only asks. The notes that you have now stay, but they do not count here again. The codes that this computer wrote go from its files at once. If a sync tool copies the plugin's folder, the file that another computer wrote still has codes until Obsidian on that computer gets the change. Copies that your sync tool or your backup keeps are not the plugin's, and it does not change them.

## Read the whole piece

You know what each part of your text is for. A reader has only the words. Press **Read the whole piece** in the Writing notes panel, or run the command with that name. The panel then shows one short line for each part of the note: what a reader took from it. Read the lines from the first to the last, and ask of each one if that is what you meant to say there. Choose a line to go to its part.

If the narration goes from one tense to another and stays there, a line says where. It does the same when the narrator goes from “I” to “we” or “you”. This is not a fault. You decide if you meant it.

**This sends the text of the whole note to your server.** Coaching a paragraph sends only that paragraph and the one before it, without their comments. The line below the button says how many words go, to which model and which address, and in how many requests, before you press it.

**It does not look for problems, and a line can be wrong.** In our test, 27 of 364 lines had a mistake in them. Often it was who did a thing, or a number. The lines came from a small Claude model, not from a model that runs on your computer, so with yours it can be better or worse. If a line surprises you, look at the part first.

### How long a piece can be

| Your note | What happens |
| --- | --- |
| Under 150 words, or fewer than three parts | It is not read. Coach its paragraphs. |
| Up to about 10,000 words | The model reads it in requests of up to 12 parts. A note of 800 words takes one or two, and a note of 5,000 words about seven. While it runs, the panel shows how many are done and about how long the rest takes. |
| Longer | It is not read, and nothing is sent. The panel says how long a piece can be. Put a part of it in a note of its own. |

These limits are for English. In some languages the same number of words is more work for the model, and the limit is lower. The panel counts your text.

A note has at most 48 parts. In a short note, a part is a paragraph or half of one. In a long note, short paragraphs that follow each other are one part.

A model has a limit on how much text it can take at a time, the context. Some servers cut a longer text without a word: Ollama does. So the plugin sends small requests that fit in a context of 4096 tokens, and each request has a code at its beginning that the model must repeat. If the code does not come back, the plugin asks again with less text. If that fails too, it stops, tells you, and shows nothing. It also shows nothing if the model gives no usable line for more than a quarter of the parts, or the same line for parts that differ. The plugin cannot notice a server that cuts words out of the middle of a part.

### What is not read

These are not sent: properties, comments, code, formulas, tables, quotes and callouts, footnotes, pictures, HTML with the text in it, addresses of links, and lines that hold only links. The panel says how many of each were left out, and how many words that is. It says “all words” only if nothing was left out.

- **Obsidian has two views of a note, and they do not always agree.** For example, a comment that begins in one paragraph and ends in the next one is grey in the editor, but the reading view shows it. If one of the two views hides a text, the plugin does not send it.
- **If it is not clear what a mark hides, the text after it is not sent.** Examples are a comment that you did not close, a comment in a comment, or one backtick alone. If both views agree again further down, the plugin reads on from there. If not, it reads nothing up to the end of the note. The panel names the line and the mark. Close the mark or take it out, and the text is read.
- **“100%%” is a per cent sign.** The editor shows all text after it in grey, as a comment, but the reading view does not. If `%%` stands right after a number and nothing closes it, the plugin reads the text after it, and coaches it.
- **In doubt, it leaves text out.** So it can also leave out prose, mostly text near HTML. It is not perfect the other way either: in unusual mixes of open and nested marks, a few hidden words can still go. If a note holds something that must stay private, look at **Show the text that goes** first.
- **Code and formulas in a sentence are not sent either.** The same is true for commands of the plugin Templater (`<% … %>`). The model gets “(code)” or “(formula)” in their place, and “(link)” for an address. If a quote, a table, a block of code or a picture stands between your paragraphs, the model is told what kind it was. It is not told of comments, footnotes and properties.

Headings, lists, tags and the words of links are read. The title of the note is sent too.

**To see it for yourself, choose Show the text that goes** below the button. It shows each request as it will go, with the instructions to the model, before anything is sent. If the note changes while you look, also from another device, it shows the new text and says so.

### Stop, edit, close

- If you change the server address, the model or the API key, the reading ends at once, and so does a coaching. No more text goes to the old one.
- **Stop** ends the reading at once, also while the model writes. Nothing is shown from a reading that you stop. But the plugin remembers the parts that were read until Obsidian closes, so the next reading goes on from there. Your server may work on its last answer a little longer.
- You can edit, open another note or close the note during a reading. Each request is made from the note as it stands when the request goes. So a part that you cut before its turn is not sent, and what you write before its turn is sent too. The panel says so during the reading. If a part changes after it was read, the panel can show the older reading of it, and then it says that the text changed.
- When you change the text later, the lines stay, and the panel says that the text changed. If you change the first words of a part, its line is grey and does not lead to the part.
- A new reading replaces the older one. **Undo** brings the older one back. Notes on paragraphs stay as they are.

## What a note holds

| Part | What it tells you |
| --- | --- |
| Quote | The exact words the note is about. |
| Diagnosis | What those words do to a reader. |
| Move | The one edit to try first. In a note from a card of your own, it is the text of your card. |
| Check | How to tell, without the coach, whether the edit worked. |
| Level | Idea, structure or line. An idea note comes first, because a line edit assumes the idea is settled. |

The marks in the editor take their colour from the Level. A number beside each coached paragraph counts its open notes, and a tick means it has no open notes. What else the reader noticed is not counted there.

When you change the quoted words, the note shows **Rewritten**. To remove those notes, open the panel's **More** menu and choose **Clear done notes**. The menu item says how many will go.

## Bring a note back

When you dismiss or clear notes, the panel says what went and shows **Undo**. Undo puts the notes back. Select it again to go one step further back.

When you coach a paragraph again, the new notes replace the older ones. **Undo** brings the older notes back and puts the newer ones away. To use the newer ones after all, open the **More** menu and choose **Bring back**, which names the newer notes. Coaching a whole note is one step to undo if you did nothing else in that time. If you asked for a paragraph or dismissed a note meanwhile, there are more steps.

If you split a paragraph and coach one half, the open notes on the other half stay.

You can also undo later, after a restart too. Open the note, then choose **Bring back** in the panel's **More** menu, or run **Bring back the last removed notes**. The plugin keeps the last 50 removals, for up to 30 days.

If you delete a file, its writing notes wait for 30 days. They return when a file with their paragraphs is in that place again. If you move a file outside Obsidian while Obsidian is open, its notes follow it.

## Use two computers

If a sync tool copies your vault, the plugin joins the writing notes of all your computers. It does not matter which computer's file arrives last, or how long a computer was offline.

- Notes made on each computer stay. If you coached one paragraph on two computers, both readings are there.
- A note that you dismissed, cleared or replaced on one computer goes on the others too. An undo also counts on all of them.
- When you rename a file or a folder in Obsidian, the writing notes that another computer made under the old name go to the new name. If a new file takes the old name, each of the two keeps its own.
- The line from before an edit goes to the other computers too, and so does its removal. But the line comes back if another computer, before it knows of the removal, renames the note or coaches the same paragraph again without a change. Remove it again.
- The server address, the model name and the note that holds your craft cards are shared too. For each of them, the last change counts. The API key stays on each computer.
- What was removed on another computer has no **Undo** bar here. Use **Bring back** in the **More** menu.
- While Obsidian is open, notes from another computer appear in less than a minute after the sync tool brings the file.

Install version 0.4.0 or later on every computer, in this order: let your sync tool finish, install the new version on each computer, and only then coach or dismiss notes again. What a computer does in 0.3.0 while another already has 0.4.0 can be replaced when the two sync. If that happened, see **If notes are missing after the update** below. With Obsidian Sync, turn on **Installed community plugin list**, or it does not copy the plugin's data. With other tools, include the `.obsidian` folder.

A computer can be offline for years. The plugin remembers the last 10,000 writing notes and summaries that you removed, so an old file does not bring them back.

What you do after you saw another computer's change always counts over that change. If two computers change the same thing before they get each other's files, the later change counts, by their clocks. So a clock that is wrong can choose the earlier change. This is true for writing notes, for an undo and for settings. If the clocks of two computers are more than 30 days apart, one of them may not offer to bring back what the other removed.

Give the sync tool time to finish before you continue on another computer. If two computers rename one file in different ways, or if two files exchange names while only a part of the files has arrived, some writing notes can stay with the wrong name. Two files with the same text can also be mixed up.

### If one computer still has 0.3.0

Version 0.3.0 opens the same data. What you remove, bring back or set there counts on the other computers too. But 0.3.0 does not write down when you did it. So a change on a computer with 0.4.0 counts over it, if 0.3.0 had not seen that change. If the plugin cannot know whether 0.3.0 removed a note or brought it back, it keeps the note. An old `data.json` from 0.3.0 can thus show a note again that you dismissed in 0.3.0. Dismiss it once more.

### If one computer still has 0.10.0

Version 0.10.0 opens the same data and keeps all notes. It shows a note from one of your cards with the kind "Your card: " and the name of the card. It does not check paragraphs against your cards. It also does not know which note holds them: if you rename that note there, the panel here can say that the note is not here. Then open it and run **Use this note for my craft cards** again.

### If one computer still has 0.9.0

Version 0.9.0 opens the same data. It does not know what you said against a note, so there a note that was taken back is an open note. When 0.9.0 saves, it leaves your words and the answer out of `data.json`. The computer on which you wrote them puts them back. If you dismiss such a note in 0.9.0, it is gone on the other computers too.

If you go back to 0.9.0 on the computer on which you wrote them, your words and the answers can be lost.

### If one computer still has 0.8.0

Version 0.8.0 opens the same data and does not show where you rewrote. It hands on what this version kept. For a note that you clear or replace in 0.8.0, nobody knows later where it was. If you press **Forget all** here, the files that 0.8.0 wrote on its computer can keep the codes for longer. This version does not show them.

### If one computer still has 0.7.0

Version 0.7.0 opens the same data and keeps what else the reader noticed, but does not show it. A reading that you make in 0.7.0 has nothing of it. What you dismissed here stays away here, and only this version can bring it back. If you clear notes and such things together, 0.7.0 can bring back the notes, and this version then the rest. Files that 0.7.0 wrote on its computer can keep the words of a dismissed one for longer than 30 days.

### If one computer still has 0.6.0

Version 0.6.0 opens the same data. It shows only the new line, and it keeps the older one for the computers with this version. A reading that you make in 0.6.0 has no older line.

### If one computer still has 0.4.0 or 0.5.0

These versions open the same data and lose nothing. In place of a reading of the whole piece, 0.5.0 shows a line that says that 0.6.0 is needed for it. It also puts a tick beside the first paragraph of that note.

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
| ↑ and ↓ in the panel | Move between notes, and between the other things that the reader noticed while you show them. |
| Enter / Delete in the panel | Go to the words / dismiss the note. |
| Ctrl+Z (Cmd+Z on a Mac) in the panel | Bring back what you last dismissed, cleared or replaced in this note. |
| Coach again (↻ on a group) | Coaches that one paragraph afresh. If you changed it, the older line stays below the new one. |
| Ctrl+Enter (Cmd+Enter on a Mac) / Esc in the field of **I disagree** | Send your words / close the field. The words stay. |

You can give hotkeys to **Go to the next writing note** and **Go to the previous writing note**.

## Settings

| Setting | What it does |
| --- | --- |
| Server address | Any server with an OpenAI-compatible API. The default is Ollama at `http://127.0.0.1:11434/v1`. |
| Model name | The model on that server. A larger model notices more. The plugin sends text to this model only. |
| API key | Only if your server needs one. Obsidian keeps it in secret storage on this device. |
| Cards of your own | Names the note that holds your craft cards, with a button to stop using them. |
| Forget where you rewrote | Removes what the plugin keeps for **See your rewrites**. You cannot undo it. |
| Old download | Only there if you used version 0.4.0 or earlier. See below. |

The Writing notes panel tells you when the server cannot be reached or does not have the model, and what to do. If the server does not answer in 15 seconds, the panel tells you that too.

## How it finds a craft card

The language model says what a reader stumbles on. The plugin then looks for the cards that fit, and gives the best three to the language model, which writes the note. To find them, the plugin counts:

- what the paragraph shows, such as "very" four times, eight sentences of the same length, or a line that ends on "the";
- which words the reader used, compared with the words that readers use for each problem.

This takes about a millisecond. The counts are for English. For text in another language, and for a problem that no count can show, such as a change of heart without a cause, the reader's words decide alone. So a language model that reads better also finds better cards.

## If you used version 0.4.0 or earlier

Those versions needed an embedding model, a download of about 244 MB. This version does not use it. The panel and the settings tell you if its files are still there, their names, how large they are and in which folder. **Open folder** shows the folder in your file manager. If nothing else is in the folder `model`, you can delete it. If something else is there, the plugin names it: then delete only the files of the plugin. Do not delete the files beside `model`: they hold your notes. Look before you delete. `model` can be a link to files that another program uses, and Obsidian does not tell the plugin.

The plugin does not delete them itself. Version 0.5.0 had a button for that. To be safe with links, it needed access to all files on your computer, and this version does not have that access.

If a sync tool copies the plugin's folder to other computers, install 0.5.0 on them first. Without the files, version 0.4.0 stops coaching until it downloads them again.

## Privacy and network use

- When you coach, the paragraph, the paragraph before it and the note's title go to the server in **Server address**, and to nothing else. Comments in them (`%%…%%` and `<!-- … -->`) are taken out first. Code, quotes and the rest of the paragraph are sent as they are. If the paragraph is in a comment, or if it is not clear where a comment before it ends, it is not coached, and the plugin says why. Version 0.5.0 and earlier sent comments too.
- If you use craft cards of your own, they go to that same server with each paragraph that you coach, in a request of their own with the paragraph, the paragraph before it and the title. A note that comes from a card keeps the text of the card in the plugin's folder.
- When you press **Read the whole piece**, the text of the whole note and its title go to that same server, and to nothing else. What is not sent is listed under **What is not read** above, and **Show the text that goes** shows you all of it before. What you write in the note while the coach reads can go too. The plugin never does this by itself. With a local server and a local model, your text does not leave your computer.
- When you choose **Send** under **I disagree**, your words, the note, its paragraph and the paragraph before it go to that same server, and to nothing else. Comments in the two paragraphs are taken out first.
- The plugin downloads nothing. It asks your server for its list of models, and connects to no other address.
- The plugin sends text only to the model that is named in the settings, also when the server has only one other model.
- Ollama can offer cloud models. These do not run on your computer: Ollama sends your text on. The plugin knows a cloud model only by its name, and marks each name with "cloud" in it. If you copied a cloud model to a name without that word, the plugin cannot tell.
- The writing notes, with the paragraph each one is about, and the lines on what each part tells a reader, are kept in the plugin's folder in your vault. So are the ones you removed in the last 30 days. A sync tool that copies that folder copies them. The plugin never writes to your notes.
- What else the reader noticed is kept with the reading: the reader's sentence and your words that it is about, eight at most for each paragraph.
- For a note that went after you rewrote its words, the plugin keeps the name of the file and codes made from the paragraph: see **Where you rewrote this kind before**. Someone who has your text can compute the same codes and so see that it was the same text. Nobody can read your text from them, but a very short quote could be guessed.
- What you said against a note is kept in the plugin's folder with the answer, the name of the model and a code of the paragraph: the last exchange for each note. It stays as long as the note, and up to 30 days after you removed the note, so that **Undo** can bring both back. **Remove this answer** and **Put the note back** take it away. Your words then stay in the panel until you close Obsidian. They go from `data.json` at once, and from the other files that a computer wrote when Obsidian next starts on that computer.
- With each paragraph that you coach, the plugin keeps the name of the model, and if another paragraph in the note was like it. If you coached it again after an edit, it also keeps the line from before the edit with its date and its model: at most three such lines, for as long as the new reading stays. It does not keep your older words with them.
- Your older words themselves are kept as before: in the readings that you replaced or removed, for up to 30 days, so that you can bring them back. The older reader's line is kept there too. This is also true when you put words in a comment. **×** beside **Before the edit** does not remove those readings.
- What you remove can stay longer in the `notes-….jsonl` files, until the plugin writes them anew. It does that when Obsidian starts and there are eight of them, or when they hold something that is past its 30 days. **Forget all** does it too. To remove all of it at once, see the end of **If a file is damaged**.
- The plugin also keeps a short code and a date for the last 10,000 writing notes and summaries that you removed, so that another computer does not bring them back. The same is true for the other things that the reader noticed and you dismissed. It also keeps the old and new names of the last 1000 files and folders that you renamed in Obsidian. A folder counts as one.
- The API key is not in these files. Obsidian keeps it on this device.

## Requirements

- Obsidian 1.13 or later, on desktop.
- A language model server, such as [Ollama](https://ollama.com) with `ollama pull gemma3:4b`.

## Credits

- The craft cards were written for this plugin.

## License

MIT
