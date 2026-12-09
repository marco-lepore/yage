export const CSS = `
.yage-feedback-launch {position:fixed;right:18px;bottom:18px;z-index:10000;display:flex;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 36px);gap:6px;opacity:.4;transition:opacity .15s}
.yage-feedback-launch:hover,.yage-feedback-launch:focus-within {opacity:1}
.yage-feedback-launch button {padding:8px 12px;border:1px solid #87a8ff;border-radius:8px;background:#203665;color:white;font:14px system-ui;cursor:pointer}
@media(hover:none){.yage-feedback-launch{opacity:1}}
.yage-feedback {box-sizing:border-box;width:min(1120px,96vw);max-height:94vh;padding:20px;border:1px solid #536789;border-radius:14px;background:#111c30;color:#edf3ff;font:14px/1.5 system-ui;overflow:auto}
.yage-feedback::backdrop {background:#030813cc}
.yage-feedback * {box-sizing:border-box}
.yage-feedback h2 {margin:0;font-size:22px}.yage-feedback p {color:#bac9e2;margin:6px 0 14px}
.yage-feedback button,.yage-feedback select,.yage-feedback textarea {font:inherit;border-radius:6px;border:1px solid #536789;background:#20304b;color:#edf3ff;padding:8px}
.yage-feedback button {cursor:pointer}.yage-feedback button:disabled {opacity:.5;cursor:default}
.yage-feedback header,.yage-feedback nav {display:flex;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px}
.yage-feedback .layout {display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px}
.yage-feedback figure {position:relative;margin:0;align-self:start;line-height:0;touch-action:none;user-select:none;background:#000}
.yage-feedback img {display:block;width:100%;height:auto;pointer-events:none}
.yage-feedback .outlines {position:absolute;inset:0;pointer-events:none}
.yage-feedback .outline {position:absolute;border:2px solid #a4c4ff;background:#78a4ff22}
.yage-feedback textarea {width:100%;min-height:100px;resize:vertical}.yage-feedback .targets {margin:8px 0}.yage-feedback label {display:block;padding:3px 0}
.yage-feedback .entity-picker {border:1px solid #536789;border-radius:6px;background:#20304b}
.yage-feedback .entity-picker summary {padding:8px;cursor:pointer}
.yage-feedback .entity-picker fieldset {border:0;margin:0;padding:8px;min-width:0}
.yage-feedback .entity-picker input[type="search"] {width:100%;padding:8px;font:inherit;color:#edf3ff;background:#111c30;border:1px solid #536789;border-radius:4px;margin-bottom:6px}
.yage-feedback .entity-results {max-height:180px;overflow:auto;overflow-wrap:anywhere}
.yage-feedback .entity-paging {display:flex;gap:8px;margin:8px 0}
.yage-feedback .entity-selection {color:#bac9e2;font-size:12px;margin-top:6px;overflow-wrap:anywhere}
.yage-feedback .status {min-height:24px;color:#b5d4ff;white-space:pre-wrap}.yage-feedback .history {max-height:150px;overflow:auto;padding-left:20px}
@media(max-width:760px){.yage-feedback .layout{grid-template-columns:1fr}}
.yage-feedback-launch.yage-feedback-touch {opacity:1;flex-direction:column;align-items:flex-end;flex-wrap:nowrap;gap:8px;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom))}
.yage-feedback-launch.yage-feedback-touch[data-corner$="left"] {right:auto;left:max(12px,env(safe-area-inset-left));align-items:flex-start}
.yage-feedback-launch.yage-feedback-touch[data-corner^="top"] {bottom:auto;top:max(12px,env(safe-area-inset-top));flex-direction:column-reverse}
.yage-feedback-launch.yage-feedback-touch .controls {display:flex;flex-wrap:wrap;gap:8px;justify-content:inherit;max-width:min(520px,calc(100vw - 24px));padding:8px;border-radius:12px;background:#0b1424e6}
.yage-feedback-launch.yage-feedback-touch .controls[hidden] {display:none}
.yage-feedback-launch.yage-feedback-touch .bar {display:flex;gap:8px}
.yage-feedback-launch.yage-feedback-touch button {min-height:44px;min-width:44px;padding:10px 14px;font-size:16px;touch-action:manipulation}
.yage-feedback-launch.yage-feedback-touch .bar button {opacity:.75}
.yage-feedback-launch.yage-feedback-touch .toggle[aria-expanded="true"],.yage-feedback-launch.yage-feedback-touch .bar button[aria-pressed="true"] {opacity:1}
.yage-feedback-key {width:min(480px,94vw)}
.yage-feedback-key input {display:block;width:100%;min-height:44px;margin-top:6px;padding:8px;font-size:16px;color:#edf3ff;background:#20304b;border:1px solid #536789;border-radius:6px}
.yage-feedback-key .actions {display:flex;flex-wrap:wrap;gap:8px}
.yage-feedback-key .actions button {min-height:44px;min-width:44px}
.yage-feedback label.multi[hidden] {display:none}
@media (hover:none) and (pointer:coarse){
.yage-feedback button,.yage-feedback select {min-height:44px;min-width:44px;padding:10px 14px;margin:2px 4px 2px 0;touch-action:manipulation}
.yage-feedback textarea,.yage-feedback input,.yage-feedback select {font-size:16px}
.yage-feedback input[type="checkbox"] {width:24px;height:24px;flex:none;margin:0}
.yage-feedback .entity-results label,.yage-feedback label.multi {display:flex;align-items:center;gap:10px;min-height:44px}
.yage-feedback .entity-picker summary {min-height:44px;display:flex;align-items:center}
.yage-feedback .entity-picker input[type="search"] {min-height:44px}
.yage-feedback .entity-results {max-height:240px}
}
@media (hover:none) and (pointer:coarse) and (max-width:760px),(hover:none) and (pointer:coarse) and (max-height:500px){.yage-feedback:not(.yage-feedback-key){width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;margin:0;border-radius:0;padding:12px max(12px,env(safe-area-inset-right)) 12px max(12px,env(safe-area-inset-left))}.yage-feedback h2{font-size:18px}}
@media (hover:none) and (pointer:coarse) and (max-height:500px) and (min-width:600px){.yage-feedback .layout{grid-template-columns:minmax(0,1fr) 280px;gap:12px}}
`;
