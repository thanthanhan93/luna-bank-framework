/* Inject per-scheme CSS rules into Material's closed Mermaid shadow roots.
   Colours live in stylesheets/extra.css as --guide-mmd-* and --md-mermaid-*
   custom properties so scheme toggles update every diagram without re-render. */
(function () {
  var PALETTES = {
    neutral: ["cli", "done", "entry", "hook", "owner", "user", "work"],
    muted: ["skip"],
    blue: ["cmd", "collect", "dispatch", "dispatcher", "event", "index", "input", "knowledge", "mode", "static"],
    green: ["bank", "check", "compute", "context", "dynamic", "feature", "fts", "lead", "playbook", "skill"],
    teal: ["agent", "bg", "gate", "infra", "prep", "store"],
    purple: ["formal", "principle", "reviewer", "sem", "source"],
    amber: ["decision", "entity", "fire", "guard", "human", "rank", "review", "rule", "warn", "worker"],
    red: ["block", "blocked", "error", "fail", "fallback"]
  };

  var lines = [
    ".node rect,.node polygon,.node circle,.node ellipse,.node path{fill:var(--md-mermaid-node-bg-color);stroke:var(--md-mermaid-node-fg-color)}",
    ".node .nodeLabel,.node .nodeLabel p,.node text,.node tspan{color:var(--md-mermaid-label-fg-color);fill:var(--md-mermaid-label-fg-color)}",
    ".cluster rect{fill:var(--guide-mmd-cluster-bg)!important;stroke:var(--guide-mmd-cluster-border)!important}",
    ".cluster span,.cluster .nodeLabel,.cluster .nodeLabel p,.cluster text,.cluster-label{color:var(--guide-mmd-cluster-fg)!important;fill:var(--guide-mmd-cluster-fg)!important}",
    ".edgePath .path,.flowchart-link{stroke:var(--md-mermaid-edge-color)!important}",
    "marker path,.edgePath .arrowheadPath{fill:var(--md-mermaid-edge-color)!important;stroke:var(--md-mermaid-edge-color)!important}",
    ".edgeLabel,.edgeLabel p,.edgeLabel span{background-color:var(--md-mermaid-label-bg-color)!important;color:var(--md-mermaid-label-fg-color)!important;fill:var(--md-mermaid-label-fg-color)!important}",
    ".edgeLabel rect{fill:var(--md-mermaid-label-bg-color)!important}",
    ".actor{fill:var(--md-mermaid-sequence-actor-bg-color)!important;stroke:var(--md-mermaid-sequence-actor-border-color)!important}",
    "text.actor>tspan{fill:var(--md-mermaid-sequence-actor-fg-color)!important}",
    ".messageText{fill:var(--md-mermaid-sequence-message-fg-color)!important}",
    ".messageLine0,.messageLine1{stroke:var(--md-mermaid-sequence-message-line-color)!important}",
    ".note{fill:var(--md-mermaid-sequence-note-bg-color)!important;stroke:var(--md-mermaid-sequence-note-border-color)!important}",
    ".noteText,.noteText>tspan{fill:var(--md-mermaid-sequence-note-fg-color)!important}",
    ".labelBox{fill:var(--md-mermaid-sequence-loop-bg-color)!important;stroke:var(--md-mermaid-sequence-loop-border-color)!important}",
    ".labelText,.labelText>tspan,.loopText,.loopText>tspan{fill:var(--md-mermaid-sequence-loop-fg-color)!important}",
    ".loopLine{stroke:var(--md-mermaid-sequence-loop-border-color)!important}"
  ];

  Object.keys(PALETTES).forEach(function (palette) {
    var classes = PALETTES[palette];
    var shapeSel = classes.map(function (c) {
      return ".node." + c + " rect,.node." + c + " polygon,.node." + c + " circle,.node." + c + " ellipse,.node." + c + " path";
    }).join(",");
    var textSel = classes.map(function (c) {
      return ".node." + c + " .nodeLabel,.node." + c + " .nodeLabel p,.node." + c + " .nodeLabel span,.node." + c + " text,.node." + c + " tspan";
    }).join(",");
    lines.push(shapeSel + "{fill:var(--guide-mmd-" + palette + "-bg)!important;stroke:var(--guide-mmd-" + palette + "-border)!important}");
    lines.push(textSel + "{color:var(--guide-mmd-" + palette + "-fg)!important;fill:var(--guide-mmd-" + palette + "-fg)!important}");
  });

  var cssText = lines.join("\n");
  var sharedSheet = null;
  if (typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
    sharedSheet = new CSSStyleSheet();
    sharedSheet.replaceSync(cssText);
  }

  var origAttachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    var shadow = origAttachShadow.call(this, init);
    if (this.classList && this.classList.contains("mermaid")) {
      if (sharedSheet && "adoptedStyleSheets" in shadow) {
        shadow.adoptedStyleSheets = shadow.adoptedStyleSheets.concat(sharedSheet);
      } else {
        queueMicrotask(function () {
          if (!shadow.querySelector("style[data-guide-mermaid]")) {
            var style = document.createElement("style");
            style.setAttribute("data-guide-mermaid", "1");
            style.textContent = cssText;
            shadow.appendChild(style);
          }
        });
      }
    }
    return shadow;
  };
})();
