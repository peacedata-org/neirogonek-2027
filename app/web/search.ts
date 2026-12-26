/** Временная заглушка с теми же подписями: настоящий поиск приедет своим коммитом. */
import type { Listed } from "../shared.ts";

const plain = (t: string) => t.toLowerCase().replaceAll("ё", "е");
export function search(songs: Listed[], text: string): Listed[] {
  const words = plain(text).split(/\s+/);
  return songs.filter((s) => words.every((w) => plain(`${s.artist} ${s.title}`).includes(w)));
}

const SITES: [RegExp, string][] = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)rutube\.ru$/, "Rutube"],
  [/(^|\.)(vk\.com|vk\.ru|vkvideo\.ru)$/, "VK Видео"],
  [/(^|\.)ok\.ru$/, "OK"],
];
export function linkOf(text: string): { site: string } | { bad: true } | null {
  const link =
    /https?:\/\/\S+/i.exec(text)?.[0] ?? (/^[\w-]+(\.[\w-]+)+\/\S+$/.test(text.trim()) ? `https://${text.trim()}` : "");
  if (!link || !URL.canParse(link)) return null;
  const { hostname } = new URL(link);
  const site = SITES.find(([at]) => at.test(hostname))?.[1];
  return site ? { site } : { bad: true };
}
