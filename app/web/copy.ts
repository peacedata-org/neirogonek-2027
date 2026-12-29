/** Копирует текст. false: браузер не дал, адрес придётся выделить самому */
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Дома эфир открыт без HTTPS, там буфер обмена работает по-старому
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true; // иначе на телефоне выскочит клавиатура
    // На пульте выделять текст нельзя, а здесь нужно
    area.style.cssText = "position:fixed;opacity:0;-webkit-user-select:text;user-select:text";
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      // oxlint-disable-next-line typescript/no-deprecated
      ok = document.execCommand("copy");
    } catch {
      // браузер не знает и этого
    }
    area.blur(); // phone.ts прячет вкладки, пока стоят в поле, а об удалённом поле не узнает
    area.remove();
    return ok;
  }
}
