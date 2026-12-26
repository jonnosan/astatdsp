/** An owner who presses "I have the backup file" as soon as a store asks for it: for the tests whose subject is not that
 *  question. The store still waits for it (sounds.ts backupKept); this only answers it. Undone by vi.restoreAllMocks. */
import { vi } from "vitest";
import { Model } from "../src/model.js";

export function ownerKeepsBackups() {
  const tell = Model.prototype.tell;
  return vi.spyOn(Model.prototype, "tell").mockImplementation(function (this: Model) {
    if (this.sounds?.keepAsk) this.sounds.haveBackup();
    return tell.call(this);
  });
}
