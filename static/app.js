const $ = (id) => document.getElementById(id);

let documentId = null;

const dropZone = $("dropZone");
const fileInput = $("fileInput");
const uploadStatus = $("uploadStatus");
const docCard = $("docCard");
const messages = $("messages");
const questionInput = $("question");
const sendBtn = $("sendBtn");

function setReady(isReady) {
  questionInput.disabled = !isReady;
  sendBtn.disabled = !isReady;
  questionInput.placeholder = isReady
    ? "Ask a question about your document"
    : "Upload a PDF to start";
}

function setStatus(text, isError = false) {
  uploadStatus.textContent = text;
  uploadStatus.className = isError ? "status error" : "status";
}

/* ---------- Chat helpers ---------- */

function addMessage(role, text) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  wrap.appendChild(bubble);
  messages.appendChild(wrap);
  messages.scrollTop = messages.scrollHeight;
  return wrap;
}

function flashSource(wrap, page) {
  const card = wrap.querySelector(`.source[data-page="${page}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  card.classList.add("flash");
  setTimeout(() => card.classList.remove("flash"), 1400);
}

function fillAnswer(wrap, text) {
  const bubble = wrap.querySelector(".bubble");
  bubble.textContent = "";
  // Turn "[page 3]" into clickable chips, and keep everything else as plain text
  text.split(/(\[page\s*\d+\])/i).forEach((part) => {
    const match = part.match(/^\[page\s*(\d+)\]$/i);
    if (match) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "cite";
      chip.textContent = `p. ${match[1]}`;
      chip.addEventListener("click", () => flashSource(wrap, match[1]));
      bubble.appendChild(chip);
    } else if (part) {
      bubble.appendChild(document.createTextNode(part));
    }
  });
}

function addSources(wrap, sources) {
  if (!sources || sources.length === 0) return;
  const box = document.createElement("div");
  box.className = "sources";
  sources.forEach((source) => {
    const card = document.createElement("div");
    card.className = "source";
    card.dataset.page = source.page;
    const label = document.createElement("b");
    label.textContent = `Page ${source.page}: `;
    card.appendChild(label);
    card.appendChild(document.createTextNode(`${source.preview}...`));
    box.appendChild(card);
  });
  wrap.appendChild(box);
}

/* ---------- Upload ---------- */

async function uploadFile(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    setStatus("Please choose a PDF file.", true);
    return;
  }

  const formData = new FormData();
  formData.append("file", file);
  setStatus("Uploading...");

  try {
    const response = await fetch("/upload", { method: "POST", body: formData });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Upload failed.");

    documentId = data.document_id;
    $("docName").textContent = data.filename;
    $("docMeta").textContent = `${data.page_count} pages · ${data.chunk_count} passages indexed`;
    dropZone.hidden = true;
    docCard.hidden = false;
    setStatus("");
    messages.textContent = "";
    addMessage("assistant", "Your document is ready. Ask me anything about it, and I will cite the pages I used.");
    setReady(true);
    questionInput.focus();
  } catch (error) {
    setStatus(error.message, true);
  }
}

fileInput.addEventListener("change", () => uploadFile(fileInput.files[0]));

["dragenter", "dragover"].forEach((name) =>
  dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    dropZone.classList.add("dragover");
  })
);
["dragleave", "drop"].forEach((name) =>
  dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragover");
  })
);
dropZone.addEventListener("drop", (event) => uploadFile(event.dataTransfer.files[0]));

/* ---------- Ask ---------- */

async function ask() {
  const question = questionInput.value.trim();
  if (!documentId) return;
  if (question.length < 5) {
    addMessage("error", "Please type a longer question.");
    return;
  }

  addMessage("user", question);
  questionInput.value = "";
  sendBtn.disabled = true;
  const pending = addMessage("assistant", "Thinking...");

  try {
    const response = await fetch("/ask-document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document_id: documentId, question: question }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Request failed.");

    if (data.is_mock) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Mock answer (the AI is unavailable right now)";
      pending.insertBefore(tag, pending.firstChild);
    }
    fillAnswer(pending, data.answer);
    addSources(pending, data.sources);
  } catch (error) {
    pending.className = "msg error";
    pending.querySelector(".bubble").textContent = error.message;
  } finally {
    sendBtn.disabled = false;
    messages.scrollTop = messages.scrollHeight;
  }
}

sendBtn.addEventListener("click", ask);
questionInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    ask();
  }
});

/* ---------- New document ---------- */

$("newDocBtn").addEventListener("click", () => {
  documentId = null;
  fileInput.value = "";
  docCard.hidden = true;
  dropZone.hidden = false;
  setStatus("");
  messages.textContent = "";
  setReady(false);
});

setReady(false);
addMessage("assistant", "Upload a PDF on the left, then ask me anything about it. Answers include page citations.");
