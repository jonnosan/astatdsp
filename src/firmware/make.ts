// Make our OS from the owner's own Novation file, in the browser: check the file by SHA-256, apply the recipe (our
// bytes, and the stock bytes our gate stubs carry copied from the owner's file), encode, and check the result by
// SHA-256. Nothing is uploaded anywhere. Throws a FirmwareFileError with the reason in words.

import { decode, encode, FirmwareFileError } from "./osfile";
import * as R from "./recipe";

export async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const unhex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

export interface Made {
  syx: Uint8Array;
  stockSha: string;
  resultSha: string;
  version: string;
  messages: number;
}

/** The stock file is Novation's OS 2.1.02 (astat2102.syx, from its a-station-os2.zip) and nothing else. */
export async function makeFirmware(stockSyx: Uint8Array): Promise<Made> {
  const stockSha = await sha256(stockSyx);
  if (stockSha !== R.STOCK_SHA256)
    throw new FirmwareFileError(
      "This is not Novation's OS 2.1.02 file (astat2102.syx): its SHA-256 is " + stockSha.slice(0, 16) + "…, " +
      "expected " + R.STOCK_SHA256.slice(0, 16) + "…. Take astat2102.syx from Novation's a-station-os2.zip, unchanged.");
  const stock = decode(stockSyx).image;
  if (stock.length !== R.STOCK_LENGTH) throw new FirmwareFileError("the stock image has an unexpected length");
  const img = new Uint8Array(R.RESULT_LENGTH);
  img.set(stock);
  for (const [at, hex] of R.RUNS) img.set(unhex(hex), at);
  for (const [dst, src, n] of R.COPIES) img.set(stock.subarray(src, src + n), dst);
  const syx = encode(img);
  const resultSha = await sha256(syx);
  if (resultSha !== R.RESULT_SHA256)
    throw new FirmwareFileError("The made file is not the expected one (SHA-256 " + resultSha.slice(0, 16) +
      "…): nothing will be sent. Please report this.");
  decode(syx); // and it reads back with every check passing
  let messages = 0;
  for (const b of syx) if (b === 0xf0) messages++;
  return { syx, stockSha, resultSha, version: R.VERSION.map((v) => v.toString(16)).join(" "), messages };
}

/** Novation's own file, checked, for going back to stock: sent as it is. */
export async function checkStock(stockSyx: Uint8Array): Promise<string> {
  const sha = await sha256(stockSyx);
  if (sha !== R.STOCK_SHA256) throw new FirmwareFileError("This is not Novation's OS 2.1.02 file (astat2102.syx).");
  decode(stockSyx);
  return sha;
}
