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

/** Без записи передаём комнату только через перезагрузку этой страницы, не в адресе. */
export function reloadRoom(place: Place, id: string) {
  if (!save(place, id)) history.replaceState({ place, id }, "");
  location.reload();
}

export function takeRoom(place: Place): string | undefined {
  const state = history.state as { place?: Place; id?: string } | null;
  if (state?.place !== place) return;
  history.replaceState(null, "");
  return state.id;
}
