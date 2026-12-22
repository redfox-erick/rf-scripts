// Configuración inicial del Gantt
console.log("[Gantt] init.js loaded");
// Guard: define isCompleted and calcularAvance here so templates work regardless
// of whether functions.js has loaded yet. functions.js will redefine them — that's fine.
function isCompleted(task) { return task.progress >= 1; }
function calcularAvance(task) { return Math.round((task.progress || 0) * 100); }
// Fix #1: Single plugins() call con auto_scheduling habilitado
gantt.plugins({ quick_info: true, tool_tip: true, marker: true, export_api: true, undo: true, auto_scheduling: true });
var today = new Date();
gantt.addMarker({
  start_date: today,
  css: "today",
  text: "Hoy",
  title: "Hoy: " + gantt.date.date_to_str(gantt.config.task_date)(today)
});
gantt.i18n.setLocale("es");
gantt.config.grid_width = 920;
gantt.config.keep_grid_width = false; // allow individual column resizing
gantt.config.row_height = 30;
gantt.config.bar_height = 20;
gantt.config.date_format = "%Y-%m-%d %H:%i";
gantt.config.work_time = false;
// auto_scheduling habilitado para reprogramación automática por tipo de dependencia
gantt.config.auto_scheduling = true;
gantt.config.schedule_from_end = false;
// --- Column width persistence ---
var COL_WIDTHS_KEY = "trakyu_col_widths";
function saveColWidths() {
  var widths = {};
  gantt.config.columns.forEach(function(col) {
    if (col.name) widths[col.name] = col.width;
  });
  localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(widths));
}
function applyColWidths() {
  var saved = localStorage.getItem(COL_WIDTHS_KEY);
  if (!saved) return;
  try {
    var widths = JSON.parse(saved);
    gantt.config.columns.forEach(function(col) {
      if (col.name && widths[col.name] !== undefined) {
        col.width = widths[col.name];
      }
    });
  } catch(e) {
    localStorage.removeItem(COL_WIDTHS_KEY); // discard corrupt data
  }
}
gantt.attachEvent("onColumnResizeEnd", function(index, column, newWidth) {
  saveColWidths();
  return true;
});
// --- Column visibility persistence ---
var COL_VISIBILITY_KEY = "trakyu_col_visibility";
// Columns the user can toggle (text is always visible)
var TOGGLEABLE_COLS = [
  { name: "start_date", label: "Inicio" },
  { name: "end_date",   label: "Fin" },
  { name: "duration",   label: "Duración" },
  { name: "avance",     label: "Avance" },
  { name: "add",        label: "Agregar" }
];
function saveColVisibility() {
  var state = {};
  gantt.config.columns.forEach(function(col) {
    if (col.name) state[col.name] = !col.hide;
  });
  localStorage.setItem(COL_VISIBILITY_KEY, JSON.stringify(state));
}
function applyColVisibility() {
  var saved = localStorage.getItem(COL_VISIBILITY_KEY);
  if (!saved) return;
  try {
    var state = JSON.parse(saved);
    gantt.config.columns.forEach(function(col) {
      if (col.name && state[col.name] !== undefined) {
        col.hide = !state[col.name];
      }
    });
  } catch(e) {
    localStorage.removeItem(COL_VISIBILITY_KEY);
  }
}
// --- Open task state persistence ---
var OPEN_TASKS_KEY = "trakyu_open_tasks";
function saveOpenTasks() {
  var openIds = [];
  gantt.eachTask(function(task) {
    if (task.$open) openIds.push(String(task.id));
  });
  localStorage.setItem(OPEN_TASKS_KEY, JSON.stringify(openIds));
}
function restoreOpenTasks() {
  var saved = localStorage.getItem(OPEN_TASKS_KEY);
  if (!saved) return;
  try {
    var openIds = JSON.parse(saved);
    var openSet = {};
    openIds.forEach(function(id) { openSet[id] = true; });
    gantt.eachTask(function(task) {
      if (gantt.hasChild(task.id)) {
        task.$open = !!openSet[String(task.id)];
      }
    });
    gantt.render();
  } catch(e) {
    localStorage.removeItem(OPEN_TASKS_KEY);
  }
}
gantt.attachEvent("onTaskOpened", function() { saveOpenTasks(); });
gantt.attachEvent("onTaskClosed", function() { saveOpenTasks(); });
gantt.config.layout = {
  css: "gantt_container",
  rows: [
    { html: "<div id='gantt-toolbar-row'></div>", height: 34 },
    {
      cols: [
        { view: "grid", group: "vertical", scrollY: "scrollVer" },
        { resizer: true, width: 1 },
        {
          rows: [
            { view: "timeline", scrollX: "scrollHor", scrollY: "scrollVer" },
            { view: "scrollbar", id: "scrollHor", group: "horizontal" }
          ]
        },
        { view: "scrollbar", id: "scrollVer" }
      ]
    }
  ]
};
gantt.templates.task_class = function(start, end, task) {
  if (task.type === gantt.config.types.milestone) return ""; // let DHTMLX render diamond natively
  if (isCompleted(task)) return "task_completed";
  if (gantt.hasChild(task.id) || task.type === gantt.config.types.project) return "task-parent";
  return "";
};
gantt.config.columns = [
  {name: "drag_handle", label: "", width: 28, align: "center",
    template: function() { return "<span class='gantt-drag-handle'>⠿</span>"; }
  },
  {name: "text", align: "left", label: "Descripción", tree: true, width: "*", min_width: 250, resize: true,
    template: function(task) {
      if (isCompleted(task)) return "<span class='task-done-check'>✓</span> " + task.text;
      return task.text;
    }
  },
  {name: "start_date", label: "Inicio", width: 125, align: "center", resize: true},
  {name: "end_date", label: "Fin", width: 125, align: "center", resize: true},
  {name: "duration", label: "Días", width: 60, align: "center", resize: true,
    template: function(task) {
      var days = Math.round((task.end_date - task.start_date) / 86400000);
      return days;
    }
  },
  {
    name: "avance", label: "Avance", align: "center", width: 130, resize: true,
    template: function(task){
      if (gantt.hasChild(task.id)) {
        // Duration-weighted average of all leaf descendants (MS Project method)
        var totalDays = 0, weightedSum = 0;
        gantt.eachTask(function(child) {
          if (gantt.hasChild(child.id)) return; // skip summary tasks, count only leaves
          if (child.type === gantt.config.types.milestone) return;
          // end_date is inclusive: a same-day task weighs 1 day
          var days = Math.round((child.end_date - child.start_date) / 86400000) + 1;
          totalDays += days;
          weightedSum += days * (child.progress || 0);
        }, task.id);
        return (totalDays > 0 ? Math.round(weightedSum / totalDays * 100) : 0) + "%";
      }
      return calcularAvance(task) + "%";
    }
  },
{name: "add", label:"", width: 40}
];
gantt.templates.task_text = function(start, end, task){
  if (gantt.hasChild(task.id) || task.type === gantt.config.types.project) return "";
  return task.text;
};
(function () {
  var zoomLevels = [
    { name: "day", scales: [{ unit: "month", format: "%F - %Y" }, { unit: "day", format: "%D %j" }]},
    { name: "week", scales: [{ unit: "month", format: "%F - %Y" }, { unit: "week", format: "Sem %W" }]},
    { name: "month", scales: [{ unit: "year", format: "%Y" }, { unit: "month", format: "%M" }]}
  ];
  var zoomIndex = 0;
  window.applyZoom = function(i){
    zoomIndex = Math.max(0, Math.min(zoomLevels.length - 1, i));
    gantt.config.scales = zoomLevels[zoomIndex].scales;
    gantt.render();
  };
  window.zoom_in  = function() { applyZoom(zoomIndex - 1); };
  window.zoom_out = function() { applyZoom(zoomIndex + 1); };
  window.fitGantt = function() {
    var range = gantt.getSubtaskDates();
    if (!range.start_date || !range.end_date) return;
    var timelineEl = gantt.$task;
    if (!timelineEl) return;
    var timelineWidth = timelineEl.offsetWidth;
    var durationDays = Math.max(1, Math.ceil((range.end_date - range.start_date) / 86400000));
    // Pick the scale level that fits best
    var unit, levelIndex;
    if (durationDays <= 90) {
      unit = "day"; levelIndex = 0;
    } else if (durationDays <= 730) {
      unit = "week"; levelIndex = 1;
    } else {
      unit = "month"; levelIndex = 2;
    }
    // Count how many units span the project
    var numUnits = 0;
    var curr = gantt.date[unit + "_start"](new Date(range.start_date));
    while (curr < range.end_date) {
      curr = gantt.date.add(curr, 1, unit);
      numUnits++;
    }
    var colWidth = Math.max(1, Math.floor(timelineWidth / Math.max(numUnits, 1)));
    zoomIndex = levelIndex;
    gantt.config.scales = zoomLevels[levelIndex].scales;
    gantt.config.min_column_width = colWidth;
    gantt.render();
    // Reset min_column_width so manual zoom works normally afterward
    gantt.config.min_column_width = 80;
  };
})();
gantt.templates.timeline_cell_class = function (item, date) {
  if (date.getDay() == 0 || date.getDay() == 6) return "weekend";
};
gantt.attachEvent("onBeforeTaskDrag", function(id){ return !isCompleted(gantt.getTask(id)); });
gantt.attachEvent("onBeforeLightbox", function(id) { return !isCompleted(gantt.getTask(id)); });
gantt.attachEvent("onBeforeLinkAdd", function(_id, link) {
    var source = gantt.isTaskExists(link.source) ? gantt.getTask(link.source) : null;
    var target = gantt.isTaskExists(link.target) ? gantt.getTask(link.target) : null;
    if ((source && isCompleted(source)) || (target && isCompleted(target))) return false;
    return true;
});
gantt.attachEvent("onLinkDblClick", function(id) {
    if (!gantt.isLinkExists(id)) return false;
    var link = gantt.getLink(id);
    var source = gantt.isTaskExists(link.source) ? gantt.getTask(link.source) : null;
    var target = gantt.isTaskExists(link.target) ? gantt.getTask(link.target) : null;
    var sourceText = source ? source.text : link.source;
    var targetText = target ? target.text : link.target;
    var existing = document.getElementById("gantt-link-editor");
    if (existing) existing.remove();
    var overlay = document.createElement("div");
    overlay.id = "gantt-link-editor";
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;z-index:9999;";
    var box = document.createElement("div");
    box.style.cssText = "background:#fff;border-radius:8px;padding:24px;width:320px;font-family:sans-serif;";
    var TIPOS = [
        { value: "0", label: "Fin a Inicio (FS)" },
        { value: "1", label: "Inicio a Inicio (SS)" },
        { value: "2", label: "Fin a Fin (FF)" },
        { value: "3", label: "Inicio a Fin (SF)" }
    ];
    var optionsHtml = TIPOS.map(function(t) {
        return '<option value="' + t.value + '"' + (String(link.type) === t.value ? ' selected' : '') + '>' + t.label + '</option>';
    }).join('');
    box.innerHTML = '<div style="font-size:15px;font-weight:500;margin-bottom:4px;color:#111;">Tipo de dependencia</div>'
        + '<div style="font-size:12px;color:#666;margin-bottom:16px;">' + sourceText + ' \u2192 ' + targetText + '</div>'
        + '<select id="gantt-link-type-sel" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px;font-size:13px;margin-bottom:16px;">' + optionsHtml + '</select>'
        + '<div style="display:flex;gap:8px;justify-content:flex-end;">'
        + '<button id="gantt-link-del" style="padding:7px 14px;border:1px solid #f87171;background:#fff;color:#dc2626;border-radius:6px;font-size:13px;cursor:pointer;">Eliminar</button>'
        + '<button id="gantt-link-cancel" style="padding:7px 14px;border:1px solid #ddd;background:#fff;color:#555;border-radius:6px;font-size:13px;cursor:pointer;">Cancelar</button>'
        + '<button id="gantt-link-save" style="padding:7px 14px;border:none;background:#2196f3;color:#fff;border-radius:6px;font-size:13px;cursor:pointer;font-weight:500;">Guardar</button>'
        + '</div>';
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    document.getElementById("gantt-link-save").addEventListener("click", function() {
        var newType = document.getElementById("gantt-link-type-sel").value;
        link.type = newType;
        gantt.updateLink(id);
        overlay.remove();
    });
    document.getElementById("gantt-link-cancel").addEventListener("click", function() {
        overlay.remove();
    });
    document.getElementById("gantt-link-del").addEventListener("click", function() {
        if (confirm("¿Eliminar esta dependencia?")) {
            gantt.deleteLink(id);
            overlay.remove();
        }
    });
    overlay.addEventListener("click", function(e) {
        if (e.target === overlay) overlay.remove();
    });
    return false;
});
// Add the license key for dhtmlX Gantt Pro
gantt.license = "40762312";
// auto_scheduling habilitado — ver nota arriba
gantt.config.auto_scheduling = true;
gantt.config.schedule_from_end = false;
gantt.config.undo = true;
gantt.config.drag_progress = false; // remove progress drag arrow
gantt.config.drag_links = true;     // enable dependency drawing
gantt.config.initial_scroll = false; // prevent auto-scroll to first task after parse()
gantt.config.order_branch = true;   // enable drag-to-reorder within same parent level
// In Bubble, DOMContentLoaded has already fired by the time HTML elements execute.
// Check readyState and run immediately if the DOM is already ready.
function initGantt() {
    console.log("[Gantt] initGantt() called");
    console.log("[Gantt] document.readyState:", document.readyState);
    console.log("[Gantt] #gantt_here exists:", !!document.getElementById("gantt_here"));
    console.log("[Gantt] window.ganttData:", window.ganttData);
    console.log("[Gantt] BUBBLE_GANTT_DATA:", window.BUBBLE_GANTT_DATA);
    console.log("[Gantt] BUBBLE_GANTT_LINKS:", window.BUBBLE_GANTT_LINKS);
    applyColWidths();      // restore saved column widths before rendering
    applyColVisibility(); // restore saved column visibility before rendering
    try {
        gantt.init("gantt_here");
        console.log("[Gantt] gantt.init() OK");
    } catch(e) {
        console.error("[Gantt] gantt.init() FAILED:", e);
        return;
    }
    // --- Toolbar ---
    (function() {
        var container = document.getElementById("gantt_here");
        container.style.position = "relative";
        // Create toolbar inside the DHTMLX layout row
        var toolbarRow = document.getElementById("gantt-toolbar-row");
        var toolbar = document.createElement("div");
        toolbar.id = "gantt-toolbar";
        toolbarRow.appendChild(toolbar);
        function makeSep() {
            var sep = document.createElement("div");
            sep.className = "gantt-toolbar-sep";
            return sep;
        }
        // 1. Fullscreen button
        var fsBtn = document.createElement("button");
        fsBtn.id = "gantt-fullscreen-btn";
        fsBtn.textContent = "⛶ Pantalla completa";
        toolbar.appendChild(fsBtn);
        fsBtn.addEventListener("click", function() {
            if (!document.fullscreenElement) {
                container.requestFullscreen();
            } else {
                document.exitFullscreen();
            }
        });
        document.addEventListener("fullscreenchange", function() {
            fsBtn.textContent = document.fullscreenElement ? "✕ Salir" : "⛶ Pantalla completa";
            gantt.render();
        });
        // Sentinel slot — scurve.js and baselines.js insertBefore this
        toolbar.appendChild(makeSep());
        var toolbarSlot = document.createElement("span");
        toolbarSlot.id = "gantt-toolbar-slot";
        toolbar.appendChild(toolbarSlot);
        // 2. Zoom group
        toolbar.appendChild(makeSep());
        var zoomGroup = document.createElement("div");
        zoomGroup.id = "gantt-zoom-group";
        var zoomOut = document.createElement("button");
        zoomOut.className = "gantt-zoom-btn";
        zoomOut.textContent = "−";
        zoomOut.title = "Alejar";
        zoomOut.addEventListener("click", window.zoom_out);
        var zoomFit = document.createElement("button");
        zoomFit.className = "gantt-zoom-btn";
        zoomFit.textContent = "↔";
        zoomFit.title = "Ajustar a ventana";
        zoomFit.addEventListener("click", window.fitGantt);
        var zoomIn = document.createElement("button");
        zoomIn.className = "gantt-zoom-btn";
        zoomIn.textContent = "+";
        zoomIn.title = "Acercar";
        zoomIn.addEventListener("click", window.zoom_in);
        zoomGroup.appendChild(zoomOut);
        zoomGroup.appendChild(zoomFit);
        zoomGroup.appendChild(zoomIn);
        toolbar.appendChild(zoomGroup);
        // 3. Tree expand/collapse group
        toolbar.appendChild(makeSep());
        var treeGroup = document.createElement("div");
        treeGroup.id = "gantt-tree-group";
        var openAll = document.createElement("button");
        openAll.className = "gantt-zoom-btn";
        openAll.textContent = "▶ Todo";
        openAll.title = "Expandir todo";
        openAll.addEventListener("click", function() {
            gantt.eachTask(function(t) { if (gantt.hasChild(t.id)) gantt.open(t.id); });
            saveOpenTasks();
        });
        var closeAll = document.createElement("button");
        closeAll.className = "gantt-zoom-btn";
        closeAll.textContent = "▼ Todo";
        closeAll.title = "Contraer todo";
        closeAll.addEventListener("click", function() {
            gantt.eachTask(function(t) { if (gantt.hasChild(t.id)) gantt.close(t.id); });
            saveOpenTasks();
        });
        treeGroup.appendChild(openAll);
        treeGroup.appendChild(closeAll);
        toolbar.appendChild(treeGroup);
        // 4. Columns toggle button
        toolbar.appendChild(makeSep());
        var colBtn = document.createElement("button");
        colBtn.id = "gantt-col-btn";
        colBtn.textContent = "☰ Columnas";
        toolbar.appendChild(colBtn);
        // 5. Grid toggle button
        var gridBtn = document.createElement("button");
        gridBtn.id = "gantt-grid-btn";
        gridBtn.textContent = "⊞ Ocultar columnas";
        gridBtn.addEventListener("click", function() {
            gantt.config.show_grid = !gantt.config.show_grid;
            gantt.render();
            gridBtn.textContent = gantt.config.show_grid ? "⊞ Ocultar columnas" : "⊞ Mostrar columnas";
            gridBtn.classList.toggle("active", !gantt.config.show_grid);
        });
        toolbar.appendChild(gridBtn);
        // Column dropdown — child of container so top:34px is relative to #gantt_here
        var colDropdown = document.createElement("div");
        colDropdown.id = "gantt-col-dropdown";
        colDropdown.style.display = "none";
        TOGGLEABLE_COLS.forEach(function(def) {
            var col = gantt.config.columns.find(function(c) { return c.name === def.name; });
            if (!col) return;
            var row = document.createElement("label");
            row.className = "gantt-col-row";
            var checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = !col.hide;
            checkbox.dataset.colName = def.name;
            checkbox.addEventListener("change", function() {
                var target = gantt.config.columns.find(function(c) { return c.name === this.dataset.colName; }, this);
                if (target) {
                    target.hide = !this.checked;
                    gantt.render();
                    saveColVisibility();
                }
            });
            row.appendChild(checkbox);
            row.appendChild(document.createTextNode(" " + def.label));
            colDropdown.appendChild(row);
        });
        container.appendChild(colDropdown);
        colBtn.addEventListener("click", function(e) {
            e.stopPropagation();
            colDropdown.style.display = colDropdown.style.display === "none" ? "block" : "none";
        });
        // Stop clicks inside the dropdown from bubbling to document (which closes it)
        colDropdown.addEventListener("click", function(e) {
            e.stopPropagation();
        });
        document.addEventListener("click", function() {
            colDropdown.style.display = "none";
        });
    })();
    // Fall back to raw Bubble globals if data.js hasn't set window.ganttData yet
    var dataToLoad = window.ganttData || {
        data: window.BUBBLE_GANTT_DATA || [],
        links: window.BUBBLE_GANTT_LINKS || []
    };
    // Fix #4: Strip the 'duration' field from each task so DHTMLX never overrides
    // end_date with start_date + duration. end_date from Bubble is the source of truth.
    if (dataToLoad.data && Array.isArray(dataToLoad.data)) {
        dataToLoad.data = dataToLoad.data.map(function(task) {
            var t = Object.assign({}, task);
            delete t.duration;
            return t;
        });
    }
    console.log("[Gantt] dataToLoad:", dataToLoad);
    try {
        gantt.parse(dataToLoad);
        console.log("[Gantt] gantt.parse() OK — tasks loaded:", gantt.getTaskCount());
    } catch(e) {
        console.error("[Gantt] gantt.parse() FAILED:", e);
    }
    // Asignar sort_order en orden jerárquico exacto del Gantt (solo si está vacío)
    // Polling: espera hasta que bubble_fn_sort_order esté disponible (máx 10s)
    // Las llamadas se espacian 200ms para respetar el Queue de Bubble
    (function _waitAndAssignSortOrder(attempts) {
        if (typeof bubble_fn_sort_order === "function") {
            var _sortIdx = 0;
            var pending = [];
            gantt.eachTask(function(task) {
                _sortIdx += 10;
                if (!task.sort_order) {
                    task._tmpSortIdx = _sortIdx;
                    pending.push(task);
                }
            });
            pending.forEach(function(task, i) {
                setTimeout(function() {
                    bubble_fn_sort_order(task.bubble_id + "," + task._tmpSortIdx);
                }, i * 200);
            });
        } else if (attempts > 0) {
            setTimeout(function() { _waitAndAssignSortOrder(attempts - 1); }, 500);
        }
    })(20);
    restoreOpenTasks();
    if (typeof restorePersistedScroll === "function") restorePersistedScroll();
    if (typeof initSCurve === "function") initSCurve();
    if (typeof initBaselines === "function") initBaselines();
    _hideLoadingOverlay();
}
function _showLoadingOverlay() {
    if (document.getElementById("gantt-loading-overlay")) return;
    var el = document.createElement("div");
    el.id = "gantt-loading-overlay";
    el.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;gap:12px;">'
        + '<div style="width:36px;height:36px;border:4px solid #ddd;border-top-color:#2196f3;border-radius:50%;animation:gantt-spin 0.8s linear infinite;"></div>'
        + '<span style="color:#555;font-size:14px;font-family:sans-serif;">Cargando proyecto…</span>'
        + '</div>';
    el.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;"
        + "background:rgba(255,255,255,0.85);z-index:1000;";
    var style = document.createElement("style");
    style.textContent = "@keyframes gantt-spin{to{transform:rotate(360deg)}}";
    el.appendChild(style);
    var container = document.getElementById("gantt_here");
    if (container) container.appendChild(el);
}
function _hideLoadingOverlay() {
    var el = document.getElementById("gantt-loading-overlay");
    if (el) el.remove();
}
// Start only when both DOM and ganttData are ready — whichever arrives last.
// Case 1: init.js loads after data.js  → window.ganttData already set, start immediately.
// Case 2: init.js loads before data.js → wait for the ganttDataReady event.
console.log("[Gantt] readyState at script execution:", document.readyState);
function _tryStartGantt() {
    _showLoadingOverlay();
    if (window.ganttData) {
        console.log("[Gantt] ganttData already set — starting immediately");
        initGantt();
    } else {
        console.log("[Gantt] waiting for ganttDataReady event...");
        document.addEventListener("ganttDataReady", initGantt, { once: true });
        // Fallback: if data never arrives after 3s, init with empty data and keep listening.
        // If data.js loads late, ganttDataReady will still fire and refreshGanttData will pick it up.
        setTimeout(function() {
            if (!gantt.getTaskCount || gantt.getTaskCount() === 0) {
                console.warn("[Gantt] ganttDataReady never fired — starting with fallback data");
                document.removeEventListener("ganttDataReady", initGantt);
                window.ganttData = {
                    data: window.BUBBLE_GANTT_DATA || [],
                    links: window.BUBBLE_GANTT_LINKS || []
                };
                initGantt();
                // Keep listening in case data.js loads after the fallback fired
                document.addEventListener("ganttDataReady", function() {
                    console.log("[Gantt] ganttDataReady received after fallback — refreshing with real data");
                    console.log("[Gantt] window.ganttData at refresh:", window.ganttData);
                    console.log("[Gantt] tasks sample (first 3):", (window.ganttData.data || []).slice(0, 3));
                    _showLoadingOverlay();
                    if (typeof window.refreshGanttData === "function") {
                        window.refreshGanttData(window.ganttData.data, window.ganttData.links);
                    }
                    console.log("[Gantt] tasks loaded after refresh:", gantt.getTaskCount());
                    _hideLoadingOverlay();
                }, { once: true });
            }
        }, 3000);
    }
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", _tryStartGantt);
} else {
    _tryStartGantt();
}
