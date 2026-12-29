/** Своё окошко «точно?» вместо браузерного: по-русски и в цветах пульта. */
import "./sure.css";

/** Окошки на экране: чем их закрыть */
const open = new Set<() => void>();
/** Спрашивали о том, чего уже нет: закрываем, как будто нажали «Отмена». true: было что закрывать */
export function unasked() {
  const any = open.size > 0;
  for (const close of open) close();
  return any;
}

export function sure(title: string, yes: string, text = ""): Promise<boolean> {
  const box = document.createElement("dialog");
  box.className = "sure";
  box.innerHTML = `<h2></h2><p></p><div class="g g2"><button type="button" class="no">Отмена</button><button type="button" class="yes"></button></div>`;
  box.querySelector("h2")!.textContent = title;
  box.querySelector("p")!.textContent = text;
  box.querySelector(".yes")!.textContent = yes;
  document.body.append(box);
  return new Promise((done) => {
    const end = (ok: boolean) => {
      open.delete(cancel);
      box.remove();
      done(ok);
    };
    const cancel = () => end(false);
    open.add(cancel);
    box.onclick = (e) => {
      const at = e.target as Element;
      if (at.matches(".yes")) end(true);
      else if (at.matches(".no") || at === box) cancel(); // мимо окошка: это «Отмена»
    };
    box.oncancel = cancel; // «Назад» на Android и Escape
    if (box.showModal) box.showModal();
    else box.setAttribute("open", ""); // старый iPhone
  });
}
