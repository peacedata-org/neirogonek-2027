/** 1 песня, 2 песни, 5 песен */
export const word = (n: number, one: string, few: string, many: string) => {
  const t = n % 100;
  if (t > 10 && t < 15) return many;
  return n % 10 === 1 ? one : n % 10 > 1 && n % 10 < 5 ? few : many;
};
