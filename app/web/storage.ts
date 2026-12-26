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
  if (!save(place, id) && (history.state?.place !== place || history.state.id !== id))
    history.replaceState({ place, id, guard: history.state?.guard }, ""); // guard: ступенька пульта для «Назад»
}

export function reloadRoom(place: Place, id: string) {
  saveRoom(place, id);
  location.reload();
}

export function takeRoom(place: Place): string | undefined {
  const state = history.state as { place?: Place; id?: string } | null;
  if (state?.place !== place) return;
  // Телевизору нужна своя ступенька «эфир» для кнопки «Назад».
  if (place === "room") history.replaceState(null, "");
  return state.id;
}
