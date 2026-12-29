# Settings

What an account chooses about itself: its handle, and who can see a new session (DEC-065). Reached by
your name at the top of the other pages, Settings in the builder's menu, and the choice on the board.

- **The handle** goes through `updateHandle` in `../shared/pocketbase.js`; the server is what says one is taken.
- **Who can see a new session** is `users.shareSessions`. The section stays hidden until the server has it.
