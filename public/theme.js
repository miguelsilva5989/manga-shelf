(() => {
  let mode = matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  try {
    const saved = localStorage.getItem("shelf-theme");
    if (saved === "dark" || saved === "light") mode = saved;
  } catch {}
  document.documentElement.dataset.theme = mode;
  document.querySelector("meta[name=theme-color]").content =
    mode === "dark" ? "#10131c" : "#faf9f6";
})();
