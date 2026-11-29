# Aranya: the script

Every word the game puts on screen as story, in the order a playthrough meets it. `test/story.test.ts` plays both heroes from the title to the end card and writes this file from what was said, so it cannot fall behind the stages. To rewrite it after changing a line, run `npx vitest run test/story.test.ts -u`.

## How to read it

- Each stage has one table per section. A stage that reads the same on both paths is printed once.
- The first column says where the words stand against the game as it was before the scenes were lengthened.
  - `existing`: this path already had them. They are kept in `test/fixtures/script-baseline.json`, and the test fails if one of them changes, goes missing or moves out of order.
  - `new`: added when the scenes were lengthened.
  - `new here`: the other path already had these words, and this path now has them too. Laxman's path gains the morning of the deer this way.
- "Ram (calm)" is a line in the dialogue box with that portrait. The player advances it with Space or a click.
- "over the play" is a line shown above a figure while the player keeps control. It stays up for at least one second plus a quarter second a word.
- "Caption" is a line under a film. "Card" is the end card. "Menu" is a menu's title or one of its choices.
- "Task" is what the player is asked to do at that point. Tutorial key prompts are left out.

## Where the new words come from

The new lines follow Valmiki's Aranya Kanda. The numbers are sarga and verse as the verse-by-verse text at ramayana-dfo.pages.dev gives them, read on 27 November 2026. Other editions number some verses a few apart. Each sarga was read through a fetched summary of its page, so check a verse before quoting its number elsewhere.

| Where in the game | What the new words say | Valmiki |
| --- | --- | --- |
| Panchavati, the morning | Ram praises the hut Laxman built, and says their father lives on in him | Aranya 15.27-29 |
| | Laxman asks only to be told what to do | 15.7 |
| | Sita goes to gather flowers, and sees the deer | 42.30-31 |
| | Silver on its flanks, horns like gems | 42.15, 42.22 |
| | It shall come home with them to Ayodhya | 43.16-17 |
| | Maricha takes such shapes, and kings who came hunting have died of it | 43.5-6 |
| | If it is Maricha, he must be killed | 43.37 |
| | All they have to do rests on her safety | 43.45 |
| | Jatayu is near and watches the hut | 43.50, 14.33 |
| The hunt | The deer shows itself near, then far, and leads him a long way from the hut | 44.3-8 |
| | Ram remembers Laxman's warning, and fears what the cry will do | 44.22-26 |
| | A jackal howls behind him as he runs back | 57.2-4 |
| The brothers meet | "Why are you here? Where is Sita?" | 57.16-18, 58.2 |
| | She heard the voice and would not let him stay | 59.6-8 |
| | Laxman knew no rakshasa could harm Ram, and should not have left | 59.21-24 |
| | Ram's heart misgives him | 57.20-24 |
| The cry at the door | The rakshasas have been enemies since Khara fell | 45.18 |
| | A rakshasa can take any voice | 45.16 |
| | Ram left her in his keeping | 45.17 |
| | She calls him an enemy in a brother's shape | 45.5 |
| | She will go into the Godavari | 45.37 |
| | She is sacred to him, and he cannot answer her | 45.29 |
| | He commends her to the gods of the forest, and sees bad signs | 45.33-35 |
| The abduction (captions) | She receives the mendicant as a guest who must be fed | 46.32-35 |
| | She calls to the trees and the Godavari to tell Ram | 49.30-33 |
| The empty hut | Her seat and mats lie scattered | 60.6-7 |
| | Ram asks the kadamba and the ashoka where she is | 60.12, 60.17 |
| | Sita cries out to Ram and to Laxman as she is carried off | 49.21-24 |
| The ford | Ram asks the Godavari, which is too afraid of Ravana to answer | 64.9-11 |
| The ridge | Laxman knows only the anklet, from bowing at her feet | Kishkindha 6.22 |
| | The gods take Ram's gentleness for weakness, and he will destroy the worlds | 64.55, 64.71-75 |
| | Laxman: this is not you, and one person's fault is no reason to burn the worlds | 65.4-6 |
| Jatayu | Laxman: put grief away and search | 63.19 |
| | Ram takes the bird for a rakshasa that has eaten her, and aims at him | 67.10-13 |
| | "Do not kill me. Ravana has done it already." | 67.20 |
| | Sita lets her ornaments fall, hoping someone will carry word to Ram (caption) | 54.1-2 |
| | Ram asks where Ravana has taken her | 68.4-7 |
| | The hour was Vinda, and what is taken in it comes back to its owner | 68.12-13 |
| | Son of Vishravas, brother of Kubera: his last words | 68.16 |
| | His sight fails, and he sees trees of gold | 68.11 |
| | The faithful are found even among the birds | 68.24 |
| | Ram honours him as he would his father, and sends for wood | 68.26-27 |
| | The worlds Ram wishes him | 68.29-30 |
| | Water for him at the Godavari | 68.35-36 |
| The vow | Without her even heaven would be empty | 62.15 |
| | Go home to Ayodhya, and tell Bharata to rule | 62.16-17 |
| | Laxman: put grief away, take courage | 63.19 |

The prologue's new caption, that Ram broke Khara's host and the news went to Lanka, is the story of Aranya 19 to 34. That span is from memory and was not read again for this work.

A few new lines have no verse behind them. They are small joins in the game's own voice: "Go, then. She is safe with me.", "He will bring it, Laxman. You will see.", "I hope I am wrong, sister.", "Ram has been gone a long while." and its answer, "You are not hurt. Then the voice was a lie.", "It was Maricha who cried out, in my voice, as he died.", "I should not have left her, brother.", "Jatayu! It is Jatayu, Laxman.", and the three shouted lines of the chase about the fire, the falling ornament and the ambush.

## Where the game leaves Valmiki, and why

- **The line of fire.** Valmiki has no line. In sarga 45 Laxman leaves after Sita's words, with a prayer to the forest's gods and nothing drawn on the ground. The line comes from later tellings and is the best known picture of this story. The game keeps it because the film has it (shot c3), and because Laxman's path is built on drawing it. Two new sentences lean on it: Laxman telling Ram that he drew it, and the caption in which Sita steps across it.
- **The ground torn loose.** In Valmiki, Ravana seizes Sita by the hair and lifts her into his chariot (49.17-20). The caption the game already had, where he tears up the ground she stands on, follows the later tellings in which he does not touch her. Its words are unchanged.
- **The Pushpaka.** Valmiki gives Ravana a chariot drawn by asses here (49.19). The film and the game show the Pushpaka. Unchanged.
- **The chase.** Valmiki's brothers do not see her taken. They find the hut empty and search. The chase is the game's own, so its new lines are few, and where they can they come from the search: Sita's cry, the silent Godavari, the ornaments.
- **The ornaments.** In Valmiki she drops them among the monkeys on a hilltop, and Sugriva shows them to Ram much later. Laxman's line about the anklet is from that scene, moved to the ridge where the game's brothers find them.
- **Ram's anger.** Valmiki puts it before they find Jatayu, at the place where the fight left its marks. The game puts it at the ridge, still before Jatayu.
- **Sita's hard words.** Valmiki's Sita says harder things to Laxman than the game gives her. The game keeps the charge that he is no true brother and her threat of the river, and leaves the rest out.
- **"Tell Dasharatha's son."** This line of Jatayu's was in the game already and is its own. The new lines put it after his sight has failed, so that he no longer knows Ram is beside him.
- **The vow at the hut.** Valmiki's brothers go on south from Jatayu's pyre. The return to the hut in the rain is the film's (shot c7). Ram's despair there and his message for Bharata are from sarga 62, which in Valmiki comes before Jatayu.

## The films' captions

A caption needs one second, plus a quarter second a word, to be read. A shot with several captions needs the sum. When a shot is shorter than that, the game shows only the captions it has time for, in order, and the rest wait. Nothing has to be edited when the films are recut longer: a waiting caption comes up once the manifest gives its shot the time. On the last shot of a film the picture waits for the last caption, so the shot only has to carry the ones before it.

| Film and shot | Seconds it has | Seconds its captions need | Today |
| --- | --- | --- | --- |
| prologue a3 | 6.00 | 3.25 | read in full |
| prologue a4 | 6.75 | 4.00 | read in full |
| prologue a5 | 4.50 | 2.50 | read in full |
| prologue b1 | 5.00 | 4.75 | read in full |
| prologue b2 | 5.50 | 5.25 | read in full |
| prologue b3 | 5.50 | 3.25 | read in full |
| prologue b4 (last) | 8.75 | 3.75 | read in full |
| abduction c3 | 4.75 | 4.75 | read in full |
| abduction c4 | 9.00 | 9.00 | read in full |
| abduction c5 (last) | 6.21 | 4.75 | read in full |
| jatayu c6 (last) | 8.00 | 3.75 | read in full |
| vow c7 (last) | 6.17 | 0.00 | read in full |

"Short" rows are captions the game already had, on shots the film's cut makes too brief to read them.

| Path | Lines, barks, captions and card lines it had | New on this path | Of those, words the other path had |
| --- | --- | --- | --- |
| Ram | 38 | 59 | 0 |
| Laxman | 36 | 69 | 4 |

## Aranya, on both paths

|  | Who | Words |
| --- | --- | --- |
| existing | Menu | Aranya |
| existing | Menu | Begin |
| existing | Menu | Continue |

## Prologue, on both paths

|  | Who | Words |
| --- | --- | --- |
| existing | Caption | Ayodhya, on the Sarayu. Its eldest prince was Ram. |
| existing | Caption | In Mithila he lifted Shiva’s bow, and it broke in his hands. |
| existing | Caption | Sita, daughter of Janaka, chose him. |
| existing | Caption | On the eve of his crowning, Queen Kaikeyi asked the king for two old boons. |
| existing | Caption | Bharata would rule. Ram would live fourteen years in the forest. Sita and Laxman went with him. |
| existing | Caption | Thirteen years they walked the forests of the south. |
| existing | Caption | At Panchavati, by the Godavari, they built a hut of leaves. |
| new | Caption | There Ram broke the rakshasa host of Khara, and word of it went south to Lanka. |

## Choose, on both paths

|  | Who | Words |
| --- | --- | --- |
| existing | Menu | Who walks out of the hut this morning? |
| existing | Menu | Ram: The bow. Strikes from afar; draw the great bow to pierce a line of foes. |
| existing | Menu | Laxman: The sword, and a bow at need. Close in, follow the slash through, spin the blade. |

## Panchavati, on Ram’s path

### morning

|  | Who | Words |
| --- | --- | --- |
| new | Ram (calm) | You built this hut well, Laxman. While you are with me, our father has not left us. |
| new | Laxman (calm) | Say what you want done, brother, and it is done. |
| new | Sita (calm) | The ashoka by the path is in flower. I will gather some. |
| existing | Sita (delight) | Look, by the trees. A deer, and all of it gold. |
| new | Sita (delight) | Silver on its flanks, and horns like cut gems. I have never seen its like. |
| existing | Sita (delight) | Bring it to me. I would keep it here, by our door. |
| new | Sita (delight) | And when our years in the forest are done, it shall come home with us to Ayodhya. |
| existing | Laxman (alert) | No deer is made of gold, brother. This is a rakshasa’s craft. |
| new | Laxman (alert) | Maricha takes such shapes. Kings who came here to hunt have died of it. |
| new | Sita (plea) | It is a deer, Laxman. See how gently it stands. |
| existing | Ram (calm) | Then I will learn which. Stay with Sita, Laxman. Do not leave her. |
| new | Ram (resolve) | If it is Maricha, he has killed enough, and it ends today. |
| new | Ram (calm) | All that we came to this forest to do rests on her safety. |
| new | Ram (calm) | Old Jatayu roosts near by. He was our father’s friend, and he watches over this place. |
| new | Laxman (calm) | Go, then. She is safe with me. |
| existing | Task | Follow the golden deer |

### shades

|  | Who | Words |
| --- | --- | --- |
| existing | Maricha (cry), over the play | Raghava… |
| existing | Task | A shade rises from the brook |
| existing | Task | Clear the shades |
| new | Ram (concern), over the play | Near, then far, then gone. It is leading me on. |
| existing | Task | Follow the deer deeper in |

### illusions

|  | Who | Words |
| --- | --- | --- |
| existing | Maricha (cry), over the play | Raghava, Raghava… |
| existing | Task | Break the ring of shades |
| existing | Task | Bring down the great shade |
| existing | Task | The deer flees to the clearing |

### reveal

|  | Who | Words |
| --- | --- | --- |
| new | Ram (concern) | It has led me a long way from the hut. |
| new | Ram (resolve) | No more. Deer or rakshasa, this ends here. |
| existing | Maricha, in Ram’s voice | Ha Sita! Ha Lakshmana! |
| existing | Ram (concern) | Maricha. And he cried out with my voice. |
| new | Ram (concern) | It is as Laxman said. He saw it, and I would not hear him. |
| existing | Ram (grief) | Laxman will hear it. Sita will hear it. |
| new | Ram (grief) | She will send him to me. And then she is alone. |
| new | Ram (concern), over the play | A jackal howls behind me. Let her be safe. |
| new | Task | Run back to the hut |
| new | Ram (concern) | Laxman! Why are you here? Where is Sita? |
| new | Laxman (alert) | You are not hurt. Then the voice was a lie. |
| new | Ram (concern) | It was Maricha who cried out, in my voice, as he died. |
| new | Laxman (grief) | She heard it, brother, and she would not let me stay. She said things I could not stand and hear. |
| new | Ram (concern) | You knew no rakshasa could harm me. You should not have left her. |
| new | Laxman (calm) | I drew a line of fire round the hut, and told her not to cross it. |
| new | Ram (grief) | I am not glad of this, Laxman. My heart misgives me. Run! |

## Panchavati, on Laxman’s path

### morning

|  | Who | Words |
| --- | --- | --- |
| new | Ram (calm) | You built this hut well, Laxman. While you are with me, our father has not left us. |
| new | Laxman (calm) | Say what you want done, brother, and it is done. |
| new | Sita (calm) | The ashoka by the path is in flower. I will gather some. |
| new here | Sita (delight) | Look, by the trees. A deer, and all of it gold. |
| new | Sita (delight) | Silver on its flanks, and horns like cut gems. I have never seen its like. |
| new here | Sita (delight) | Bring it to me. I would keep it here, by our door. |
| new | Sita (delight) | And when our years in the forest are done, it shall come home with us to Ayodhya. |
| new here | Laxman (alert) | No deer is made of gold, brother. This is a rakshasa’s craft. |
| new | Laxman (alert) | Maricha takes such shapes. Kings who came here to hunt have died of it. |
| new | Sita (plea) | It is a deer, Laxman. See how gently it stands. |
| new here | Ram (calm) | Then I will learn which. Stay with Sita, Laxman. Do not leave her. |
| new | Ram (resolve) | If it is Maricha, he has killed enough, and it ends today. |
| new | Ram (calm) | All that we came to this forest to do rests on her safety. |
| new | Ram (calm) | Old Jatayu roosts near by. He was our father’s friend, and he watches over this place. |
| new | Laxman (calm) | Go, then. She is safe with me. |
| new | Sita (delight) | He will bring it, Laxman. You will see. |
| new | Laxman (calm) | I hope I am wrong, sister. |

### practice

|  | Who | Words |
| --- | --- | --- |
| existing | Laxman (calm) | Ram is gone after the deer. I will keep my arm in while I keep the door. |
| existing | Task | Cut the plantain trunks |
| existing | Task | Shoot down the gourds |
| existing | Task | Go back to the door |

### scouts

|  | Who | Words |
| --- | --- | --- |
| existing | Sita (fear), over the play | Laxman, in the trees! |
| existing | Task | Drive off the rakshasa scouts |
| existing | Task | More of them, from the west |
| existing | Task | Go back to the door |

### the cry

|  | Who | Words |
| --- | --- | --- |
| new | Laxman (calm) | They are driven off, sister. Since Ram broke Khara’s host, the rakshasas watch this hut. |
| new | Sita (calm) | Ram has been gone a long while. |
| new | Laxman (calm) | The deer was quick. He will not come back without it. |
| existing | Maricha, in Ram’s voice | Ha Sita! Ha Lakshmana! |
| existing | Sita (plea) | That is your brother’s voice. Go to him! |
| existing | Laxman (calm) | No one in the three worlds can harm Ram. It is a trick. |
| new | Laxman (calm) | Rakshasas can take any voice. This one means to draw me from your side. |
| new | Laxman (calm) | He left you in my keeping, sister. I will not leave you alone here. |
| existing | Sita (plea) | Then you would stand here while he dies? Go! |
| new | Sita (fear) | You are no brother to him. You wait for his death, and you call it duty. |
| new | Sita (plea) | If he is lost, I will walk into the Godavari. I will not live a day without him. |
| new | Laxman (grief) | You are sacred to me, sister. I cannot answer such words. |
| existing | Laxman (anger) | I go. But first, a line no rakshasa may cross. |

### the line

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Walk a circle round the hut to draw the line |
| existing | Laxman (alert) | Do not step past it, sister. Not for anyone. |
| new | Laxman (calm) | May the gods of this forest keep you, until I see you again at Ram’s side. |
| new | Laxman (alert) | The birds have gone silent. I do not like these signs. |
| existing | Task | Go to find Ram |
| new | Ram (concern) | Laxman! Why are you here? Where is Sita? |
| new | Laxman (alert) | You are not hurt. Then the voice was a lie. |
| new | Ram (concern) | It was Maricha who cried out, in my voice, as he died. |
| new | Laxman (grief) | She heard it, brother, and she would not let me stay. She said things I could not stand and hear. |
| new | Ram (concern) | You knew no rakshasa could harm me. You should not have left her. |
| new | Laxman (calm) | I drew a line of fire round the hut, and told her not to cross it. |
| new | Ram (grief) | I am not glad of this, Laxman. My heart misgives me. Run! |

## The abduction, on Ram’s path

|  | Who | Words |
| --- | --- | --- |
| existing | Caption | Laxman drew a line of fire round the hut, and went to find his brother. |
| existing | Caption | A mendicant came to the door, and his shadow had ten heads. |
| new | Caption | Sita saw only a guest, and a guest must be fed. She stepped across the line. |
| existing | Caption | Ravana tore the ground loose, line and all, and rose with her into the sky. |
| new | Caption | She called to the trees and to the Godavari: tell Ram that Ravana has taken me. |

## The abduction, on Laxman’s path

|  | Who | Words |
| --- | --- | --- |
| existing | Caption | A mendicant came to the door, and his shadow had ten heads. |
| new | Caption | Sita saw only a guest, and a guest must be fed. She stepped across the line. |
| existing | Caption | Ravana tore the ground loose, line and all, and rose with her into the sky. |
| new | Caption | She called to the trees and to the Godavari: tell Ram that Ravana has taken me. |

## The chase, on Ram’s path

### the empty hut

|  | Who | Words |
| --- | --- | --- |
| existing | Ram (grief) | Sita? Sita! |
| new | Ram (grief) | Her seat is thrown down. The flowers she gathered lie in the dust. |
| new | Ram (grief) | Ashoka, kadamba, you stood here and saw. Tell me where she has gone! |
| new | Laxman (grief) | I should not have left her, brother. |
| existing | Laxman (grief) | The line is broken, and the ground with it. Look, south, in the sky! |
| new | Sita (fear) | Ha Rama! Ha Lakshmana! |
| existing | Ram (resolve) | Ravana. Run, Laxman! |

### fire and trees

|  | Who | Words |
| --- | --- | --- |
| existing | Task | After the Pushpaka |
| new | Laxman (alert), over the play | Fire falls from the ship, brother. Keep moving! |

### thorns

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Cut through the thorns |
| existing | Task | After the Pushpaka |
| new | Ram (concern), over the play | Something fell from the ship. It shines in the grass. |
| existing | Task | Cut through the thorns |
| existing | Task | After the Pushpaka |

### ambush

|  | Who | Words |
| --- | --- | --- |
| new | Ram (resolve), over the play | They were set here to hold us. Through them, Laxman! |
| existing | Task | Fight through the ambush |
| existing | Task | After the Pushpaka |

### the river

|  | Who | Words |
| --- | --- | --- |
| new | Ram (grief), over the play | Godavari! You saw her carried over you. Speak! |
| existing | Task | They hold the far bank |
| new | Laxman (grief), over the play | The river fears him, brother. It will not answer. |
| existing | Task | After the Pushpaka |

### the last run

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Cut through the thorns |
| existing | Task | Bowmen behind the thorns |
| existing | Task | After the Pushpaka |
| existing | Task | The last of them bar the way |
| existing | Task | After the Pushpaka |

### the ridge

|  | Who | Words |
| --- | --- | --- |
| existing | Laxman (grief) | Gone. Over the ridge, and faster than any bird. |
| existing | Ram (grief) | She let these fall for us to find: Sita’s anklet, Sita’s armlet, Sita’s earring. |
| new | Laxman (grief) | The anklet I know. I bowed at her feet each morning. |
| new | Ram (grief) | I was gentle, and I wished the world well. The gods have taken it for weakness. |
| new | Ram (resolve) | If they do not give her back, I will leave them no world to rule. |
| new | Laxman (calm) | This is not you, brother. The moon keeps its light and the earth its patience. Keep yours. |
| new | Laxman (calm) | One has wronged you. Do not burn the worlds for the fault of one. Find him. |
| existing | Ram (resolve) | South. He carries her south. Then south we go. |

## The chase, on Laxman’s path

### the empty hut

|  | Who | Words |
| --- | --- | --- |
| existing | Laxman (grief) | Sita? Sita! |
| new | Ram (grief) | Her seat is thrown down. The flowers she gathered lie in the dust. |
| new | Ram (grief) | Ashoka, kadamba, you stood here and saw. Tell me where she has gone! |
| new | Laxman (grief) | I should not have left her, brother. |
| existing | Ram (concern) | The line is broken, and the ground with it. Look, south, in the sky! |
| new | Sita (fear) | Ha Rama! Ha Lakshmana! |
| existing | Ram (resolve) | Ravana. Run, Laxman! |

### fire and trees

|  | Who | Words |
| --- | --- | --- |
| existing | Task | After the Pushpaka |
| new | Laxman (alert), over the play | Fire falls from the ship, brother. Keep moving! |

### thorns

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Cut through the thorns |
| existing | Task | After the Pushpaka |
| new | Ram (concern), over the play | Something fell from the ship. It shines in the grass. |
| existing | Task | Cut through the thorns |
| existing | Task | After the Pushpaka |

### ambush

|  | Who | Words |
| --- | --- | --- |
| new | Ram (resolve), over the play | They were set here to hold us. Through them, Laxman! |
| existing | Task | Fight through the ambush |
| existing | Task | After the Pushpaka |

### the river

|  | Who | Words |
| --- | --- | --- |
| new | Ram (grief), over the play | Godavari! You saw her carried over you. Speak! |
| new | Laxman (grief), over the play | The river fears him, brother. It will not answer. |
| existing | Task | They hold the far bank |
| existing | Task | After the Pushpaka |

### the last run

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Cut through the thorns |
| existing | Task | Bowmen behind the thorns |
| existing | Task | After the Pushpaka |
| existing | Task | The last of them bar the way |
| existing | Task | After the Pushpaka |

### the ridge

|  | Who | Words |
| --- | --- | --- |
| existing | Laxman (grief) | Gone. Over the ridge, and faster than any bird. |
| existing | Ram (grief) | She let these fall for us to find: Sita’s anklet, Sita’s armlet, Sita’s earring. |
| new | Laxman (grief) | The anklet I know. I bowed at her feet each morning. |
| new | Ram (grief) | I was gentle, and I wished the world well. The gods have taken it for weakness. |
| new | Ram (resolve) | If they do not give her back, I will leave them no world to rule. |
| new | Laxman (calm) | This is not you, brother. The moon keeps its light and the earth its patience. Keep yours. |
| new | Laxman (calm) | One has wronged you. Do not burn the worlds for the fault of one. Find him. |
| existing | Ram (resolve) | South. He carries her south. Then south we go. |

## Jatayu, on Ram’s path

### the search

|  | Who | Words |
| --- | --- | --- |
| new | Laxman (calm) | Do not give way to grief, brother. We search while there is light. |
| existing | Laxman (alert), over the play | Broken trees. Feathers. Something fought here. |
| existing | Task | Follow the broken trees and the feathers |

### jatayu

|  | Who | Words |
| --- | --- | --- |
| new | Ram (resolve) | A rakshasa in a vulture’s shape, with blood on him. If he has fed on her, he dies here. |
| new | Jatayu (speak) | Do not kill me, child. Ravana has done it already. |
| new | Ram (grief) | Jatayu! It is Jatayu, Laxman. |
| existing | Task | Kneel beside Jatayu |
| existing | Jatayu (speak) | Ravana took her. I flew at him, and he cut my wing. South, child of Raghu. South. |
| existing | Caption | The old king of the vultures fought Ravana in the air. |
| new | Caption | Sita let her ornaments fall, for whoever might carry word to Ram. |
| new | Ram (grief) | Where has he taken her, Jatayu? Where does he live? |
| new | Jatayu (dying) | He took her in the hour called Vinda. What is taken in that hour comes back to its owner. He did not know it. |
| new | Jatayu (dying) | He is the son of Vishravas… brother to Kubera… |
| new | Jatayu (dying) | My eyes fail. I see trees of gold. |
| existing | Jatayu (dying) | Tell Dasharatha’s son… I held him as long as I could. |
| existing | Ram (grief) | He was my father’s friend. He gave his life for her. |
| new | Ram (grief) | Even among the birds, Laxman, there are those who keep faith and give shelter. |
| new | Ram (grief) | He is to me as our father was. Bring wood. We will give him his fire. |

### the pyre

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Light the pyre |
| existing | Ram (grief) | Go, king of birds, to the worlds of those who give their lives for another. |
| new | Ram (grief) | To the worlds of those who keep the fire, and of those who do not turn back in battle. |
| new | Laxman (grief) | The Godavari is near, brother. Let us give him water, as sons do. |

## Jatayu, on Laxman’s path

### the search

|  | Who | Words |
| --- | --- | --- |
| new | Laxman (calm) | Do not give way to grief, brother. We search while there is light. |
| existing | Ram (concern), over the play | Broken trees. Feathers. Something fought here. |
| existing | Task | Follow the broken trees and the feathers |

### jatayu

|  | Who | Words |
| --- | --- | --- |
| new | Ram (resolve) | A rakshasa in a vulture’s shape, with blood on him. If he has fed on her, he dies here. |
| new | Jatayu (speak) | Do not kill me, child. Ravana has done it already. |
| new | Ram (grief) | Jatayu! It is Jatayu, Laxman. |
| existing | Task | Kneel beside Jatayu |
| existing | Jatayu (speak) | Ravana took her. I flew at him, and he cut my wing. South, child of Raghu. South. |
| existing | Caption | The old king of the vultures fought Ravana in the air. |
| new | Caption | Sita let her ornaments fall, for whoever might carry word to Ram. |
| new | Ram (grief) | Where has he taken her, Jatayu? Where does he live? |
| new | Jatayu (dying) | He took her in the hour called Vinda. What is taken in that hour comes back to its owner. He did not know it. |
| new | Jatayu (dying) | He is the son of Vishravas… brother to Kubera… |
| new | Jatayu (dying) | My eyes fail. I see trees of gold. |
| existing | Jatayu (dying) | Tell Dasharatha’s son… I held him as long as I could. |
| existing | Ram (grief) | He was my father’s friend. He gave his life for her. |
| new | Ram (grief) | Even among the birds, Laxman, there are those who keep faith and give shelter. |
| new | Ram (grief) | He is to me as our father was. Bring wood. We will give him his fire. |

### the pyre

|  | Who | Words |
| --- | --- | --- |
| existing | Task | Light the pyre |
| existing | Ram (grief) | Go, king of birds, to the worlds of those who give their lives for another. |
| new | Ram (grief) | To the worlds of those who keep the fire, and of those who do not turn back in battle. |
| new | Laxman (grief) | The Godavari is near, brother. Let us give him water, as sons do. |

## The vow, on both paths

### the vow

|  | Who | Words |
| --- | --- | --- |
| new | Caption | They came back to the hut in the rain. The fire she had kept was cold. |
| existing | Ram (grief) | The hut stands, and she is not in it. |
| new | Ram (grief) | Without her, heaven itself would be an empty house. |
| new | Ram (grief) | Go home to Ayodhya, Laxman. Tell Bharata the kingdom is his to keep. |
| new | Laxman (calm) | I will not go, and you will not stay here. Put grief away, brother. Stand up. |
| new | Laxman (calm) | She was taken in the hour called Vinda. Jatayu said it. What is taken then is found again. |
| existing | Ram (resolve) | Hear me, earth and sky and every river between here and the sea. |
| existing | Ram (resolve) | I will find Ravana, wherever he hides her, and I will bring Sita home. |
| existing | Laxman (calm) | And I beside you, brother, to the sea and past it. |
| existing | Card | Aranya |
| existing | Card | The forest chapter ends here. |
| existing | Card | The search goes south. |
