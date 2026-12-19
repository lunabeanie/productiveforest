// Shared research view — the fill-in-the-blanks "Busy Badges" form.
//
// Renderer/DOM presentation only; all rules come from the pure module
// (src/research/research.js). One factory reused by every surface: plants embed
// it inline in the Almanac expand, animals/stars/Messier open it in a modal.
//
// createResearchView({ category, item, displayName, getProgress, setProgress })
//   getProgress() -> current normalized progress object
//   setProgress(next) -> persist it (the host updates storage + the badge HUD)
//   onTypeArticle(title) -> optional: open the typing panel on that article
// Returns a DOM node. The node reads/writes only through those two seams.

import {
  schemaFor,
  wikipediaUrl,
  wikipediaTitle,
  prefillValues,
  filledBlankCount,
  entryComplete,
  entryKey,
  itemKeyFor,
  setEntryValues,
  lockInEntry,
} from "../research/research.js";

export function createResearchView({ category, item, displayName, getProgress, setProgress, onTypeArticle }) {
  const schema = schemaFor(category);
  const itemKey = itemKeyFor(category, item);
  const root = document.createElement("div");
  root.className = "research-view";

  if (!schema || !itemKey) {
    root.textContent = "No research available for this item.";
    return root;
  }

  const key = entryKey(category, itemKey);
  const name = item?.common || (displayName ? displayName(itemKey) : itemKey);
  const url = wikipediaUrl(category, item);
  const articleTitle = wikipediaTitle(category, item);
  const prefill = prefillValues(category, item);

  // Working copy of the draft values (saved back through setProgress on input).
  function currentEntry() {
    return getProgress()?.entries?.[key] ?? { values: {}, locked: false };
  }
  let values = { ...currentEntry().values };
  // When true, show the editable form even though the entry is locked (the
  // "Edit" button on the completed view flips this).
  let editing = false;

  function persistDraft() {
    setProgress(setEntryValues(getProgress(), key, values));
  }

  function render() {
    root.innerHTML = "";
    const locked = !!currentEntry().locked;

    const title = document.createElement("div");
    title.className = "research-title";
    title.textContent = name;
    root.appendChild(title);

    // Pre-filled (read-only) rows — what the game already knows.
    const prefillRows = schema.prefill
      .map((f) => [f.label, prefill[f.key]])
      .filter(([, v]) => v != null && String(v).trim() !== "");
    if (prefillRows.length) {
      const known = document.createElement("div");
      known.className = "research-known";
      for (const [label, value] of prefillRows) {
        const row = document.createElement("div");
        row.className = "research-known-row";
        const l = document.createElement("span");
        l.className = "research-known-label";
        l.textContent = label;
        const v = document.createElement("span");
        v.className = "research-known-value";
        v.textContent = value;
        row.append(l, v);
        known.appendChild(row);
      }
      root.appendChild(known);
    }

    // Wikipedia link — the exact page to research from.
    if (url) {
      const link = document.createElement("a");
      link.className = "research-wiki";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "📖 Open Wikipedia";
      root.appendChild(link);
    }

    // Type the same article to grow the forest.
    if (articleTitle && typeof onTypeArticle === "function") {
      const typeBtn = document.createElement("button");
      typeBtn.type = "button";
      typeBtn.className = "research-wiki research-type-btn";
      typeBtn.textContent = "✍ Type this article";
      typeBtn.title = `Type the "${articleTitle}" article to grow your forest`;
      typeBtn.addEventListener("click", () => onTypeArticle(articleTitle));
      root.appendChild(typeBtn);
    }

    if (locked && !editing) {
      renderCompleted();
      return;
    }
    renderForm({ locked });
  }

  function buildFieldRow(field, { optional } = {}) {
    const row = document.createElement("label");
    row.className = "research-field" + (optional ? " research-field--optional" : "");

    const labelEl = document.createElement("span");
    labelEl.className = "research-field-label";
    labelEl.textContent = optional ? `${field.label} (optional)` : field.label;
    row.appendChild(labelEl);

    const input = field.multiline
      ? document.createElement("textarea")
      : document.createElement("input");
    input.className = "research-input";
    if (!field.multiline) input.type = "text";
    if (field.multiline) input.rows = 2;
    input.placeholder = field.hint || "";
    input.value = values[field.key] ?? "";
    input.addEventListener("input", () => {
      values[field.key] = input.value;
      persistDraft();
      updateProgressUi();
    });
    row.appendChild(input);
    return row;
  }

  let progressLabel = null;
  let lockBtn = null;

  function updateProgressUi() {
    const filled = filledBlankCount(values, schema);
    const total = schema.blanks.length;
    const complete = entryComplete(values, schema);
    if (progressLabel) progressLabel.textContent = `${filled} of ${total} filled`;
    if (lockBtn) lockBtn.disabled = !complete;
  }

  function renderForm({ locked } = {}) {
    const fields = document.createElement("div");
    fields.className = "research-fields";
    for (const f of schema.blanks) fields.appendChild(buildFieldRow(f));
    for (const f of schema.optional ?? []) fields.appendChild(buildFieldRow(f, { optional: true }));
    root.appendChild(fields);

    const footer = document.createElement("div");
    footer.className = "research-footer";

    progressLabel = document.createElement("span");
    progressLabel.className = "research-progress";
    footer.appendChild(progressLabel);

    lockBtn = document.createElement("button");
    lockBtn.type = "button";
    lockBtn.className = "research-lockin";
    // Editing an already-researched entry just re-saves it.
    lockBtn.textContent = locked ? "Save changes" : "Lock in research";
    lockBtn.addEventListener("click", () => {
      const next = lockInEntry(getProgress(), key, values, schema, Date.now());
      setProgress(next);
      editing = false;
      render();
    });
    footer.appendChild(lockBtn);

    root.appendChild(footer);
    updateProgressUi();
  }

  function renderCompleted() {
    const stamp = document.createElement("div");
    stamp.className = "research-complete";
    stamp.textContent = "✅ Researched — earned a Busy Badge";
    root.appendChild(stamp);

    // Edit re-opens the form so the player can revise locked-in notes.
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "research-edit";
    editBtn.textContent = "✏ Edit research";
    editBtn.addEventListener("click", () => { editing = true; render(); });
    root.appendChild(editBtn);

    const list = document.createElement("div");
    list.className = "research-notes";
    const saved = currentEntry().values;
    for (const f of [...schema.blanks, ...(schema.optional ?? [])]) {
      const v = saved[f.key];
      if (v == null || String(v).trim() === "") continue;
      const row = document.createElement("div");
      row.className = "research-note-row";
      const l = document.createElement("span");
      l.className = "research-note-label";
      l.textContent = f.label;
      const val = document.createElement("span");
      val.className = "research-note-value";
      val.textContent = v;
      row.append(l, val);
      list.appendChild(row);
    }
    root.appendChild(list);
  }

  render();
  return root;
}
