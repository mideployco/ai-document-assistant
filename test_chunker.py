from chunker import clean_text, chunk_text


def test_clean_text_joins_broken_lines():
    assert clean_text("hello\nworld   again") == "hello world again"


def test_empty_text_gives_no_chunks():
    assert chunk_text("") == []


def test_short_text_gives_one_chunk():
    assert chunk_text("a short sentence") == ["a short sentence"]


def test_chunks_respect_the_size_limit():
    text = "word " * 1000
    chunks = chunk_text(text, chunk_size=800, overlap=150)
    assert len(chunks) > 1
    assert all(len(chunk) <= 800 for chunk in chunks)


def test_chunks_start_on_whole_words():
    # Every word looks like "word123", so a half-word would not start with "word"
    text = " ".join(f"word{i}" for i in range(500))
    for chunk in chunk_text(text):
        assert chunk.split()[0].startswith("word")