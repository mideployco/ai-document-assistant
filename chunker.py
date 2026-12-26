def clean_text(text):
    # Collapse all line breaks and repeated spaces into single spaces
    return " ".join(text.split())


def chunk_text(text, chunk_size=800, overlap=150):
    chunks = []
    start = 0

    while start < len(text):
        end = min(start + chunk_size, len(text))

        # Avoid cutting a word in half: move back to the last space
        if end < len(text):
            last_space = text.rfind(" ", start, end)
            if last_space > start:
                end = last_space

        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)

        # Stop once we've reached the end of the text
        if end >= len(text):
            break

        # Step forward, but go back a little so chunks overlap
        start = max(end - overlap, start + 1)

        # If we landed in the middle of a word, move forward to the next space
        next_space = text.find(" ", start, end)
        if next_space != -1:
            start = next_space + 1

    return chunks