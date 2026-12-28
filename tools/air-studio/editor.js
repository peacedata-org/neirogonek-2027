import { mount } from "./scene.js";
import { palettes, themeOf } from "./palettes.js";
import { pcDock } from "./pc-dock.js";
import { catalog } from "./catalog.js";
import { icon } from "./icons.js";
import { playCut } from "./cuts.js";
import { cutDirection } from "./sweep.js";
import { fitTrack } from "./signal.js";
import { createPlayer } from "./fx-player.js";
import { answerCues } from "./fx-percussion.js";
import { isReveal, samples } from "./samples.js";
import { soundPanel } from "./fx-panel.js";
import { specialSounds } from "./fx-special.js";
import { watchCues, remote, sceneCue, revealAnswer } from "./fx-actions.js";

function side(id) {
  if (/^(K[1-5]|M3)$/.test(id)) return "clip";
  if (id === "S5") return "rest";
  if (id === "S6") return "tv";
  if (/^(S[1-4]|K6|M2)$/.test(id)) return "studio";
}
async function start() {
  const $ = (id) => document.getElementById(id);
  const view = location.pathname === "/view";
  const player = createPlayer();
  const special = specialSounds(player);
  const bank = await samples(view ? null : $("samples"), player, listen, stopPreview, revealSample);
  const toggleSound = soundPanel(player, view, bank);
  const sizes = { tv: [1920, 1080], pc: [1440, 900], phone: [390, 844], wide: [844, 390] };
  const scenes = await fetch("/scenes.json").then((r) => r.json());
  const all = (q) => [...document.querySelectorAll(q)];
  const pressed = (el, on) => el.setAttribute("aria-pressed", String(!!on));
  for (const b of all("[data-i]")) b.insertAdjacentHTML("afterbegin", icon(b.dataset.i));
  const tree = view
    ? () => {}
    : catalog(
        scenes,
        (scene) =>
          navigate({
            scene,
            ...(/^(M|P|A[78])/.test(scene) ? { device: ["M3", "M5"].includes(scene) ? "wide" : "phone" } : {}),
          }),
        (take) => navigate({ take }),
      );
  let draft,
    ws,
    revision = 0,
    seq = 0,
    pending = false,
    zoom = 1,
    factor = 1,
    selected,
    layers = [],
    docs = [],
    videos = [],
    running = false,
    snap = true,
    drag = null,
    pan = { x: 0, y: 0 };
  let undo = [],
    redo = [],
    rendered = "",
    cutController,
    loading = false,
    picked = {};
  const last = { clip: "K1", studio: "S1" };
  // Классика сохраняет прежний формат ключа: старые правки остаются у исходной версии.
  const key = () => draft.scene + ":" + draft.device + (draft.skin === "classic" ? "" : ":" + draft.skin);
  const edits = () => draft.edits[key()] || {};
  const val = (l) => ({ x: 0, y: 0, scale: 100, ...edits()[l.id] });
  const copy = (o) => JSON.parse(JSON.stringify(o));
  const viewport = $("canvas"),
    page = $("page");
  const dock = pcDock(fit, () => !loading && !drag);
  if (view)
    remote(
      player,
      () => {
        toggleSound();
        soundChanged();
      },
      () => !loading && docs[docs.length - 1],
    );
  const status = (message, ok = false) => {
    $("save").textContent = message;
    $("save").classList.toggle("ok", ok);
  };
  function send(save) {
    if (view) return;
    if (save) {
      pending = true;
      seq++;
      status("Сохраняю…");
    }
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: save ? "save" : "preview", seq, draft }));
  }
  function connect() {
    ws = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/sync" + (view ? "" : "?edit"),
    );
    ws.onclose = () => {
      status("Нет связи");
      setTimeout(connect, 900);
    };
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "minute-preview") {
        previewMinute();
        return;
      }
      if (msg.type === "answer-preview") {
        if (!isReveal(draft?.scene) || draft.skin === "classic") return;
        selectAnswer(msg.cue);
        playScene(true);
        return;
      }
      if (msg.type === "reload") {
        location.reload();
        return;
      }
      if (msg.type === "failure") {
        status("Ошибка записи");
        return;
      }
      if (msg.type === "saved") {
        if (msg.seq === seq) {
          pending = false;
          status("Сохранено", true);
        }
        return;
      }
      if (msg.type === "init") {
        $("url").href = $("url").textContent = msg.viewer;
        if (pending) {
          send(true);
          return;
        }
        status("Сохранено", true);
      }
      if (msg.type === "preview" && !view) return;
      if ((pending || drag) && !view) return;
      draft = msg.draft;
      if (!["signal", "classic", "chrome"].includes(draft.skin)) draft.skin = "signal";
      draft.transition ??= "orbit";
      render();
    };
  }
  function navigate(changes) {
    commit();
    closePanels();
    Object.assign(draft, changes);
    send(true);
    render();
  }
  function fit() {
    if (!draft) return;
    const [w, h] = sizes[draft.device],
      cw = viewport.clientWidth,
      ch = viewport.clientHeight;
    const pad = view ? 0 : Math.min(32, cw * 0.055, ch * 0.1);
    factor = Math.min((cw - pad * 2) / w, (ch - pad * 2) / h) * zoom;
    const W = w * factor,
      H = h * factor;
    pan.x = Math.max(-Math.max(0, (W - cw) / 2 + pad), Math.min(pan.x, Math.max(0, (W - cw) / 2 + pad)));
    pan.y = Math.max(-Math.max(0, (H - ch) / 2 + pad), Math.min(pan.y, Math.max(0, (H - ch) / 2 + pad)));
    Object.assign(page.style, {
      left: (cw - W) / 2 + pan.x + "px",
      top: (ch - H) / 2 + pan.y + "px",
      width: W + "px",
      height: H + "px",
    });
    factor = dock.fit(factor, w, h);
    $("frame").style.transform = "scale(" + factor + ")";
    $("frame").style.transformOrigin = "0 0";
    $("frame").style.width = w + "px";
    $("frame").style.height = h + "px";
    $("zoom").textContent = Math.round(zoom * 100) + "%";
    $("resolution").textContent = w + " × " + h;
    draw();
  }
  new ResizeObserver(fit).observe(viewport);
  function moveZoom(value) {
    zoom = Math.max(0.4, Math.min(4, value));
    fit();
  }
  $("less").onclick = () => moveZoom(zoom / 1.2);
  $("more").onclick = () => moveZoom(zoom * 1.2);
  $("fit").onclick = $("zoom").onclick = () => moveZoom(1);
  for (const button of all("[data-device]")) button.onclick = () => navigate({ device: button.dataset.device });
  for (const button of all("[data-skin]")) button.onclick = () => navigate({ skin: button.dataset.skin });
  for (const button of all("[data-cut]")) button.onclick = () => navigate({ transition: button.dataset.cut });
  $("switchScene").onclick = () => navigate({ scene: side(draft.scene) === "studio" ? last.clip : last.studio });
  $("rotate").onclick = () => navigate({ device: draft.device === "wide" ? "phone" : "wide" });

  // Все координаты в пикселях выбранного экрана, вне зависимости от масштаба холста.
  function rect(l) {
    let r = l.el.getBoundingClientRect(),
      x = r.left,
      y = r.top,
      w = r.width,
      h = r.height;
    let doc = l.el.ownerDocument;
    while (doc !== docs[0]) {
      const frame = doc.defaultView?.frameElement;
      if (!frame) break;
      const a = frame.getBoundingClientRect(),
        k = a.width / frame.offsetWidth || 1;
      x = a.left + x * k;
      y = a.top + y * k;
      w *= k;
      h *= k;
      doc = frame.ownerDocument;
    }
    return { x, y, w, h };
  }
  function initLayers(entries) {
    const ids = new Map();
    return entries.map(([name, el]) => {
      const id = name + (ids.has(name) ? " " + ids.get(name) : "");
      ids.set(name, (ids.get(name) || 1) + 1);
      const css = el.ownerDocument.defaultView.getComputedStyle(el);
      const textEl = el.matches("#sub,#cap") ? el.querySelector("span") : el;
      const editable =
        textEl?.namespaceURI === "http://www.w3.org/1999/xhtml" &&
        !textEl.children.length &&
        !!textEl.textContent.trim();
      const color = css.color
        .match(/\d+/g)
        .slice(0, 3)
        .map((v) => (+v).toString(16).padStart(2, "0"))
        .join("");
      return {
        id,
        name,
        el,
        style: el.style.cssText,
        textEl,
        editable,
        color: "#" + color,
        original: editable ? textEl.textContent : "",
      };
    });
  }
  function apply(l) {
    const { el } = l,
      properties = val(l),
      { x, y, scale, hidden, text, color } = properties;
    el.style.cssText = l.style;
    if (l.editable) {
      const next = text ?? l.original;
      if (l.textEl.textContent !== next) {
        l.textEl.textContent = next;
        if (el.matches("#now b, #now i")) fitTrack(el.ownerDocument);
      }
      if (color) el.style.setProperty("color", color, "important");
    }
    if (hidden) el.style.setProperty("opacity", "0", "important");
    if (!x && !y && scale === 100) return;
    // Сохраняем исходную матрицу, в том числе у вложенных SVG и мини-экрана студии.
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    const base = css.transform === "none" ? "" : css.transform;
    const transform = "scale(" + scale / 100 + ") " + base;
    const before = rect(l);
    el.style.setProperty("animation", "none", "important");
    function shift(dx, dy) {
      el.style.setProperty("transform", "translate(" + dx + "px," + dy + "px) " + transform, "important");
    }
    shift(0, 0);
    const a = rect(l);
    shift(100, 100);
    const b = rect(l);
    const kx = (b.x - a.x) / 100 || 1,
      ky = (b.y - a.y) / 100 || 1;
    shift((x + before.x - a.x + (before.w - a.w) / 2) / kx, (y + before.y - a.y + (before.h - a.h) / 2) / ky);
  }
  function applyEdits() {
    for (const l of [...layers].sort((a, b) => (a.el.contains(b.el) ? -1 : b.el.contains(a.el) ? 1 : 0))) apply(l);
    for (const l of layers) if (l.el.id === "back") l.el.style.backgroundImage = "url(/take" + draft.take + ".webp)";
  }
  function refresh() {
    applyEdits();
    if (running !== !!draft.running) {
      running = !!draft.running;
      animate();
    }
    if (!view) {
      list();
      inspect();
      tree(draft);
    }
  }
  async function render() {
    const next = side(draft.scene);
    if ((next === "clip" || next === "studio") && /^[KS]/.test(draft.scene)) last[next] = draft.scene;
    $("cuts").hidden = !next || draft.skin === "classic";
    $("switchScene").querySelector("span").textContent = next === "studio" ? "К клипу" : "В студию";
    for (const b of all("[data-cut]")) pressed(b, b.dataset.cut === draft.transition);
    if (rendered === key()) {
      for (const v of videos) {
        const poster = "/take" + draft.take + ".webp";
        if (v.getAttribute("poster") !== poster) v.poster = poster;
      }
      if (!loading) refresh();
      return;
    }
    const current = ++revision;
    stopPreview();
    bank?.show(null);
    special.show(null);
    drawSpecial();
    cutController?.abort();
    cutController = null;
    const [oldScene, oldDevice, oldSkin] = rendered.split(":");
    const direction = cutDirection(side(oldScene), next);
    const crossing =
      !loading &&
      direction &&
      draft.transition !== "off" &&
      oldDevice === draft.device &&
      oldSkin === draft.skin &&
      draft.skin !== "classic";
    const frame = $("frame");
    const previous = crossing && frame.firstElementChild;
    page.classList.toggle("cutting", !!previous);
    rendered = key();
    loading = true;
    selected = null;
    $("hover").hidden = true;
    layers = [];
    docs = [];
    videos = [];
    zoom = 1;
    dock.show(draft.device, draft.scene);
    fit();
    const s = scenes.find((x) => x.id === draft.scene);
    $("loading").hidden = !!previous;
    $("loading").textContent = "Собираю кадр…";
    $("code").textContent = s.id;
    $("title").textContent = s.title;
    for (const b of all("[data-skin]")) pressed(b, b.dataset.skin === draft.skin);
    $("rotate").hidden = !["phone", "wide"].includes(draft.device);
    for (const b of all("[data-device]"))
      pressed(b, b.dataset.device === (draft.device === "wide" ? "phone" : draft.device));
    if (!view) {
      list();
      inspect();
      tree(draft);
      $("reference").src = "/img/" + s.img + ".webp";
    }
    const holder = document.createElement("div");
    holder.style.cssText = "position:absolute;left:0;top:0;height:100%;width:100%;visibility:hidden";
    if (!previous) frame.textContent = "";
    frame.append(holder);
    try {
      const result = await mount(holder, s.id, draft.device, draft.take, draft.skin);
      if (current !== revision) return;
      docs = result.docs;
      videos = result.videos;
      layers = initLayers(result.layers);
      if (previous) {
        // Оба макета — статичные стоп-кадры. Накрываем только область эфира, в том числе внутри телефона.
        applyEdits();
        const tv = docs[docs.length - 1].getElementById("tv");
        const { x, y, w, h } = rect({ el: tv });
        const cover = document.createElement("div");
        cover.className = "cut";
        cover.style.cssText =
          "position:absolute;overflow:hidden;left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px";
        frame.append(cover);
        cutController = new AbortController();
        await playCut(
          cover,
          draft.transition,
          direction,
          () => {
            previous.remove();
            holder.style.visibility = "";
          },
          cutController.signal,
          player.play,
          palettes[draft.skin],
        );
        cover.remove();
        if (current !== revision) return;
        cutController = null;
      }
      page.classList.remove("cutting");
      holder.style.visibility = "";
      selected = layers.find((l) => l.id === picked[key()]) || layers[0];
      loading = false;
      running = !!draft.running;
      const screen = docs[docs.length - 1];
      special.show(s.id, screen);
      if (draft.skin !== "classic" && screen.getElementById("tv"))
        watchCues(screen, player, () => current === revision && running && !clicked);
      animate();
      refresh();
      bank?.show(s.id, screen);
      fit();
      if (oldScene && oldScene !== s.id) playScene(false);
      $("loading").hidden = true;
      $("page").dataset.scene = s.id;
      for (const doc of docs) doc.addEventListener("scroll", draw);
    } catch (e) {
      if (current === revision) {
        page.classList.remove("cutting");
        $("loading").hidden = false;
        console.error(e);
        $("loading").textContent = "Не удалось открыть " + s.id;
        rendered = "";
      }
    }
  }
  function setBox(node, r) {
    node.hidden = false;
    Object.assign(node.style, {
      left: r.x * factor + "px",
      top: r.y * factor + "px",
      width: r.w * factor + "px",
      height: r.h * factor + "px",
    });
  }
  function draw() {
    if (view) return;
    const box = $("box");
    if (!selected || val(selected).hidden || !selected.el.isConnected) {
      box.hidden = true;
      return;
    }
    const r = rect(selected);
    setBox(box, r);
    const tag = $("boxtitle");
    tag.textContent = selected.name;
    tag.style.top = page.offsetTop + r.y * factor < 24 ? r.h * factor + 6 + "px" : "-25px";
    tag.style.left = Math.min(-2, page.clientWidth - r.x * factor - tag.offsetWidth) + "px";
  }

  function select(l, scroll = false) {
    selected = l;
    picked[key()] = l?.id;
    for (const row of $("layers").children) row.classList.toggle("active", row.dataset.id === l?.id);
    if (scroll && l) $("layers").querySelector(".active")?.scrollIntoView({ block: "nearest" });
    $("hover").hidden = true;
    inspect();
  }
  function list() {
    const root = $("layers");
    $("nlayers").textContent = layers.length;
    root.textContent = "";
    for (const l of layers) {
      const row = document.createElement("div"),
        b = document.createElement("button"),
        v = document.createElement("button");
      row.className = "layer";
      row.dataset.id = l.id;
      b.className = "label";
      v.className = "visibility";
      b.innerHTML = icon(l.editable ? "text" : "frame") + "<span></span>";
      b.lastChild.textContent = l.name;
      b.title = l.name;
      b.onclick = () => {
        select(l);
        if (l.el.ownerDocument === docs[0] && l.el.ownerDocument.getElementById("air")) {
          l.el.scrollIntoView({ block: "nearest" });
          draw();
        }
      };
      v.onclick = () => {
        select(l);
        change({ hidden: !val(l).hidden });
        commit();
      };
      row.onpointerenter = () => hover(l);
      row.onpointerleave = () => hover();
      row.append(b, v);
      root.append(row);
    }
  }
  function hover(l) {
    $("hover").hidden = true;
    if (l && l !== selected && !val(l).hidden) setBox($("hover"), rect(l));
  }

  let before = null;
  function inspect(skip) {
    if (view) return;
    draw();
    const l = selected;
    $("fields").hidden = !l;
    $("name").textContent = l ? l.name : "Выбери слой";
    $("reset").disabled = !l || !edits()[l.id];
    $("undo").disabled = !undo.length;
    $("redo").disabled = !redo.length;
    $("resetScene").disabled = !Object.keys(edits()).length;
    [...$("layers").children].forEach((row, i) => {
      const layer = layers[i],
        off = !!val(layer).hidden;
      row.classList.toggle("active", layer === l);
      row.classList.toggle("changed", !!edits()[layer.id]);
      row.classList.toggle("off", off);
      if (row.lastChild.title !== (off ? "Показать" : "Скрыть")) {
        row.lastChild.title = off ? "Показать" : "Скрыть";
        row.lastChild.innerHTML = icon(off ? "hide" : "eye");
      }
    });
    if (!l) return;
    const v = val(l);
    for (const id of ["x", "y", "scale", "slider"])
      if (id !== skip) $(id).value = Math.round(v[id === "slider" ? "scale" : id]);
    $("type").hidden = !l.editable;
    if (l.editable) {
      if (skip !== "caption") $("caption").value = v.text ?? l.original;
      if (skip !== "color") $("color").value = v.color || l.color;
    }
  }
  function begin() {
    if (!before) before = copy(edits());
  }
  function change(values, skip) {
    if (!selected) return;
    begin();
    const set = (draft.edits[key()] ??= {});
    const current = (set[selected.id] = { ...set[selected.id], ...values });
    if ("scale" in current) current.scale = Math.min(450, Math.max(10, current.scale));
    for (const k of ["x", "y"])
      if (k in current) {
        current[k] = Math.max(-4096, Math.min(4096, Math.round(current[k] * 100) / 100));
      }
    apply(selected);
    inspect(skip);
    send(false);
  }
  function commit() {
    if (!before) return;
    if (JSON.stringify(before) !== JSON.stringify(edits())) {
      undo.push({ key: key(), values: before });
      if (undo.length > 150) undo.shift();
      redo = [];
      send(true);
      tree(draft);
    }
    before = null;
    inspect();
  }
  function historyStep(from, to) {
    if (!from.length) return;
    const last = from.pop();
    to.push({ key: last.key, values: draft.edits[last.key] || {} });
    [draft.scene, draft.device] = last.key.split(":");
    draft.skin = themeOf(last.key);
    draft.edits[last.key] = last.values;
    send(true);
    render();
  }
  $("undo").onclick = () => historyStep(undo, redo);
  $("redo").onclick = () => historyStep(redo, undo);
  $("reset").onclick = () => {
    begin();
    delete edits()[selected.id];
    apply(selected);
    commit();
  };
  $("resetScene").onclick = () => {
    begin();
    delete draft.edits[key()];
    refresh();
    commit();
  };
  for (const id of ["x", "y", "scale", "slider", "caption", "color"]) {
    const prop = { slider: "scale", caption: "text" }[id] || id;
    $(id).oninput = () => {
      const number = ["x", "y", "scale"].includes(prop);
      if (number && !Number.isFinite($(id).valueAsNumber)) return;
      change({ [prop]: number ? $(id).valueAsNumber : $(id).value }, id);
    };
    $(id).onchange = () => {
      commit();
      inspect();
    };
    $(id).onblur = () => {
      commit();
      inspect();
    };
  }
  ["left", "centerX", "rightEdge", "top", "centerY", "bottom"].forEach((name, i) => {
    const b = document.createElement("button");
    b.title = ["Слева", "По центру", "Справа", "Сверху", "По середине", "Снизу"][i];
    b.innerHTML = icon(name);
    b.onclick = () => {
      const r = rect(selected),
        [w, h] = sizes[draft.device],
        v = val(selected);
      change(i < 3 ? { x: v.x - r.x + ((w - r.w) * i) / 2 } : { y: v.y - r.y + ((h - r.h) * (i - 3)) / 2 });
      commit();
    };
    $("align").append(b);
  });
  let cancelAnswer;
  function selectAnswer(name) {
    player.selectAnswer(name);
    for (const b of all("[data-answer]")) pressed(b, b.dataset.answer === player.answer[0]);
  }
  function listen() {
    if (!$("fx-volume").valueAsNumber) {
      $("soundBank").click();
      return false;
    }
    if ($("sound").getAttribute("aria-pressed") !== "true") toggleSound();
    return $("sound").getAttribute("aria-pressed") === "true";
  }
  for (const [name, title] of answerCues) {
    const b = document.createElement("button");
    b.innerHTML = icon("play") + title;
    b.title = "Послушать с анимацией ответа";
    b.dataset.answer = name;
    b.onclick = () => {
      selectAnswer(name);
      if (listen()) previewAnswer();
    };
    $("audition").before(b);
  }
  selectAnswer(player.answer[0]);
  // Фрагмент только для этой вкладки. Ни имя, ни данные не пишем в черновик или /sync.
  let reference;
  $("attach").onclick = () => $("sample").click();
  $("sample").onchange = async () => {
    const file = $("sample").files[0];
    if (!file) return;
    $("sample").value = "";
    $("attach").disabled = true;
    const error = $("sampleError");
    error.hidden = true;
    try {
      if (file.size > 20 * 1024 * 1024) throw new RangeError();
      const decoder = new OfflineAudioContext(1, 1, 22050);
      const sound = await decoder.decodeAudioData(await file.arrayBuffer());
      if (sound.duration > 30) throw new RangeError();
      reference = sound;
      $("audition").title = file.name;
      $("audition").hidden = false;
      $("attach").textContent = "Заменить";
    } catch (e) {
      error.textContent =
        e instanceof RangeError
          ? "Выберите фрагмент до 30 секунд и 20 МБ."
          : "Не удалось прочитать звук. Попробуйте MP3 или WAV.";
      error.hidden = $("answers").hidden;
    } finally {
      $("attach").disabled = false;
    }
  };
  $("audition").onclick = () => {
    if (reference && listen()) previewAnswer(true, reference);
  };
  function revealSample(replay, sample, lead) {
    if (draft.skin === "classic") return;
    cancelAnswer = revealAnswer(docs, player, replay, sample, lead);
    return cancelAnswer;
  }
  const broadcast = () => /^R[1-9]$/.test(draft?.scene);
  let clicked = false;
  function auditionClick() {
    // Уже послушали вручную: отскок начавшейся анимации не должен щёлкнуть второй раз.
    clicked = true;
    player.play("click");
  }
  $("listenClick").onclick = () => {
    if (!loading && broadcast() && listen()) auditionClick();
  };
  function playScene(replay) {
    if (loading || !draft) return;
    if (broadcast()) {
      // При анимации щелчок совпадает с отскоком графики (watchCues).
      if (!running || draft.skin === "classic" || matchMedia("(prefers-reduced-motion: reduce)").matches)
        player.play("click");
      return;
    }
    if (special.available) {
      if (player.audible) special.play();
      return;
    }
    const reveal = isReveal(draft.scene) && draft.skin !== "classic" && (replay || running);
    if (bank?.scene(draft.scene, replay, reveal)) return;
    if (reveal) previewAnswer(replay);
    else if (!replay && draft.skin !== "classic") sceneCue(docs[docs.length - 1], player, draft.scene);
  }
  function soundChanged() {
    stopAnswer();
    if (!player.audible || loading || !draft) return;
    if (broadcast()) auditionClick();
    else if (special.available) special.play();
    else bank?.scene(draft.scene, true, isReveal(draft.scene));
  }
  if (!view) {
    $("sound").addEventListener("click", soundChanged);
    for (const id of ["fx-power", "soundBank"]) $(id).addEventListener("click", stopAnswer);
    $("fx-volume").addEventListener("input", () => {
      if (!$("fx-volume").valueAsNumber) stopAnswer();
    });
  }
  function stopAnswer() {
    special.stop();
    if (bank?.clear()) player.stop();
    cancelAnswer?.();
    cancelAnswer = null;
  }
  function stopPreview() {
    stopAnswer();
    player.stop();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAnswer();
  });
  function previewAnswer(replay = true, sample) {
    if (loading || !isReveal(draft?.scene) || draft.skin === "classic") return;
    stopPreview();
    cancelAnswer = revealAnswer(docs, player, replay, sample);
  }
  function previewMinute() {
    if (!loading && draft.scene === "D3" && draft.skin !== "classic")
      docs[0].dispatchEvent(new Event("minute-preview"));
  }
  function drawSpecial() {
    const b = $("specialSound");
    b.hidden = view || !special.available;
    $("animate").hidden = special.available;
    b.title = (special.playing ? "Остановить: " : "Послушать: ") + special.label;
    b.innerHTML = icon(special.playing ? "stop" : "play") + special.label;
    pressed(b, special.playing);
  }
  special.onchange = drawSpecial;
  $("specialSound").onclick = () => {
    const playing = special.playing;
    stopPreview();
    if (!playing && listen()) special.play();
  };
  function animate() {
    clicked = false;
    drawSpecial();
    $("broadcastSound").hidden = view || !broadcast();
    if (!running) stopPreview();
    for (const doc of docs) doc.documentElement.classList.toggle("running", running);
    $("answers").hidden = view || !isReveal(draft.scene) || draft.skin === "classic";
    $("sampleError").hidden = true;
    if (isReveal(draft.scene) && draft.skin !== "classic") {
      $("animate").innerHTML = icon("play") + "Показать ответ";
      $("animate").title = "Повторить появление ответа. Для звука включите динамик рядом";
      $("animate").removeAttribute("aria-pressed");
      return;
    }
    if (draft.scene === "D3" && draft.skin !== "classic") {
      $("animate").innerHTML = icon("play") + "Минута за 6 с";
      $("animate").title = "Показать, как снег заполняет цифры и осыпается";
      $("animate").removeAttribute("aria-pressed");
      return;
    }
    $("animate").title = "Движение в кадре";
    $("animate").innerHTML = icon(running ? "pause" : "play") + (running ? "Стоп" : "Анимация");
    pressed($("animate"), running);
  }
  $("animate").onclick = () => {
    if (isReveal(draft.scene) && draft.skin !== "classic") {
      playScene(true);
      if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "answer-preview", cue: player.answer[0] }));
      return;
    }
    if (draft.scene === "D3" && draft.skin !== "classic") {
      previewMinute();
      if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "minute-preview" }));
      return;
    }
    running = !running;
    draft.running = running;
    animate();
    if (running) bank?.scene(draft.scene, true, false);
    send(true);
  };
  $("guides").onclick = () => pressed($("guides"), !($("safe").hidden = !$("safe").hidden));
  $("snap").onclick = () => pressed($("snap"), (snap = !snap));
  pressed($("snap"), snap);
  $("compare").onpointerdown = (e) => {
    $("compare").setPointerCapture(e.pointerId);
    $("reference").hidden = false;
  };
  $("compare").onlostpointercapture = () => ($("reference").hidden = true);
  function closePanels() {
    all("aside").forEach((el) => el.classList.remove("open"));
    $("shade").hidden = true;
    $("display").close();
  }
  $("shade").onclick = closePanels;
  for (const b of all("[data-close]")) b.onclick = closePanels;
  for (const b of all("[data-open]"))
    b.onclick = () => {
      $(b.dataset.open).classList.add("open");
      $("shade").hidden = false;
    };
  $("monitor").onclick = async () => {
    closePanels();
    $("display").showModal();
    $("qr").innerHTML = await fetch("/qr.svg").then((r) => r.text());
  };
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("url").textContent);
      $("copy").textContent = "Скопировано";
    } catch {
      getSelection().selectAllChildren($("url"));
    }
  };
  $("watch").onclick = () => window.open("/view", "_blank", "noopener");
  $("export").onclick = () => {
    const link = document.createElement("a");
    link.download = "Эфирная — правки.json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  function hit(e) {
    const p = page.getBoundingClientRect(),
      x = (e.clientX - p.x) / factor,
      y = (e.clientY - p.y) / factor;
    if (x < 0 || y < 0 || x > p.width / factor || y > p.height / factor) return;
    const candidates = [];
    for (const l of layers) {
      if (val(l).hidden) continue;
      const r = rect(l);
      if (x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h) candidates.push({ l, area: r.w * r.h });
    }
    const active = candidates.find((c) => c.l === selected);
    if (active && active.area < (0.6 * p.width * p.height) / factor ** 2 && !e.altKey) return selected;
    return candidates.sort((a, b) => a.area - b.area)[0]?.l;
  }
  function stop() {
    const d = drag;
    drag = null;
    $("xline").hidden = $("yline").hidden = true;
    if (d?.kind === "move" || d?.kind === "scale") commit();
  }

  viewport.onpointerdown = (e) => {
    if (view || loading || !draft || e.button === 2) return;
    if (cancelAnswer) stopAnswer();
    e.preventDefault();
    document.activeElement?.blur();
    const corner = e.target.dataset.h;
    const l = corner ? selected : hit(e);
    viewport.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (!l || e.button === 1 || e.ctrlKey) {
      if (e.button !== 1 && !e.ctrlKey) select(null);
      drag = { ...start, kind: "pan", pan: { ...pan } };
      return;
    }
    select(l, true);
    drag = { ...start, kind: corner ? "scale" : "move", corner, r: rect(l), start: val(l) };
  };
  viewport.onpointermove = (e) => {
    if (view || loading || !draft) return;
    if (!drag) {
      const l = hit(e);
      hover(l);
      viewport.style.cursor = l ? "move" : zoom > 1 ? "grab" : "default";
      return;
    }
    const d = drag;
    if (e.pointerId !== d.id) return;
    let dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (d.kind === "pan") {
      pan = { x: d.pan.x + dx, y: d.pan.y + dy };
      fit();
      return;
    }
    dx /= factor;
    dy /= factor;
    const { r, start } = d;
    if (d.kind === "scale") {
      const sx = d.corner.includes("w") ? -1 : 1,
        sy = d.corner.includes("n") ? -1 : 1;
      const scale = Math.min(
        450,
        Math.max(10, Math.round(start.scale * (1 + (sx * dx * r.w + sy * dy * r.h) / (r.w * r.w + r.h * r.h)))),
      );
      const shift = (scale / start.scale - 1) / 2;
      change({ scale, x: start.x + sx * r.w * shift, y: start.y + sy * r.h * shift });
      return;
    }
    const [w, h] = sizes[draft.device];
    function magnet(pos, size, total, delta, line) {
      line.hidden = true;
      if (!snap || e.altKey || Math.abs(delta) < 0.1) return delta;
      for (const t of [0.5, 0.05, 0.95, 0, 1]) {
        const edge = t === 0.5 ? 0.5 : t < 0.5 ? 0 : 1;
        const near = t * total - pos - size * edge;
        if (Math.abs(delta - near) * factor < 5) {
          line.style[line.id === "xline" ? "left" : "top"] = t * 100 + "%";
          line.hidden = false;
          return near;
        }
      }
      return delta;
    }
    if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
    dx = magnet(r.x, r.w, w, dx, $("xline"));
    dy = magnet(r.y, r.h, h, dy, $("yline"));
    change({ x: start.x + dx, y: start.y + dy });
  };
  viewport.onpointerup = viewport.onlostpointercapture = viewport.onpointercancel = stop;
  viewport.onpointerleave = () => hover();
  viewport.onwheel = (e) => {
    if (view || loading || !docs.length) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) moveZoom(zoom * (e.deltaY > 0 ? 0.9 : 1.1));
    else if (docs[0].getElementById("air") || docs[0].getElementById("off")) docs[0].defaultView.scrollBy(0, e.deltaY);
    else {
      pan.x -= e.deltaX;
      pan.y -= e.deltaY;
      fit();
    }
  };
  document.addEventListener("keydown", (e) => {
    if (
      view ||
      loading ||
      !draft ||
      e.target.closest("input,textarea,select") ||
      document.querySelector("dialog[open]")
    )
      return;
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
      e.preventDefault();
      $(e.shiftKey ? "redo" : "undo").click();
      return;
    }
    if (e.key === "Escape") {
      closePanels();
      select(null);
      return;
    }
    if (e.code === "KeyG") $("guides").click();
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const v = val(selected);
    const value = {
      ArrowLeft: { x: v.x - step },
      ArrowRight: { x: v.x + step },
      ArrowUp: { y: v.y - step },
      ArrowDown: { y: v.y + step },
      Delete: { hidden: true },
    }[e.key];
    if (value) {
      e.preventDefault();
      change(value);
      commit();
    }
  });
  connect();
}
start().catch((e) => {
  document.getElementById("loading").textContent = "Ошибка загрузки редактора";
  console.error(e);
});
