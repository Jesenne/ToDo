(function () {
    var KEY = 'todo-timers-v1', DEFAULT_MIN = 15;
    var items = [], edit = null, drag = null, press = null, pending = false, rendering = false, justDragged = false;
    try { items = JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch (e) { items = []; }
    var $ = function (id) { return document.getElementById(id) };
    var list = $('list'), input = $('new'), mins = null, empty = $('empty');

    // Иконки, нарисованные от руки
    var P = {
        play: 'M7.2 4.6C7.6 9 7.1 14.6 6.8 19.6C11.6 17.2 16.6 14.2 19.4 11.7C15 9.2 10.8 6.4 7.2 4.6Z',
        pause: 'M8.2 5C8.7 9 8.1 14 8.5 19M15.6 4.6C15.2 9.4 15.9 14.6 15.3 19.4',
        reset: 'M18.6 12.4C18.3 16.4 14.9 19.3 11.2 18.9C7.4 18.5 4.9 15.2 5.4 11.5C5.9 7.9 9.2 5.4 12.8 5.8C14.6 6 16 6.9 17 8.1M17.6 4.2L17.1 8.5L12.9 8.2',
        del: 'M6 6.3C9 9.4 14.8 15.3 18.2 18.1M18 5.8C15.2 9.2 9.3 14.6 6.2 18.4',
        dup: 'M9 8.6C12 8.3 15.8 8.1 19 8.7C19.4 12 19.3 16.2 18.8 19.3C14.6 19.6 11.6 19.5 9.1 19.2C8.8 15.5 9.1 11.6 9 8.6ZM15.2 5C11.5 4.7 8 4.9 5.4 5.2C5 8.6 5.3 11.8 5.6 14.6',
        clock: 'M12 4.6C16.2 4.4 19.7 7.7 19.6 12C19.5 16.2 16.1 19.7 11.9 19.6C7.7 19.5 4.4 16.1 4.5 11.9C4.6 7.9 7.9 4.7 12 4.6ZM12.2 8.4L11.9 12.3L14.5 14M9.6 2.6C11 2.4 13 2.5 14.6 2.6',
        plus: 'M12.3 3.6C12 8 12.4 14.6 11.7 20.6M13 5.4C12.7 9.8 13 15 12.5 19M3.4 12.5C8.4 11.5 15.2 12.6 20.8 11.4M4.6 11.4C9.6 12.3 14.6 11.3 19.9 12.8',
        up: 'M5 15C8 11.4 10.2 8.8 12.2 6.4C14 9 16.4 11.8 19.2 14.8',
        down: 'M5 9C8 12.6 10.2 15.2 12.2 17.6C14 15 16.4 12.2 19.2 9.2'
    };
    function ic(k) { return '<svg viewBox="0 0 24 24"><path d="' + P[k] + '"/></svg>'; }
    $('addbtn').innerHTML = ic('plus');

    // ---- Звук: коричневый шум во время таймера и сигнал завершения ----
    var actx = null, noiseSrc = null, noiseGain = null;
    function ensureCtx() {
        try {
            if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; actx = new AC(); }
            if (actx.state === 'suspended') actx.resume();
        } catch (e) { return null; }
        return actx;
    }
    function startNoise() {
        var c = ensureCtx(); if (!c || noiseSrc) return;
        var rate = c.sampleRate, len = rate * 4, N = Math.floor(rate * 0.1);
        var buf = c.createBuffer(1, len, rate), d = buf.getChannelData(0), last = 0, i;
        for (i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
        for (i = 0; i < N; i++) { d[i] = d[i] * (i / N) + d[len - N + i] * (1 - i / N); }
        var src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.loopEnd = (len - N) / rate;
        var g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(0.3, c.currentTime + 0.6);
        src.connect(g); g.connect(c.destination); src.start();
        noiseSrc = src; noiseGain = g;
    }
    function stopNoise() {
        if (!noiseSrc) return;
        var s = noiseSrc, g = noiseGain; noiseSrc = null; noiseGain = null;
        try { g.gain.setTargetAtTime(0, actx.currentTime, 0.08); } catch (e) { }
        setTimeout(function () { try { s.stop(); } catch (e) { } }, 500);
    }
    function syncNoise() {
        if (items.some(function (i) { return i.timer && i.timer.endAt; })) startNoise(); else stopNoise();
    }
    function chime() {
        var c = ensureCtx(); if (!c) return;
        [659.25, 880, 1318.5].forEach(function (f, k) {
            var t0 = c.currentTime + k * 0.2, o = c.createOscillator(), g = c.createGain();
            o.type = 'sine'; o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1);
            o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 1.2);
        });
    }
    document.addEventListener('pointerdown', function () { ensureCtx(); syncNoise(); });

    // ---- Прогресс-бар, нарисованный от руки ----
    function plural(n) { var m = n % 100, d = n % 10; if (m > 10 && m < 15) return 'дел'; if (d === 1) return 'дело'; if (d >= 2 && d <= 4) return 'дела'; return 'дел'; }
    function rr(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
    function wob(x1, y1, x2, y2, s) {
        var len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(len / 45)), d = 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1), i, t, x, y;
        for (i = 1; i <= n; i++) {
            t = i / n; x = x1 + (x2 - x1) * t; y = y1 + (y2 - y1) * t;
            if (i < n) { x += (rr(s + i) - .5) * 2; y += (rr(s + i + 50) - .5) * 2; }
            d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
        }
        return d;
    }
    function drawProgress() {
        var wrap = $('progress'), svg = $('pbar'), total = items.length;
        wrap.style.display = 'block';
        wrap.classList.toggle('off', !total);
        var done = items.filter(function (i) { return i.done }).length;
        $('plabel').textContent = 'Сделано ' + done + ' ' + plural(done) + ' из ' + total;
        $('ppct').textContent = (total ? Math.round(done / total * 100) : 0) + '%';
        var W = svg.clientWidth, H = 30; if (!W) return;
        var f = total ? done / total : 0, x0 = 3, x1 = W - 3, y0 = 5, y1 = 25, fw = x0 + (x1 - x0) * f, h = '', x, k;
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
        if (f > 0) {
            h += '<clipPath id="pclip"><rect x="' + x0 + '" y="' + y0 + '" width="' + (fw - x0) + '" height="' + (y1 - y0) + '"/></clipPath>' +
                '<g clip-path="url(#pclip)" style="stroke:var(--accent)" stroke-width="1.6" stroke-linecap="round" fill="none">';
            for (x = x0 - 20, k = 0; x < fw; x += 6, k++) { h += '<path d="' + wob(x + (rr(k) - .5) * 2, y1 + 1, x + 16 + (rr(k + 9) - .5) * 2, y0 - 1, k * 3) + '"/>'; }
            h += '</g>';
        }
        h += '<g stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
            '<path d="' + wob(x0 - 2, y0, x1 + 3, y0 - .5, 1) + '"/><path d="' + wob(x1, y0 - 3, x1 + .5, y1 + 2, 20) + '"/>' +
            '<path d="' + wob(x1 + 2, y1, x0 - 3, y1 + .5, 40) + '"/><path d="' + wob(x0, y1 + 3, x0 - .5, y0 - 2, 60) + '"/></g>';
        svg.innerHTML = h;
    }
    window.addEventListener('resize', drawProgress);

    // ---- Данные ----
    function save() { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) { } }
    function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function fmt(ms) { var s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60; return (h ? h + ':' : '') + (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r; }
    function left(t) { return t.endAt ? Math.max(0, t.endAt - Date.now()) : t.left; }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }); }
    function byId(id) { return items.filter(function (i) { return i.id === id })[0]; }
    function find(el) { var li = el.closest('li'); return li ? byId(li.dataset.id) : null; }

    function render() {
        if (drag) { pending = true; return; }
        rendering = true;
        // выполненные — в конце, порядок внутри групп сохраняется
        items = items.filter(function (i) { return !i.done }).concat(items.filter(function (i) { return i.done }));
        syncNoise();
        empty.style.display = items.length ? 'none' : 'block';
        drawProgress();
        list.innerHTML = items.map(function (it) {
            var t = it.timer, run = t && t.endAt, ed = edit && edit.id === it.id;
            var html = '<li data-id="' + it.id + '" data-done="' + (it.done ? 1 : 0) + '" class="' + (it.done ? 'done ' : '') + (run ? 'run' : '') + '">' +
                '<input type="checkbox" class="chk" ' + (it.done ? 'checked ' : '') + 'aria-label="Выполнено">' +
                (ed ? '<input class="edit" data-f="text" value="' + esc(edit.text) + '" aria-label="Текст дела">' : '<span class="txt">' + esc(it.text) + '</span>');
            if (ed) { html += '<span class="tm"><input class="edit t" data-f="time" inputmode="numeric" value="' + esc(edit.time) + '" aria-label="Время таймера"><span class="spin"><button type="button" class="step" data-d="1" aria-label="Больше">' + ic('up') + '</button><button type="button" class="step" data-d="-1" aria-label="Меньше">' + ic('down') + '</button></span></span>'; }
            else if (t) {
                html += '<span class="tm">' +
                    '<span class="time">' + fmt(left(t)) + '</span>' +
                    '<button class="toggle" title="' + (run ? 'Остановить' : 'Запустить') + '" aria-label="' + (run ? 'Остановить' : 'Запустить') + '">' + ic(run ? 'pause' : 'play') + '</button>' +
                    '' +
                    '</span>';
            }
            return html + '<button class="act dup" title="Дублировать" aria-label="Дублировать">' + ic('dup') + '</button>' +
                '<button class="act del" title="Удалить" aria-label="Удалить">' + ic('del') + '</button></li>';
        }).join('');
        rendering = false;
        if (edit) {
            [].forEach.call(list.querySelectorAll('.edit.t'), fitT);
            var inp = list.querySelector('.edit[data-f="' + edit.focus + '"]');
            if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { } }
        }
    }

    function add() {
        var text = input.value.trim();
        if (!text) return;
        var it = { id: uid(), text: text, done: false, timer: null };
        var sec = newSec;
        if (sec > 0) it.timer = { total: sec * 1000, left: sec * 1000, endAt: null };
        items.push(it);
        input.value = ''; newSec = 0; newEdit = false; renderNew(); updateAdding();
        save(); render(); input.focus();
    }

    function pauseOthers(except) {
        items.forEach(function (o) {
            if (o !== except && o.timer && o.timer.endAt) { o.timer.left = left(o.timer); o.timer.endAt = null; }
        });
    }

    list.addEventListener('click', function (e) {
        var it = find(e.target); if (!it) return;
        if (e.target.closest('.del')) { items = items.filter(function (i) { return i !== it }); }
        else if (e.target.closest('.dup')) {
            var c = { id: uid(), text: it.text, done: false, timer: it.timer ? { total: it.timer.total, left: it.timer.total, endAt: null } : null };
            items.splice(items.indexOf(it) + 1, 0, c);
        }
        else if (e.target.closest('.toggle')) {
            var t = it.timer;
            if (t.endAt) { t.left = left(t); t.endAt = null; }
            else {
                pauseOthers(it);                 // одновременно работает только один таймер
                if (t.left <= 0) t.left = t.total;
                t.endAt = Date.now() + t.left; it.done = false;
            }
        }
        else if (e.target.closest('.txt,.time')) {
            if (justDragged) return; if (it.timer && it.timer.endAt) { it.timer.left = left(it.timer); it.timer.endAt = null; }   // в режиме редактирования таймер на паузе
            var init = it.timer ? Math.ceil(left(it.timer) / 1000) : 0; edit = { id: it.id, text: it.text, time: fmtT(init), init: init, touched: false, focus: e.target.closest('.time') ? 'time' : 'text' };
        }
        else return;
        save(); render();
    });
    list.addEventListener('change', function (e) {
        if (!e.target.classList.contains('chk')) return;
        var it = find(e.target); if (!it) return;
        it.done = e.target.checked;
        if (it.timer) { it.timer.endAt = null; it.timer.left = it.done ? 0 : it.timer.total; } // отметили — 00:00, сняли — начальное значение
        save(); render();
    });

    // Редактирование текста и времени по клику
    function commit() {
        var ed = edit; if (!ed) return; edit = null;
        var it = byId(ed.id);
        if (!ed.cancel && it) {
            var v = ed.text.trim(); if (v) it.text = v;
            var sec = parseSec(ed.time), tot = sec * 1000;
            if (ed.touched && sec <= 0) it.timer = null;                       // пустое поле — таймер удален
            else if (!ed.touched || sec <= 0) { /* без изменений */ }
            else if (!it.timer) it.timer = { total: tot, left: it.done ? 0 : tot, endAt: null };   // число — таймер добавлен
            else if (sec !== ed.init) { it.timer.total = tot; it.timer.endAt = null; it.timer.left = it.done ? 0 : tot; }
        }
        save(); render();
    }
    list.addEventListener('input', function (e) {
        if (!edit || !e.target.classList.contains('edit')) return;
        if (e.target.dataset.f === 'time') { clean(e.target); edit.time = e.target.value; edit.touched = true; }
        else edit.text = e.target.value;
    });
    list.addEventListener('keydown', function (e) {
        if (!e.target.classList.contains('edit')) return;
        if (e.key === 'Enter') e.target.blur();
        else if (e.key === 'Escape') { edit.cancel = true; e.target.blur(); }
    });
    list.addEventListener('focusout', function (e) {
        if (rendering || !edit || !e.target.classList.contains('edit')) return;
        setTimeout(function () {   // переход между полями текста и времени не завершает редактирование
            var a = document.activeElement;
            if (edit && !(a && a.classList && (a.classList.contains('edit') || a.classList.contains('step')))) commit();
        }, 0);
    });

    // Перетаскивание: менять порядок можно только внутри своей группы (невыполненные / выполненные)
    function startDrag() {
        if (!press || drag) return;
        var r = press.li.getBoundingClientRect();
        drag = { li: press.li, grab: press.y - r.top, h: r.height };
        press.li.classList.add('drag');
        try { press.li.setPointerCapture(press.pid); } catch (e) { }
        if (press.timer) clearTimeout(press.timer);
    }
    function moveDrag(y) {
        var li = drag.li, top = y - drag.grab, c = top + drag.h / 2, n = 0, s, r, nat;
        li.style.transform = '';
        nat = li.getBoundingClientRect().top;
        while (n++ < 20) {
            s = li.previousElementSibling;
            if (s && s.dataset.done === li.dataset.done) {
                r = s.getBoundingClientRect();
                if (c < r.top + r.height / 2) { list.insertBefore(li, s); nat = li.getBoundingClientRect().top; continue; }
            }
            s = li.nextElementSibling;
            if (s && s.dataset.done === li.dataset.done) {
                r = s.getBoundingClientRect();
                if (c > r.top + r.height / 2) { list.insertBefore(li, s.nextElementSibling); nat = li.getBoundingClientRect().top; continue; }
            }
            break;
        }
        li.style.transform = 'translateY(' + (top - nat) + 'px)';
    }
    function endPress() {
        if (press && press.timer) clearTimeout(press.timer);
        press = null;
        if (!drag) return;
        var li = drag.li; li.style.transform = ''; li.classList.remove('drag');
        var order = [].map.call(list.children, function (n) { return n.dataset.id });
        items = order.map(byId).filter(Boolean);
        drag = null; pending = false;
        justDragged = true; setTimeout(function () { justDragged = false }, 0);
        save(); render();
    }
    list.addEventListener('pointerdown', function (e) {
        if (edit || e.button > 0 || e.target.closest('button,input')) return;
        var li = e.target.closest('li'); if (!li) return;
        press = { li: li, x: e.clientX, y: e.clientY, pid: e.pointerId, touch: e.pointerType === 'touch', timer: null };
        if (press.touch) press.timer = setTimeout(startDrag, 320);   // на сенсоре — долгое нажатие
    });
    document.addEventListener('pointermove', function (e) {
        if (drag) { moveDrag(e.clientY); return; }
        if (!press) return;
        var dist = Math.hypot(e.clientX - press.x, e.clientY - press.y);
        if (press.touch) { if (dist > 8) { clearTimeout(press.timer); press = null; } }
        else if (dist > 4) { startDrag(); if (drag) moveDrag(e.clientY); }
    });
    document.addEventListener('pointerup', endPress);
    document.addEventListener('pointercancel', endPress);
    document.addEventListener('touchmove', function (e) { if (drag) e.preventDefault(); }, { passive: false });

    // ---- Поле времени: 0:00 или 0:00:00, стрелки меняют минуты, долгое нажатие — часы ----
    function parseSec(s) {
        var p = String(s).split(':').map(function (x) { return parseInt(x, 10) || 0 }).slice(-3), sec;
        if (p.length === 1) sec = p[0] * 60; else if (p.length === 2) sec = p[0] * 60 + p[1]; else sec = p[0] * 3600 + p[1] * 60 + p[2];
        return Math.min(359999, Math.max(0, sec));
    }
    function fmtT(sec) {
        var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
        return (h > 0 ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }
    var mctx = document.createElement('canvas').getContext('2d');
    function fitT(inp) {   // ширина по реальной ширине текста, чтобы цифры не обрезались
        var cs = getComputedStyle(inp); mctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        inp.style.width = Math.max(84, Math.ceil(mctx.measureText(inp.value || '0').width) + 6 + 28) + 'px';
    }
    function clean(inp) { var c = inp.value.replace(/[^0-9:]/g, '').slice(0, 8); if (c !== inp.value) inp.value = c; fitT(inp); }
    function bump(inp, v) {
        if (!inp || !inp.isConnected) return;
        inp.value = fmtT(Math.min(359999, Math.max(0, parseSec(inp.value) + v)));
        inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var hold = null;
    document.addEventListener('mousedown', function (e) { if (e.target.closest && e.target.closest('.step')) e.preventDefault(); });
    document.addEventListener('pointerdown', function (e) {
        var b = e.target.closest && e.target.closest('.step'); if (!b) return;
        e.preventDefault();
        var d = +b.dataset.d, isNew = b.classList.contains('nstep'), tm = b.closest('.tm'), inp = tm ? tm.querySelector('.edit.t') : null, long = false, h = {};
        var go = function (v) { if (isNew) bumpNew(v); else bump(inp, v); };
        h.t = setTimeout(function loop() { long = true; go(d * 900); h.t = setTimeout(loop, 600); }, 500);
        h.up = function (tap) { clearTimeout(h.t); if (tap && !long) go(d * 300); if (!isNew && inp && inp.isConnected) inp.focus(); };
        hold = h;
    });
    document.addEventListener('pointerup', function () { if (hold) { var h = hold; hold = null; h.up(true); } });
    document.addEventListener('pointercancel', function () { if (hold) { var h = hold; hold = null; h.up(false); } });
    // ---- Таймер в строке «Новое дело»: показывается только в режиме добавления ----
    var form = $('form'), ntm = $('ntm'), newSec = 0, newEdit = false;
    function renderNew() {
        var arrows = '<span class="spin"><button type="button" class="step nstep" data-d="1" aria-label="Больше">' + ic('up') + '</button><button type="button" class="step nstep" data-d="-1" aria-label="Меньше">' + ic('down') + '</button></span>';
        if (newEdit) {
            ntm.innerHTML = '<input class="edit t" id="mins" data-f="time" inputmode="numeric" value="' + fmtT(newSec) + '" aria-label="Время таймера">' + arrows;
            mins = $('mins'); fitT(mins);
        } else {
            ntm.innerHTML = '<span class="time">' + fmt(newSec * 1000) + '</span>' + arrows;
        }
    }
    function bumpNew(v) { newSec = Math.min(359999, Math.max(0, newSec + v)); renderNew(); if (newEdit) focusMins(); updateAdding(); }
    function updateAdding() {
        form.classList.toggle('adding', form.contains(document.activeElement) || !!input.value.trim() || newSec > 0 || newEdit);
    }
    function focusMins() { mins = $('mins'); if (mins) { mins.focus(); try { mins.setSelectionRange(mins.value.length, mins.value.length); } catch (x) { } } }
    form.addEventListener('focusin', updateAdding);
    form.addEventListener('focusout', function () { setTimeout(updateAdding, 0); });
    form.addEventListener('mousedown', function (e) { if (e.target.closest('.nt') && e.target.id !== 'mins') e.preventDefault(); });
    input.addEventListener('input', updateAdding);
    ntm.addEventListener('click', function (e) {
        if (e.target.closest('.time')) { newEdit = true; renderNew(); focusMins(); }
    });
    ntm.addEventListener('input', function (e) {
        if (e.target.id !== 'mins') return;
        clean(e.target); newSec = parseSec(e.target.value); updateAdding();
    });
    ntm.addEventListener('keydown', function (e) {
        if (e.target.id === 'mins' && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); e.target.blur(); }
    });
    ntm.addEventListener('focusout', function (e) {
        if (e.target.id !== 'mins') return;
        setTimeout(function () {
            var a = document.activeElement;
            if (newEdit && !(a && a.classList && (a.id === 'mins' || a.classList.contains('step')))) { newEdit = false; renderNew(); updateAdding(); }
        }, 0);
    });
    renderNew();
    $('form').addEventListener('submit', add);


    // Тик: обновляем цифры и завершаем дела по истечении времени
    setInterval(function () {
        var changed = false;
        items.forEach(function (it) {
            var t = it.timer; if (!t || !t.endAt) return;
            var l = left(t);
            if (l <= 0) { t.endAt = null; t.left = 0; it.done = true; changed = true; chime(); return; }
            var el = list.querySelector('li[data-id="' + it.id + '"] .time');
            if (el) el.textContent = fmt(l);
        });
        if (changed) { save(); render(); }
    }, 250);

    render();
})();