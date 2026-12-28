# AI Document Assistant

Upload a PDF, ask a question, and get a short answer written by an LLM from the most relevant passages, with clickable page citations.

**Live demo:** https://ai-document-assistant-u8vm.onrender.com/app

The demo runs on a free server, so the first load after a quiet period can take up to a minute. Uploaded documents are temporary on the server, and relevant passages are sent to Google's Gemini API (free tier, where Google may use content to improve its products), so please don't upload private or sensitive documents. PDFs and chats are also saved in this browser only; use the `×` in the sidebar to remove them.

## Interface
- **Three-pane layout**: Collapsible sidebar, live PDF preview panel, and chat panel.
- **Document library & recent chats**: Upload via drag-and-drop or **+ New document**, switch between uploaded PDFs and recent chats, and remove items with `×`.
- **PDF preview & citations**: Renders PDFs in the browser using vendored PDF.js (including legacy builds for older Safari), with page/zoom controls and clickable `p. N` chips and source cards that jump to the cited page.
- **Dark mode**: System-aware light/dark toggle (`static/theme.js`) that persists across reloads while keeping the chat box, source cards, and buttons readable.
- **Mobile layout**: Stacked panels, sticky chat composer, persistent privacy notice, and a **Library** button to open and close the document list.

## How it works
1. **Upload**: a PDF is validated (PDF only, 10 MB max) and its text is extracted with `pypdf`.
2. **Chunk**: the text is cleaned and split into overlapping chunks that remember their page number.
3. **Retrieve**: your question is matched against the chunks with BM25 keyword ranking, and the top 3 passages are selected.
4. **Answer**: the passages and question are sent to Gemini (`gemini-3.5-flash-lite`), which is instructed to answer only from them and cite pages like `[page 3]`.
5. **Show sources**: the page and a preview of each passage used are shown next to the answer, linked to the PDF viewer.

If the AI is unavailable or rate-limited, the app falls back to a clearly labelled mock answer instead of failing.

## Safety and cost controls
- Upload checks for file type, file size and unreadable files
- The model is told to treat PDF text as untrusted data, not instructions
- Per-visitor (10/hour) and global (200/day) limits on AI questions
- Only the newest 20 documents are kept
- The API key lives in environment variables and is never committed

## Limitations
- Search is keyword-based (BM25), so it can miss answers phrased with different words (for example, ranking table-of-contents pages ahead of body sections). Embeddings or agentic re-search would improve this.
- Documents are stored as JSON files on the server, with no accounts or server-side conversation history; client-side library and chat entries are saved in this browser only.
- Scanned PDFs without selectable text are not supported (no OCR).

## Run it locally
```bash
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
echo "GEMINI_API_KEY=your_key_here" > .env
uvicorn main:app --reload