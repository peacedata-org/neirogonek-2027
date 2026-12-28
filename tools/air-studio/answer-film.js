// Играем фрагмент на том же экране, который в макете закрыт стоп-кадром.
export function answerFilm(doc, scene, signal, done) {
  const video = doc.getElementById("v");
  const poster = doc.querySelector("[data-answer-poster]");
  const volume = document.getElementById("fx-volume");
  let ducked = false;
  function adjust() {
    video.volume = (volume ? volume.valueAsNumber / 100 : 0.3) * (ducked ? 0.2 : 1);
  }
  function stop() {
    volume?.removeEventListener("input", adjust);
    video.onended = video.onerror = null;
    video.pause();
    poster.hidden = false;
    video.style.display = "none";
    video.removeAttribute("src");
    video.load();
  }
  signal.addEventListener("abort", stop, { once: true });
  volume?.addEventListener("input", adjust);
  adjust();
  video.src = "/answers/" + (scene === "G8" ? "G8" : "G10") + ".mp4";
  video.onended = done;
  video.onerror = done;
  video.style.display = "block";
  const ready = video.play().then(() => {
    if (!signal.aborted) poster.hidden = true;
  });
  return {
    ready,
    duck(on) {
      ducked = on;
      adjust();
    },
  };
}
