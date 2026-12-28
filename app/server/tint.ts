/** Пометка о цвете в заголовке H.264. Телевизор на Android 9 пересчитывает цвета не из BT.709 и не успевает:
 *  пропадает каждый пятый кадр. Пусто он тоже читает как старый стандарт, если кадр не больше 720×480.
 *  Ставим пометку, сами кадры не трогаем */
export type Looks = { width?: number; height?: number; color_primaries?: string; color_space?: string };
/** Что спросить у ffprobe */
export const LOOKS = "width,height,color_primaries,color_space";

/** Добавка к ffmpeg с -c:v copy. Пусто: файл и так хорош */
export function tint({ width = 0, height = 0, color_primaries: colors = "unknown", color_space: space }: Looks) {
  if (colors === "bt709" || (colors === "unknown" && (width > 720 || height > 480))) return [];
  // Матрицу оставляем какой была: по ней цвета считают компьютер и телефон. Не указана: у маленького кадра это BT.601
  const matrix = space === "bt709" ? 1 : 6;
  return ["-bsf:v", `h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=${matrix}`];
}
