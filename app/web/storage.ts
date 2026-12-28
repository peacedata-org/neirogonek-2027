import { home } from "./home.ts";

/** Браузер может запретить даже само обращение к window.localStorage. */
export function stored(key: string, area: "localStorage" | "sessionStorage" = "localStorage") {
  try {
    return window[area].getItem(key);
  } catch {
    return null;
  }
}

export function save(key: string, value: string | null, area: "localStorage" | "sessionStorage" = "localStorage") {
  try {
    if (value === null) window[area].removeItem(key);
    else window[area].setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

type Place = "room" | "solo" | "remote";

/** Без записи помним комнату только в истории этой вкладки, не в адресе. */
export function saveRoom(place: Place, id: string) {
  const { history: past } = home;
  if (!save(place, id) && (past.state?.place !== place || past.state.id !== id))
    past.replaceState({ place, id, guard: past.state?.guard }, ""); // guard: ступенька пульта для «Назад»
}

export function reloadRoom(place: Place, id: string) {
  saveRoom(place, id);
  home.location.reload();
}

export function takeRoom(place: Place): string | undefined {
  const state = history.state as { place?: Place; id?: string } | null;
  if (state?.place !== place) return;
  // Телевизору нужна своя ступенька «эфир» для кнопки «Назад».
  if (place === "room") history.replaceState(null, "");
  return state.id;
}
