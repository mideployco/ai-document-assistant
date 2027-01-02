const $ = (id) => document.getElementById(id);

const LIB_KEY = "docassistant.library.v1";
const MAX_LIBRARY = 20;
const MAX_MESSAGES = 60;

const WELCOME_NEW = "Upload a PDF on the left, then ask me anything about it. Answers include page citations.";
const WELCOME_READY = "Your document is ready. Ask me anything about it, and I will cite the pages I used.";

const dropZone = $("dropZone");
const fileInput = $("fileInput");
const uploadStatus = $("uploadStatus");
const docCard = $("docCard");
const messages = $("messages");
const questionInput = $("question");
const sendBtn = $("sendBtn");
const docList = $("docList");
const chatList = $("chatList");

/* ---------- Library (kept in this browser only) ---------- */

function loadLibrary() {
  try {
    const raw = localStorage.getItem(LIB_KEY);
    const data = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(data)) return [];
    return data.filter(
      (e) => e && typeof e.key === "string" && typeof e.documentId === "string" && typeof e.name === "string"
    ).map((e) => ({ ...e, messages: Array.isArray(e.messages) ? e.messages : [] }));
  } catch (error) {
    return [];
  }
}

function saveLibrary() {
  try {
    localStorage.setItem(LIB_KEY, JSON.stringify(library));
  } catch (error) {
    console.warn("Could not save the library in this browser:", error);
  }
}

let library = loadLibrary();
let activeKey = null;

function newKey() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function activeEntry() {
  return library.find((e) => e.key === activeKey) || null;
}

/* ---------- PDF copies in IndexedDB ---------- */

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const request = indexedDB.open("docassistant", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pdfs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("pdfs", mode);
    const request = action(tx.objectStore("pdfs"));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

const savePdf = (key, file) => withStore("readwrite", (store) => store.put(file, key));
const getPdf = (key) => withStore("readonly", (store) => store.get(key));
const deletePdf = (key) => withStore("readwrite", (store) => store.delete(key));

/* ---------- Small UI helpers ---------- */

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

function shorten(text, max) {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

function scrollChat() {
  messages.scrollTop = messages.scrollHeight;
}

/* ---------- Drawing messages ---------- */

function flashSource(wrap, page) {
  const card = wrap.querySelector(`.source[data-page="${page}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  card.classList.add("flash");
  setTimeout(() => card.classList.remove("flash"), 1400);
}

function appendWithCitations(bubble, text, wrap) {
  // Turn "[page 3]" into clickable chips, and keep everything else as plain text
  text.split(/(\[page\s*\d+\])/i).forEach((part) => {
    const match = part.match(/^\[page\s*(\d+)\]$/i);
    if (match) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "cite";
      chip.textContent = `p. ${match[1]}`;
      chip.addEventListener("click", () => {
        flashSource(wrap, match[1]);
        if (window.pdfViewer) window.pdfViewer.goTo(Number(match[1]));
      });
      bubble.appendChild(chip);
    } else if (part) {
      bubble.appendChild(document.createTextNode(part));
    }
  });
}

function buildSources(sources) {
  const box = document.createElement("div");
  box.className = "sources";
  sources.forEach((source) => {
    const card = document.createElement("div");
    card.className = "source";
    card.dataset.page = source.page;
    card.title = "Show this page in the document";
    const label = document.createElement("b");
    label.textContent = `Page ${source.page}: `;
    card.appendChild(label);
    card.appendChild(document.createTextNode(`${source.preview}...`));
    card.addEventListener("click", () => {
      if (window.pdfViewer) window.pdfViewer.goTo(Number(source.page));
    });
    box.appendChild(card);
  });
  return box;
}

function renderMessage(msg) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${msg.role}`;

  if (msg.mock) {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = "Mock answer (the AI is unavailable right now)";
    wrap.appendChild(tag);
  }

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (msg.role === "assistant") {
    appendWithCitations(bubble, msg.text, wrap);
  } else {
    bubble.textContent = msg.text;
  }
  wrap.appendChild(bubble);

  if (msg.steps && msg.steps.length > 0) {
    const trace = document.createElement("details");
    trace.className = "trace";
    const title = document.createElement("summary");
    title.textContent = `Agent used ${msg.steps.length} tool call${msg.steps.length > 1 ? "s" : ""}`;
    trace.appendChild(title);
    msg.steps.forEach((step) => {
      const line = document.createElement("div");
      const arg = step.input.query !== undefined ? `"${step.input.query}"` : `page ${step.input.number}`;
      line.textContent = `${step.tool}(${arg})`;
      trace.appendChild(line);
    });
    wrap.appendChild(trace);
  }

  if (msg.sources && msg.sources.length > 0) {
    wrap.appendChild(buildSources(msg.sources));
  }
  return wrap;
}

function renderChat(entry) {
  messages.textContent = "";
  messages.appendChild(renderMessage({ role: "assistant", text: WELCOME_READY }));
  entry.messages.forEach((msg) => messages.appendChild(renderMessage(msg)));
  scrollChat();
}

/* ---------- Sidebar ---------- */

function emptyItem(text) {
  const li = document.createElement("li");
  li.className = "empty";
  li.textContent = text;
  return li;
}

function buildItem(entry, title, sub, withDelete) {
  const li = document.createElement("li");
  li.className = "item" + (entry.key === activeKey ? " active" : "");

  const main = document.createElement("button");
  main.type = "button";
  main.className = "item-main";
  const name = document.createElement("span");
  name.className = "item-name";
  name.textContent = title;
  const meta = document.createElement("span");
  meta.className = "item-sub";
  meta.textContent = sub;
  main.appendChild(name);
  main.appendChild(meta);
  main.addEventListener("click", () => activate(entry));
  li.appendChild(main);

  if (withDelete) {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "item-del";
    del.textContent = "×";
    del.title = "Remove from this browser";
    del.setAttribute("aria-label", `Remove ${entry.name}`);
    del.addEventListener("click", () => deleteEntry(entry));
    li.appendChild(del);
  }
  return li;
}

function renderSidebar() {
  docList.textContent = "";
  if (library.length === 0) {
    docList.appendChild(emptyItem("No documents yet"));
  }
  library.forEach((entry) =>
    docList.appendChild(buildItem(entry, entry.name, `${entry.pages} pages`, true))
  );

  chatList.textContent = "";
  const chats = library
    .filter((e) => e.messages.length > 0)
    .sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0))
    .slice(0, 8);
  if (chats.length === 0) {
    chatList.appendChild(emptyItem("No conversations yet"));
  }
  chats.forEach((entry) => {
    const lastQuestion = [...entry.messages].reverse().find((m) => m.role === "user");
    const title = shorten(lastQuestion ? lastQuestion.text : entry.name, 42);
    chatList.appendChild(buildItem(entry, title, entry.name, false));
  });
}

/* ---------- Opening and resetting ---------- */

function showEntry(entry) {
  $("docName").textContent = entry.name;
  $("docMeta").textContent = `${entry.pages} pages · ${entry.chunks} passages indexed`;
  dropZone.hidden = true;
  docCard.hidden = false;
  setStatus("");
}

async function activate(entry, freshFile = null) {
  activeKey = entry.key;
  showEntry(entry);
  renderChat(entry);
  setReady(true);
  renderSidebar();
  if (!window.pdfViewer) return;

  let file = freshFile;
  if (!file) {
    try { file = await getPdf(entry.key); } catch (error) { file = null; }
  }
  if (activeKey !== entry.key) return; // the visitor opened something else meanwhile

  if (file) {
    window.pdfViewer.load(file);
  } else {
    window.pdfViewer.close();
    $("docMeta").textContent += " · preview not saved in this browser";
  }
}

function resetToNew() {
  activeKey = null;
  fileInput.value = "";
  docCard.hidden = true;
  dropZone.hidden = false;
  setStatus("");
  messages.textContent = "";
  messages.appendChild(renderMessage({ role: "assistant", text: WELCOME_NEW }));
  setReady(false);
  if (window.pdfViewer) window.pdfViewer.close();
  renderSidebar();
}

function deleteEntry(entry) {
  if (!confirm(`Remove "${entry.name}" and its chat from this browser?`)) return;
  library = library.filter((e) => e.key !== entry.key);
  deletePdf(entry.key).catch(() => {});
  saveLibrary();
  if (entry.key === activeKey) {
    resetToNew();
  } else {
    renderSidebar();
  }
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

    const entry = {
      key: newKey(),
      documentId: data.document_id,
      name: data.filename,
      pages: data.page_count,
      chunks: data.chunk_count,
      addedAt: Date.now(),
      lastActive: Date.now(),
      messages: [],
    };
    library.unshift(entry);
    while (library.length > MAX_LIBRARY) {
      const oldest = library.pop();
      deletePdf(oldest.key).catch(() => {});
    }
    saveLibrary();
    try {
      await savePdf(entry.key, file);
    } catch (error) {
      console.warn("Could not keep a copy of the PDF in this browser:", error);
    }

    await activate(entry, file);
    questionInput.focus();
  } catch (error) {
    setStatus(error.message, true);
  }
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  uploadFile(file);
});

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

function postAsk(documentId, question) {
  const agentBox = document.getElementById("agentMode");
  const url = agentBox && agentBox.checked ? "/ask-agent" : "/ask-document";
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ document_id: documentId, question: question }),
  });
}

// If the server forgot the document (for example after a restart), upload the saved copy again
async function reupload(entry) {
  let blob = null;
  try { blob = await getPdf(entry.key); } catch (error) { blob = null; }
  if (!blob) return false;

  const formData = new FormData();
  formData.append("file", new File([blob], entry.name, { type: "application/pdf" }));
  try {
    const response = await fetch("/upload", { method: "POST", body: formData });
    if (!response.ok) return false;
    const data = await response.json();
    entry.documentId = data.document_id;
    saveLibrary();
    return true;
  } catch (error) {
    return false;
  }
}

async function ask() {
  const entry = activeEntry();
  if (!entry) return;

  const question = questionInput.value.trim();
  if (question.length < 5) {
    messages.appendChild(renderMessage({ role: "error", text: "Please type a longer question." }));
    scrollChat();
    return;
  }

  messages.appendChild(renderMessage({ role: "user", text: question }));
  questionInput.value = "";
  sendBtn.disabled = true;
  const pending = renderMessage({ role: "assistant", text: "Thinking..." });
  messages.appendChild(pending);
  scrollChat();

  try {
    let response = await postAsk(entry.documentId, question);
    if (response.status === 404 && (await reupload(entry))) {
      response = await postAsk(entry.documentId, question);
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Request failed.");

    const answer = {
      role: "assistant",
      text: data.answer,
      sources: data.sources || [],
      mock: Boolean(data.is_mock),
      steps: data.steps || [],
    };
    pending.replaceWith(renderMessage(answer));

    entry.messages.push({ role: "user", text: question }, answer);
    entry.messages = entry.messages.slice(-MAX_MESSAGES);
    entry.lastActive = Date.now();
    saveLibrary();
    renderSidebar();
  } catch (error) {
    pending.replaceWith(renderMessage({ role: "error", text: error.message }));
  } finally {
    sendBtn.disabled = false;
    scrollChat();
  }
}

sendBtn.addEventListener("click", ask);
questionInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    ask();
  }
});

$("newDocBtn").addEventListener("click", resetToNew);

resetToNew();
