import { randomInt } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants.js";

export function randomRoomCode(draw: (exclusiveMax: number) => number = randomInt): string {
  let code = "";
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    code += ROOM_CODE_ALPHABET[draw(ROOM_CODE_ALPHABET.length)] ?? "A";
  }
  return code;
}
