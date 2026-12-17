// food.js — 食事＝📷撮る／文字で入れる／定番ボタン／その日の記録と合計
// 写真は画面で縮めてから送る → GASがドライブに保存 → PCの分析役（1時間おき）が中身を埋める
// どの入れ方も、登録の前に確認の画面（食べた時刻など）を1回はさむ
var Food = (function () {
  var e = UI.esc;
  var MAX_SIDE = 1600;
  var date = '';
  var data = null;
  // 登録の前の確認中の1件 { kind:'photo'|'text'|'teiban', image, name, memo, time, share }
  var entry = null;
  var sending = false;
  // 開いている写真（記録のid）と、取ってきた写真の控え（写真のid → { image } / { error }）
  var photoOpen = {};
  var photoCache = {};

  function g(v, k) { return UI.has(v) ? UI.num(v, k) : '—'; }

  function nowHm() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  // 1行＝いまの量／目安＋バー。min＝ここまでは摂りたい（以上）／max＝ここまでに収めたい（まで）
  function nutRow(label, cur, target, unit, k, kind) {
    cur = Number(cur) || 0;
    var pct = Math.max(0, Math.min(1, cur / target)) * 100;
    var diff = target - cur;
    var fmt = function (v) { return k ? Number(v).toFixed(k) : UI.comma(v); };
    var cls = '', st;
    if (kind === 'min') {
      if (diff <= 0) { cls = ' good'; st = '達成'; } else st = 'あと' + fmt(diff) + unit;
    } else {
      if (diff < 0) { cls = ' over'; st = fmt(-diff) + unit + ' 超え'; } else st = 'あと' + fmt(diff) + unit;
    }
    return '<div class="nrow' + cls + '"><div class="nrow-head"><span class="nl">' + label + '</span>' +
      '<span class="nv"><b>' + fmt(cur) + '</b>／' + fmt(target) + unit + (kind === 'min' ? '以上' : 'まで') + '</span>' +
      '<span class="ns">' + st + '</span></div>' +
      '<div class="meter"><i style="width:' + pct.toFixed(1) + '%"></i></div></div>';
  }

  // 目安をいつ・なぜ変えたか（毎週月曜に自動で見直す・要件定義 §11.5）
  function targetNote() {
    var n = data.targetNote;
    // 過去の日＝その日の時点の目安で出している（いまと違うときだけ一言）
    if (data.targetPast) return '<div class="tnote">この日の時点の目安です（いまは ' + UI.comma(data.targetPast.nowKcal) + 'kcal）</div>';
    if (!n) return '';
    var lines = [];
    if (n.last) lines.push(e(n.last));
    if (n.lastChange) lines.push('前に変えたとき：' + e(n.lastChange));
    lines.push('目安は毎週月曜に自動で見直します（次は ' + UI.md(n.next) + '）');
    return '<div class="tnote"><b>目安の見直し</b>' + lines.join('<br>') + '</div>';
  }

  function totalCard() {
    var t = data.total;
    var T = data.targets || { kcal: 1400, protein: 80, fat: 40, sugar: 180, fiber: 21, salt: 7.5 };
    // 糖質＝炭水化物−食物繊維
    var sugar = Math.max(0, (t.carb || 0) - (t.fiber || 0));
    return '<div class="box"><h2>' + (date === UI.lifeDay() ? '今日' : UI.md(date)) + 'の合計と目安</h2>' +
      nutRow('カロリー', t.kcal, T.kcal, 'kcal', 0, 'max') +
      nutRow('たんぱく質', t.protein, T.protein, 'g', 0, 'min') +
      nutRow('脂質', t.fat, T.fat, 'g', 0, 'max') +
      nutRow('糖質', sugar, T.sugar, 'g', 0, 'max') +
      nutRow('食物繊維', t.fiber, T.fiber, 'g', 1, 'min') +
      nutRow('食塩', t.salt, T.salt, 'g', 1, 'max') +
      (t.pending ? '<p class="note">⏳ 分析待ち ' + t.pending + '件（合計にはまだ入っていません）</p>' : '') +
      targetNote() +
      '</div>';
  }

  // 登録の前の確認（写真・文字・定番で共通）
  function entryCard() {
    var dis = sending ? ' disabled' : '';
    var top, fields = '';
    if (entry.kind === 'teiban') {
      top = '<h2>' + e(entry.name) + '</h2>';
    } else {
      top = entry.kind === 'photo' ?
        '<h2>この写真を送る</h2><img class="shot" src="data:image/jpeg;base64,' + entry.image + '" alt="">' :
        '<h2>文字で入れる</h2>';
      fields = '<div class="q">' + (entry.kind === 'photo' ? '料理名・量・油（書くと正確になる）' : '食べたもの（料理名と量）') + '</div>' +
        '<textarea id="foodMemo" rows="2" maxlength="200" placeholder="' + (entry.kind === 'photo' ? '例：ごはん半分・餃子6個・マヨあり・揚げ焼き' : '例：牛丼並盛と味噌汁／カレーライス1皿とサラダ') + '">' + e(entry.memo) + '</textarea>' +
        '<label class="check"><input type="checkbox" id="foodShare"' + (entry.share ? ' checked' : '') + '> 2人で分ける<small>（' + (entry.kind === 'photo' ? '写真' : '書いた量') + 'は2人分）</small></label>';
    }
    return '<div class="box" id="foodEntry">' + top + fields +
      '<div class="q">食べた時刻</div>' +
      '<input type="time" id="foodTime" value="' + e(entry.time) + '">' +
      '<div class="row2"><button class="btn sub" id="foodCancel"' + dis + '>やめる</button>' +
      '<button class="btn" id="foodSend"' + dis + '>' + (sending ? '送信中…' : entry.kind === 'teiban' ? '記録する' : '送る') + '</button></div></div>';
  }

  // 定番＝「固定」の品はいつも上に、残りは 食事／お菓子／飲み物 のタブ（前に開いたタブを覚える）
  var GROUPS = ['食事', 'お菓子', '飲み物'];
  var TAB_KEY = 'kk_teibanTab';
  var tab = (function () { try { return localStorage.getItem(TAB_KEY) || ''; } catch (x) { return ''; } })();

  // 糖質＝炭水化物−食物繊維（合計と同じ出し方）。短い字（た・脂・糖）で4つ全部出す（12/17 Naoto）
  function sugarOf(x) { return UI.has(x.carb) ? Math.max(0, Number(x.carb) - (Number(x.fiber) || 0)) : null; }

  function teibanBtn(t) {
    return '<button class="btn sub teiban" data-teiban="' + e(t.name) + '">' + e(t.name) + '<small>' + g(t.kcal, 0) + 'kcal　た' + g(t.protein, 0) + 'g　脂' + g(t.fat, 0) + 'g　糖' + g(sugarOf(t), 0) + 'g</small></button>';
  }

  function teibanBlock() {
    var all = data.teiban || [];
    if (!all.length) return '';
    var fixed = all.filter(function (t) { return t.group === '固定'; });
    // 分類が空・知らない名前の品は「食事」に入れる（シートに足して分類を書き忘れても消えない）
    var groupOf = function (t) { return GROUPS.indexOf(t.group) >= 0 ? t.group : '食事'; };
    var rest = all.filter(function (t) { return t.group !== '固定'; });
    var html = '<div class="q">定番</div>';
    if (fixed.length) html += '<div class="teibans">' + fixed.map(teibanBtn).join('') + '</div>';
    if (rest.length) {
      if (GROUPS.indexOf(tab) < 0) tab = GROUPS[0];
      html += '<div class="ttabs">' + GROUPS.map(function (gname) {
        return '<button class="ttab' + (gname === tab ? ' on' : '') + '" data-ttab="' + gname + '">' + gname + '</button>';
      }).join('') + '</div>' +
        '<div class="teibans">' + rest.filter(function (t) { return groupOf(t) === tab; }).map(teibanBtn).join('') + '</div>';
    }
    return html;
  }

  function addCard() {
    if (entry) return entryCard();
    var teiban = teibanBlock();
    return '<div class="box"><h2>記録する</h2>' +
      '<div class="row2"><button class="btn big" id="foodCam">📷 撮る</button><button class="btn sub big" id="foodPick">🖼 写真を選ぶ</button></div>' +
      '<button class="btn sub wide" id="foodText" style="margin-top:8px">✏️ 文字で入れる（写真なし）</button>' +
      '<p class="note">料理でも、パッケージの栄養表示でも。斜め上から、箸も入れて撮ると量が正確になります。分析はPCが動いているときに1時間おき。</p>' +
      teiban +
      '</div>';
  }

  // 見出しは料理名だけ。量と「2人で分けた」は下の小さい行へ
  //   分析した品は 中身（detail）に元の料理名と量がある。シートの料理名は「料理名（量）」＋半分にした印（×½）
  function view(m) {
    var d = m.detail;
    if (!d || !d.name) return { title: m.name, sub: m.memo || '' };
    var half = (String(m.name).match(/(×½)+$/) || [''])[0];
    var amt = String(d.amount || '');
    var share = !!d.share || /^2人分の半分/.test(amt);
    amt = amt.replace(/^2人分の半分[・、\s]*/, '');
    var parts = [];
    if (amt) parts.push(amt + (half ? ' ' + half : ''));
    if (share) parts.push('2人で分けた');
    if (m.memo) parts.push(m.memo);
    return { title: d.name + (amt ? '' : half), sub: parts.join('・') };
  }

  // 写真つきの記録＝「写真」を押すと、その場に出す（もう一度押すと閉じる）
  function photoLink(m) {
    return m.photo ? '<button class="link" data-photo="' + e(m.id) + '">' + (photoOpen[m.id] ? '写真を閉じる' : '写真') + '</button>' : '';
  }

  function photoBox(m) {
    if (!m.photo || !photoOpen[m.id]) return '';
    var p = photoCache[m.photo];
    if (!p) return '<div class="note">写真を読み込み中…</div>';
    if (p.error) return '<div class="note">写真を出せませんでした：' + e(p.error) + '</div>';
    return '<img class="shot rec-shot" src="data:image/jpeg;base64,' + p.image + '" alt="">';
  }

  function itemHtml(m) {
    var v = view(m);
    // 時刻はその場で直せる（食べた時刻）
    var head = '<div class="rec-head"><b>' + e(v.title) + '</b><input type="time" class="rec-time" data-time="' + e(m.id) + '" value="' + e(m.time) + '" aria-label="食べた時刻"></div>';
    if (m.state === '未分析') {
      return '<div class="rec">' + head + '<div class="note">⏳ 分析待ち' + (m.memo ? '　📝 ' + e(m.memo) : '') + '</div>' + photoBox(m) +
        '<div class="rec-acts">' + photoLink(m) + '<button class="link" data-del="' + e(m.id) + '">消す</button></div></div>';
    }
    if (m.state === '分析失敗') {
      return '<div class="rec">' + head + (m.memo ? '<div class="note">' + e(m.memo) + '</div>' : '') + photoBox(m) +
        '<div class="rec-acts">' + photoLink(m) + '<button class="link" data-del="' + e(m.id) + '">消す</button></div></div>';
    }
    // 糖質＝炭水化物−食物繊維（上の「合計と目安」と同じ出し方・12/14追加）
    var nums = '<b>' + g(m.kcal, 0) + 'kcal</b>　た' + g(m.protein, 0) + 'g　脂' + g(m.fat, 0) + 'g　糖' + g(sugarOf(m), 0) + 'g　繊' + g(m.fiber, 1) + 'g　塩' + g(m.salt, 1) + 'g';
    return '<div class="rec">' + head + '<div class="nut">' + nums + '</div>' +
      (v.sub ? '<div class="note">' + e(v.sub) + '</div>' : '') + photoBox(m) +
      '<div class="rec-acts">' + photoLink(m) + '<button class="link" data-half="' + e(m.id) + '">半分にする</button><button class="link" data-del="' + e(m.id) + '">消す</button></div></div>';
  }

  function listCard() {
    // 食べた時刻の新しい順（生活日は5時区切り＝0〜4時台は一日の最後）
    function key(m) { return (m.time < '05:00' ? '1' : '0') + m.time + m.id; }
    var items = data.items.slice().sort(function (a, b) { return key(a) < key(b) ? 1 : -1; });
    return '<div class="box"><h2>記録</h2>' +
      (items.length ? items.map(itemHtml).join('') : '<p class="note">まだありません</p>') + '</div>';
  }

  // 運動の消費の一覧（11/16 Naoto＝「これを食べるならこれだけ動く」の基準にする）
  //   11/30 見直し＝「座って過ごした場合より余分に使うぶん」で出す（(METs−1)×63kg×時間）。毎日のメッセージの計算（メッセージ.gs の WALK_KCAL）と同じ
  //   歩く＝5km/時 3.5METs×60分＝160／走る＝8km/時 8.3METs×30分＝230。時計の約400・全部込みの約230は、座っているぶんまで入っていて多い
  function burnCard() {
    function kv(a, b) { return '<div class="kv"><span>' + a + '</span><span>' + b + '</span></div>'; }
    return '<div class="box"><h2>🏃 運動の消費</h2>' +
      kv('いつものウォーキング 60分（5km）', '<b>約160kcal</b>') +
      kv('ゆっくり走る 30分（4km）', '<b>約230kcal</b>') +
      kv('筋トレ 1回', '<b>約120kcal</b>') +
      '<p class="note">体重63kgで、座って過ごした場合より余分に使うぶんです。</p></div>';
  }

  function dateNav() {
    var today = UI.lifeDay();
    // 日付を押すとカレンダー（スマホの標準の日付選び）・今日以外を見ているときだけ「今日へ」
    return '<div class="datenav"><button class="btn sub" id="foodPrev">‹ 前の日</button>' +
      '<div class="datemid"><label class="datepick">📅 <b>' + UI.mdw(date) + (date === today ? '（今日）' : '') + '</b>' +
      '<input type="date" id="foodDate" value="' + date + '" max="' + today + '"></label>' +
      (date === today ? '' : '<button class="btn sub" id="foodToday">今日へ</button>') + '</div>' +
      '<button class="btn sub" id="foodNext"' + (date >= today ? ' disabled' : '') + '>次の日 ›</button></div>';
  }

  function render() {
    document.getElementById('foodBody').innerHTML = dateNav() + totalCard() + addCard() + listCard() + burnCard();
  }

  // 写真の入口（カメラ・写真を選ぶ）は画面の書き直しの外に1回だけ作る
  // 🪤12/7 旧＝foodBody の中に毎回作っていた。アプリを開いた直後の読み込み（数秒）の途中で「撮る」を押すと、
  //   カメラ中に読み込みが終わって書き直し→押した入口が画面から外れ、撮った写真の知らせ（change）が誰にも届かず消えていた
  //   ＝「1回目だけ反映されない・2回目は行ける」の原因
  function makeFileInput(id, capture) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.id = id;
    inp.accept = 'image/*';
    if (capture) inp.setAttribute('capture', 'environment');
    inp.hidden = true;
    inp.addEventListener('change', function () {
      if (!inp.files || !inp.files[0]) return;
      var file = inp.files[0];
      inp.value = '';
      shrink(file).then(function (b64) {
        entry = { kind: 'photo', image: b64, memo: '', time: nowHm(), share: false };
        showEntry();
      }).catch(function (err) { UI.toast(err.message); });
    });
    document.body.appendChild(inp);
  }
  makeFileInput('foodFileCam', true);
  makeFileInput('foodFilePick', false);

  // 確認の枠を出して、その枠が画面の一番上（上の見出しのすぐ下）に来るまで動かす
  function showEntry() {
    // まだその日の記録を読み込み中なら、読み終わったとき（load）に出す
    if (!data) return;
    render();
    var card = document.getElementById('foodEntry');
    if (!card) return;
    var head = document.querySelector('.top');
    var off = (head ? head.offsetHeight : 0) + 8;
    window.scrollTo(0, Math.max(0, card.getBoundingClientRect().top + window.pageYOffset - off));
  }

  function load() {
    if (!date) date = UI.lifeDay();
    if (!data) document.getElementById('foodBody').innerHTML = '<div class="empty">読み込み中…</div>';
    return API.call('meals', { date: date }).then(function (res) {
      var first = !data;
      data = res;
      if (first && entry) showEntry(); else render();
    });
  }

  function reloadQuiet() {
    return load().catch(function (err) { UI.toast('読めませんでした：' + err.message); });
  }

  // 長い辺を MAX_SIDE まで縮めてJPEGに（スマホの写真は5MB超＝そのままでは重い）
  function shrink(file) {
    function draw(src, w, h) {
      var k = Math.min(1, MAX_SIDE / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82).split(',')[1];
    }
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .then(function (bmp) { return draw(bmp, bmp.width, bmp.height); })
        .catch(function () { return viaImg(); });
    }
    return viaImg();
    function viaImg() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); resolve(draw(img, img.naturalWidth, img.naturalHeight)); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('写真を開けませんでした')); };
        img.src = url;
      });
    }
  }

  function send() {
    if (!entry || sending) return;
    var req = { kind: entry.kind, time: entry.time, date: date };
    if (entry.kind === 'teiban') {
      req.name = entry.name;
    } else {
      req.memo = entry.memo.trim();
      req.share = entry.share;
      if (entry.kind === 'photo') req.image = entry.image;
      else if (!req.memo) { UI.toast('食べたものを書いてください'); return; }
    }
    sending = true;
    render();
    API.call('addMeal', req)
      .then(function () {
        var teiban = entry.kind === 'teiban';
        entry = null;
        sending = false;
        UI.toast(teiban ? '記録しました' : '送りました');
        return reloadQuiet();
      })
      .catch(function (err) {
        sending = false;
        render();
        UI.toast('送れませんでした：' + err.message);
      });
  }

  function find(id) { return data.items.filter(function (m) { return m.id === id; })[0]; }

  var body = document.getElementById('foodBody');

  body.addEventListener('click', function (ev) {
    var t = ev.target.closest('button');
    if (!t) return;
    if (t.id === 'foodCam') { document.getElementById('foodFileCam').click(); return; }
    if (t.id === 'foodPick') { document.getElementById('foodFilePick').click(); return; }
    if (t.id === 'foodText') { entry = { kind: 'text', memo: '', time: nowHm(), share: false }; showEntry(); return; }
    if (t.id === 'foodCancel') { entry = null; render(); return; }
    if (t.id === 'foodSend') { send(); return; }
    if (t.id === 'foodPrev') { date = UI.addDays(date, -1); data = null; reloadQuiet(); return; }
    if (t.id === 'foodNext') { date = UI.addDays(date, 1); data = null; reloadQuiet(); return; }
    if (t.id === 'foodToday') { date = UI.lifeDay(); data = null; reloadQuiet(); return; }
    if (t.dataset.ttab) {
      tab = t.dataset.ttab;
      try { localStorage.setItem(TAB_KEY, tab); } catch (x) { /* 覚えられなくても毎回「食事」から開くだけ */ }
      render();
      return;
    }
    if (t.dataset.teiban) { entry = { kind: 'teiban', name: t.dataset.teiban, time: nowHm() }; showEntry(); return; }
    if (t.dataset.photo) {
      var pm = find(t.dataset.photo);
      if (!pm || !pm.photo) return;
      photoOpen[pm.id] = !photoOpen[pm.id];
      var pid = pm.photo;
      if (photoOpen[pm.id] && (!photoCache[pid] || photoCache[pid].error)) {
        delete photoCache[pid];
        API.call('photo', { photo: pid })
          .then(function (res) { photoCache[pid] = { image: res.image }; })
          .catch(function (err) { photoCache[pid] = { error: err.message }; })
          .then(function () { if (!busy()) render(); });
      }
      render();
      return;
    }
    if (t.dataset.half) {
      var m = find(t.dataset.half);
      if (!m || !confirm('「' + view(m).title + '」の量を半分にしますか？')) return;
      t.disabled = true;
      API.call('editMeal', { id: m.id, factor: 0.5, name: m.name + '×½' })
        .then(reloadQuiet)
        .catch(function (err) { t.disabled = false; UI.toast('直せませんでした：' + err.message); });
      return;
    }
    if (t.dataset.del) {
      var d = find(t.dataset.del);
      if (!d || !confirm('「' + view(d).title + '」を本当に消しますか？（元に戻せません）')) return;
      t.disabled = true;
      API.call('editMeal', { id: d.id, remove: true })
        .then(reloadQuiet)
        .catch(function (err) { t.disabled = false; UI.toast('消せませんでした：' + err.message); });
    }
  });

  body.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'foodDate') {
      var v = t.value;
      if (!v || v === date) return;
      if (v > UI.lifeDay()) v = UI.lifeDay();
      date = v; data = null; reloadQuiet();
      return;
    }
    if (t.id === 'foodTime' && entry) { entry.time = t.value; return; }
    if (t.id === 'foodShare' && entry) { entry.share = t.checked; return; }
    if (t.dataset.time) {
      if (!t.value) return;
      API.call('editMeal', { id: t.dataset.time, time: t.value })
        .then(function () { UI.toast('時刻を直しました'); return reloadQuiet(); })
        .catch(function (err) { UI.toast('直せませんでした：' + err.message); });
      return;
    }
  });

  body.addEventListener('input', function (ev) {
    if (ev.target.id === 'foodMemo' && entry) entry.memo = ev.target.value;
  });

  // 確認中・送信中は、勝手に読み直さない
  function busy() { return !!entry || sending; }

  return { load: load, busy: busy };
})();
