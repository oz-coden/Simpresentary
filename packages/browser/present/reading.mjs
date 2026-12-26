import { renderNotes } from "../dist/markup.js";
import { $ } from "./dom.mjs";

export function readingPanels(viewer) {
  const tabs = new Map([
    ["readScript", "notes"],
    ["readCommon", "commonNotes"],
  ]);
  if (viewer) tabs.set("showSlide", "slidePane");
  let current = "notes",
    common = "",
    state;
  const offsets = new Map();

  function header() {
    $("cue").hidden = current !== "notes" || !$("notes").querySelector("hr.current");
    $("noteTitle").hidden = !$("cue").hidden;
    $("noteTitle").textContent =
      current === "notes"
        ? "発表者原稿"
        : current === "commonNotes"
          ? "共通ノート"
          : "現在のスライド";
  }
  function select(panel) {
    if (current === panel) return;
    offsets.set(current, $(current).scrollTop);
    current = panel;
    if (panel === "commonNotes" && !$("commonNotes").hasChildNodes())
      renderNotes($("commonNotes"), common);
    for (const [id, target] of tabs) {
      $(id).setAttribute("aria-pressed", String(target === panel));
      $(target).hidden = target !== panel;
    }
    const image = panel === "slidePane";
    $("smaller").hidden = $("larger").hidden = image;
    header();
    $(panel).scrollTop = offsets.get(panel) ?? 0;
    if (image && state) viewer.update(state);
    else viewer?.reset();
  }
  for (const [id, panel] of tabs) $(id).onclick = () => select(panel);
  function available() {
    $("readCommon").hidden = !common;
    $("reading").hidden = !common && (!viewer || $("showSlide").hidden);
  }
  return {
    update(s, changed) {
      if (changed) offsets.delete("notes");
      if (changed || state?.stateId !== s.stateId) header();
      state = s;
    },
    // A resync clears peer confirmation. Request thumbnails only after
    // the client has queued its ACK for the replacement snapshot.
    displayed() {
      if (current === "slidePane" && state) viewer.update(state);
    },
    notes(value) {
      common = value;
      available();
    },
    permission(enabled) {
      if (!enabled && current === "slidePane") select("notes");
      $("showSlide").hidden = !enabled;
      available();
    },
    show: (m) => viewer?.show(m),
    suspend() {
      state = null;
      viewer?.reset();
    },
    clear() {
      select("notes");
      offsets.clear();
      state = null;
      common = "";
      $("commonNotes").replaceChildren();
      if (viewer) $("showSlide").hidden = true;
      available();
    },
  };
}
