// Curva S — planned vs. actual cumulative progress
// Renders as a full-coverage panel over the entire Gantt container
// Requires: Chart.js 2.7.3

window.initSCurve = function() {
    if (typeof Chart === "undefined") {
        console.warn("[Gantt] Chart.js not loaded — Curva S disabled");
        return;
    }

    var myChart = null;
    var panel   = null;
    var dateToStr = gantt.date.date_to_str("%d/%m/%Y");

    // ---- Data helpers ----

    // Bubble sends dates truncated to 00:00, so end_date is the last working day (inclusive).
    // Returns the exclusive end, so a task that starts and ends on the same day weighs 1 day, not 0.
    function getExclusiveEnd(endDate) {
        return gantt.date.add(endDate, 1, "day");
    }

    // Milestones carry no work, so they stay out of the weighting
    function isMilestone(task) {
        return task.type === gantt.config.types.milestone;
    }

    // Builds an ordered array of period-end Date objects spanning all tasks.
    // Avoids the undocumented trace_x internal; derives dates from getSubtaskDates() + scale unit.
    function getChartScaleRange() {
        var tasksRange = gantt.getSubtaskDates();
        if (!tasksRange.start_date || !tasksRange.end_date) return [];

        var step = gantt.getScale().unit;
        var cells = [];
        var curr = gantt.date[step + "_start"](new Date(tasksRange.start_date));
        while (curr <= tasksRange.end_date) {
            curr = gantt.date.add(curr, 1, step);
            cells.push(new Date(curr));
        }
        return cells;
    }

    function getProgressLine() {
        var today = new Date();
        var scale = gantt.getScale();
        var step = scale.unit;
        var timegrid = {};
        // End timestamp of the period that contains today (last point of the Real line)
        var todayTs = gantt.date.add(gantt.date[step + "_start"](new Date(today)), 1, step).valueOf();

        gantt.eachTask(function(task) {
            if (gantt.hasChild(task.id) || isMilestone(task)) return;
            var taskEnd = getExclusiveEnd(task.end_date);

            var currDate = gantt.date[step + "_start"](new Date(task.start_date));
            while (currDate < taskEnd) {
                var date = currDate;
                currDate = gantt.date.add(currDate, 1, step);
                if (!gantt.isWorkTime({ date: date, task: task, unit: step })) continue;

                var ts = currDate.valueOf();
                if (!timegrid[ts]) timegrid[ts] = { planned: 0, real: 0 };
                // Weight by actual days the task occupies in this period (MS Project method)
                var overlapStart = date        > task.start_date ? date        : task.start_date;
                var overlapEnd   = currDate    < taskEnd         ? currDate    : taskEnd;
                var daysInPeriod = Math.max(0, (overlapEnd - overlapStart) / 86400000);
                timegrid[ts].planned += daysInPeriod;
            }

            // Real: spread the work done (progress x total days) over the elapsed span only,
            // so the total at today equals the Gantt "Avance" column (sum of days x progress).
            var progress = task.progress || 0;
            if (progress <= 0) return;
            var workDone = progress * (taskEnd - task.start_date) / 86400000;
            var elapsedEnd = taskEnd < today ? taskEnd : today;

            if (task.start_date >= elapsedEnd) {
                // Not started yet but already has progress: count it in the current period
                if (!timegrid[todayTs]) timegrid[todayTs] = { planned: 0, real: 0 };
                timegrid[todayTs].real += workDone;
                return;
            }

            var elapsedDays = (elapsedEnd - task.start_date) / 86400000;
            var realDate = gantt.date[step + "_start"](new Date(task.start_date));
            while (realDate < elapsedEnd) {
                var realStart = realDate;
                realDate = gantt.date.add(realDate, 1, step);
                var realTs = realDate.valueOf();
                if (!timegrid[realTs]) timegrid[realTs] = { planned: 0, real: 0 };
                var rStart = realStart > task.start_date ? realStart : task.start_date;
                var rEnd   = realDate  < elapsedEnd      ? realDate  : elapsedEnd;
                var elapsedInPeriod = Math.max(0, (rEnd - rStart) / 86400000);
                timegrid[realTs].real += workDone * elapsedInPeriod / elapsedDays;
            }
        });

        var chartScale = getChartScaleRange();
        var cumulativePlanned = [], cumulativeReal = [], cumulativePredicted = [];
        var totalPlanned = 0, totalReal = 0;
        var dailyRealProgress = -1, totalPredictedProgress = 0;

        for (var i = 0; i < chartScale.length; i++) {
            var cell = timegrid[chartScale[i].valueOf()] || { planned: 0, real: 0 };
            totalPlanned += cell.planned;
            cumulativePlanned.push(totalPlanned);

            if (chartScale[i].valueOf() <= todayTs) {
                totalReal += (cell.real || 0);
                cumulativeReal.push(totalReal);
                cumulativePredicted.push(null);
            } else {
                if (dailyRealProgress < 0) {
                    dailyRealProgress = cumulativeReal.length ? totalReal / cumulativeReal.length : 0;
                    totalPredictedProgress = totalReal;
                    cumulativePredicted.pop();
                    cumulativePredicted.push(totalPredictedProgress);
                }
                totalPredictedProgress += dailyRealProgress;
                cumulativePredicted.push(totalPredictedProgress);
            }
        }

        if (totalPlanned > 0) {
            for (var j = 0; j < cumulativePlanned.length; j++) {
                cumulativePlanned[j] = Math.round(cumulativePlanned[j] / totalPlanned * 100);
                if (cumulativeReal[j] !== undefined)
                    cumulativeReal[j] = Math.round(cumulativeReal[j] / totalPlanned * 100);
                if (cumulativePredicted[j] !== null && cumulativePredicted[j] !== undefined)
                    cumulativePredicted[j] = Math.min(100, Math.round(cumulativePredicted[j] / totalPlanned * 100));
            }
        }

        return { planned: cumulativePlanned, real: cumulativeReal, predicted: cumulativePredicted };
    }

    function getBaselineLine() {
        if (!window.BUBBLE_BASELINE_TASKS || !window.BUBBLE_BASELINE_TASKS.length) return null;

        var scale = gantt.getScale();
        var step  = scale.unit;
        var timegrid = {};

        window.BUBBLE_BASELINE_TASKS.forEach(function(bt) {
            var startDate = new Date(bt.start_date);
            var endDate   = getExclusiveEnd(new Date(bt.end_date));
            if (isNaN(startDate) || isNaN(endDate) || startDate >= endDate) return;
            // Baseline rows have no type: look it up on the live task
            if (gantt.isTaskExists(bt.ref_task_id) && isMilestone(gantt.getTask(bt.ref_task_id))) return;

            var currDate = gantt.date[step + "_start"](new Date(startDate));
            while (currDate < endDate) {
                var periodStart = currDate;
                currDate = gantt.date.add(currDate, 1, step);
                var ts = currDate.valueOf();
                if (!timegrid[ts]) timegrid[ts] = 0;
                // Weight by actual days in period (MS Project method)
                var overlapStart = periodStart > startDate ? periodStart : startDate;
                var overlapEnd   = currDate    < endDate   ? currDate    : endDate;
                timegrid[ts] += Math.max(0, (overlapEnd - overlapStart) / 86400000);
            }
        });

        var chartScale = getChartScaleRange();
        var cumulative = [];
        var total = 0;
        chartScale.forEach(function(d) {
            total += (timegrid[d.valueOf()] || 0);
            cumulative.push(total);
        });

        if (total > 0) {
            for (var i = 0; i < cumulative.length; i++) {
                cumulative[i] = Math.round(cumulative[i] / total * 100);
            }
        }
        return cumulative;
    }

    // ---- Panel show/hide ----

    function showSCurve() {
        var ganttContainer = document.getElementById("gantt_here");

        panel = document.createElement("div");
        panel.id = "scurve-panel";

        var header = document.createElement("div");
        header.id = "scurve-header";

        var title = document.createElement("span");
        title.textContent = "Curva S — Progreso acumulado";

        var closeBtn = document.createElement("button");
        closeBtn.id = "scurve-close-btn";
        closeBtn.textContent = "✕ Cerrar";
        closeBtn.addEventListener("click", hideSCurve);

        header.appendChild(title);
        header.appendChild(closeBtn);

        var canvas = document.createElement("canvas");
        canvas.id = "scurve-canvas";

        panel.appendChild(header);
        panel.appendChild(canvas);
        ganttContainer.appendChild(panel);

        var chartScale = getChartScaleRange();
        var scaleLabels = chartScale.map(function(d) { return dateToStr(d); });
        var values   = getProgressLine();
        var baseline = getBaselineLine();

        // Chart.js 2 draws datasets last to first, so Real goes first to stay on top.
        // Widths decrease toward the top so lines remain visible when they overlap exactly.
        var datasets = [
            {
                label: "Real",
                borderColor: "#36ac81",
                backgroundColor: "rgba(54,172,129,0.08)",
                borderWidth: 2,
                data: values.real,
                fill: true,
                cubicInterpolationMode: "monotone",
                pointRadius: 0
            }
        ];

        if (baseline) {
            datasets.push({
                label: "Línea Base",
                borderColor: "#f59e0b",
                backgroundColor: "transparent",
                data: baseline,
                borderWidth: 4,
                borderDash: [6, 4],
                fill: false,
                cubicInterpolationMode: "monotone",
                pointRadius: 0
            });
        }

        datasets.push(
            {
                label: "Teórico",
                borderColor: "#2563eb",
                backgroundColor: "rgba(37,99,235,0.08)",
                borderWidth: 6,
                data: values.planned,
                fill: true,
                cubicInterpolationMode: "monotone",
                pointRadius: 0
            },
            {
                label: "Proyectado",
                borderColor: "#36ac81",
                backgroundColor: "transparent",
                data: values.predicted,
                borderDash: [6, 4],
                fill: false,
                cubicInterpolationMode: "monotone",
                pointRadius: 0
            }
        );

        if (myChart) myChart.destroy();

        myChart = new Chart(canvas.getContext("2d"), {
            type: "line",
            data: {
                labels: scaleLabels,
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                legend: {
                    display: true,
                    position: "top",
                    labels: { fontSize: 11, boxWidth: 12, padding: 8 }
                },
                tooltips: {
                    mode: "index",
                    intersect: false,
                    bodyFontSize: 11,
                    titleFontSize: 11,
                    callbacks: {
                        label: function(item, data) {
                            var dataset = data.datasets[item.datasetIndex];
                            var val = dataset.data[item.index];
                            return val !== null && val !== undefined
                                ? dataset.label + ": " + val + "%"
                                : null;
                        }
                    }
                },
                scales: {
                    xAxes: [{
                        ticks: {
                            maxRotation: 45,
                            autoSkip: true,
                            maxTicksLimit: 20,
                            fontSize: 10
                        },
                        gridLines: { color: "rgba(0,0,0,0.05)" }
                    }],
                    yAxes: [{
                        ticks: {
                            min: 0,
                            max: 100,
                            stepSize: 10,
                            fontSize: 10,
                            callback: function(v) { return v + "%"; }
                        },
                        gridLines: { color: "rgba(0,0,0,0.05)" }
                    }]
                }
            }
        });
    }

    function hideSCurve() {
        if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
        if (myChart) { myChart.destroy(); myChart = null; }
        panel = null;
        toggleBtn.textContent = "📈 Curva S";
        toggleBtn.classList.remove("active");
    }

    // ---- Toggle button ----

    var ganttContainer = document.getElementById("gantt_here");
    var toggleBtn = document.createElement("button");
    toggleBtn.id = "gantt-scurve-btn";
    toggleBtn.textContent = "📈 Curva S";
    var slot = document.getElementById("gantt-toolbar-slot");
    if (slot) {
        slot.parentNode.insertBefore(toggleBtn, slot);
    } else {
        var tb = document.getElementById("gantt-toolbar");
        if (tb) tb.appendChild(toggleBtn);
        else ganttContainer.appendChild(toggleBtn);
    }

    toggleBtn.addEventListener("click", function() {
        if (panel) {
            hideSCurve();
        } else {
            showSCurve();
            toggleBtn.textContent = "📈 Curva S";
            toggleBtn.classList.add("active");
        }
    });

    console.log("[Gantt] Curva S initialized");
};
