import main
import pytest
from fastapi.testclient import TestClient

client = TestClient(main.app)
@pytest.fixture(autouse=True)
def no_real_ai(monkeypatch):
    # Tests must never call the real Gemini API
    monkeypatch.setattr(main, "generate_answer", lambda question, passages: None)
    monkeypatch.setattr(main, "_ip_hits", {})
    monkeypatch.setattr(main, "_global_hits", [])

FAKE_DOC = {
    "filename": "fake.pdf",
    "chunks": [
        {"chunk_id": 1, "page": 1,
         "text": "An abstract is a short summary of a research report."},
        {"chunk_id": 2, "page": 2,
         "text": "The methodology chapter describes the research design and tools."},
        {"chunk_id": 3, "page": 3,
         "text": "References list every source cited in the work."},
    ],
}


def use_fake_document(monkeypatch):
    # Put a fake document in memory for this test only (nothing is saved to disk)
    monkeypatch.setitem(main.DOCUMENTS, "test-doc", FAKE_DOC)


# --- Search logic ---

def test_tokenize_drops_short_and_common_words():
    assert main.tokenize("What is an Abstract?") == ["abstract"]


def test_best_chunk_ranks_first():
    results = main.find_chunks(FAKE_DOC, "What is an abstract?")
    assert results[0]["chunk_id"] == 1
    assert results[0]["page"] == 1


def test_no_match_gives_empty_list():
    assert main.find_chunks(FAKE_DOC, "zebra giraffe") == []


def test_only_common_words_gives_none():
    assert main.find_chunks(FAKE_DOC, "what is the") is None


# --- API endpoints ---

def test_search_returns_sources_with_pages(monkeypatch):
    use_fake_document(monkeypatch)
    response = client.post(
        "/search",
        json={"document_id": "test-doc", "question": "What is an abstract?"},
    )
    assert response.status_code == 200
    assert response.json()["results"][0]["page"] == 1


def test_ask_document_is_labelled_mock(monkeypatch):
    use_fake_document(monkeypatch)
    response = client.post(
        "/ask-document",
        json={"document_id": "test-doc", "question": "What is an abstract?"},
    )
    data = response.json()
    assert response.status_code == 200
    assert data["is_mock"] is True
    assert len(data["sources"]) >= 1


def test_ask_document_says_so_when_nothing_matches(monkeypatch):
    use_fake_document(monkeypatch)
    response = client.post(
        "/ask-document",
        json={"document_id": "test-doc", "question": "zebra giraffe"},
    )
    data = response.json()
    assert data["sources"] == []
    assert "couldn't find" in data["answer"]


def test_unknown_document_gives_404():
    response = client.post(
        "/search",
        json={"document_id": "does-not-exist", "question": "What is an abstract?"},
    )
    assert response.status_code == 404


def test_too_short_question_is_rejected(monkeypatch):
    use_fake_document(monkeypatch)
    response = client.post(
        "/search", json={"document_id": "test-doc", "question": "hi"}
    )
    assert response.status_code == 422


# --- Upload safety checks ---

def test_upload_rejects_non_pdf():
    response = client.post(
        "/upload", files={"file": ("notes.txt", b"hello", "text/plain")}
    )
    assert response.status_code == 400


def test_upload_rejects_fake_pdf(monkeypatch, tmp_path):
    # Send tmp_path so even a bug cannot write into your real data folder
    monkeypatch.setattr(main, "DATA_DIR", tmp_path)
    response = client.post(
        "/upload",
        files={"file": ("fake.pdf", b"this is not really a pdf", "application/pdf")},
    )
    assert response.status_code == 400
def test_ask_document_uses_ai_answer_when_available(monkeypatch):
    use_fake_document(monkeypatch)
    monkeypatch.setattr(
        main, "generate_answer",
        lambda question, passages: "A fake AI answer [page 1]."
    )
    response = client.post(
        "/ask-document",
        json={"document_id": "test-doc", "question": "What is an abstract?"},
    )
    data = response.json()
    assert data["is_mock"] is False
    assert data["answer"] == "A fake AI answer [page 1]."
    assert data["sources"][0]["page"] == 1

def test_rate_limit_blocks_extra_questions(monkeypatch):
    use_fake_document(monkeypatch)
    monkeypatch.setattr(main, "RATE_LIMIT_PER_IP", 1)
    body = {"document_id": "test-doc", "question": "What is an abstract?"}

    assert client.post("/ask-document", json=body).status_code == 200
    assert client.post("/ask-document", json=body).status_code == 429