# Round 9 (2027-01-01)

Nothing was removed: `python3 tests/tools/inventory.py --compare before.json after.json` lists every plugin, tool, command, view, theme,
setting, service and saved-data key before and after, and exits 1 when one is missing.

## Starts faster, weighs less
- Plugins travel packed (gzip in one inert tag) and are unpacked after the chat is on screen. `python3 build.py --plain` still gives the readable file.
- Long chats, settings and the sidebar draw less at once. Saving copies less. The last look is applied before the first paint.
- The deployed copy can be installed and opens without a connection (`vercel/public/sw.js`, page asked for fresh first).

## Long tasks finish
- Quota or rate limit: the run waits with a countdown and goes on from the same step. Dropped answer: the rest is asked for. Too long for the model: the real limit is learned and old tool output shortened. Walking in circles: told once, then stopped.
- Continue after a stop, an error, the step limit or a closed page. Add a message while it works. **Long run** keeps going until the plan is done.
- Older messages are summarised on any provider when the chat no longer fits (`/compact`, memory meter, Settings › Long tasks).

## Models
- OpenAI's GPT-6 models use the Responses API, so they can use tools and keep their reasoning between steps.
- **Experts**: several models on one answer in one chat (relay, mixture or review) (`/experts`). When a member runs out, a free or on-device model may step in. Another paid member does so only after you say yes: a button offers it at that moment, and a switch in Experts remembers it (off at first).
- **Your own .gguf**: add from the device, a link or a Hugging Face repo; checked, kept in this browser, runs offline (`/gguf`). The on-device engine was called in an outdated way before and could not answer; it now runs wllama 4.1 (3.8 still works), also from file://.
- A chat with an on-device model is never passed to a cloud model when something fails.

## The chat
- Pictures: pick, paste, drop or take a photo. Models that cannot see get a note instead, and the answer says so.
- Edit a sent message. Every version and every retried answer stays, one tap apart.
- Sidebar: chats first (pinned, by day), search through titles and text. One searchable launcher for everything. Settings search.
- The header shows the model that will really answer; tap it to change it. Optional bottom bar on phones (Settings › Appearance).
- Message buttons and model info share one row on phones; Rewind and Fork moved next to Edit and Copy.

## Tools and safety
- `fs_edit` forgives wrong indentation, trailing spaces and line endings, never guesses between two places, and shows the closest lines on a miss. New: `fs_multi_edit` (all or nothing) and `fs_glob`. An edit that deletes text (`new: ""`) works.
- Approvals can remember one plain command or one https site (Settings › Permissions lists and removes them). Anything chained, piped or flagged still asks.
- A tool may declare `gate: args => …` and ask per call.
- MCP client: protocol headers, paging, lost sessions, time limits, Stop, resources as a tool, server prompts as slash commands.

## Nothing gets lost
- Two open tabs no longer overwrite each other: a save first merges newer chats, files and settings from the other tab (`src/js/21-sync.js`). Deletions are kept, a running chat is never touched.
- When iOS drops the storage connection in the background, it is opened again and the save repeated. If storage really fails, the notice has **Try again**.
- Backups hold the pictures too. Keys and tokens are left out of both export buttons. **Reset all data** also removes stored .gguf files and the engine.

## While it works
- The screen stays awake during long tasks, the tab title shows working / done / needs you, and a notification is available (Settings › While it works).
- A provider's other free models join the route after every first pick, because quotas are usually counted per model. Only free ones are added by themselves.
- A model that can see pictures gets one of the canvas app it just checked (Settings).
- A helper's time limit can be set (Agents) and no longer counts waiting for quota or for your approval.
- Cost view: list prices for four OpenAI GPT-6 models are filled in, as read on 2027-01-01. Change them if yours differ.
- The local bridge (Node and Python) and a stdio MCP server are now tested for real: `tests/t_bridge.py`.

## Documents
- Attach PDF, Word, Excel, PowerPoint and zip files (they were refused before). They are read inside the page (`plugins/17-documents.js`). A zip is unpacked into `/uploads`.
- Ordinary PDFs need no download. Scans, encrypted files and odd fonts use pdf.js 6.5.438 from cdn.jsdelivr.net (the CDN address itself is unverified; tested with the same npm package). Pages of a scan are attached as pictures.
- A long text goes to `/uploads`; the model gets the start and reads on from there. Text files up to 3 MB (400 KB before).
- New tools `doc_read` and `doc_create` (real .docx, .xlsx, .pptx), and `/docx` to save the last answer. Checked with python-docx, openpyxl, python-pptx and LibreOffice, not with Microsoft Office.
- Workspace files with a long type name, such as .docx, now count as binary everywhere.

## Not verified here
- No live API was called: provider replies in the tests are mocked from the published formats.
- No physical iPhone. CDN addresses were not reachable from the build machine; the wllama package itself was run for real from npm.
