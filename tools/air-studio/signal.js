// Графика канала в документах предпросмотра, без изменения исходных страниц эфира.
export async function skin(doc, shot) {
  doc.documentElement.dataset.shot = shot;
  const sheets = ["signal", "broadcast", "station", "shows"];
  await Promise.all(
    sheets.map(
      (name) =>
        new Promise((resolve, reject) => {
          const link = doc.createElement("link");
          link.rel = "stylesheet";
          link.href = "/" + name + ".css";
          link.onload = resolve;
          link.onerror = () => reject(new Error("Не загрузились стили: " + name));
          doc.head.append(link);
        }),
    ),
  );
  // Используем то же местное время, что и на циферблате «Классики».
  const clock = doc.getElementById("cl");
  const label = doc.createElement("span");
  label.className = "air-time";
  clock.before(label);
  label.textContent =
    clock.getAttribute("aria-label") || new Date().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
}

export function printMark(doc, layers) {
  const label = doc.querySelector("#now.show > div");
  if (!label || doc.querySelector("#tv").dataset.m !== "clip") return;
  // Звезда нарисована одним мазком. Отдельный слой можно двигать или скрывать.
  label.insertAdjacentHTML(
    "beforeend",
    `<svg class="scratch" viewBox="0 0 96 94" aria-hidden="true">
 <defs><pattern id="dots" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(18)"><circle cx="2" cy="2" r="1.5" fill="#101015"/></pattern></defs>
 <path d="M37 33 83 21 93 66 40 77Z" fill="url(#dots)"/>
 <path fill="#101015" d="m47 2 7 28 31-4-25 20 9 30-26-16-29 20 12-32-24-14 34-2z"/>
 <path d="M16 65 43 14l9 23 25-7-24 15 11 22-21-13-25 12 16-21L11 35l23 1" stroke="#fff9e9" stroke-width="5.6" stroke-linejoin="round" fill="none" stroke-linecap="round"/>
 <path d="m60 19 9-14m1 18L85 12M39 59l-5 15" stroke="var(--label)" stroke-width="4" fill="none"/>
 </svg>`,
  );
  layers.push(["Звезда на титре", label.lastElementChild]);
}
