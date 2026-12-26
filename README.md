# AI Document Assistant

Upload a PDF, ask a question, and get a short answer written by an LLM from the most relevant passages, with page citations.

**Live demo:** https://ai-document-assistant-u8vm.onrender.com/app

The demo runs on a free server, so the first load after a quiet period can take up to a minute. Uploaded documents are temporary, and relevant passages are sent to Google's Gemini API (free tier), so please don't upload private documents.

## How it works
1. **Upload**: a PDF is validated (PDF only, 10 MB max) and its text is extracted with `pypdf`.
2. **Chunk**: the text is cleaned and split into overlapping chunks that remember their page number.
3. **Retrieve**: your question is matched against the chunks with BM25 keyword ranking, and the top 3 passages are selected.
4. **Answer**: the passages and question are sent to Gemini (`gemini-3.5-flash-lite`), which is instructed to answer only from them and cite pages like `[page 3]`.
5. **Show sources**: the page and a preview of each passage used are shown next to the answer.

If the AI is unavailable or rate-limited, the app falls back to a clearly labelled mock answer instead of failing.

## Safety and cost controls
- Upload checks for file type, file size and unreadable files
- The model is told to treat PDF text as untrusted data, not instructions
- Per-visitor (10/hour) and global (200/day) limits on AI questions
- Only the newest 20 documents are kept
- The API key lives in environment variables and is never committed

## Limitations
- Search is keyword-based (BM25), so it can miss answers phrased with different words. Embeddings would improve this.
- Documents are stored as JSON files on the server, with no accounts or conversation history.
- Scanned PDFs without selectable text are not supported (no OCR).

## Run it locally
```bash
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
echo "GEMINI_API_KEY=your_key_here" > .env
uvicorn main:app --reload
```
Open http://127.0.0.1:8000/app. API docs are at http://127.0.0.1:8000/docs. Without a key, the app still runs and returns the mock answer.

## Run the tests
```bash
python -m pip install pytest httpx
python -m pytest test_chunker.py test_main.py -v
```
The tests never call the real AI API.

## Endpoints
| Method | Path | Purpose |
|--------|------|---------|
| POST | `/upload` | Upload a PDF, returns a `document_id` |
| POST | `/search` | Top matching passages for a question |
| POST | `/ask-document` | AI answer plus page-numbered sources |
| GET | `/app` | Web interface |

## Tech
Python 3.12, FastAPI, pypdf, Google Gemini API, pytest, deployed on Render.