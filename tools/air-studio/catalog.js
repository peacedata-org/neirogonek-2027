import { icon } from "./icons.js";
import { palettes, recolor, themeOf } from "./palettes.js";
import { snowClock } from "./snow-clock.js";

const backgrounds = [
  [14, "Дуэт"],
  [10, "Клуб"],
  [20, "Зал"],
  [2, "Огонь"],
];

const normalize = (text) => text.toLowerCase().replace(/ё/g, "е").trim();

export function catalog(scenes, selectScene, selectTake) {
  const $ = (id) => document.getElementById(id);
  const tree = $("tree");
  const count = $("count");
  const query = $("query");
  const takes = $("takes");
  const groups = new Map();
  const entries = new Map();
  let active;
  let reelKey = "";

  function button(parent, type) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = type;
    parent.append(b);
    return b;
  }

  function expand(group, open) {
    group.list.hidden = !open;
    group.head.setAttribute("aria-expanded", String(open));
    group.arrow.innerHTML = icon(open ? "down" : "right");
  }

  function section(name) {
    const head = button(tree, "group");
    const arrow = document.createElement("i");
    const total = document.createElement("small");
    head.append(arrow, name, total);
    const list = document.createElement("div");
    list.id = "catalog-group-" + groups.size;
    head.setAttribute("aria-controls", list.id);
    tree.append(list);
    const group = { head, arrow, list, total, scenes: [], open: false };
    head.onclick = () => {
      const open = list.hidden;
      if (!query.value.trim()) group.open = open;
      expand(group, open);
    };
    groups.set(name, group);
    return group;
  }

  for (const scene of scenes) {
    const group = groups.get(scene.group) || section(scene.group);
    group.scenes.push(scene);
    const row = button(group.list, "scene");
    const code = document.createElement("b");
    code.textContent = scene.id;
    row.append(code, scene.title);
    row.dataset.scene = scene.id;
    row.onclick = () => selectScene(scene.id);
    const search = normalize(
      [
        scene.id,
        scene.group,
        scene.title,
        ...scene.items.flat(),
        ...(scene.variants || []).map(([title]) => title),
      ].join(" "),
    );
    entries.set(scene.id, { scene, group, row, search });
  }
  const empty = document.createElement("p");
  empty.textContent = "Ничего не найдено";
  tree.append(empty);

  function filter() {
    const words = normalize(query.value).replace(/^#/, "").split(/\s+/).filter(Boolean);
    let matches = 0;
    for (const group of groups.values()) {
      let n = 0;
      for (const scene of group.scenes) {
        const { row, search } = entries.get(scene.id);
        row.hidden = !words.every((word) => search.includes(word));
        if (!row.hidden) n++;
      }
      group.head.hidden = n === 0;
      group.total.textContent = n;
      expand(group, n > 0 && (words.length > 0 || group.open));
      matches += n;
    }
    empty.hidden = matches !== 0;
    count.textContent = words.length ? matches + " / " + scenes.length : scenes.length;
  }

  query.addEventListener("input", () => {
    filter();
    tree.scrollTop = 0;
  });
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const exact = entries.get(query.value.trim().replace(/^#/, "").toUpperCase());
      const first = tree.querySelector("div:not([hidden]) > .scene:not([hidden])");
      const target = exact?.row || first;
      if (target) {
        query.blur();
        target.click();
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.key !== "/" ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.defaultPrevented ||
      event.target.closest("input,textarea,select,[contenteditable]") ||
      document.querySelector("dialog[open]") ||
      document.documentElement.classList.contains("viewer")
    )
      return;
    event.preventDefault();
    if (!$("left").offsetWidth) document.querySelector('[data-open="left"]').click();
    query.focus();
    query.select();
  });

  function preview(label, title, src, value, onClick) {
    const b = button(takes, "");
    b.title = title;
    b.setAttribute("aria-label", title);
    b.dataset.value = String(value);
    const img = document.createElement("img");
    img.alt = "";
    img.src = src;
    const caption = document.createElement("b");
    caption.textContent = label;
    b.append(img, caption);
    b.onclick = () => onClick(value);
  }

  function reel({ scene, group }, take, skin) {
    // Для телефона, спецэфира, включения и листов стиля лента переключает сцены раздела.
    const film = /^[KSGUR]/.test(scene.id) && !["U3", "R6", "S3", "S6"].includes(scene.id);
    const key = film ? "takes" : scene.group + skin;
    if (key !== reelKey) {
      reelKey = key;
      takes.textContent = "";
      $("reelTitle").textContent = film ? "Варианты фона" : "Сцены · " + scene.group;
      if (film) {
        for (const [number, label] of backgrounds) {
          preview(label, "Фон: " + label, "/take" + number + ".webp", number, selectTake);
        }
      } else {
        for (const item of group.scenes) {
          const src =
            item.id === "D3" && skin !== "classic"
              ? "data:image/svg+xml," + encodeURIComponent(recolor(snowClock("23:59"), palettes[skin]))
              : "/img/" + item.img + ".webp";
          preview(item.id, item.id + " · " + item.title, src, item.id, selectScene);
        }
      }
    }
    const value = film ? String(take) : scene.id;
    Array.from(takes.children).forEach((b, i) => {
      const chosen = b.dataset.value === value;
      if (chosen === b.classList.contains("active")) return;
      b.classList.toggle("active", chosen);
      if (chosen) {
        b.setAttribute("aria-current", "true");
        $("switches").textContent = i + 1 + " / " + takes.children.length;
        b.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else b.removeAttribute("aria-current");
    });
  }

  filter();
  return (draft) => {
    const current = entries.get(draft.scene);
    if (!current) return;
    if (active !== current) {
      active?.row.classList.remove("active");
      active?.row.removeAttribute("aria-current");
      active = current;
      if (current.row.hidden) query.value = "";
      current.group.open = true;
      filter();
      current.row.classList.add("active");
      current.row.setAttribute("aria-current", "page");
      current.row.scrollIntoView({ block: "nearest" });
    }
    const edited = new Set();
    for (const [key, values] of Object.entries(draft.edits || {})) {
      if (themeOf(key) === draft.skin && values && Object.keys(values).length) edited.add(key.split(":")[0]);
    }
    for (const [id, entry] of entries) entry.row.classList.toggle("changed", edited.has(id));
    reel(current, draft.take, draft.skin);
  };
}
