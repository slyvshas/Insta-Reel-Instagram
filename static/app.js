// ── Single ──────────────────────────────────────────────
const form = document.getElementById("transcript-form");
const reelInput = document.getElementById("reel-url");
const submitBtn = document.getElementById("submit-btn");
const statusBox = document.getElementById("status");
const resultPanel = document.getElementById("result-panel");
const transcriptOutput = document.getElementById("transcript-output");
const segmentsList = document.getElementById("segments");
const meta = document.getElementById("meta");
const copyBtn = document.getElementById("copy-btn");

// ── Bulk ─────────────────────────────────────────────────
const bulkForm = document.getElementById("bulk-form");
const bulkUrlsInput = document.getElementById("bulk-urls");
const bulkSubmitBtn = document.getElementById("bulk-submit-btn");
const bulkStatus = document.getElementById("bulk-status");
const bulkResults = document.getElementById("bulk-results");
const bulkCopyAllBtn = document.getElementById("bulk-copy-all-btn");

// ── Tabs ─────────────────────────────────────────────────
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => {
      t.classList.remove("active");
      t.setAttribute("aria-selected", "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));

    tab.classList.add("active");
    tab.setAttribute("aria-selected", "true");
    document.getElementById("tab-" + tab.dataset.tab).classList.remove("hidden");
  });
});

function setStatus(type, message) {
  statusBox.classList.remove("hidden", "ok", "error");
  statusBox.classList.add(type);
  statusBox.textContent = message;
}

function hideStatus() {
  statusBox.classList.add("hidden");
}

function formatSeconds(value) {
  const total = Math.max(0, Math.round(value));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function renderSegments(segments) {
  segmentsList.innerHTML = "";

  if (!Array.isArray(segments) || segments.length === 0) {
    const item = document.createElement("li");
    item.textContent = "No timestamped segments available.";
    segmentsList.appendChild(item);
    return;
  }

  for (const segment of segments) {
    const item = document.createElement("li");

    const time = document.createElement("span");
    time.className = "time";
    time.textContent = `${formatSeconds(segment.start)} - ${formatSeconds(segment.end)}`;

    const text = document.createElement("span");
    text.textContent = segment.text;

    item.appendChild(time);
    item.appendChild(text);
    segmentsList.appendChild(item);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const url = reelInput.value.trim();
  if (!url) {
    setStatus("error", "Please paste a Reel URL first.");
    return;
  }

  submitBtn.disabled = true;
  setStatus("ok", "Working... downloading audio and generating transcript.");

  try {
    const fd = new FormData();
    fd.append("url", url);
    const cookiesFile = document.getElementById("single-cookies")?.files[0];
    if (cookiesFile) fd.append("cookies", cookiesFile);

    const response = await fetch("/api/transcript", { method: "POST", body: fd });

    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "Unable to generate transcript.");
    }

    transcriptOutput.textContent = payload.transcript;
    meta.textContent = `Detected language: ${payload.language || "unknown"} | ${payload.segments?.length || 0} segments`;
    renderSegments(payload.segments || []);

    resultPanel.classList.remove("hidden");
    setStatus("ok", "Transcript ready.");
  } catch (error) {
    setStatus("error", error.message || "Request failed.");
    resultPanel.classList.add("hidden");
  } finally {
    submitBtn.disabled = false;
  }
});

copyBtn.addEventListener("click", async () => {
  const value = transcriptOutput.textContent.trim();
  if (!value) {
    setStatus("error", "No transcript to copy yet.");
    return;
  }

  try {
    await navigator.clipboard.writeText(value);
    setStatus("ok", "Transcript copied to clipboard.");
  } catch (_error) {
    setStatus("error", "Clipboard copy failed in this browser.");
  }
});

// ── Cookies file label update ─────────────────────────────
function wireFileLabel(inputId, labelId) {
  const input = document.getElementById(inputId);
  const label = document.getElementById(labelId);
  if (!input || !label) return;
  input.addEventListener("change", () => {
    label.textContent = input.files[0]?.name || "Choose cookies.txt\u2026";
  });
}
wireFileLabel("single-cookies", "single-cookies-name");
wireFileLabel("bulk-cookies", "bulk-cookies-name");

reelInput.addEventListener("input", () => {
  if (!statusBox.classList.contains("hidden")) {
    hideStatus();
  }
});

// ── Bulk logic ────────────────────────────────────────────
const bulkTranscripts = [];

function setBulkStatus(type, message) {
  bulkStatus.classList.remove("hidden", "ok", "error");
  bulkStatus.classList.add(type);
  bulkStatus.textContent = message;
}

function addBulkItem(url, index) {
  const li = document.createElement("li");
  li.className = "bulk-item pending";
  li.id = `bulk-item-${index}`;

  const urlEl = document.createElement("div");
  urlEl.className = "bulk-item-url";
  urlEl.textContent = url;

  const badge = document.createElement("div");
  badge.className = "bulk-item-badge";
  badge.textContent = "Processing...";

  li.appendChild(urlEl);
  li.appendChild(badge);
  bulkResults.appendChild(li);
}

function updateBulkItem(result) {
  const li = document.getElementById(`bulk-item-${result.index}`);
  if (!li) return;

  li.className = "bulk-item " + result.status;
  li.querySelector(".bulk-item-badge").textContent =
    result.status === "ok" ? `Done · ${result.language}` : "Failed";

  if (result.status === "ok") {
    const text = document.createElement("div");
    text.className = "bulk-item-text";
    text.textContent = result.transcript;

    const metaEl = document.createElement("div");
    metaEl.className = "bulk-item-meta";
    metaEl.textContent = `${result.segments?.length || 0} segments`;

    li.appendChild(text);
    li.appendChild(metaEl);
    bulkTranscripts[result.index] = { url: result.url, transcript: result.transcript };
  } else {
    const errEl = document.createElement("div");
    errEl.className = "bulk-item-text";
    errEl.style.color = "var(--err)";
    errEl.textContent = result.error || "Unknown error.";
    li.appendChild(errEl);
  }
}

bulkForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const raw = bulkUrlsInput.value.trim();
  if (!raw) {
    setBulkStatus("error", "Paste at least one URL.");
    return;
  }

  const urls = raw.split("\n").map((u) => u.trim()).filter(Boolean);
  if (urls.length > 20) {
    setBulkStatus("error", "Maximum 20 URLs per batch.");
    return;
  }

  // Reset
  bulkResults.innerHTML = "";
  bulkTranscripts.length = 0;
  bulkCopyAllBtn.classList.add("hidden");
  bulkSubmitBtn.disabled = true;
  setBulkStatus("ok", `Starting ${urls.length} transcription${urls.length > 1 ? "s" : ""}...`);

  // Pre-render pending items
  urls.forEach((url, i) => addBulkItem(url, i));

  try {
    const fd = new FormData();
    fd.append("urls", urls.join("\n"));
    const cookiesFile = document.getElementById("bulk-cookies")?.files[0];
    if (cookiesFile) fd.append("cookies", cookiesFile);

    const response = await fetch("/api/transcript/bulk", {
      method: "POST",
      body: fd,
    });

    if (!response.ok) {
      const payload = await response.json();
      throw new Error(payload.error || "Bulk request failed.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let doneCount = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const result = JSON.parse(line);
          updateBulkItem(result);
          doneCount++;
          setBulkStatus("ok", `${doneCount} / ${urls.length} done...`);
        } catch (_) {}
      }
    }

    const okCount = bulkTranscripts.filter(Boolean).length;
    setBulkStatus("ok", `Finished. ${okCount} succeeded, ${urls.length - okCount} failed.`);
    if (okCount > 0) bulkCopyAllBtn.classList.remove("hidden");

  } catch (err) {
    setBulkStatus("error", err.message || "Request failed.");
  } finally {
    bulkSubmitBtn.disabled = false;
  }
});

bulkCopyAllBtn.addEventListener("click", async () => {
  const text = bulkTranscripts
    .filter(Boolean)
    .map((t, i) => `[${i + 1}] ${t.url}\n\n${t.transcript}`)
    .join("\n\n" + "─".repeat(60) + "\n\n");

  try {
    await navigator.clipboard.writeText(text);
    setBulkStatus("ok", "All transcripts copied to clipboard.");
  } catch (_) {
    setBulkStatus("error", "Clipboard copy failed in this browser.");
  }
});
