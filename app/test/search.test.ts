import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";
import type { Listed } from "../shared.ts";
import { linkOf, search } from "../web/search.ts";
import { cleanLink } from "../server/links.ts";

/** Настоящий каталог: клипы и слова для поиска не нужны */
type Picked = { id: string; artist?: string; title?: string; videos?: unknown[] };
const list = `${import.meta.dirname}/../../tools/playlist`;
const { state } = JSON.parse(readFileSync(`${list}/playlist.json`, "utf8")) as {
  state: { votes: Record<string, string>; own?: Picked[] };
};
const page = readFileSync(`${list}/index.html`, "utf8");
const all = JSON.parse(page.split("const SONGS=")[1]!.split(";\n")[0]!) as Picked[];
const songs: Listed[] = [...all, ...(state.own ?? [])]
  .filter((s) => ["must", "yes"].includes(state.votes[s.id] ?? "") && s.videos?.length)
  .map((s) => ({ id: s.id, artist: s.artist ?? "", title: s.title || s.id, moods: [] }))
  .sort((a, b) => a.artist.localeCompare(b.artist, "ru"));

/** Как этих артистов ищут по-русски. Новый артист латиницей: допишите его сюда, а не нашёлся, так и в web/said.ts */
const RUSSIAN: Record<string, string> = {
  "50 Cent": "50 цент, фифти сент",
  "A'Studio": "а студио, астудио",
  ABBA: "абба, аба",
  "AC/DC": "эйси диси, эй си ди си, ас дс, асдс, acdc, ac dc",
  "ANNA ASTI": "анна асти",
  ATC: "атс, эй ти си",
  Adele: "адель, адел",
  "Adriano Celentano": "адриано челентано, челинтано",
  Aerosmith: "аэросмит",
  "Alan Walker": "алан уокер, алан волкер",
  "Alex Gaudino feat. Crystal Waters": "алекс гаудино, кристал уотерс",
  "Alexander Rybak": "александр рыбак",
  Alizée: "ализе",
  Alphaville: "альфавиль, альфавилль",
  "Amy Holland": "эми холланд",
  "Amy Winehouse": "эми уайнхаус, эми вайнхаус",
  "Andy Williams": "энди уильямс",
  "Arctic Monkeys": "арктик манкис, арктик манкиз",
  Avicii: "авичи",
  "Avril Lavigne": "аврил лавин",
  Baccara: "баккара, бакара",
  "Backstreet Boys": "бэкстрит бойз, бекстрит бойс",
  "Bad Boys Blue": "бэд бойз блю, бед бойс блу",
  "Baha Men": "баха мен",
  Basky: "баски",
  Basshunter: "басхантер, бассхантер",
  "Bee Gees": "би джиз, би джис",
  Beyoncé: "бейонсе, бийонсе",
  "Bill Haley & His Comets": "билл хейли",
  "Billy Idol": "билли айдол",
  "Black Sabbath": "блэк саббат, блек сабат",
  Blondie: "блонди",
  Blur: "блюр, блер",
  "Bob Sinclar": "боб синклер, боб синклар",
  "Bobby Helms": "бобби хелмс",
  "Bon Jovi": "бон джови",
  "Boney M.": "бони м, бони эм, бонни м",
  "Brenda Lee": "бренда ли",
  "Britney Spears": "бритни спирс",
  "Bronski Beat": "бронски бит",
  "C.C. Catch": "си си кэтч, си си кетч, сиси кеч",
  CENTR: "центр",
  "Celine Dion": "селин дион",
  "Chris Isaak": "крис айзек, крис исаак",
  "Chris Rea": "крис ри",
  "Christina Aguilera": "кристина агилера",
  "Coolio feat. L.V.": "кулио",
  Corona: "корона",
  "Crazy Frog": "крейзи фрог, крэзи фрог",
  "Cream Soda и Хлеб": "крем сода, крим сода",
  "Creedence Clearwater Revival": "криденс, криденс клируотер ревайвл",
  "Culture Club": "калчер клаб, культур клаб",
  "Cyndi Lauper": "синди лопер, синди лаупер",
  "DJ Eban": "диджей эбан, дж эбан",
  "Daft Punk feat. Pharrell Williams": "дафт панк, фаррелл уильямс",
  "Daft Punk": "дафт панк",
  Darude: "даруде, даруд",
  "David Bowie": "дэвид боуи, девид боуи",
  "David Guetta feat. Akon": "дэвид гетта, давид гетта, эйкон",
  "David Guetta feat. Sia": "дэвид гетта, сиа, сия",
  "Dead or Alive": "дэд ор элайв",
  "Dean Martin": "дин мартин",
  "Deep Purple": "дип перпл, дип пёрпл",
  "Depeche Mode": "депеш мод, дипеш мод",
  Desireless: "дизайрлес, дезайрлесс",
  "Dick Dale": "дик дейл",
  "Dire Straits": "дайр стрейтс",
  "Don Omar & Lucenzo": "дон омар, лусензо",
  "Donna Summer": "донна саммер",
  "Dr. Alban": "доктор албан, доктор альбан",
  "Dschinghis Khan": "чингисхан, чингиз хан",
  "Duck Sauce": "дак сос",
  "Duran Duran": "дюран дюран, дуран дуран",
  Eagles: "иглз, иглс",
  "Earth, Wind & Fire": "эрт винд энд файр, эрс уинд энд файер",
  "Ed Sheeran & Elton John": "эд ширан, элтон джон",
  "Edward Maya & Vika Jigulina": "эдвард майя, вика жигулина",
  "Eiffel 65": "эйфель 65",
  "Elton John": "элтон джон",
  "Elvis Presley & JXL": "элвис пресли",
  "Elvis Presley": "элвис пресли, элвис",
  "Eminem feat. Rihanna": "эминем, рианна, риана",
  Eminem: "эминем",
  Europe: "европа, юроп",
  Eurythmics: "юритмикс, юритмик",
  Evanescence: "эванесенс, эванесценс",
  "Fatboy Slim": "фэтбой слим, фатбой слим",
  "Foster the People": "фостер зе пипл",
  "Frank Sinatra": "фрэнк синатра, френк синатра",
  "Frankie Goes to Hollywood": "фрэнки гоуз ту голливуд, фрэнки",
  "GSPD и DEAD BLONDE": "гспд, дед блонд, дэд блонд",
  GUF: "гуф",
  "Galibri & Mavik": "галибри и мавик",
  "Geoffplaysguitar, Алла Пугачёва, Ритм, Atomic Heart": "джефф, атомик харт, пугачева",
  "George Michael": "джордж майкл",
  "Gloria Gaynor": "глория гейнор",
  "Gorillaz feat. Mick Jones and Paul Simonon": "гориллаз, горилаз",
  Gorillaz: "гориллаз, горилаз",
  "Gotye feat. Kimbra": "готье, кимбра",
  "Green Day": "грин дей, грин дэй",
  "Guns N' Roses": "ганз н роузес, ганс энд роузес",
  Haddaway: "хаддавей, хэддэуэй",
  "House of Pain": "хаус оф пейн",
  IOWA: "айова",
  "Icona Pop feat. Charli XCX": "икона поп, чарли",
  "Imagine Dragons": "имэджин драгонс, имейджин драгонс, имаджин драгонс",
  Imany: "имани",
  "In-Grid": "ингрид, ин грид",
  Inna: "инна",
  "Jay-Z feat. Alicia Keys": "джей зи, алиша киз, алисия кис",
  "Jennifer Lopez feat. Pitbull": "дженнифер лопес, питбуль, питбул",
  "Joe Dassin": "джо дассен",
  "John Lennon & Yoko Ono": "джон леннон, йоко оно",
  "Johnny Cash": "джонни кэш, джонни кеш",
  "Johnny Hates Jazz": "джонни хейтс джаз",
  "José Feliciano": "хосе фелисиано",
  "Justin Timberlake": "джастин тимберлейк",
  Kaoma: "каома",
  "Katy Perry": "кэти перри, кети пери",
  Kesha: "кеша",
  "Kim Wilde": "ким уайлд, ким вайлд",
  Kiss: "кисс, кис",
  "Kylie Minogue": "кайли миноуг",
  "Lady Gaga": "леди гага",
  "Laura Branigan": "лора брэниган, лаура браниган",
  "Led Zeppelin": "лед зеппелин, лед зепелин",
  "Limp Bizkit": "лимп бизкит",
  "Linkin Park": "линкин парк",
  "Little Big": "литл биг, литтл биг",
  Lorde: "лорд",
  "Los del Río": "лос дель рио",
  "Lou Bega": "лу бега",
  MIKA: "мика",
  "Macklemore & Ryan Lewis": "маклемор, райан льюис",
  Madonna: "мадонна",
  "Major Lazer & DJ Snake": "мейджор лейзер, мэйджор лазер, диджей снейк",
  "Maroon 5": "марун 5, марун файв",
  "Martin Garrix": "мартин гаррикс",
  "Meghan Trainor": "меган трейнор",
  "Michael Bublé": "майкл бубле",
  "Michael Jackson": "майкл джексон",
  "Michel Teló": "мишель тело, мишел тело",
  "Miley Cyrus": "майли сайрус",
  "Modern Talking": "модерн токинг",
  "Mr. President": "мистер президент",
  Måneskin: "манескин, монескин",
  NILETTO: "нилетто, нилето",
  "Nancy Sinatra": "нэнси синатра, ненси синатра",
  Nazareth: "назарет",
  Nena: "нена",
  Nirvana: "нирвана",
  "O-Zone": "озон, о зон",
  OneRepublic: "ван репаблик, уан репаблик, ванрепаблик",
  Ottawan: "оттаван, отаван",
  "Paul McCartney": "пол маккартни, макартни",
  "Pet Shop Boys": "пет шоп бойз, пэт шоп бойс",
  "Phil Collins": "фил коллинз, фил колинс",
  "Pink Floyd": "пинк флойд",
  "Pitbull feat. Ne-Yo": "питбуль, ни йо, нейо",
  Placebo: "пласибо, плацебо, пласебо",
  "Queen & David Bowie": "квин, дэвид боуи",
  Queen: "квин, куин",
  "R.E.M.": "рем, r.e.m., ар и эм",
  Radiohead: "радиохед, радиохэд",
  Rammstein: "рамштайн, раммштайн",
  "Ray Charles": "рэй чарльз, рей чарльз",
  "Red Hot Chili Peppers": "ред хот чили пепперс, чили пеперс, рхчп",
  Rednex: "реднекс",
  "Ricchi e Poveri": "рикки и повери, рики э повери",
  "Ricky Martin": "рикки мартин, рики мартин",
  Rihanna: "рианна, риана, риханна",
  "Rob Zombie": "роб зомби",
  "Roy Orbison": "рой орбисон",
  SEREBRO: "серебро",
  Scorpions: "скорпионс, скорпионз",
  "Shocking Blue": "шокинг блю",
  Sia: "сиа, сия",
  "Smash Mouth": "смэш маус",
  Smokie: "смоки",
  "Soft Cell": "софт селл",
  "Spice Girls": "спайс герлз, спайс герлс, спайс гёрлз",
  Stardust: "стардаст",
  Stromae: "стромай, стромае",
  Survivor: "сурвайвор, сервайвор",
  "Swedish House Mafia": "свидиш хаус мафия",
  "System of a Down": "систем оф э даун, систем оф а даун, соад",
  "T. Rex": "ти рекс",
  "Taylor Swift": "тейлор свифт, тэйлор свифт",
  "Tears for Fears": "тирс фо фирс, тирс фор фирс",
  "The Animals": "энималс, зе энималз, анималс",
  "The Beatles": "битлз, битлс, битлы, зе битлз",
  "The Black Eyed Peas": "блэк айд пис, блек айд пиз",
  "The Cardigans": "кардиганс, кардиганз",
  "The Cure": "кьюр, зе кьюр",
  "The Doors": "дорз, дорс",
  "The Hatters": "хаттерс, шляпники, хэттерс",
  "The Killers": "киллерс, килерс",
  "The Kinks": "кинкс, зе кинкс",
  "The Mamas & the Papas": "мамас энд папас, мамас и папас",
  "The Monkees": "манкис, манкиз",
  "The Neighbourhood": "нейборхуд, нейбохуд",
  "The Offspring": "оффспринг, офспринг",
  "The Police": "полис, зе полис",
  "The Prodigy": "продиджи",
  "The Rolling Stones": "роллинг стоунз, ролинг стоунс, роллинги",
  "The Weeknd": "уикенд, викенд, уикнд",
  "The White Stripes": "уайт страйпс, вайт страйпс",
  "Timbaland feat. OneRepublic": "тимбаленд, тимбалэнд",
  "Tina Turner": "тина тернер, тина тёрнер",
  "Toto Cutugno": "тото кутуньо, кутунио",
  Toto: "тото",
  Uma2rman: "ума турман, уматурман, ума2рман",
  "Usher feat. Lil Jon & Ludacris": "ашер, лил джон, лудакрис",
  "Van Halen": "ван хален",
  "Village People": "вилладж пипл, виладж пипл",
  "Wham!": "уэм, вэм, вам",
  "Whitney Houston": "уитни хьюстон, витни хьюстон",
  Zivert: "зиверт",
  "a-ha": "аха, а ха, а-ха, aha",
  "blink-182": "блинк 182, блинк182",
  "t.A.T.u.": "тату, tatu",
  "twenty one pilots": "твенти уан пайлотс, твенти ван пилотс",
  "АК-47, Триагрутрика, Витя АК, VibeTGK, Jahmal TGK": "ак47, вайб тгк, джамал",
  "Альянс, Братство Атома, BassnPanda, Atomic Heart": "атомик харт, альянс",
  "Баста и GUF": "баста и гуф",
  "Би-2 и Lena Kaufman": "лена кауфман, би2",
  "Глюк'oZa": "глюкоза, глюкоzа",
  "Иванушки International": "иванушки интернешнл, иванушки интернэшнл",
  МакSим: "максим, maksim, макsим",
  "Элджей и Feduk": "федук, элджей",
  "Юлия Коган, Frenetic Virtual Orchestra, Geoffplaysguitar, Atomic Heart": "атомик харт, юлия коган",
};

const artists = [...new Set(songs.map((s) => s.artist))].filter((a) => /[a-z]/i.test(a));
const ids = (list: Listed[]) => list.map((s) => s.id);

describe("иностранные артисты по-русски", () => {
  it.each(artists)("%s", (artist) => {
    const said = RUSSIAN[artist]?.split(", ") ?? [];
    expect(said, "допишите русское написание в RUSSIAN").not.toEqual([]);
    const own = ids(songs.filter((s) => s.artist === artist));
    const lost = said.filter((x) => {
      const got = ids(search(songs, x));
      return !own.every((id) => got.includes(id));
    });
    expect(lost).toEqual([]);
  });
});

describe("запросы гостей", () => {
  const found = (text: string) => search(songs, text);
  const by = (text: string) => [...new Set(found(text).map((s) => s.artist))];
  const top = (text: string) => found(text)[0]?.id;

  it.each([
    ["сердучка", "Верка Сердючка"],
    ["агата криста", "Агата Кристи"],
    ["fuf", "Агата Кристи"],
    ["rbyj", "Кино"],
    ["cthlexrf", "Верка Сердючка"],
    ["йгуут", "Queen"],
    ["фииф", "ABBA"],
    ["михаил круг", "Михаил Круг"],
    ["zemfira", "Земфира"],
    ["киркорав", "Филипп Киркоров"],
    ["кирокров", "Филипп Киркоров"],
    ["билам", "Дима Билан"],
    ["ЛЮБЭ!", "Любэ"],
    ["k.,'", "Любэ"],
    ["любе", "Любэ"],
    ["елка", "Ёлка"],
    ["виагра", "ВИА Гра"],
    ["би2", "Би-2"],
  ])("«%s» это %s", (text, artist) => expect(by(text)[0]).toBe(artist));

  it.each([
    ["руки верх", "Руки Вверх! — Крошка моя"],
    ["маликов ты одна", "Дмитрий Маликов — Ты одна, ты такая"],
    ["дансинг квин", "ABBA — Dancing Queen"],
    ["хэппи нью йер", "ABBA — Happy New Year"],
    ["ласт кристмас", "Wham! — Last Christmas"],
    ["шоу маст гоу он", "Queen — The Show Must Go On"],
    ["лет ит би", "The Beatles — Let It Be"],
    ["dont stop me now", "Queen — Don't Stop Me Now"],
    ["попытка номер 5", "ВИА Гра — Попытка № 5"],
    ["5 минут", "Людмила Гурченко — Пять минут"],
    ["п.м.м.л.", "Земфира — П.М.М.Л."],
    ["ya soshla s uma", "t.A.T.u. — Я сошла с ума"],
  ])("«%s»: %s", (text, id) => expect(top(text)).toBe(id));

  it("на запрос с буквами в любом виде ответ один", () => {
    const want = ids(found("ковёр-вертолёт"));
    expect(want).toEqual(["Агата Кристи — Ковёр-вертолёт"]);
    for (const x of ["ковер вертолет", "КОВЁР ВЕРТОЛЁТ", " вертолет,  ковер ", "rjdth dthnjktn"])
      expect(ids(found(x))).toEqual(want);
  });
  it("точное выше похожего", () => {
    const song = (artist: string, title: string): Listed => ({ id: `${artist} — ${title}`, artist, title, moods: [] });
    const some = [
      song("Ёлка", "Около тебя"),
      song("Хор", "Маленькой ёлочке холодно зимой"),
      song("Metallica", "Nothing Else Matters"),
      song("Дуэт", "Под ёлкой"),
      song("Гости", "Ёлка"),
    ];
    const titles = (text: string) => search(some, text).map((s) => s.artist);
    expect(titles("елка")).toEqual(["Ёлка", "Гости"]);
    expect(titles("елк")).toEqual(["Ёлка", "Гости", "Дуэт"]);
    expect(titles("ёл").slice(0, 4)).toEqual(["Ёлка", "Гости", "Хор", "Дуэт"]);
    for (const x of ["металлика", "металика", "vtnfkkbrf", "metalica", "нафинг элс матерс"])
      expect(titles(x)).toEqual(["Metallica"]);
  });
  it("Queen раньше, чем Dancing Queen", () => {
    for (const x of ["queen", "квин", "куин", "йгуут"]) {
      expect(by(x)[0]).toBe("Queen");
      expect(found(x).map((s) => s.title)).toContain("Dancing Queen");
    }
  });

  it("бессмыслица и то, чего нет, ничего не находят", () => {
    for (const x of ["ывапролд", "qwerty", "абракадабра", "зззз", "xxxxx", "холодильник", "велосипед", "михаил крук"])
      expect(ids(found(x)), x).toEqual([]);
  });
  it("имена и слова, которых нет в каталоге: честно ничего", () => {
    const absent = `стинг sting салат кирилл жасмин лорак билык аигел оливье половинка марина калина артём денис энигма
      тимати лепс шнуров моргенштерн инстасамка буйнов пелагея ваенга кобзон розенбаум высоцкий окуджава бутусов гагарина
      кипелов скриптонит джиган натали линда нойз оксимирон фараон гречка градский билли-айлиш
      шакира бузова колдплей coldplay shakira metallica пельмени пирог майонез телевизор кошка снежинка`;
    const junk = absent.split(/\s+/).filter((x) => found(x).length);
    expect(junk).toEqual([]);
  });
  it.each([
    ["песню про зайцев", "Юрий Никулин"], // другое окончание
    ["агату кристи", "Агата Кристи"],
    ["земфра", "Земфира"], // пропуск
    ["зимфира", "Земфира"],
    ["меладзэ", "Валерий Меладзе"],
    ["пугочева", "Алла Пугачёва"],
    ["скорпеонс", "Scorpions"],
    ["нервана", "Nirvana"],
    ["рамштаин", "Rammstein"],
    ["кристина агилерра", "Christina Aguilera"],
  ])("опечатка: «%s» это %s", (text, artist) => expect(by(text)[0]).toContain(artist));
  it("короткие слова с опечаткой не ищем", () => {
    for (const x of ["кинл", "крук", "ммма"]) expect(ids(found(x)), x).toEqual([]);
  });
  it("пустой запрос: все песни на своих местах", () => {
    for (const x of ["", "  ", "...", "—"]) expect(found(x)).toEqual(songs.filter((s) => !s.hidden));
  });
  it("скрытую песню находят слова, а не пустой запрос и не знаки", () => {
    const [first, ...others] = songs.map((s) => ({ ...s, hidden: undefined }));
    const list = [{ ...first!, hidden: true as const }, ...others];
    for (const x of ["", "...", "!", "🎄"]) expect(ids(search(list, x)), x).toEqual(ids(others));
    expect(ids(search(list, `${first!.artist} ${first!.title}`))).toContain(first!.id);
  });
  it("одинаково подходящие стоят в прежнем порядке", () => {
    const own = ids(songs.filter((s) => s.artist === "Земфира"));
    expect(ids(found("земфира"))).toEqual(own);
    expect(ids(search(songs.toReversed(), "земфира"))).toEqual(own.toReversed());
  });
});

describe("ссылка в поле поиска", () => {
  it.each([
    ["https://youtu.be/jNQXAC9IVRw?si=x", "YouTube"],
    ["https://music.youtube.com/watch?v=jNQXAC9IVRw", "YouTube"],
    ["vk.com/video-77521_162222515", "VK Видео"],
    ["https://m.vk.ru/video205387401_165548505", "VK Видео"],
    ["https://vk.cc/abc123", "VK Видео"],
    ["Наше видео\nhttps://vkvideo.ru/video-1_2 смотрите", "VK Видео"],
    ["https://rutube.ru/shorts/9a7881df5ce273173b49fdeedbf16e1f", "Rutube"],
    ["Кошка Соня: https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/.", "Rutube"],
    ["https://m.ok.ru/video/10700502075916", "OK"],
  ])("%s", (text, site) => expect(linkOf(text)).toEqual({ site }));
  it("чужой адрес", () => {
    for (const x of ["https://evil.com/video-1_2", "tiktok.com/@cat/video/1", "http://vk.com:8080/video-1_2"]) {
      expect(linkOf(x)).toEqual({ bad: true });
      expect(cleanLink(x)).toBeNull();
    }
  });
  it("названия песен и артистов это не ссылки", () => {
    for (const s of songs) expect(linkOf(`${s.artist} ${s.title}`) ?? linkOf(s.artist) ?? linkOf(s.title)).toBeNull();
    for (const x of ["", "ac/dc", "r.e.m.", "mr.president", "https://", "www"]) expect(linkOf(x)).toBeNull();
  });
});
