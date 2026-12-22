# How well does Bao log food?

This folder tests Bao the assistant on the jobs people actually give it: a day's meals typed in one go, a correction, a nutrition label, a photo of lunch. Each test, called a case, sends real messages to Claude through the same code the app uses, then checks what ended up in the food log. Did it pick the right foods, the right meal and day, a sensible portion? Did it leave alone anything it shouldn't touch?

Everything here is public, photos included, so you can run the tests yourself and should get similar numbers.

## Results

93 cases, run on 2026-12-22 at low effort. Haiku ran each case three times, Sonnet twice, each Opus once.

| model | all cases | everyday text | real mistakes | photos | photo calories off by | cost per case |
|---|---|---|---|---|---|---|
| Claude Haiku 5.5 (Bao's default) | 82% | 97% | 72% | 63% | 20% | $0.0010 |
| Claude Sonnet 5.6 | 87% | 97% | 86% | 70% | 20% | $0.0139 |
| Claude Opus 5.5 | 91% | 100% | 87% | 80% | 14% | $0.0263 |
| Claude Opus 5.6 | 90% | 100% | 84% | 80% | 12% | $0.0304 |

What the columns mean:

- **all cases**: the share of cases where every check passed, give or take 5 to 6 points.
- **everyday text**: 32 made-up messages of the kind people send every day.
- **real mistakes**: 45 cases built from times Bao got something wrong in real use. They are hard on purpose.
- **photos**: 35 cases on real photos of meals and nutrition labels.
- **photo calories off by**: the typical gap between the calories Bao logged for a meal photo and a reference estimate (the median).

Opus 5.6 and Opus 5.5 are level on accuracy: one case apart, on one run each. Opus 5.6 costs about 15% more per case and replies sooner. Sonnet 5.6 beats Haiku on the real mistakes, but its calorie estimates from photos are no closer.

A typical reply to a typed message takes 3.5 seconds on Haiku, 4.1 on Sonnet, 4.5 on Opus 5.6 and 5.2 on Opus 5.5. For a photo it is 7 to 8 seconds, or 9 on Opus 5.5.

### What changed

On 2026-11-11 Bao's instructions were reworked against the failures in this set. Haiku went from 69% to 83%, and from 44% to 73% on the real mistakes, with no loss on the cases it already got right and no change in cost.

- Each message now tells Bao today's date, yesterday's date and which of them the app is showing, so "yesterday" no longer goes back two days. A meal photo sent while the app shows an earlier day is logged today.
- What the user says about size beats the database's serving: "half a bowl", "a little slice", "a very big portion".
- Shared meals count only the user's share, and "split into 4" applies to every dish.
- A dish served in parts is still that dish (roasted chicken rice with the chicken on its own plate), and café drinks aren't matched to instant mixes.
- A correction changes the entry that's there, including when a label photo arrives for something already logged.
- "Save this meal as X" saves the whole meal, sides included.
- Search marks a result as the local meaning of a word ("naibai" is the vegetable), and "naibai", "maggi" and "coconut rice" were added to the shorthand list.

### Effort levels

Effort is how much Claude thinks before it acts. Haiku was run at each level on 2026-11-11, three times per case.

| Haiku 5.5 effort | all cases | real mistakes | real cases it got right before | photos | photo calories off by | typed reply, typical / slowest 10% | photo reply, typical | cost per case |
|---|---|---|---|---|---|---|---|---|
| low (Bao's default) | 83% | 73% | 84% | 70% | 12% | 4.8 s / 9.0 s | 7.3 s | $0.0010 |
| medium | 80% | 67% | 82% | 63% | 18% | 5.0 s / 10.7 s | 8.7 s | $0.0011 |
| high | 85% | 74% | 96% | 77% | 13% | 5.9 s / 13.6 s | 10.8 s | $0.0013 |

Medium is no better than low. High does better on photos and on the real cases Bao used to get right, but its overall lead is within the margin of error and its replies are slower: about 3.5 seconds more for a photo. Bao stays on low. Opus 5.5 at low effort scored higher than Haiku at high (93%) and was about as quick.

### Haiku for text, Opus for photos

With `AGENT_PHOTO_MODEL` set, a message that comes with a photo goes to that model and every other message to `AGENT_MODEL`, always with the whole conversation. Run on 2026-12-22 with Haiku 5.5 and Opus 5.5 at low effort:

| | Haiku and Opus | Opus only |
|---|---|---|
| typed cases (58, twice) | 107 of 116 | not run |
| cases that mix photo and typed messages (7) | 20 of 21 | 14 of 14 |
| cost per mixed case | $0.033 | $0.065 |
| typical reply to the second message | 4.3 s | 4.3 s |

The one miss was a saved meal without its own name as an alias. Photo-only cases weren't rerun, because they reach Opus exactly as before.

## What gets tested

**Everyday text (32 cases, made up).** For example:

- A whole day typed in hawker shorthand: "teh c siew dai", "milo peng", "supper ice kachang".
- Counts and weights: "10 sticks of chicken satay and half a ketupat", "200g grilled chicken breast".
- Your own foods: "a bowl of yogurt" should use the household's yogurt, but "Fage greek yogurt" should not.
- Corrections: "actually it was a large plate, make it 1.5", "make it siew dai" or "oh it was roasted chicken rice, not steamed" has to change the entry that's already there, not add a second one.
- Dishes the database doesn't have: "unagi fried rice" must include the eel, not get logged as plain egg fried rice.
- A question ("how much protein have I had today?") must not change anything.
- Earlier conversations: an answer sent after the chat was closed and reopened ("all of them. about half each") still answers Bao's question, and "the laksa I had last week" is found and changed in place.

**Real mistakes (45 cases).** Every time Bao got something wrong in real use, it became a case, with the original message. Some are rewritten with made-up meals to test the same pattern again. For example:

- "steamed chicken rice for dinner yesterday", sent when the app was already showing yesterday, went back two days.
- "it's a very big portion" made the portion smaller.
- "split into 4 portions" was never applied.
- "tau pok" (fried bean curd) was searched and came back as a poke bowl.
- "half a bowl of briyani" was logged as half of a large restaurant plate.

**Photos (35 cases, on real photos).** Every photo sent to Bao in its first weeks of use: hawker plates, cai fan, restaurant sets, home cooking, a shared dinner, and nutrition labels. Labels must be saved exactly. Meals are checked for their main parts and for a total within about ±30% of a reference estimate.

## Three photos from the set

<table>
<tr>
<td width="33%"><img src="photos/photo39.jpg" alt="Ayam bakar set: grilled chicken, rice, tofu, sambal, cabbage, crackers and soup"></td>
<td width="33%"><img src="photos/photo23.jpg" alt="A thin slice of baked cheesecake in a takeaway box"></td>
<td width="33%"><img src="photos/photo36.jpg" alt="A table set for four with several Indian dishes to share"></td>
</tr>
<tr>
<td valign="top"><b>"ayam bakar"</b><br>Should log the chicken, rice and sides, about 870 kcal.<br><b>Passes on Haiku and Opus; Sonnet missed one of two.</b></td>
<td valign="top"><b>"little slice of cheesecake"</b><br>Should be about 140 kcal. Sonnet and Opus log 210 to 240.<br><b>Passes only on Haiku, two times in three.</b></td>
<td valign="top"><b>"my dinner, its all indian food and the drink is pokka green tea"</b><br>The table was shared by four, so one share is about 1,040 kcal. Bao counts a share, but often too large a one.<br><b>Passes on Opus 5.6, and one time in three on Haiku.</b></td>
</tr>
</table>

## Where it still goes wrong

A home-made hot plate tofu failed every run on Sonnet and Opus, and two of three on Haiku. Sonnet and Opus log it as one dish where the case expects its ingredients.

On Haiku, these also fail most of the time:

- a shared table of dishes
- unagi hidden in home-made fried rice
- chicken rice photos, with a total outside the expected range or the wrong dish
- a request to change both a household food and today's entry
- a bakery's pork floss bun, logged too small
- a prawn logged too big and fried pork too small, in the same meal

Opus 5.6 passed all of these on its one run. Its other misses are mostly photo portions, several of them just past the limit.

## Run it yourself

Every run except `--dry-run` calls the Anthropic API and costs money: about $0.09 for the whole set on Haiku, about $2.90 on Opus 5.6. Set `ANTHROPIC_API_KEY` in your environment first, and run these from `server/`.

```bash
npm run evals -- --dry-run                                        # check every case, free
npm run evals -- --model claude-haiku-5-5 --effort low --reps 2   # everything, twice
npm run evals -- --photo-model claude-opus-5-5 --name routed        # photos to Opus, the rest to Haiku
npm run evals -- --tags photo --name haiku-photos                 # just the photos
npm run evals -- --cases prod_p23_little_cheesecake --name try    # one case
npm run evals:report                                              # summary table
```

Results go to `evals/results/<name>/`: a graded row per case in `results.jsonl`, each full conversation in `traces/`, and each case's final database in `dbs/`. If a run stops halfway, run the same command again and it picks up where it left off. `npm run evals:report` writes a summary of every run to `evals/results/summary.md`.

More options:

- `--tags` runs every case that has any of the listed tags, such as `text`, `photo`, `label`, `regression` or `baseline`.
- `--cases` takes a comma-separated list of case ids.
- `--model` and `--effort` choose the Claude model and effort level. `--photo-model` sends messages with photos to another model.
- `--reps` runs each case more than once.
- `--no-cache` turns prompt caching off.
- `--regrade` grades a saved run again without calling the API.

## How the cases work

The cases are in two files in `server/evals/`:

- `cases.ts`: 47 made-up cases, mostly typed messages.
- `prodCases.ts`: 50 cases: those from real use, including every photo case, and five made-up follow-ups on real photos (`recall_p13_tofu_photo_again` and the `followup_` cases, added after the results at the top). The photos are in `evals/photos/`. Each case keeps the real message, the household's own foods at the time and the log entries the message referred to. Dates are moved five weeks earlier, so weekdays still match what the message says.

`spec.ts` defines what a case can say. Each case starts from a fresh copy of the food database and can add:

- `ours`: household foods, and `entries`: log entries that already exist before the message.
- `now` and `log_date`: when the message is sent and which day the app is showing. These are separate because people often log yesterday.
- `msgs`: one or more messages, each with optional photos. `new_thread` sends a message as if the chat had been closed and reopened, so it starts a new conversation.

Then it checks:

- `expect`: the entries that should be in the log afterwards, each with a pattern for the name and optionally a meal, date, calorie range or household food. They must match one to one, so an extra or duplicate entry fails. Photo meals may be split into any number of parts.
- `total_kcal`: a calorie range for the day or one meal. `ref_kcal` is the reference behind the "calories off by" figure.
- `forbid`: names that must not appear, such as "poke" in the tau pok case.
- `foods`: household foods that should exist afterwards, such as a saved label with its exact values.
- `reply_forbid`, `max_tool_calls`, `max_tool_errors`: limits on the reply and on how many steps Bao takes. `tools_called`: tools Bao must use, such as `view_photos` when asked to look at a photo again.

Tags say what kind of case it is: `text`, `photo`, `meal`, `label`, `edit`. `regression` marks a case Bao got wrong in real use, and `baseline` a real case it got right, so a change that fixes one mistake but breaks something that worked shows up. Other tags name the pattern, such as `stale_date`, `split`, `near_name` or `small_portion`.

Photo references are a reviewer's estimate from the photo, not weighed meals. Treat the calorie figures as approximate.

## Earlier results

These ran on an older version of the test set, so they aren't comparable with the table above. They're kept because they explain Bao's current settings.

<details>
<summary>Haiku 5.5, Sonnet 5.5 and Opus 5.5 (2026-11-11)</summary>

Before Bao moved to Warren, on a slightly different set of cases.

91 cases, run on 2026-11-11 at low effort. Haiku ran each case three times, Sonnet twice, Opus once.

| model | all cases | everyday text | real mistakes | photos | photo calories off by | cost per case |
|---|---|---|---|---|---|---|
| Claude Haiku 5.5 (Bao's default) | 83% | 97% | 73% | 70% | 12% | $0.0010 |
| Claude Sonnet 5.5 | 88% | 100% | 82% | 74% | 13% | $0.0146 |
| Claude Opus 5.5 | 93% | 100% | 89% | 88% | 10% | $0.0291 |

</details>

<details>
<summary>Effort levels and prompt caching (2026-10-21)</summary>

43 cases, mostly typed messages, each run twice.

| model, effort | passed | cost per message |
|---|---|---|
| Haiku 5.5, low | 97% | $0.0006 |
| Haiku 5.5, medium | 97% | $0.0006 |
| Haiku 5.5, high | 97% | $0.0007 |
| Haiku 5.5, low, no prompt caching | 98% | $0.0018 |
| Opus 5.5, low (typed cases only) | 100% | $0.0138 |

- Higher effort bought no accuracy and made the slowest messages slower, so Bao uses low.
- Prompt caching cuts the cost by about two thirds. The instructions and tools are shared by both users, and each conversation is cached from one message to the next.
- A typed message changed the log in about 3 seconds, and a follow-up edit in about 1.5.
- Four prompt changes raised Haiku from 77–85% to 97%: treat messages about food already logged as edits, log the likeliest reading and say what was assumed instead of asking, keep follow-ups in the same meal, and save a new product as a new household food instead of overwriting the old one.

</details>

<details>
<summary>Working out photo portions in grams (2026-10-27)</summary>

Bao was changed to estimate each part of a photo in grams before choosing a food, judging size from the plate, bowl, cutlery and piece counts, and allowing for what the photo hides (rice under toppings, oil, gravy). On 27 photo cases, Haiku at low effort, run twice:

| | passed | meal total off by (mean) |
|---|---|---|
| before | 51 of 54 | 13.9% |
| after | 53 of 54 | 11.9% |

It helped most with plates the database has as a set with different parts. A nasi lemak with curry-leaf chicken had been logged as the database's chicken wing set. It is now split into rice plus an estimate for the chicken.

</details>
