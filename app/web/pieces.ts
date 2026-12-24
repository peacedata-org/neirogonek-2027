/** Делит реплику на почти равные куски: каждый помещается в две-три строки телефона и телевизора */
export function pieces(text: string, max = 78) {
  const size = text.length / Math.ceil(text.length / max);
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    // Кончилась фраза: кусок может быть и короче
    if (line && (line.length + word.length / 2 >= size || (/[.!?…]$/.test(line) && line.length > size * 0.6))) {
      out.push(line);
      line = "";
    }
    line += (line ? " " : "") + word;
  }
  return line ? [...out, line] : out;
}

/** Без записи голоса реплика стоит столько секунд: хватает прочитать */
export const reading = (text: string) => 1.8 + text.length * 0.06;
/** Какой кусок звучит сейчас. done: доля сказанного, от 0 до 1 */
export function pieceAt(text: string, done: number, max?: number) {
  const list = pieces(text, max);
  let at = done * text.length;
  return list.find((x) => (at -= x.length + 1) < 0) ?? list[list.length - 1] ?? "";
}
