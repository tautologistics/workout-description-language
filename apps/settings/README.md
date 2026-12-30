# Settings

What an account chooses about itself: its handle, and who can see a new session (DEC-065). Reached by
your name at the top of the other pages, Settings in the builder's menu, and the choice on the board.

- **The handle** goes through `updateHandle` in `../shared/pocketbase.js`; the server is what says one is taken.
- **Your watch** (`#watches`) has the watches that are connected (DEC-075) and what is on them: the workouts that
  always stay, and the ten sent last (DEC-077). It shows once there is one of either.
  With neither, `#no-watch` shows the way to Garmin's store, once `../shared/watch-app.js` has an address (DEC-078).
- **Deleting the account** (`#leave`, DEC-079) asks for the handle, and then erases the account and all it owns. What
  waited in this browser to be saved to it goes too, and the rest that the browser remembers stays.
- **Who can see a new session** is `users.shareSessions`. The section stays hidden until the server has it.
