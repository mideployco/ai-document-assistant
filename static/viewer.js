const canvas = document.getElementById("pdfCanvas");
const scroller = document.getElementById("pdfScroll");
const pageLabel = document.getElementById("pageLabel");
const zoomLabel = document.getElementById("zoomLabel");
const prevBtn = document.getElementById("prevPage");
const nextBtn = document.getElementById("nextPage");
const zoomInBtn = document.getElementById("zoomIn");
const zoomOutBtn = document.getElementById("zoomOut");

let pdfjsLib = null;

// Load pdf.js inside try/catch so an unsupported browser doesn't break the page
const CANDIDATES = [
  "/static/vendor/pdfjs/pdf.mjs",
  "/static/vendor/pdfjs/pdf.min.mjs",
];
for (const url of CANDIDATES) {
  try {
    pdfjsLib = await import(url);
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/static/vendor/pdfjs/pdf.worker.min.mjs";
    break;
  } catch (error) {
    console.warn(`pdf.js could not start from ${url}:`, error);
    pdfjsLib = null;
  }
}

let loadingTask = null;
let pdfDoc = null;
let currentPage = 1;
let zoom = 1;
let renderTask = null;
let renderToken = 0;
let loadToken = 0;

function updateControls() {
  const total = pdfDoc ? pdfDoc.numPages : 0;
  pageLabel.textContent = total ? `Page ${currentPage} / ${total}` : "Page - / -";
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  prevBtn.disabled = !pdfDoc || currentPage <= 1;
  nextBtn.disabled = !pdfDoc || currentPage >= total;
  zoomOutBtn.disabled = !pdfDoc || zoom <= 0.5;
  zoomInBtn.disabled = !pdfDoc || zoom >= 3;
}

function showMessage(text) {
  canvas.hidden = true;
  let note = scroller.querySelector(".pdf-msg");
  if (!note) {
    note = document.createElement("div");
    note.className = "pdf-msg";
    scroller.appendChild(note);
  }
  note.textContent = text;
}

function clearMessage() {
  const note = scroller.querySelector(".pdf-msg");
  if (note) note.remove();
  canvas.hidden = false;
}

function releaseDocument() {
  const task = loadingTask;
  const doc = pdfDoc;
  loadingTask = null;
  pdfDoc = null;
  try {
    if (task && typeof task.destroy === "function") {
      Promise.resolve(task.destroy()).catch(() => {});
    } else if (doc && typeof doc.destroy === "function") {
      Promise.resolve(doc.destroy()).catch(() => {});
    }
  } catch (error) {
    /* nothing to release */
  }
}

async function render() {
  if (!pdfDoc) return;
  const token = ++renderToken;

  // Stop any render that is still running before touching the canvas
  if (renderTask) {
    try { renderTask.cancel(); } catch (e) { /* already finished */ }
    try { await renderTask.promise; } catch (e) { /* cancelled */ }
    renderTask = null;
  }
  if (token !== renderToken || !pdfDoc) return;

  const page = await pdfDoc.getPage(currentPage);
  if (token !== renderToken) return;

  // Fit the page to the panel width, then apply zoom and screen sharpness
  const ratio = window.devicePixelRatio || 1;
  const natural = page.getViewport({ scale: 1 });
  const fit = Math.max(scroller.clientWidth - 4, 200) / natural.width;
  const viewport = page.getViewport({ scale: fit * zoom * ratio });

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
  canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;

  renderTask = page.render({ canvas, viewport });
  try {
    await renderTask.promise;
  } catch (error) {
    if (error && error.name === "RenderingCancelledException") return;
    console.error("Could not render PDF page:", error);
    showMessage("Could not draw this page. The document can still be searched.");
  }
  updateControls();
}

async function load(file) {
  close();
  if (!pdfjsLib) {
    showMessage("The page preview needs a newer browser. Questions and page citations still work.");
    updateControls();
    return;
  }
  const mine = ++loadToken;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjsLib.getDocument({ data });
    const doc = await task.promise;
    if (mine !== loadToken) {
      // The visitor opened something else while this was loading
      try { task.destroy(); } catch (e) { /* ignore */ }
      return;
    }
    loadingTask = task;
    pdfDoc = doc;
    currentPage = 1;
    zoom = 1;
    clearMessage();
    scroller.scrollTop = 0;
    await render();
  } catch (error) {
    if (mine !== loadToken) return;
    console.error("Could not open PDF for preview:", error);
    releaseDocument();
    showMessage("Preview unavailable. The document can still be searched.");
  }
  updateControls();
}

function goTo(page) {
  if (!pdfDoc) return;
  const target = Math.min(Math.max(Number(page) || 1, 1), pdfDoc.numPages);
  currentPage = target;
  scroller.scrollTop = 0;
  updateControls();
  render();
}

function close() {
  loadToken++;
  renderToken++;
  if (renderTask) {
    try { renderTask.cancel(); } catch (e) { /* already finished */ }
    renderTask = null;
  }
  releaseDocument();
  currentPage = 1;
  zoom = 1;
  clearMessage();
  updateControls();
}

prevBtn.addEventListener("click", () => goTo(currentPage - 1));
nextBtn.addEventListener("click", () => goTo(currentPage + 1));
zoomInBtn.addEventListener("click", () => { zoom = Math.min(zoom + 0.25, 3); updateControls(); render(); });
zoomOutBtn.addEventListener("click", () => { zoom = Math.max(zoom - 0.25, 0.5); updateControls(); render(); });
window.addEventListener("resize", () => render());

window.pdfViewer = { load, goTo, close };
updateControls();
