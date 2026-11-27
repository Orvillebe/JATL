/**
 * JATL - Just A Time Logger
 *
 * Structure:
 *   Helpers    - shared utilities (DOM, dates, time parsing)
 *   Register   - entry form + week view
 *   Report     - overview with filters + CSV export
 *   Manage     - CRUD for customers, projects, phases
 *   App        - init, auth, navigation
 */

/* =============================================
   Helpers
   ============================================= */

const Helpers = (() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  let toastTimer = null;
  function toast(msg, ms = 2000) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  // Escape text before it goes into innerHTML or an attribute.
  // Same function as JAPT `UI.esc`. Use it around every name, note and phase.
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // The one place where failed saves and deletes surface.
  // Returns the result of fn (or true when fn returns nothing), or null when it failed.
  // Callers only clear what the user typed when act() did not return null.
  async function act(fn, failMsg = 'Bewaren lukte niet. Probeer opnieuw.') {
    try {
      const result = await fn();
      return result === undefined ? true : result;
    } catch (e) {
      console.error(e);
      toast(e?.code === '23503' ? 'Er staan nog uren op. Zet hem op inactief.' : failMsg, 4000);
      return null;
    }
  }

  function getWeekDates(offset = 0) {
    const now = new Date();
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1) + (offset * 7);
    const monday = new Date(now.getFullYear(), now.getMonth(), diff);
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      dates.push(d);
    }
    return dates;
  }

  function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateShort(d) {
    return d.toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function formatWeekLabel(dates) {
    const from = dates[0].toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' });
    const to = dates[6].toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' });
    return `${from} - ${to}`;
  }

  // Reading hours input lives in time.js (pure, tested): minutes, 0 for empty, null when not understood.
  const { parseTime, formatClock } = JatlTime;
  const TIME_HELP = 'Schrijf bv. 1:30, 1.5, 90m, 40min of 1u30 (hoogstens 24 uur).';

  function formatHours(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (m === 0) return `${h}u`;
    return `${h}u${String(m).padStart(2, '0')}`;
  }

  // Hand the user a file to save (CSV export, backup).
  function download(text, type, filename) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return { $, $$, toast, esc, act, download, getWeekDates, formatDate, formatDateShort, formatWeekLabel, parseTime, formatClock, TIME_HELP, formatHours };
})();


/* =============================================
   Register - entry form + week view
   ============================================= */

const Register = (() => {
  const { $, $$, toast, esc, act, getWeekDates, formatDate, formatDateShort, formatWeekLabel, parseTime, formatClock, TIME_HELP, formatHours } = Helpers;

  // After typing in a day field: show how it was read ("40min" -> "0:40"), or mark it when not understood.
  // Returns minutes or null.
  function checkDayInput(inp) {
    const minutes = parseTime(inp.value);
    inp.classList.toggle('invalid', minutes === null);
    if (minutes) inp.value = formatClock(minutes);
    return minutes;
  }

  let editingIds = null;

  function clearEditMode() {
    editingIds = null;
    const btn = $('#btnSaveEntry');
    btn.textContent = 'Opslaan';
    btn.classList.remove('btn-editing');
    $$('.entry-swipe').forEach(r => r.classList.remove('entry-editing'));
  }

  async function populateDropdowns(weekOffset) {
    const customers = await DataService.getCustomers();
    const phases = await DataService.getPhases();

    const custSel = $('#entryCustomer');
    custSel.innerHTML = '<option value="">Kies...</option>' +
      customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');

    if (phases.length > 0) {
      $('#phaseRow').style.display = '';
      $('#entryPhase').innerHTML = phases.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
    } else {
      $('#phaseRow').style.display = 'none';
      $('#entryPhase').innerHTML = '';
    }

    highlightToday(weekOffset);

    // Customer and project always start at "Kies...", also after a tab switch or a change in Manage.
    // The customer list was just rebuilt, so the project list must follow, or a project could stay
    // selected without a customer.
    await updateProjectDropdown();

    // A half-done edit cannot survive this: without its customer and project, saving would turn the
    // edited hours into a new entry. Leave edit mode and empty the form.
    if (editingIds) {
      clearEditMode();
      $$('.day-input').forEach(inp => { inp.value = ''; inp.classList.remove('invalid'); });
      $('#entryNote').value = '';
      $('#noteField').classList.remove('visible');
      $('#noteToggle').textContent = '+ notitie';
    }
  }

  function highlightToday(weekOffset) {
    const dates = getWeekDates(weekOffset);
    const today = formatDate(new Date());
    const dayNames = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
    $$('.day-label').forEach((label, i) => {
      const isToday = formatDate(dates[i]) === today;
      label.classList.toggle('is-today', isToday);
      label.textContent = `${dayNames[i]} ${dates[i].getDate()}`;
    });
  }

  async function updateProjectDropdown() {
    const customerId = $('#entryCustomer').value;
    const projSel = $('#entryProject');
    if (!customerId) {
      projSel.innerHTML = '<option value="">Kies...</option>';
      return;
    }
    const projects = await DataService.getProjectsByCustomer(customerId);
    projSel.innerHTML = '<option value="">Kies...</option>' +
      projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  }

  // Replace entries without losing hours when a step fails (release 1; release 2 uses replace_entries).
  // 1. Add the new rows. 2. Only then remove the old ones.
  // If an add fails, the rows added so far are removed again, so a retry starts clean.
  // If a remove fails, the new rows stay and the old ones that remain are visible in the week.
  // Returns true when everything went through.
  async function addThenRemove(newRows, oldIds) {
    const added = [];
    const addOk = await act(async () => {
      for (const r of newRows) added.push((await DataService.addEntry(r)).id);
    }, 'Bewaren lukte niet. Je invoer staat er nog. Probeer opnieuw.');
    if (addOk === null) {
      const undone = await act(async () => {
        for (const id of added) await DataService.removeEntry(id);
      }, 'Bewaren lukte maar deels, en terugdraaien ook niet. Controleer de week voor je opnieuw bewaart.');
      return false;
    }
    const removeOk = await act(async () => {
      for (const id of oldIds) await DataService.removeEntry(id);
    }, 'De nieuwe uren staan erin, maar de oude konden niet weg. Controleer de week en verwijder wat dubbel staat.');
    return removeOk !== null;
  }

  async function saveEntry(weekOffset, memberId) {
    const customerId = $('#entryCustomer').value;
    const projectId = $('#entryProject').value;
    const phase = $('#entryPhase').value || '';
    const note = $('#entryNote').value.trim();

    if (!customerId || !projectId) {
      toast('Kies klant en project');
      return;
    }

    const dates = getWeekDates(weekOffset);
    const dayInputs = $$('.day-input');
    let totalSaved = 0;

    // Refuse to save when any field is not understood: never guess what was meant.
    const unclear = [...dayInputs].filter(inp => checkDayInput(inp) === null);
    if (unclear.length) {
      toast(`"${unclear[0].value}" begrijp ik niet. ${TIME_HELP}`, 5000);
      unclear[0].focus();
      return;
    }

    for (let i = 0; i < dayInputs.length; i++) {
      const minutes = parseTime(dayInputs[i].value);
      if (!minutes || minutes <= 0) continue;
      totalSaved += minutes;
    }

    if (totalSaved === 0) {
      toast('Vul uren in bij minstens 1 dag');
      return;
    }

    // Add the new entries first, remove the old ones only after all adds succeeded.
    // On failure, take back what this attempt added, so trying again does not double hours.
    // Release 2 replaces this with one database transaction (replace_entries).
    const oldIds = editingIds;
    const rows = [];
    for (let i = 0; i < dayInputs.length; i++) {
      const minutes = parseTime(dayInputs[i].value);
      if (minutes > 0) rows.push({ memberId, customerId, projectId, phase, date: formatDate(dates[i]), minutes, note });
    }
    const ok = await addThenRemove(rows, oldIds || []);

    if (!ok) {
      // Keep what the user typed; show the week as it is now in the database.
      renderWeek(weekOffset, memberId);
      return;
    }

    clearEditMode();

    dayInputs.forEach(inp => { inp.value = ''; inp.classList.remove('invalid'); });
    $('#entryNote').value = '';
    $('#noteField').classList.remove('visible');
    $('#noteToggle').textContent = '+ notitie';

    const btn = $('#btnSaveEntry');
    btn.classList.add('btn-saved');
    btn.textContent = '✓ Opgeslagen';
    setTimeout(() => {
      btn.classList.remove('btn-saved');
      // Do not overwrite "Bewerken opslaan" when the user started editing within these 1.5 s.
      if (!editingIds) btn.textContent = 'Opslaan';
    }, 1500);

    renderWeek(weekOffset, memberId);
  }

  async function renderWeek(weekOffset, memberId) {
    const dates = getWeekDates(weekOffset);
    $('#weekLabel').textContent = formatWeekLabel(dates);

    const entries = await DataService.getEntries({
      memberId,
      dateFrom: formatDate(dates[0]),
      dateTo: formatDate(dates[6])
    });

    const projects = await DataService.getProjects();
    const customers = await DataService.getCustomers();

    const totalMinutes = entries.reduce((s, e) => s + e.minutes, 0);
    $('#weekTotal').innerHTML = `Totaal: <strong>${formatHours(totalMinutes)}</strong>`;

    const container = $('#weekEntries');
    const summaryContainer = $('#weekSummary');

    if (entries.length === 0) {
      summaryContainer.innerHTML = '';
      container.innerHTML = '<div class="empty-state">Geen registraties deze week</div>';
      return;
    }

    renderWeekSummary(summaryContainer, entries, projects, customers);
    renderWeekEntries(container, entries, projects, customers, dates, weekOffset, memberId);
  }

  function renderWeekSummary(container, entries, projects, customers) {
    const summaryMap = {};
    for (const e of entries) {
      const key = `${e.projectId}__${e.phase}`;
      if (!summaryMap[key]) summaryMap[key] = { projectId: e.projectId, customerId: e.customerId, phase: e.phase, minutes: 0 };
      summaryMap[key].minutes += e.minutes;
    }

    container.innerHTML = Object.values(summaryMap).map(s => {
      const proj = projects.find(p => p.id === s.projectId);
      const cust = customers.find(c => c.id === s.customerId);
      return `<div class="week-chip" data-customer="${esc(s.customerId)}" data-project="${esc(s.projectId)}" data-phase="${esc(s.phase)}">
        <div class="week-chip-project">${esc(proj?.name || '?')}</div>
        <div class="week-chip-detail">${esc(cust?.name || '?')}${s.phase ? ' / ' + esc(s.phase) : ''}</div>
        <div class="week-chip-hours">${formatHours(s.minutes)}</div>
      </div>`;
    }).join('');

    container.querySelectorAll('.week-chip').forEach(chip => {
      chip.addEventListener('click', async () => {
        clearEditMode();
        $('#entryCustomer').value = chip.dataset.customer;
        await updateProjectDropdown();
        $('#entryProject').value = chip.dataset.project;
        $('#entryPhase').value = chip.dataset.phase;
        $$('.day-input').forEach(inp => { inp.value = ''; inp.classList.remove('invalid'); });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        $$('.week-chip').forEach(c => c.classList.remove('week-chip-active'));
        chip.classList.add('week-chip-active');
      });
    });
  }

  function renderWeekEntries(container, entries, projects, customers, dates, weekOffset, memberId) {
    const byDate = {};
    for (const d of dates) byDate[formatDate(d)] = [];
    for (const e of entries) {
      if (byDate[e.date]) byDate[e.date].push(e);
    }

    let html = '';
    for (const d of [...dates].reverse()) {
      const key = formatDate(d);
      const dayEntries = byDate[key];
      if (dayEntries.length === 0) continue;

      const dayTotal = dayEntries.reduce((s, e) => s + e.minutes, 0);
      html += `<div class="day-group">
        <div class="day-header">
          <span>${formatDateShort(d)}</span>
          <span class="day-header-hours">${formatHours(dayTotal)}</span>
        </div>`;

      const grouped = groupEntries(dayEntries);

      for (const e of grouped) {
        const proj = projects.find(p => p.id === e.projectId);
        const cust = customers.find(c => c.id === e.customerId);
        html += `<div class="entry-swipe" data-entry-ids="${esc(e.ids.join(','))}" data-minutes="${e.minutes}" data-customer="${esc(e.customerId)}" data-project="${esc(e.projectId)}" data-phase="${esc(e.phase)}" data-note="${esc(e.note)}" data-date="${esc(e.date)}">
          <div class="entry-action-left">
            <button class="entry-action entry-action-delete">Verwijder</button>
          </div>
          <div class="entry-row">
            <div class="entry-project">
              <div class="entry-project-name">${esc(proj?.name || '?')}</div>
              <div class="entry-project-detail">${esc(cust?.name || '?')}${e.phase ? ' / ' + esc(e.phase) : ''}${e.note ? ' / ' + esc(e.note) : ''}</div>
            </div>
            <div class="entry-hours">${formatHours(e.minutes)}</div>
          </div>
          <div class="entry-action-right">
            <button class="entry-action entry-action-edit">Bewerken</button>
          </div>
        </div>`;
      }
      html += '</div>';
    }

    container.innerHTML = html;
    bindEntryActions(container, weekOffset, memberId);
  }

  function groupEntries(dayEntries) {
    const grouped = [];
    const groupMap = {};
    for (const e of dayEntries) {
      const key = `${e.projectId}__${e.phase}__${e.note || ''}`;
      if (groupMap[key]) {
        groupMap[key].minutes += e.minutes;
        groupMap[key].ids.push(e.id);
      } else {
        const g = { ...e, minutes: e.minutes, ids: [e.id] };
        groupMap[key] = g;
        grouped.push(g);
      }
    }
    return grouped;
  }

  function fillFormForEdit(wrapper, weekOffset) {
    const ids = wrapper.dataset.entryIds.split(',');
    const dates = getWeekDates(weekOffset);

    $('#entryCustomer').value = wrapper.dataset.customer;
    updateProjectDropdown().then(() => {
      $('#entryProject').value = wrapper.dataset.project;
    });
    $('#entryPhase').value = wrapper.dataset.phase;

    const note = wrapper.dataset.note || '';
    if (note) {
      $('#noteField').classList.add('visible');
      $('#noteToggle').textContent = '- notitie';
      $('#entryNote').value = note;
    } else {
      $('#noteField').classList.remove('visible');
      $('#noteToggle').textContent = '+ notitie';
      $('#entryNote').value = '';
    }

    $$('.day-input').forEach(inp => { inp.value = ''; inp.classList.remove('invalid'); });
    const entryDate = wrapper.dataset.date;
    const dayIndex = dates.findIndex(d => formatDate(d) === entryDate);
    $$('.day-input').forEach(inp => inp.classList.remove('invalid'));
    if (dayIndex >= 0) {
      $$('.day-input')[dayIndex].value = formatClock(parseInt(wrapper.dataset.minutes));
    }

    editingIds = ids;
    $$('.entry-swipe').forEach(r => r.classList.remove('entry-editing'));
    wrapper.classList.add('entry-editing');
    const btn = $('#btnSaveEntry');
    btn.textContent = 'Bewerken opslaan';
    btn.classList.add('btn-editing');

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeAllSwipes(container) {
    container.querySelectorAll('.entry-swipe.swiped-left, .entry-swipe.swiped-right').forEach(el => {
      el.classList.remove('swiped-left', 'swiped-right');
      el.querySelector('.entry-row').style.transform = '';
    });
  }

  function closeContextMenu() {
    document.querySelectorAll('.context-menu').forEach(m => m.remove());
  }

  function bindEntryActions(container, weekOffset, memberId) {
    container.querySelectorAll('.entry-swipe').forEach(wrapper => {
      const row = wrapper.querySelector('.entry-row');
      const ids = wrapper.dataset.entryIds.split(',');
      let startX = 0;
      let currentX = 0;
      let swiping = false;

      // --- Swipe (touch) ---
      row.addEventListener('touchstart', (e) => {
        startX = e.touches[0].clientX;
        currentX = startX;
        swiping = false;
        row.style.transition = 'none';
      }, { passive: true });

      row.addEventListener('touchmove', (e) => {
        currentX = e.touches[0].clientX;
        const dx = currentX - startX;
        if (Math.abs(dx) > 10) swiping = true;
        row.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`;
      }, { passive: true });

      row.addEventListener('touchend', () => {
        row.style.transition = 'transform 0.2s';
        const dx = currentX - startX;
        if (dx < -40) {
          closeAllSwipes(container);
          wrapper.classList.add('swiped-left');
          wrapper.classList.remove('swiped-right');
          row.style.transform = 'translateX(-90px)';
        } else if (dx > 40) {
          closeAllSwipes(container);
          wrapper.classList.add('swiped-right');
          wrapper.classList.remove('swiped-left');
          row.style.transform = 'translateX(90px)';
        } else {
          wrapper.classList.remove('swiped-left', 'swiped-right');
          row.style.transform = '';
        }
      });

      // --- Right-click context menu (desktop) ---
      row.addEventListener('contextmenu', (evt) => {
        evt.preventDefault();
        closeAllSwipes(container);
        closeContextMenu();

        const menu = document.createElement('div');
        menu.className = 'context-menu';
        menu.innerHTML = `
          <button class="context-menu-item context-menu-edit">Bewerken</button>
          <button class="context-menu-item context-menu-delete">Verwijder</button>
        `;
        menu.style.top = `${evt.clientY}px`;
        menu.style.left = `${evt.clientX}px`;
        document.body.appendChild(menu);

        menu.querySelector('.context-menu-edit').addEventListener('click', () => {
          closeContextMenu();
          fillFormForEdit(wrapper, weekOffset);
        });

        menu.querySelector('.context-menu-delete').addEventListener('click', async () => {
          closeContextMenu();
          const ids = wrapper.dataset.entryIds.split(',');
          await act(async () => {
            for (const id of ids) await DataService.removeEntry(id);
          }, 'Verwijderen lukte niet (of maar deels). Controleer de week.');
          clearEditMode();
          renderWeek(weekOffset, memberId);
        });

        setTimeout(() => {
          document.addEventListener('click', closeContextMenu, { once: true });
        }, 0);
      });

      // --- Single click: inline hour edit ---
      row.addEventListener('click', (evt) => {
        if (swiping) { swiping = false; return; }
        if (wrapper.classList.contains('swiped-left') || wrapper.classList.contains('swiped-right')) return;

        const hoursEl = row.querySelector('.entry-hours');
        if (hoursEl.querySelector('input')) return;

        const currentMinutes = wrapper.dataset.minutes;
        const entryIds = wrapper.dataset.entryIds.split(',');
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        const mins = parseInt(currentMinutes);
        const editH = Math.floor(mins / 60);
        const editM = mins % 60;
        input.value = editM === 0 ? `${editH}` : `${editH}:${String(editM).padStart(2, '0')}`;
        input.className = 'entry-hours-edit';
        hoursEl.textContent = '';
        hoursEl.appendChild(input);
        input.focus();
        input.select();

        let cancelled = false;
        const save = async () => {
          if (cancelled) return;
          const newMinutes = parseTime(input.value);
          if (newMinutes === null) {
            // Not understood: change nothing, say why.
            toast(`"${input.value}" begrijp ik niet. Er is niets veranderd. ${TIME_HELP}`, 5000);
            hoursEl.textContent = formatHours(parseInt(currentMinutes));
            return;
          }
          if (newMinutes > 0 && newMinutes !== parseInt(currentMinutes)) {
            // Add the replacement first, then remove the originals (see addThenRemove).
            const original = await act(() => DataService.getEntries({ memberId, dateFrom: wrapper.dataset.date, dateTo: wrapper.dataset.date }),
              'Laden lukte niet. Er is niets veranderd.');
            const source = original?.find(e => e.id === entryIds[0]);
            if (original && !source) toast('Deze registratie bestaat niet meer. Er is niets veranderd.', 4000);
            if (source) {
              await addThenRemove([{
                memberId: source.memberId,
                customerId: source.customerId,
                projectId: source.projectId,
                phase: source.phase,
                date: source.date,
                minutes: newMinutes,
                note: source.note
              }], entryIds);
            }
            renderWeek(weekOffset, memberId);
          } else {
            hoursEl.textContent = formatHours(parseInt(currentMinutes));
          }
        };

        input.addEventListener('blur', save);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') input.blur();
          // Escape cancels: removing the input fires blur, which must not save.
          if (e.key === 'Escape') { cancelled = true; hoursEl.textContent = formatHours(parseInt(currentMinutes)); }
        });
      });

      // --- Swipe action buttons ---
      wrapper.querySelector('.entry-action-edit').addEventListener('click', () => {
        closeAllSwipes(container);
        fillFormForEdit(wrapper, weekOffset);
      });

      wrapper.querySelector('.entry-action-delete').addEventListener('click', async () => {
        const ids = wrapper.dataset.entryIds.split(',');
        await act(async () => {
          for (const id of ids) await DataService.removeEntry(id);
        }, 'Verwijderen lukte niet (of maar deels). Controleer de week.');
        clearEditMode();
        renderWeek(weekOffset, memberId);
      });
    });
  }

  function bindEvents(getWeekOffset, getMemberId, onWeekChange) {
    $$('.day-input').forEach(inp => {
      inp.addEventListener('blur', () => checkDayInput(inp));
      inp.addEventListener('input', () => inp.classList.remove('invalid'));
    });

    $('#entryCustomer').addEventListener('change', updateProjectDropdown);

    $('#noteToggle').addEventListener('click', () => {
      $('#noteField').classList.toggle('visible');
      const open = $('#noteField').classList.contains('visible');
      $('#noteToggle').textContent = open ? '- notitie' : '+ notitie';
      if (open) $('#entryNote').focus();
    });

    $('#btnSaveEntry').addEventListener('click', () => saveEntry(getWeekOffset(), getMemberId()));

    $('#weekPrev').addEventListener('click', () => {
      clearEditMode();
      onWeekChange(-1);
      renderWeek(getWeekOffset(), getMemberId());
      highlightToday(getWeekOffset());
    });

    $('#weekNext').addEventListener('click', () => {
      clearEditMode();
      onWeekChange(1);
      renderWeek(getWeekOffset(), getMemberId());
      highlightToday(getWeekOffset());
    });
  }

  return { populateDropdowns, renderWeek, highlightToday, bindEvents };
})();


/* =============================================
   Report - overview with filters + CSV export
   ============================================= */

const Report = (() => {
  const { $, esc, act, download, getWeekDates, formatDate, formatHours } = Helpers;

  async function render() {
    const customers = await DataService.getCustomers();
    const projects = await DataService.getProjects();
    const members = await DataService.getMembers();
    const phases = await DataService.getPhases();

    const prevCust = $('#reportCustomer').value;
    const prevProj = $('#reportProject').value;
    const prevMember = $('#reportMember').value;
    const prevPhase = $('#reportPhase').value;

    $('#reportCustomer').innerHTML = '<option value="">Alle</option>' +
      customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    $('#reportMember').innerHTML = '<option value="">Iedereen</option>' +
      members.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    $('#reportPhase').innerHTML = '<option value="">Alle</option>' +
      phases.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');

    $('#reportCustomer').value = prevCust;
    $('#reportMember').value = prevMember;
    $('#reportPhase').value = prevPhase;

    await updateReportProjects();
    $('#reportProject').value = prevProj;

    if (!$('#reportFrom').value) {
      const weekDates = getWeekDates(0);
      $('#reportFrom').value = formatDate(weekDates[0]);
      $('#reportTo').value = formatDate(weekDates[6]);
    }

    await update();
  }

  async function updateReportProjects() {
    const customerId = $('#reportCustomer').value;
    let projects;
    if (customerId) {
      projects = await DataService.getProjectsByCustomer(customerId);
    } else {
      projects = await DataService.getProjects();
    }
    $('#reportProject').innerHTML = '<option value="">Alle</option>' +
      projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  }

  function getFilters() {
    return {
      dateFrom: $('#reportFrom').value || undefined,
      dateTo: $('#reportTo').value || undefined,
      customerId: $('#reportCustomer').value || undefined,
      projectId: $('#reportProject').value || undefined,
      memberId: $('#reportMember').value || undefined,
      phase: $('#reportPhase').value || undefined
    };
  }

  async function update() {
    const filters = getFilters();
    const allEntries = await DataService.getEntries(filters);
    const projects = await DataService.getProjects();
    const customers = await DataService.getCustomers();
    const members = await DataService.getMembers();

    const totalMinutes = allEntries.reduce((s, e) => s + e.minutes, 0);
    const container = $('#reportResults');

    let html = `
      <div class="report-card">
        <div class="report-total">${formatHours(totalMinutes)}</div>
        <div class="report-total-label">${allEntries.length} registraties</div>
      </div>`;

    // Group: customer > project > phase, with entry indices for drill-down
    const byCustomer = {};
    for (let i = 0; i < allEntries.length; i++) {
      const e = allEntries[i];
      if (!byCustomer[e.customerId]) byCustomer[e.customerId] = {};
      if (!byCustomer[e.customerId][e.projectId]) byCustomer[e.customerId][e.projectId] = {};
      if (!byCustomer[e.customerId][e.projectId][e.phase || '']) byCustomer[e.customerId][e.projectId][e.phase || ''] = { minutes: 0, indices: [] };
      byCustomer[e.customerId][e.projectId][e.phase || ''].minutes += e.minutes;
      byCustomer[e.customerId][e.projectId][e.phase || ''].indices.push(i);
    }

    let drillId = 0;

    for (const [custId, projs] of Object.entries(byCustomer)) {
      const cust = customers.find(c => c.id === custId);
      const custIndices = [];
      for (const proj of Object.values(projs)) {
        for (const ph of Object.values(proj)) custIndices.push(...ph.indices);
      }
      const custTotal = custIndices.reduce((s, i) => s + allEntries[i].minutes, 0);

      html += `<div class="report-card">
        <div class="report-card-title report-drillable" data-drill="${drillId}">${esc(cust?.name || '?')} <span style="float:right">${formatHours(custTotal)}</span></div>
        <div class="report-drill" id="drill-${drillId}" data-indices="${custIndices.join(',')}" style="display:none"></div>`;
      drillId++;

      for (const [projId, phases] of Object.entries(projs)) {
        const proj = projects.find(p => p.id === projId);
        const projIndices = [];
        for (const ph of Object.values(phases)) projIndices.push(...ph.indices);
        const projTotal = projIndices.reduce((s, i) => s + allEntries[i].minutes, 0);

        html += `<div class="report-row report-row-project report-drillable" data-drill="${drillId}">
          <span>${esc(proj?.name || '?')}</span>
          <span class="report-row-hours">${formatHours(projTotal)}</span>
        </div>
        <div class="report-drill" id="drill-${drillId}" data-indices="${projIndices.join(',')}" style="display:none"></div>`;
        drillId++;

        for (const [phase, data] of Object.entries(phases)) {
          if (!phase) continue;
          html += `<div class="report-row report-row-phase report-drillable" data-drill="${drillId}">
            <span>${esc(phase)}</span>
            <span class="report-row-hours">${formatHours(data.minutes)}</span>
          </div>
          <div class="report-drill" id="drill-${drillId}" data-indices="${data.indices.join(',')}" style="display:none"></div>`;
          drillId++;
        }
      }
      html += '</div>';
    }

    if (allEntries.length === 0) {
      html += '<div class="empty-state">Geen registraties voor deze filters</div>';
    }

    container.innerHTML = html;

    // Bind drill-down clicks
    container.querySelectorAll('.report-drillable').forEach(row => {
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => {
        const drillEl = $(`#drill-${row.dataset.drill}`);
        if (drillEl.style.display !== 'none') {
          drillEl.style.display = 'none';
          drillEl.innerHTML = '';
          return;
        }
        // Close other open drills
        container.querySelectorAll('.report-drill').forEach(d => { d.style.display = 'none'; d.innerHTML = ''; });
        const indices = drillEl.dataset.indices.split(',').map(Number);
        const drillEntries = indices.map(i => allEntries[i]).sort((a, b) => b.date.localeCompare(a.date));
        drillEl.innerHTML = drillEntries.map(e => {
          const proj = projects.find(p => p.id === e.projectId);
          const member = members.find(m => m.id === e.memberId);
          return `<div class="report-drill-row">
            <span class="report-drill-date">${esc(e.date.slice(5).replace('-', '/'))}</span>
            <span class="report-drill-info">${esc(member?.name || '?')} / ${esc(proj?.name || '?')}${e.phase ? ' / ' + esc(e.phase) : ''}${e.note ? ' / ' + esc(e.note) : ''}</span>
            <span class="report-drill-hours">${formatHours(e.minutes)}</span>
          </div>`;
        }).join('');
        drillEl.style.display = 'block';
      });
    });
  }

  function bindEvents() {
    ['reportFrom', 'reportTo', 'reportCustomer', 'reportProject', 'reportMember', 'reportPhase'].forEach(id => {
      $(`#${id}`).addEventListener('change', update);
    });

    // Manual date change: show "Aangepast"
    ['reportFrom', 'reportTo'].forEach(id => {
      $(`#${id}`).addEventListener('change', () => {
        const sel = $('#reportPeriod');
        if (!sel.querySelector('option[value="custom"]')) {
          sel.insertAdjacentHTML('afterbegin', '<option value="custom">Aangepast</option>');
        }
        sel.value = 'custom';
      });
    });

    // Customer change: filter projects
    $('#reportCustomer').addEventListener('change', async () => {
      await updateReportProjects();
    });

    $('#btnExport').addEventListener('click', async () => {
      const csv = await act(() => DataService.exportCSV(getFilters()), 'Export lukte niet. Probeer opnieuw.');
      if (csv === null) return;
      download(csv, 'text/csv', `jatl-${formatDate(new Date())}.csv`);
    });

    // Period dropdown
    $('#reportPeriod').addEventListener('change', () => {
      const period = $('#reportPeriod').value;
      if (period === 'custom') return;

      const custom = $('#reportPeriod').querySelector('option[value="custom"]');
      if (custom) custom.remove();

      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      let from, to;

      switch (period) {
        case 'week':
          const weekDates = getWeekDates(0);
          from = formatDate(weekDates[0]);
          to = formatDate(weekDates[6]);
          break;
        case 'month':
          from = `${y}-${String(m + 1).padStart(2, '0')}-01`;
          to = formatDate(now);
          break;
        case 'quarter':
          const qStart = m - (m % 3);
          from = `${y}-${String(qStart + 1).padStart(2, '0')}-01`;
          to = formatDate(now);
          break;
        case 'year':
          from = `${y}-01-01`;
          to = formatDate(now);
          break;
        case 'all':
          from = '';
          to = '';
          break;
      }

      $('#reportFrom').value = from;
      $('#reportTo').value = to;
      update();
    });
  }

  return { render, bindEvents };
})();


/* =============================================
   Manage - CRUD for customers, projects, phases
   ============================================= */

const Manage = (() => {
  const { $, esc, act, download, toast } = Helpers;

  async function render() {
    const customers = await DataService.getCustomers();
    const projects = await DataService.getProjects();
    const phases = await DataService.getPhases();

    $('#manageCustomers').innerHTML = customers.map(c =>
      `<div class="manage-item">
        <span>${esc(c.name)}</span>
        <button class="btn btn-small btn-danger" data-remove-customer="${esc(c.id)}">&times;</button>
      </div>`
    ).join('');

    $('#manageProjects').innerHTML = projects.map(p => {
      const cust = customers.find(c => c.id === p.customerId);
      return `<div class="manage-item">
        <div><span>${esc(p.name)}</span><div class="manage-item-sub">${esc(cust?.name || '?')}</div></div>
        <button class="btn btn-small btn-danger" data-remove-project="${esc(p.id)}">&times;</button>
      </div>`;
    }).join('');

    $('#managePhases').innerHTML = phases.length === 0
      ? '<div class="empty-state" style="padding:8px 0">Geen fases ingesteld</div>'
      : phases.map(p =>
        `<div class="manage-item">
          <span>${esc(p)}</span>
          <button class="btn btn-small btn-danger" data-remove-phase="${esc(p)}">&times;</button>
        </div>`
      ).join('');

    $('#newProjectCustomer').innerHTML = '<option value="">Klant...</option>' +
      customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');

    bindRemoveActions();
  }

  function bindRemoveActions() {
    document.querySelectorAll('[data-remove-customer]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.removeCustomer;
        const customers = await DataService.getCustomers();
        const projects = await DataService.getProjectsByCustomer(id);
        const entries = await DataService.getEntries({ customerId: id });
        const name = customers.find(c => c.id === id)?.name || '?';

        let msg = `${name} verwijderen?`;
        const details = [];
        if (projects.length > 0) details.push(`${projects.length} project(en)`);
        if (entries.length > 0) details.push(`${entries.length} tijdregistratie(s)`);
        if (details.length > 0) {
          msg += `\n\nDit verwijdert ook ${details.join(' en ')}.`;
        }
        if (!confirm(msg)) return;

        await act(() => DataService.removeCustomer(id), 'Verwijderen lukte niet.');
        render();
      });
    });

    document.querySelectorAll('[data-remove-project]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.removeProject;
        const projects = await DataService.getProjects();
        const entries = await DataService.getEntries({ projectId: id });
        const name = projects.find(p => p.id === id)?.name || '?';

        let msg = `${name} verwijderen?`;
        if (entries.length > 0) {
          msg += `\n\nDit verwijdert ook ${entries.length} tijdregistratie(s).`;
        }
        if (!confirm(msg)) return;

        await act(() => DataService.removeProject(id), 'Verwijderen lukte niet.');
        render();
      });
    });

    document.querySelectorAll('[data-remove-phase]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await act(() => DataService.removePhase(btn.dataset.removePhase), 'Verwijderen lukte niet.');
        render();
        App.refreshDropdowns();
      });
    });
  }

  function bindEvents() {
    $('#btnAddCustomer').addEventListener('click', async () => {
      const name = $('#newCustomerName').value.trim();
      if (!name) return;
      if (await act(() => DataService.addCustomer(name)) === null) return;
      $('#newCustomerName').value = '';
      render();
    });

    $('#btnAddProject').addEventListener('click', async () => {
      const customerId = $('#newProjectCustomer').value;
      const name = $('#newProjectName').value.trim();
      if (!customerId || !name) return;
      if (await act(() => DataService.addProject(customerId, name)) === null) return;
      $('#newProjectName').value = '';
      render();
    });

    $('#btnAddPhase').addEventListener('click', async () => {
      const name = $('#newPhaseName').value.trim();
      if (!name) return;
      if (await act(() => DataService.addPhase(name)) === null) return;
      $('#newPhaseName').value = '';
      render();
      App.refreshDropdowns();
    });

    // Backup: every table as JSON, to keep outside Supabase.
    // Restore with tools/restore.html, check with tools/compare.html.
    $('#btnBackup').addEventListener('click', async () => {
      const btn = $('#btnBackup');
      btn.disabled = true;
      const backup = await act(() => DataService.exportBackup(), 'Backup lukte niet. Er is niets gedownload.');
      btn.disabled = false;
      if (backup === null) return;
      const stamp = backup.createdAt.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      download(JSON.stringify(backup, null, 1), 'application/json', `jatl-backup-${stamp}.json`);
      const c = backup.counts;
      toast(`Backup: ${c.entries} registraties, ${c.customers} klanten, ${c.projects} projecten`, 4000);
    });
  }

  return { render, bindEvents };
})();


/* =============================================
   App - init, auth, navigation
   ============================================= */

const App = (() => {
  const { $, $$, esc } = Helpers;

  let currentUserId = null;
  let weekOffset = 0;

  async function showLogin() {
    $('#loginScreen').style.display = '';
    $('#mainApp').style.display = 'none';
    $('#tabBar').style.display = 'none';
    $('#loginError').textContent = '';
  }

  async function showApp(session) {
    currentUserId = session.user.id;

    const members = await DataService.getMembers();
    const member = members.find(m => m.id === currentUserId);
    const displayName = member?.name || session.user.email;

    $('#loginScreen').style.display = 'none';
    $('#mainApp').style.display = 'block';
    $('#tabBar').style.display = '';
    $('#headerMember').textContent = displayName;

    await Register.populateDropdowns(weekOffset);
    Register.renderWeek(weekOffset, currentUserId);
  }

  function refreshDropdowns() {
    Register.populateDropdowns(weekOffset);
  }

  // Banner that says where you are and whose data you touch. What the environment is,
  // is decided in DataService.environment; this only shows it.
  function showEnvironment() {
    const env = DataService.environment || { kind: 'live' };
    const banner = $('#envBanner');
    const texts = {
      mock: {
        title: 'TESTOMGEVING · NEP-DATA',
        text: `Je werkt met verzonnen data die alleen in dit browservenster bestaat. Niets komt in de echte database.
          Herladen zet alles terug zoals het was. Een wegvallende verbinding nabootsen: tik <code>MOCK.failAfter = 1</code> in de console.`
      },
      elsewhere: {
        title: 'LET OP · ECHTE DATABASE',
        text: `Je opent JATL vanaf <b>${esc(env.host)}</b>, niet vanaf het live adres. Toch werkt deze versie met de echte data:
          wat je hier bewaart of verwijdert, gebeurt echt, ook voor je collega's.
          Testen doe je met nep-data: <code>node tests/mock/serve.js</code>.`
      }
    };
    const t = texts[env.kind];
    if (!t) return; // live: no banner
    banner.className = `env-banner env-${env.kind}`;
    banner.innerHTML = `<div class="env-banner-inner">
        <div class="env-banner-title"><span>${t.title}</span><span class="env-banner-more">uitleg ▾</span></div>
        <div class="env-banner-text">${t.text}</div>
      </div>`;
    banner.hidden = false;
    banner.addEventListener('click', () => {
      banner.classList.toggle('open');
      banner.querySelector('.env-banner-more').textContent = banner.classList.contains('open') ? 'sluiten ▴' : 'uitleg ▾';
      placeHeader();
    });
    document.title = `[${env.kind === 'mock' ? 'TEST' : 'ECHT · LOKAAL'}] ${document.title}`;

    // The header is sticky too: keep it just below the banner.
    const placeHeader = () => { const h = $('.header'); if (h) h.style.top = `${banner.offsetHeight}px`; };
    placeHeader();
    window.addEventListener('resize', placeHeader);
  }

  function init() {
    showEnvironment();

    // Check existing session on load
    DataService.getSession().then(session => {
      if (session) {
        showApp(session);
      } else {
        showLogin();
      }
    });

    // Listen for auth changes
    DataService.onAuthStateChange(session => {
      if (session) {
        showApp(session);
      } else {
        showLogin();
      }
    });

    // Login handler
    $('#btnLogin').addEventListener('click', async () => {
      const email = $('#loginEmail').value.trim();
      const password = $('#loginPassword').value;
      $('#loginError').textContent = '';

      if (!email || !password) {
        $('#loginError').textContent = 'Vul e-mail en wachtwoord in';
        return;
      }

      try {
        await DataService.signIn(email, password);
      } catch (err) {
        $('#loginError').textContent = 'Ongeldige inloggegevens';
      }
    });

    // Enter key on password field
    $('#loginPassword').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('#btnLogin').click();
    });

    // Logout
    $('#headerMember').addEventListener('click', async () => {
      if (!confirm('Uitloggen?')) return;
      await DataService.signOut();
      currentUserId = null;
      showLogin();
    });

    // Tab navigation
    $$('.tab-bar button').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.tab-bar button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        $$('.view').forEach(v => v.classList.remove('active'));
        $(`#${btn.dataset.tab}`).classList.add('active');

        if (btn.dataset.tab === 'viewRegister') Register.populateDropdowns(weekOffset);
        if (btn.dataset.tab === 'viewReport') Report.render();
        if (btn.dataset.tab === 'viewManage') Manage.render();

        $('#headerWeek').style.display = btn.dataset.tab === 'viewRegister' ? '' : 'none';
      });
    });

    // Bind module events
    Register.bindEvents(
      () => weekOffset,
      () => currentUserId,
      (delta) => { weekOffset += delta; }
    );
    Report.bindEvents();
    Manage.bindEvents();
  }

  return { init, refreshDropdowns };
})();


/* ---- Bootstrap ---- */
App.init();
