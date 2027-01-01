# Handoff: Forge (for ChatGPT / Codex)

Forge is a single-file, plugin-first AI agent harness. It must run from iOS Safari over file:// and also deploy to Vercel. The default endpoint is OpenRouter (`https://openrouter.ai/api/v1`).

**Read first:** `AGENT_BRIEF.md` (layout, ctx API, rules) and `changelogs/ROUND9_CHANGELOG.md` (current state and the list of unverified items).

**Build and test**
- `python3 build.py` writes `dist/ds-forge.html`.
- `python3 build.py --package` also writes `vercel/public/index.html` and `dist/forge-vercel.zip`.
- Tests are Playwright Python: `for t in tests/t_*.py; do timeout 150 python3 $t $PWD/dist/ds-forge.html; done`.
  - Every suite must print `FAILS: none`.
  - `python3 tests/tools/inventory.py <html> out.json`, then `--compare before.json after.json`, proves nothing was removed.
  - `t_gguf` runs the real on-device engine: `npm pack @wllama/wllama@4.1.0`, unpack, set `WLLAMA_DIR` to its `package/` dir.
  - `t_documents` needs python-docx, openpyxl, python-pptx and reportlab; `PDFJS_DIR` = unpacked `pdfjs-dist@6.5.438` adds the scan and password cases.
  - `t_ide_ghost` needs `npm pack monaco-editor@0.57.0`, with the path to the unpacked `package/` dir as arg 2.
- Vercel: `cd vercel && node test/run.mjs` (25 checks).

**Rules**
- Core is `src/js/*.js`; everything else is a plugin in `plugins/NN-name.js`.
- Escape all untrusted HTML.
- No fake model ids or URLs. Label anything untested "unverified".
- No horizontal scroll at 390px. Hit targets ≥40px. Feature-detect iOS APIs.
- Every feature gets an offline Sim intent plus a suggest card.
- Add or extend a `tests/t_*.py` for each change.

**How a start works now** (src/js/80-boot.js): core and shell draw first, plugins are unpacked and run in slices. `DS.whenReady` resolves when all are in; `DS._loading` is true until then.

**Storage** (src/js/21-sync.js): every save is one IndexedDB transaction that first merges what another tab saved. Change saved data through `DS.store` / `ctx.data.set` and bump `thread.updated`, or the other tab may win.

**Next priorities**
1. Try it on a real iPhone (Safari, file:// and the deployed copy): typing, drawer, pictures from the camera, a .gguf under 1 GB.
2. Verify the live endpoints with real keys: OpenRouter, OpenAI Responses (`gpt-6.2-sol`), Groq, Gemini, DeepSeek, OrcaRouter, Pollinations, past.dev, GitHub (Superagent, private repos), CDN loads (three.js, Monaco, wllama, wllama-compat for Safari).
3. Threads for the on-device engine need a cross-origin isolated page. Setting COOP/COEP on the deployed site would speed it up but blocks embedded pages in the Browser view, so it is off.
4. Lazy chunks for the Vercel build (ECC and agent-skills data) if the page should get smaller still.
