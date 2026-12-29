# Workout editor: review and redesign plan

*Written 2026-12-28 against `8ef5548`. Status: Chris chose the whole redesign the same day. All six parts are built (DEC-055, DEC-056, DEC-058, DEC-060, DEC-061, DEC-064). Asked for on 2026-12-28: revisit the whole editor so that adjusting, rearranging and editing a workout is easier.*

**Make every edit safe first, then make the common ones one tap.** Today's worst problems are not about looks: edits can drop steps out of a workout, and nothing can be undone. Parts 1 and 2 fix that and are needed whatever happens to the design. Parts 3 to 6 are the redesign.

The flows are in [editor_redesign_mockup.html](editor_redesign_mockup.html). Open it in a browser. It is a reference for behaviour and layout, not code to copy: it has its own small parser and a short movement list.

## How it was reviewed

The live editor was driven signed out at 1440 px and at 500 px wide, the narrowest the browser used allows. `edit.ts` and `parse` were run on small invented workouts for the structural cases. Signed-in saving was read in the code only. **Not tested:** a real phone, real touch, and widths under 500 px.

## What was found

Ranked by how often it happens and what it costs. "Live" was seen in the editor, "node" came from running core, "code" was only read.

| | Problem | Seen |
|---|---|---|
| 1 | No structural edit can be undone. ✕ on a block header deletes the block and everything in it with one press. | live, code |
| 2 | Reloading loses the work, and opening another workout replaces unsaved work with no warning. | code |
| 3 | ⇥ on an ordinary step, or ⇤ on a middle step, leaves a step that nothing reads. It drops out of the workout, and only the side panel says so. | node |
| 4 | "+ block", "+ movement", "+ block" puts the second block inside the first, and ⇤ can't take it out. Two blocks in a row can't be made with the buttons. | live |
| 5 | Adding while a block header or the title is selected lands outside the block. Dropping on a block header lands after the whole block. | node |
| 6 | Every row has up to eight small buttons: about 100 for Filthy Fifty's 13 lines. | live |
| 7 | At 500 px, 3½ of a workout's 10 rows are visible, and Workouts, Save and Sign in are off to the right of the screen. | live |
| 8 | Enter after changing a number opens the full movement list. Enter in that list's search doesn't take the outlined match. | live |
| 9 | Movement suggestions fail on any amount with a unit (`400m Run`, `20cal Row`, `1min Plank`), because `movementFragment` strips only digits. | node, live |
| 10 | Nothing wraps lines in rounds or changes a block's type. That takes the syntax and several indents. | code |
| 11 | Rows drag only by a thin edge. ↓ on a block's last step and ↑ on its first do nothing. | live, node |
| 12 | Save is inside the Workouts menu, and nothing marks unsaved work. | code |

**One cause is behind 3, 4, 5 and 11.** The outline draws the parsed tree, while its buttons change indentation. The two disagree wherever `lines.ts` reads flat lines as inside a block, so a button does something other than what the screen shows. Patching each button would leave the rest. The fix is one operation that speaks in terms of the tree.

## How editing should work

- **Lines are plain until you pick one.** Tapping a line opens its controls: docked at the bottom on a phone, under the line on a computer. The line itself stays editable as text there.
- **− and + work on any number in the line**, with its unit. They come from the text and not from a list of properties, so they can't lag the grammar. That keeps the "a field per property" non-goal in [goals.md](context/goals.md).
- **Moving:** drag by the dots, with a finger or a mouse, or press Up and Down, which cross block edges. Alt with the arrow keys does the same.
- **Blocks:** Group puts the picked lines in rounds. A block's type changes in place. Ungroup takes the block away and keeps its lines. The types and extras come from `block-affordances.ts`, as today's » panel does.
- **Adding:** one Add button per block, named after it. `20 wall ball 14lb` and Enter adds that line and stays open for the next.
- **Swap** changes the movement and keeps the count and weight.
- **Undo and redo cover everything**, text edits included. A delete also shows Undo for a few seconds.
- **Text beside the blocks** on a computer, with the picked line marked in both. On a phone: Blocks and Text, with the rest in a drawer (see part 4). The text is still the document (DEC-005).
- **Save is always visible.** On an organization's workout it asks whether to save a copy or change it for everyone.

### What goes away

- The button strip and the two carets on every row, with ⇤ and ⇥. Tab still indents in the text.
- Enter opening the movement list.
- Canonicalise in the toolbar. It shows with the text, as "Tidy up".
- The body map and goals under the workout on a phone. They move to the drawer.
- Movement-set management and the admin's edit and copy icons inside the movement picker. They have a Movements window of their own (Chris, 2026-12-29).

### Which earlier choices this changes

Direction C, "Document + margin" (Chris, 2026-08-30), made Outline and Text two tabs of one pane, with Analysis and Reads as beside them. Here the text sits beside the blocks, as the first tab of the margin. The centred document stays. The reason: with the text in view, people can see what an edit did, and the syntax gets learned along the way.

## Order to build

Each part is one pull request and useful by itself. Merging publishes the apps. None needs a database change.

1. **Undo, redo and a kept draft.** *(Built 2026-12-28.)* Snapshots of `lines[]` around every edit, and a draft in the browser that survives a reload and an accidental open. Done when no single action, reload included, can lose work.
2. **Put it there.** *(Built 2026-12-28. ⇤ and ⇥ went with part 3.)* One core operation, "put this in that block at this place", that rewrites the spacing. Move, add, drop and duplicate all use it, and ⇤ and ⇥ go. Tests: for every pair of source and destination in the library workouts, the parsed tree equals the tree you asked for, and nothing is left unread. Unit-aware suggestions (problem 9) go here too.
3. **Pick a line.** *(Built 2026-12-28, with the header fitted to a phone and an Add button for each block brought forward.)* The new rows, the controls, − and +, and dragging by touch.
4. **Layout.** *(Built 2026-12-29, with tabs for Text, Analysis and Reads as on a computer and no Check tab.)* Text beside the blocks, the phone's drawer, and Save in the header.
   *Changed 2026-12-28 on Chris's ask:* on a phone, Analysis and Reads as are not a Check tab but a
   **drawer**. Closed, it is a small body map in the bottom right corner, so people see that it is
   there, with a mark when there is something to look at. A tap opens it to a third of the screen,
   and it drags up to half or down to close. The small map makes way for the picked line's tools and
   the keyboard, which use the same corner.
5. **Add and swap.** *(Built 2026-12-29.)* Typed amounts, Enter to add, and the new home for movement sets.
6. **Blocks.** *(Built 2026-12-29.)* Group, ungroup, and changing the type.

Parts 3 to 6 change the same three files, so they go one after another. Parts 3 and 4 need a try on a real phone before the merge.

## Records

The layout choice is DEC-060 in [context/decisions.md](context/decisions.md).
