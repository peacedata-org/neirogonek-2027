/** Делит реплику на почти равные куски: каждый помещается в две-три строки телефона */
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
