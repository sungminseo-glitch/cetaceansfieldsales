(() => {
  'use strict';
  const stages = ['미확인','착공 전','철거','토목','기초','골조','마감','준공','기타'];
  const $ = id => document.getElementById(id);
  const node = (tag, text, name) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (name) n.className = name;
    return n;
  };
  const dayLabel = day => day.slice(2).replaceAll('-', '.') + ' (' +
    '일월화수목금토'[new Date(day + 'T00:00:00Z').getUTCDay()] + ')';
  const stageOf = entry => stages.includes(entry?.stage) ? entry.stage : stages[0];
  function sector(s) {
    if (['민간','민간공사'].includes(s.procurementType)) return 'private';
    if (['관급','관급공사'].includes(s.procurementType)) return 'public';
    return SiteFields.sector(s);
  }
  function summary(rows) {
    const counts = {public:0, private:0, unknown:0}, progress = new Map();
    for (const row of rows) {
      counts[sector(row.site)]++;
      progress.set(row.stage,(progress.get(row.stage)||0)+1);
    }
    const work = stages.slice(1).concat(stages[0]).filter(s=>progress.has(s))
      .map(s=>s+' '+progress.get(s)).join(' · ');
    const types = '관급 '+counts.public+' · 민간 '+counts.private+
      (counts.unknown?' · 구분 미확인 '+counts.unknown:'');
    return {types,work};
  }
  function describe(rows, popup, select) {
    const {types,work} = summary(rows);
    const head = node('div',null,'planBubble');
    head.append(node('strong',dayLabel(rows[0].day)+' 방문 예정 · '+rows.length+'곳'),
      node('div',types), node('div',work));
    popup.replaceChildren(head);
    if (select) {
      for (const row of rows) {
        const b = node('button',row.site.name+' · '+row.stage,'planTarget');
        b.onclick = () => select(row);
        popup.append(b);
      }
    } else if(rows.length===1) head.append(node('small',rows[0].site.name));
  }
  function create(api) {
    let active = false, day = '', draft = null, original = null, saving = false;
    let byDay = new Map(), rows = [], selected = new Set(), beforeEdit;
    const pane = $('mapPane'), bar = $('planBar'), picker = $('planDateDialog'), list = $('planListDialog');
    const visible = site => site && !SiteScope.isHidden(site);
    const key = (s,loc) => JSON.stringify([s.id,loc?.lon,loc?.lat]);
    const scheduled = s => s.visitPlans || {};
    const validDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d));
    const edits = () => draft !== null;
    const visibleDays = () => [...byDay.keys()].filter(d=>d>=api.today()).sort();
    function row(site,date,entry) {
      const locations = FieldMap.locations(site);
      const loc = locations.find(p => p.lon===entry?.point?.lon && p.lat===entry?.point?.lat)
        || locations.find(p => entry?.anchor && p.address===entry.anchor) || locations[0] || null;
      return {site,day:date,stage:stageOf(entry),loc};
    }
    function sync() {
      byDay = new Map();
      for (const site of api.sites()) {
        if (!site.visitPlans || !visible(site)) continue;
        for (const [date,entry] of Object.entries(scheduled(site))) {
          if (!validDay(date) || !entry) continue;
          if (!byDay.has(date)) byDay.set(date,new Map());
          byDay.get(date).set(site.id,entry);
        }
      }
      if (active) {
        if (!draft && !byDay.has(day)) day = '';
        render();
        if (list.open && !draft) showList();
      }
    }
    function render() {
      bar.hidden = !active;
      pane.classList.toggle('planning',active);
      pane.classList.toggle('choosingSites',!!draft);
      $('planToggle').setAttribute('aria-pressed',String(active));
      $('planToggle').disabled = !!draft;
      $('hiddenTab').disabled = !!draft;
      $('planView').hidden = !!draft;
      $('planEdit').hidden = !draft;
      rows = [];
      const append = (date,items) => {
        for (const [id,entry] of items || []) {
          const s = api.site(id);
          if (visible(s)) rows.push(row(s,date,entry));
        }
      };
      if (active && draft) {
        append(day,draft);
        $('planDayText').textContent = dayLabel(day)+' · '+draft.size+'곳 선택';
        $('planFinish').disabled = saving || (!draft.size && !original.size);
        $('planFinish').textContent = saving?'저장 중…':'완료';
        $('planReview').disabled = !draft.size || saving;
        $('planCancel').disabled = saving;
      } else if (active) {
        const dates = visibleDays();
        if (day) append(day,byDay.get(day));
        else for (const d of dates) append(d,byDay.get(d));
        const calendar = $('planDates');
        calendar.replaceChildren(new Option(dates.length?'전체 예정':'예정 없음',''));
        for (const date of dates) {
          calendar.add(new Option(dayLabel(date)+' · '+byDay.get(date).size+'곳',date));
        }
        calendar.value = day;
        calendar.disabled = !dates.length;
        $('planCount').textContent = new Set(rows.map(r=>r.site.id)).size+'곳 보기';
        $('planCount').hidden = !rows.length;
        $('planEditDay').hidden = !day;
      }
      selected = new Set(rows.map(r=>key(r.site,r.loc)));
      if (active) {
        const pending = rows.filter(r=>!r.loc).length;
        $('planNote').textContent = draft
          ? '지도 핀이나 목록에서 선택하세요. 공정은 선택 목록에서 지정해요.'
          : !rows.length?'방문 날짜를 정하고 현장을 선택하세요.'
          : !day && visibleDays().length>1?'일정이 겹치면 날짜별로 선택해 보세요. 구역을 누르면 집계가 나와요.'
          : '보라색 구역에 마우스를 올리거나 눌러 보세요.';
        if (pending) $('planNote').textContent += ' 위치 미확인 '+pending+'건은 목록에만 표시돼요.';
      }
    }
    function redraw(fit=false) {
      render();
      api.refresh();
      if (fit && rows.some(r=>r.loc)) api.fit(rows);
    }
    function close() {
      if (!active || draft) return;
      active=false;day='';redraw();
    }
    function startEdit(date) {
      beforeEdit = day;
      day = date;
      original = new Map(byDay.get(day));
      draft = new Map(original);
      api.prepare();
      redraw(!!draft.size);
    }
    function pick(id,anchor) {
      if (!draft || saving) return;
      const site = api.site(id);
      if (!visible(site)) return;
      if (draft.has(id)) draft.delete(id);
      else {
        const entry = {...(original.get(id)||{stage:stages[0]})};
        if (anchor) {
          entry.point={lon:anchor.lon,lat:anchor.lat};
          if (anchor.address) entry.anchor=anchor.address;
          else delete entry.anchor;
        }
        draft.set(id,entry);
      }
      redraw();
    }
    function showList() {
      const target = $('planList');
      target.replaceChildren();
      $('planListTitle').textContent = draft?'선택한 현장 · 공정':day?dayLabel(day)+' 방문 예정':'방문 예정 현장';
      $('planListHint').textContent = draft?'해당 날짜의 공정을 선택하세요. 모르는 경우 미확인으로 남겨 두세요.':'현장을 누르면 상세 정보가 열립니다.';
      const groups = new Map();
      for (const r of rows) {
        if (!groups.has(r.day)) groups.set(r.day,[]);
        groups.get(r.day).push(r);
      }
      let lastDate;
      for (const r of rows) {
        if (r.day!==lastDate) {
          lastDate=r.day;
          const group=groups.get(r.day);
          const {types,work}=summary(group);
          const title=node('div',null,'planGroupHead');
          title.append(node('strong',r.day+' · '+group.length+'곳'),node('div',types),node('div',work));
          target.append(title);
        }
        const id = r.site.id, line=node('div',null,'planItem');
        const info = node(draft?'div':'button',null,'planInfo');
        const type = {public:'관급',private:'민간',unknown:'구분 미확인'}[sector(r.site)];
        info.append(node('strong',r.site.name),node('small',type+' · '+(r.loc?.address||r.site.address||'주소 미확인')+(r.loc?'':' · 핀 없음')));
        if (!draft) info.onclick=()=>{list.close();api.detail(id,r.loc);};
        line.append(info);
        if (draft) {
          const select = node('select');
          select.setAttribute('aria-label',r.site.name+' 공정');
          select.replaceChildren(...stages.map(stage=>new Option(stage,stage)));
          select.value=r.stage;
          select.onchange=()=>{
            draft.set(id,{...draft.get(id),stage:select.value});
            redraw();
            const {work}=summary(rows);
            target.querySelector('.planGroupHead').lastElementChild.textContent=work;
          };
          const remove=node('button','해제');
          remove.setAttribute('aria-label',r.site.name+' 선택 해제');
          remove.onclick=()=>{pick(id);if(draft.size)showList();else list.close();};
          line.append(select,remove);
        } else line.append(node('span',r.stage,'planStage'));
        target.append(line);
      }
      if(!rows.length)target.append(node('p','예정된 현장이 없습니다.'));
      if(!list.open)list.showModal();
    }
    async function finish() {
      if (saving || !draft) return;
      if (!draft.size && original.size && !confirm(day+' 방문 일정을 모두 해제할까요?')) return;
      saving=true;render();
      try {
        const changed = [];
        for (const id of new Set([...original.keys(),...draft.keys()])) {
          const before=original.get(id), after=draft.get(id);
          if (api.equal(before,after)) continue;
          const s=api.site(id);
          if (!visible(s)) throw Error('삭제되거나 숨겨진 현장이 있어요. 취소 후 다시 선택해 주세요.');
          const current=scheduled(s)[day];
          if (api.equal(current,after)) continue;
          if (!api.equal(current,before)) throw Error('같은 일정이 변경됐어요. 취소 후 최신 일정을 다시 확인해 주세요.');
          const updated={...scheduled(s)};
          if (after) updated[day]=after;
          else delete updated[day];
          changed.push({payload:{...s,visitPlans:updated},revision:api.revision(id)});
        }
        if(changed.length) {
          await api.save(changed);
          for (const {payload} of changed) {
            if (!api.equal(api.site(payload.id)?.visitPlans?.[day],draft.get(payload.id))) {
              throw Error('서버의 저장 결과가 달라요. 최신 일정을 다시 확인해 주세요.');
            }
          }
        }
        draft=null; original=null;
        if(!byDay.has(day)) day='';
        api.prepare();
        redraw(true);
        api.notify(day?'':'방문 일정을 해제했어요.');
      } catch(e) { api.notify(api.error(e)); }
      finally { saving=false; if(draft) render(); }
    }
    $('planToggle').onclick=()=>{
      if(active){close();return;}
      active=true;day='';
      api.prepare();
      redraw(true);
    };
    $('planDates').onchange=e=>{day=e.target.value;api.prepare();redraw(true);};
    $('planNew').onclick=()=>{
      $('planDate').min=api.today();
      $('planDate').value=day || api.today();
      picker.showModal();
    };
    $('planEditDay').onclick=()=>startEdit(day);
    $('planDateForm').onsubmit=e=>{
      e.preventDefault();
      const date=$('planDate').value;
      if (!validDay(date) || date<api.today()) return;
      picker.close();
      startEdit(date);
    };
    $('planCancel').onclick=()=>{
      if(saving)return;
      draft=null;original=null;
      day=byDay.has(beforeEdit)?beforeEdit:'';
      redraw(true);
    };
    $('planReview').onclick=$('planCount').onclick=showList;
    $('planFinish').onclick=finish;
    return {sync,close,edits,pick,has:id=>draft?.has(id),
      state:()=>active?{rows,editing:!!draft,includes:(site,loc)=>selected.has(key(site,loc))}:null};
  }
  window.VisitPlans={create,describe};
})();
