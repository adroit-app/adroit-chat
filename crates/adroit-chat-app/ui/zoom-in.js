addEventListener(
  "keydown",
  (e) => {
    // With Command held, WebKit names a key without its Shift: "=" for "+".
    const plus = e.key === "+" || (e.metaKey && e.shiftKey && e.key === "=");
    if ((e.metaKey || e.ctrlKey) && !e.altKey && plus) {
      e.preventDefault();
      e.stopPropagation();
      window.__TAURI_INTERNALS__.invoke("zoom_in");
    }
  },
  true,
);
