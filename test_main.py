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

# --- Agent ---

import agent
from types import SimpleNamespace as NS


class FakeClient:
    """Pretends to be Gemini: first asks to search, then answers."""
    def __init__(self, script):
        self.script, self.calls = list(script), 0
        self.interactions = self

    def create(self, **kwargs):
        self.calls += 1
        return self.script.pop(0)


def _call(name, args, cid="c1"):
    return NS(type="function_call", name=name, arguments=args, id=cid)


def test_agent_searches_then_answers(monkeypatch):
    use_fake_document(monkeypatch)
    fake = FakeClient([
        NS(id="i1", steps=[_call("search_document", {"query": "abstract"})], output_text=""),
        NS(id="i2", steps=[], output_text="An abstract is a short summary [page 1]."),
    ])
    monkeypatch.setattr(main, "get_gemini_client", lambda: fake)
    r = client.post("/ask-agent", json={"document_id": "test-doc", "question": "What is an abstract?"})
    body = r.json()
    assert r.status_code == 200 and not body["is_mock"]
    assert body["steps"][0]["tool"] == "search_document"
    assert body["sources"][0]["page"] == 1


def test_agent_read_page_tool():
    text, pages = agent.run_tool(FAKE_DOC, "read_page", {"number": 2}, main.find_chunks)
    assert pages == [2] and "methodology" in text
    assert agent.run_tool(FAKE_DOC, "read_page", {"number": 99}, main.find_chunks)[1] == []
    assert "unknown" in agent.run_tool(FAKE_DOC, "delete_all", {}, main.find_chunks)[0]


def test_agent_stops_at_step_cap(monkeypatch):
    use_fake_document(monkeypatch)
    looping = [NS(id=f"i{n}", steps=[_call("search_document", {"query": "abstract"})], output_text="")
               for n in range(20)]
    fake = FakeClient(looping)
    monkeypatch.setattr(main, "get_gemini_client", lambda: fake)
    r = client.post("/ask-agent", json={"document_id": "test-doc", "question": "What is an abstract?"})
    assert r.json()["is_mock"] is True
    assert fake.calls <= agent.MAX_STEPS + 2


def test_agent_rate_limit(monkeypatch):
    use_fake_document(monkeypatch)
    monkeypatch.setattr(main, "get_gemini_client", lambda: None)
    monkeypatch.setattr(agent, "_agent_ip_hits", {})
    monkeypatch.setattr(agent, "_agent_global_hits", [])
    codes = [client.post("/ask-agent", json={"document_id": "test-doc", "question": "What is an abstract?"}).status_code
             for _ in range(agent.AGENT_LIMIT_PER_IP + 1)]
    assert codes[-1] == 429


def test_agent_sources_only_cited_pages(monkeypatch):
    use_fake_document(monkeypatch)
    fake = FakeClient([
        NS(id="i1", steps=[_call("search_document", {"query": "abstract"}),
                           _call("read_page", {"number": 3}, "c2")], output_text=""),
        NS(id="i2", steps=[], output_text="An abstract is a short summary [page 1]."),
    ])
    monkeypatch.setattr(main, "get_gemini_client", lambda: fake)
    body = client.post("/ask-agent", json={"document_id": "test-doc", "question": "What is an abstract?"}).json()
    assert [s["page"] for s in body["sources"]] == [1]


def test_agent_answers_when_cap_reached(monkeypatch):
    use_fake_document(monkeypatch)
    script = [NS(id=f"i{n}", steps=[_call("search_document", {"query": "abstract"})], output_text="")
              for n in range(agent.MAX_STEPS + 1)]
    script.append(NS(id="final", steps=[], output_text="An abstract is a summary [page 1]."))
    monkeypatch.setattr(main, "get_gemini_client", lambda: FakeClient(script))
    body = client.post("/ask-agent", json={"document_id": "test-doc", "question": "What is an abstract?"}).json()
    assert body["is_mock"] is False and "abstract" in body["answer"]
