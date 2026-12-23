import { expect, test } from "vite-plus/test";
import { CROWD, Gate, REST, SIEGE } from "../server/gate.ts";

const make = () => {
  const clock = { t: 1 };
  const gate = new Gate(
    (code, pin) => (code === "123456" && pin === "4821" ? "вечер" : null),
    () => clock.t,
  );
  return { gate, clock };
};

test("три попытки, потом пятнадцать минут не пускает даже с верным паролем", () => {
  const { gate, clock } = make();
  const left = [1, 2, 3].map(() => {
    const r = gate.enter("1.1.1.1", "тв", "123456", "0000");
    return r.room === null ? [r.left, r.wait] : null;
  });
  expect(left).toEqual([
    [2, 0],
    [1, 0],
    [0, REST],
  ]);
  expect(gate.enter("1.1.1.1", "тв", "123456", "4821")).toEqual({ room: null, left: 0, wait: REST });
  clock.t += REST;
  expect(gate.enter("1.1.1.1", "тв", "123456", "4821")).toEqual({ room: "вечер" });
});

test("сосед за тем же адресом из-за чужих ошибок не страдает", () => {
  const { gate } = make();
  for (let i = 0; i < 3; i++) gate.enter("1.1.1.1", "шутник", "999999", "0000");
  expect(gate.enter("1.1.1.1", "сосед", "123456", "4821")).toEqual({ room: "вечер" });
});

test("новое имя устройства перебор не спасает: отдыхает весь адрес", () => {
  const { gate } = make();
  for (let i = 0; i < CROWD; i++) gate.enter("1.1.1.1", `робот${i}`, String(i).padStart(6, "0"), "0000");
  expect(gate.enter("1.1.1.1", "новый", "123456", "4821").room).toBeNull();
});

test("один вечер с разных адресов тоже не подобрать", () => {
  const { gate } = make();
  for (let i = 0; i < SIEGE; i++) gate.enter(`1.1.1.${i}`, "x", "123456", String(i).padStart(4, "0"));
  expect(gate.enter("2.2.2.2", "x", "123456", "4821").room).toBeNull();
});
