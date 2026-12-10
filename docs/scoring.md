# Scoring and rounds

## Individual round and card lifecycle

1. **Create a round.** Choose a course, season, starting hole and at least one active player. Starting cards use the submitted round handicaps and begin as `playing`. The server stores a course snapshot, so later course edits preserve scoring history.
2. **Join an open round.** An active account can join for itself. A new card uses the player’s profile handicap at that moment. A repeat join for an already-playing card leaves its scores and card version intact. An invited card from an older open round is treated as playing.
3. **Mark a card.** Someone with a playing or finished card in the round can enter scores for a player whose card is playing while the round remains open. The round creator or an active club admin can correct finished cards, with a reason retained in the round record.
4. **Finish or withdraw.** Finishing needs at least one scored hole. The round creator or an administrator can mark a playing card with no scores as a no-show. The owner or a round manager can withdraw a playing or invited card. A round closes when all cards are finished, withdrawn or no-show.

[Browser scoring controls](../app.js) · [Worker card rules](../worker.mjs) · [Request details](api.md#round-and-card-actions)

## From strokes to points

Each scored hole stores **actual strokes** as a positive whole number or `"P"` for pickup, and an array of novelty codes. The client calculates scores from these fields and the round snapshot.

| Step | Rule |
| --- | --- |
| Handicap shots | Divide the round handicap across 18 holes. For a positive handicap, assign the remainder to the lowest stroke indexes. For a negative handicap, subtract the remainder from the highest indexes. A handicap of 20 gives two shots on indexes 1 and 2, one on the other holes. A handicap of −1 deducts one shot on index 18. |
| Adjusted strokes | Subtract one stroke per selected novelty and apply a minimum of 1. |
| Stableford points | `max(0, 2 + par + shots - adjustedStrokes)`. Use the handicap of the selected card. |
| Pickup | Counts as a scored hole worth zero points. Totals for actual and adjusted strokes omit the pickup and are labelled partial. |
| Blank hole | Shows a dash and contributes no points or played holes. **Clear score** removes the stored record for that hole. |

### Worked example

On a fictional par 4 with stroke index 7, Casey has a round handicap of 10, hits 5 actual strokes and uses Asterisk.

1. `shots(10, 7)` grants one shot. The first ten stroke indexes receive the remainder of the handicap.
2. `result` reads `{raw: 5, flags: ['A']}` and calculates adjusted strokes as `5 − 1 = 4`.
3. `result` computes `max(0, 2 + 4 + 1 − 4) = 3` Stableford points.
4. `totals` adds 5 actual strokes, 4 adjusted strokes, 3 Stableford points and 1 played hole to the card.

See [the browser calculation reference](source-reference.md#browser-state-and-helpers) for the function links.

### Novelty limits and layout

- `A` is **Asterisk**, once per front nine and once per back nine. The code uses hole numbers 1–9 and 10–18, regardless of where the group starts.
- `D` is **Par 3 Driver**, once per card and only on a par 3.
- `L` is **Lefty/Righty**, once per card.
- A pickup carries no novelties. The scoring UI requires recorded strokes before selection. The Worker rejects unknown or duplicate flags and too many uses.
- For a novelty selected on the current hole, the button uses a filled background, inset outline and pressed state. A previously used novelty shows a corner lock without changing the button size. Tap it or activate it with the keyboard to see the hole where it was used. **Go to hole** opens that hole on the same card. **Close** or **Escape** keeps the current hole and returns focus to the lock. These actions do not change scores or novelty selections. The accessible description states whether usage is limited to this nine or this round.

## Walkthrough for marking and finishing another player’s card

1. Casey opens an active round and taps the player name on the scoring screen to select Robin. `selectScoringPlayer` updates the card ID and keeps the hole.
2. Casey taps **Par** on hole 7. `editScore` builds a `score` action with the round ID, Robin’s ID, hole, strokes, flags and expected card version. `send` posts it to `/action`.
3. `updateCard` checks Casey’s participation and Robin’s card status, validates the score and increments Robin’s card version. The Worker writes the round JSON only if its record revision still matches. It re-reads and retries on a round revision collision, while a stale target card version is rejected.
4. The client fetches fresh state. Casey can tap either the hole circle or **Total points** to inspect Robin’s scorecard, then use **Back to scoring** to return to the same player and hole.
5. Casey selects **Finish Robin’s card**. `changeStatus` captures the reviewed card version. `confirmStatus` saves the `finish` action after review, and the app displays **Card finished. Season standings updated.** The finished card contributes to the season even if other players’ cards remain open.

## Standings and corrections

The round leaderboard orders cards by total round points. The season table aggregates points and played holes from finished cards, then ranks by points per hole. A zero-point scored hole contributes to the denominator. A qualifying round is a finished card with at least the season’s minimum played holes. Eligibility compares each player’s qualifying-round count with the season minimum.

Playing cards and withdrawn cards with recorded scores may appear in a season table, but only finished cards contribute to its aggregates. No-show and invited cards, and withdrawn cards with no scores, are omitted. Exact points-per-hole ties share a rank, and the display rounds to two decimals.

A round manager can open a finished card through its leaderboard or available history link and select a hole to correct. The server stores the editor, reason, timestamp and before/after values. The client’s next refresh recalculates displayed points from the corrected card.


## Browse a season’s rounds

Open **Season**, choose a season, then select a live or final round under **Round history**. The list starts with the newest rounds and shows each round’s players or groups and members. It includes active participants before they score and withdrawn entries with recorded scores. No-shows and unjoined invitees are omitted. From the leaderboard, choose any player or group to view its scorecard. **Back to season rounds** returns to the selected season and the same position in the list. Scorecards use their original round snapshots and standard editing permissions.

## Ambrose Stableford

A season can use Individual Stableford or Ambrose Stableford. Earlier seasons and rounds use Individual Stableford by default. Season scoring and standings formats lock after the first round. Each new round saves its course, format, group membership, round handicaps and novelty rule.

1. Choose an Ambrose season, select the players and their round handicaps, and open **Set up groups**. Name rotating groups or choose named teams from the fixed-team season. Assign every selected player to one team. Groups can have two, three or four players in the same round. A group of two can play a group of three on the same leaderboard.
2. Review each group’s handicap. Summer Cup adds the members’ round handicaps and divides by 4, 6 or 8 for teams of two, three or four respectively. It rounds to the nearest whole stroke with halves away from zero. A group of two players with handicaps 6 and 12 starts with handicap 5.
3. A player whose group is playing or finished can use **Scoring for** to mark any playing group in the round. The dropdown starts on the player’s group and keeps the selected hole when switching. Group members can finish their own shared card. The selected card’s version guards every edit. The scorecard displays gross and net strokes, handicap shots, points and the last editor. If the season enables novelties, the group shares the standard novelty allowances.
4. The round creator or an administrator can adjust group assignments before scoring. When an affected group has started scoring, an administrator reviews the proposed changes in points and season credit, enters a reason and confirms. Closed rounds retain their group assignments.
5. A group counts once on its round leaderboard. Fixed-team season standings credit each finished group card to the season team. Rotating-group season standings credit its finished result to each member once for the round. The season’s minimum holes and qualifying-round thresholds apply to both standings modes. The History screen links to a player’s finished group scorecards.

### Selected drives and play

The season’s drive minimum defaults to three per team member and can be set to two or one. New rounds snapshot the mixed-size rules, drive minimum and optional fourth-putt rule. Earlier Ambrose rounds retain the rules in their original snapshots.

Select the player whose tee shot was used on each hole. A drive contributes to the tally after the hole has a gross score or a pickup. Clearing the hole’s score also clears its selected drive. The scoring screen shows each player’s drives used, drives still needed and the team’s holes remaining. The Worker checks the quota before finishing a card and after a permitted correction to a finished card. Reassignment clears drive selections attributed to departing team members and records the change for review.

Each player tees off. The team selects the best shot and the others place their balls within one handspan of it. The team repeats that process until the ball is holed. A ball selected in a hazard is played from that same hazard. On the green, the other players putt from the selected ball’s marked position. When the optional rule is enabled, any member of a three-player team may take a fourth putt if a four-player team is also in the round. The leaderboard identifies the eligible groups. The team records gross strokes and Summer Cup ranks the competition on Stableford points. [Golf Select’s Ambrose guide](https://golfselect.com.au/armchair/format?fid=1)

[Group setup and scorecards](../ambrose-ui.js) · [Server group validation](../ambrose.mjs)
