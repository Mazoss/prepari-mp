/* Prepari — suivi de progression local, sans compte ni backend. */
(() => {
  "use strict";
  const STORAGE_KEY = "prepari_progress_v1";

  function readStore() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return value && typeof value === "object" ? value : {};
    } catch { return {}; }
  }
  function writeStore(store) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); return true; }
    catch (error) { console.warn("Prepari: progression non enregistrée.", error); return false; }
  }
  function key(track, year, subject, section, title) {
    return [track, year, subject, section, title].map(x => encodeURIComponent(String(x ?? ""))).join("::");
  }
  function flattenItems(list) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(entry => {
      if (entry && typeof entry === "object" && Array.isArray(entry.items) && entry.folder) {
        entry.items.forEach(sub => out.push(sub));
      } else if (entry) {
        out.push(entry);
      }
    });
    return out;
  }
  function isComplete(track, year, subject, section, title) {
    return Boolean(readStore()[key(track, year, subject, section, title)]);
  }
  function toggle(track, year, subject, section, title) {
    const store = readStore();
    const id = key(track, year, subject, section, title);
    if (store[id]) delete store[id]; else store[id] = true;
    writeStore(store);
    return Boolean(store[id]);
  }
  function getTrackCounts(trackInfo, track, year) {
    let done = 0, total = 0;
    Object.entries(trackInfo.resources || {}).forEach(([subject, years]) => {
      Object.entries(years?.[year] || {}).forEach(([section, items]) => {
        flattenItems(items).forEach(item => {
          total++;
          if (isComplete(track, year, subject, section, item.title)) done++;
        });
      });
    });
    flattenItems(trackInfo.sharedResources?.[year]?.["Autres ressources"] || []).forEach(item => {
      total++;
      if (isComplete(track, year, "Autres ressources", "Autres ressources", item.title)) done++;
    });
    return { done, total };
  }
  function getSubjectCounts(track, year, subject, sections) {
    let done = 0, total = 0;
    Object.entries(sections || {}).forEach(([section, items]) => {
      flattenItems(items).forEach(item => {
        total++;
        if (isComplete(track, year, subject, section, item.title)) done++;
      });
    });
    return { done, total };
  }
  function getSharedCounts(track, year, items) {
    const list = flattenItems(items);
    return {
      done: list.filter(item => isComplete(track, year, "Autres ressources", "Autres ressources", item.title)).length,
      total: list.length
    };
  }
  window.PrepariProgress = { isComplete, toggle, flattenItems, getTrackCounts, getSubjectCounts, getSharedCounts };
})();
