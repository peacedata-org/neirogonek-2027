/** Папка приложения: рядом с кодом, а у скомпилированного сервера, где исходников нет, её называет SHOW_ROOT */
export const ROOT = process.env.SHOW_ROOT ?? `${import.meta.dir}/..`;
