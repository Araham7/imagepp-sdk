/**
 * The widget's look. Injected once into <head> (id "imagepp-react-styles") unless you pass
 * `unstyled`; change colours with CSS variables on any parent:
 *
 *   .my-form { --ipp-accent: #0f766e; --ipp-radius: 4px; }
 *
 * Or write `widgetCss` into your own stylesheet and use `unstyled`.
 */
export const widgetCss = `
.ipp-root{--ipp-accent:#2563eb;--ipp-accent-text:#fff;--ipp-bg:#fff;--ipp-surface:#f8fafc;--ipp-border:#cbd5e1;
--ipp-text:#0f172a;--ipp-muted:#64748b;--ipp-danger:#dc2626;--ipp-success:#16a34a;--ipp-radius:12px;
--ipp-font:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Devanagari",sans-serif;
font-family:var(--ipp-font);color:var(--ipp-text);font-size:14px;line-height:1.4;box-sizing:border-box}
.ipp-root *,.ipp-root *::before,.ipp-root *::after{box-sizing:inherit}
.ipp-drop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:24px 16px;border:2px dashed var(--ipp-border);
border-radius:var(--ipp-radius);background:var(--ipp-surface);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}
.ipp-drop:hover{border-color:var(--ipp-accent)}
.ipp-drop:focus-visible,.ipp-btn:focus-visible,.ipp-icon-btn:focus-visible,.ipp-stage:focus-visible,.ipp-chip:focus-visible,
.ipp-avatar-drop:focus-visible{outline:3px solid var(--ipp-accent);outline-offset:2px}
.ipp-drop.is-dragging{border-color:var(--ipp-accent);background:color-mix(in srgb,var(--ipp-accent) 8%,var(--ipp-surface))}
.ipp-drop svg{width:36px;height:36px;color:var(--ipp-accent)}
.ipp-drop strong{font-size:15px}
.ipp-hint{margin:0;color:var(--ipp-muted);font-size:12px}
.ipp-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;align-items:center}
.ipp-btn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:8px 16px;font:inherit;font-weight:600;
background:var(--ipp-accent);color:var(--ipp-accent-text);cursor:pointer;min-height:36px}
.ipp-btn:disabled{opacity:.5;cursor:default}
.ipp-btn.secondary{background:transparent;color:var(--ipp-text);border:1px solid var(--ipp-border)}
.ipp-btn.ghost{background:transparent;color:var(--ipp-accent);padding:6px 10px}
.ipp-errors{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:6px}
.ipp-errors li{display:flex;justify-content:space-between;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:8px;
background:color-mix(in srgb,var(--ipp-danger) 10%,var(--ipp-bg));color:var(--ipp-danger)}
.ipp-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}
.ipp-item{display:grid;grid-template-columns:48px 1fr auto;gap:10px;align-items:center;padding:8px;border:1px solid var(--ipp-border);
border-radius:10px;background:var(--ipp-bg)}
.ipp-thumb{width:48px;height:48px;border-radius:8px;object-fit:cover;background:var(--ipp-surface)}
.ipp-thumb-pdf{display:inline-flex;align-items:center;justify-content:center;flex:none;font:700 12px/1 system-ui,sans-serif;color:#fff;background:#c62828;letter-spacing:.04em}
.ipp-thumb-media{display:inline-flex;align-items:center;justify-content:center;flex:none;font:700 11px/1 system-ui,sans-serif;color:#fff;background:#37474f;letter-spacing:.02em}
.ipp-meta{min-width:0}
.ipp-name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ipp-status{font-size:12px;color:var(--ipp-muted)}
.ipp-item.is-error .ipp-status{color:var(--ipp-danger)}
.ipp-item.is-done .ipp-status{color:var(--ipp-success)}
.ipp-bar{height:6px;border-radius:999px;background:var(--ipp-surface);overflow:hidden;margin-top:6px;border:1px solid var(--ipp-border)}
.ipp-bar>span{display:block;height:100%;background:var(--ipp-accent);transition:width .2s}
.ipp-item.is-done .ipp-bar>span{background:var(--ipp-success)}
.ipp-item.is-error .ipp-bar>span{background:var(--ipp-danger)}
.ipp-actions{display:flex;gap:4px}
.ipp-icon-btn{border:1px solid var(--ipp-border);background:var(--ipp-bg);color:var(--ipp-text);border-radius:999px;padding:4px 10px;
font:inherit;font-size:12px;cursor:pointer;min-height:30px}
.ipp-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ipp-modal{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;
background:rgba(15,23,42,.6);padding:12px}
.ipp-dialog{background:var(--ipp-bg);border-radius:var(--ipp-radius);width:min(640px,100%);max-height:100%;display:flex;
flex-direction:column;gap:10px;padding:14px;box-shadow:0 20px 50px rgba(0,0,0,.3);overflow:auto}
.ipp-dialog h2{margin:0;font-size:17px}
.ipp-dialog-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.ipp-stage{position:relative;width:100%;height:min(56vh,420px);min-height:220px;background:#0f172a;border-radius:10px;
overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
.ipp-stage canvas{display:block;width:100%;height:100%}
.ipp-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.ipp-chips{display:flex;gap:6px;flex-wrap:wrap}
.ipp-chip{border:1px solid var(--ipp-border);background:var(--ipp-bg);color:var(--ipp-text);border-radius:999px;padding:5px 12px;
font:inherit;cursor:pointer;min-height:32px}
.ipp-chip[aria-checked="true"]{background:var(--ipp-accent);border-color:var(--ipp-accent);color:var(--ipp-accent-text)}
.ipp-zoom{display:flex;align-items:center;gap:6px;flex:1 1 200px;min-width:0}
.ipp-zoom input{flex:1;min-width:0;accent-color:var(--ipp-accent)}
.ipp-foot{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.ipp-tabs{display:flex;gap:4px;border-bottom:1px solid var(--ipp-border)}
.ipp-tab{border:0;border-bottom:3px solid transparent;background:none;color:var(--ipp-muted);font:inherit;font-weight:600;
padding:6px 12px;cursor:pointer;min-height:36px}
.ipp-tab[aria-selected="true"]{color:var(--ipp-text);border-bottom-color:var(--ipp-accent)}
.ipp-tab:focus-visible,.ipp-tool:focus-visible,.ipp-swatch:focus-visible{outline:3px solid var(--ipp-accent);outline-offset:2px}
.ipp-editbar{display:flex;flex-direction:column;gap:8px}
.ipp-toolrow{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
.ipp-tool{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--ipp-border);background:var(--ipp-bg);
color:var(--ipp-text);border-radius:8px;padding:5px 9px;font:inherit;font-size:13px;cursor:pointer;min-height:34px}
.ipp-tool[aria-checked="true"]{background:var(--ipp-accent);border-color:var(--ipp-accent);color:var(--ipp-accent-text)}
.ipp-tool:disabled{opacity:.45;cursor:default}
.ipp-tool .ipp-glyph{font-size:15px;line-height:1}
.ipp-swatches{display:flex;gap:5px;align-items:center;flex-wrap:wrap}
.ipp-swatch{width:26px;height:26px;border-radius:50%;border:2px solid var(--ipp-border);cursor:pointer;padding:0}
.ipp-swatch[aria-checked="true"]{border-color:var(--ipp-text);box-shadow:0 0 0 2px var(--ipp-bg) inset}
.ipp-swatches input[type=color]{width:30px;height:30px;border:0;padding:0;background:none;cursor:pointer}
.ipp-slider{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--ipp-muted)}
.ipp-slider input{width:110px;accent-color:var(--ipp-accent)}
.ipp-textbox{position:absolute;z-index:2;min-width:120px;padding:2px 6px;border:2px dashed var(--ipp-accent);border-radius:4px;
background:rgba(255,255,255,.92);color:#0f172a;font:600 16px var(--ipp-font);outline:none}
.ipp-note{margin:0;font-size:12px;color:var(--ipp-muted)}
.ipp-avatar-up{display:inline-flex;flex-direction:column;align-items:center;gap:10px}
.ipp-avatar-drop{position:relative;border-radius:50%;cursor:pointer;line-height:0;border:0;padding:0;background:none}
.ipp-avatar-drop.is-dragging{outline:3px dashed var(--ipp-accent);outline-offset:4px}
.ipp-avatar-drop img{border-radius:50%}
.ipp-ring{position:absolute;inset:-6px;pointer-events:none}
.ipp-ring circle{fill:none;stroke-width:4}
@media (max-width:480px){.ipp-dialog{padding:10px}.ipp-stage{height:46vh}.ipp-tools{justify-content:flex-start}.ipp-foot .ipp-btn{flex:1;justify-content:center}}
@media (prefers-reduced-motion:reduce){.ipp-bar>span,.ipp-drop{transition:none}}
`;

/** Add the stylesheet to the page once (browser only). */
export function injectStyles() {
  if (typeof document === "undefined" || document.getElementById("imagepp-react-styles")) return;
  const el = document.createElement("style");
  el.id = "imagepp-react-styles";
  el.textContent = widgetCss;
  document.head.appendChild(el);
}
